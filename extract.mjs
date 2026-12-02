import fs from "node:fs/promises";

const STREAM_ID = process.env.STREAM_ID || "91";
const MAIN_URL = `https://thedaddy.li/stream/stream-${STREAM_ID}.php`;

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

function unpack(html) {
  const packerRegex =
    /eval\(function\(p,a,c,k,e,[dr]\)\{.*?\}\('(.*?)',(\d+),(\d+),'(.*?)'\.split\('\|'\)/s;
  const match = html.match(packerRegex);
  if (!match) return "";

  let [, p, a, c, k] = match;
  a = parseInt(a, 10);
  c = parseInt(c, 10);
  k = k.split("|");

  const e = (num) =>
    (num < a ? "" : e(parseInt(num / a, 10))) +
    ((num = num % a) > 35 ? String.fromCharCode(num + 29) : num.toString(36));

  const dict = {};
  while (c--) {
    const key = e(c);
    dict[key] = k[c] || key;
  }

  return p.replace(/\b\w+\b/g, (w) => (w in dict ? dict[w] : w));
}

function findM3u8(text) {
  const direct = text.match(/(https?:\/\/[^"'\s\\]+\.m3u8[^"'\s\\]*)/i);
  if (direct) return direct[1];

  const base64Matches = [...text.matchAll(/atob\(["']([A-Za-z0-9+/=]+)["']\)/g)];
  for (const m of base64Matches) {
    try {
      const decoded = Buffer.from(m[1], "base64").toString("utf8");
      const found = decoded.match(/(https?:\/\/[^\s"'\\]+\.m3u8[^\s"'\\]*)/i);
      if (found) return found[1];
    } catch {
      // تجاهل أي نص غير صالح لفك Base64
    }
  }
  return null;
}

async function run() {
  const res1 = await fetch(MAIN_URL, { headers: HEADERS });
  if (!res1.ok) {
    throw new Error(`فشل جلب الصفحة الرئيسية: ${res1.status}`);
  }
  const html1 = await res1.text();

  const iframeMatch = html1.match(/<iframe[^>]+src=["']([^"']+)["']/i);
  if (!iframeMatch) {
    throw new Error("لم يتم العثور على iframe في الصفحة الرئيسية");
  }

  let embedUrl = iframeMatch[1];
  if (embedUrl.startsWith("//")) embedUrl = "https:" + embedUrl;

  const res2 = await fetch(embedUrl, {
    headers: {
      ...HEADERS,
      Referer: MAIN_URL,
    },
  });
  if (!res2.ok) {
    throw new Error(`فشل جلب صفحة المشغل: ${res2.status}`);
  }
  const html2 = await res2.text();

  let m3u8Url = findM3u8(html2);
  if (!m3u8Url && html2.includes("eval(function(p,a,c,k,e,d)")) {
    const unpacked = unpack(html2);
    m3u8Url = findM3u8(unpacked);
  }

  if (!m3u8Url) {
    throw new Error("لم يتم العثور على رابط .m3u8؛ قد يحتاج المشغل لتنفيذ JS أو تشفير مختلف");
  }

  const output = {
    updatedAt: new Date().toISOString(),
    streamId: STREAM_ID,
    embedUrl,
    m3u8Url,
  };

  await fs.writeFile("stream.json", JSON.stringify(output, null, 2), "utf8");
  await fs.writeFile("stream.m3u8", `#EXTM3U\n${m3u8Url}\n`, "utf8");
  console.log("تم الاستخراج بنجاح:", m3u8Url);
}

run().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
  
