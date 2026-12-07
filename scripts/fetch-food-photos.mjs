// Downloads a real food photo for each dish from Wikimedia Commons.
// Usage: node scripts/fetch-food-photos.mjs
import fs from "node:fs/promises";
import path from "node:path";

const OUT_DIR = path.resolve("public/products");
const UA = "YamchaCorner/1.0 (recipe demo app; contact: dev@yamchacorner.local)";

// Dish name -> Commons search terms. First result that passes the filters wins.
const DISHES = {
  "aglio-olio": "aglio e olio pasta",
  "ayam-goreng": "ayam goreng",
  "beef-burger": "hamburger",
  "bihun-goreng": "bihun goreng",
  "chapati": "chapati",
  "chicken-burger": "chicken sandwich burger",
  "chicken-chop": "chicken chop grilled",
  "double-cheese-burger": "double cheeseburger",
  "fish-and-chips": "fish and chips",
  "french-fries": "french fries",
  "fried-chicken-bucket-8pc": "fried chicken bucket",
  "hotdog": "hot dog",
  "ice-cream-sundae": "ice cream sundae",
  "iced-lemon-tea": "iced lemon tea",
  "kopi-o": "kopi o black coffee",
  "kuey-teow-goreng": "char kway teow",
  "maggi-goreng": "maggi goreng",
  "mee-goreng-mamak": "mee goreng mamak",
  "milo-ais": "milo ice",
  "murtabak": "murtabak",
  "nasi-ayam-penyet": "ayam penyet",
  "nasi-goreng-kampung": "nasi goreng kampung",
  "nasi-goreng": "nasi goreng",
  "nasi-kandar-plate": "nasi kandar",
  "nasi-lemak": "nasi lemak",
  "roti-canai": "roti canai",
  "roti-telur": "roti canai telur",
  "roti-tisu": "roti tisu",
  "soda": "glass of soda drink",
  "spaghetti-bolognese": "spaghetti bolognese",
  "teh-o-ais": "teh o ais",
  "teh-tarik": "teh tarik",
  "thosai": "dosa",
};

// Reject images unlikely to be an appetizing dish photo.
const BAD_TITLE = /(logo|icon|map|diagram|flag|coat of arms|stamp|menu|cover|book|poster|drawing|painting|illustration|clipart|svg)/i;

function pickFrom(list) {
  const imgs = list.filter(
    (f) => f.imageinfo?.[0]?.mime?.startsWith("image/") && f.imageinfo?.[0]?.thumburl
  );
  // Prefer jpg photos; sort by quality flag then title heuristics
  const scored = imgs.map((f) => {
    const info = f.imageinfo[0];
    let score = 0;
    if (info.mime === "image/jpeg") score += 3;
    if (info.width >= 800) score += 2;
    if (BAD_TITLE.test(f.title)) score -= 10;
    if (/\.svg/i.test(info.thumburl)) score -= 10;
    return { f, info, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0] || null;
}

async function searchAndDownload(term, outFile) {
  const url =
    "https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search" +
    `&gsrsearch=${encodeURIComponent("filetype:bitmap " + term)}` +
    "&gsrlimit=8&gsrnamespace=6&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=1024";
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`search HTTP ${res.status}`);
  const data = await res.json();
  const pages = Object.values(data.query?.pages ?? {});
  const best = pickFrom(pages);
  if (!best) throw new Error("no candidate");
  const imgRes = await fetch(best.info.thumburl, { headers: { "User-Agent": UA } });
  if (!imgRes.ok) throw new Error(`download HTTP ${imgRes.status}`);
  const buf = Buffer.from(await imgRes.arrayBuffer());
  await fs.writeFile(outFile, buf);
  return { file: best.title, bytes: buf.length };
}

const results = [];
for (const [slug, term] of Object.entries(DISHES)) {
  const outFile = path.join(OUT_DIR, `${slug}.jpg`);
  try {
    const r = await searchAndDownload(term, outFile);
    results.push(`OK   ${slug}.jpg  <- ${r.file} (${Math.round(r.bytes / 1024)} KB)`);
  } catch (e) {
    results.push(`FAIL ${slug}: ${e.message}`);
  }
}
console.log(results.join("\n"));
