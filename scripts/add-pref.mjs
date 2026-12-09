// 県を1つ足す（または足した県の設定をデータに合わせて整える）スクリプト。
//
// 使い方（gomicale-app\ で実行）:
//   node scripts/add-pref.mjs Hyogo 兵庫県
//   node scripts/add-pref.mjs --check        … 全県の状態を表示するだけ（何も書き換えない）
//
// やること（何度実行しても同じ結果になる。すでにあるものは書き換えない）:
//   1. src/lib/prefs.ts の PREFS に { Hyogo: "兵庫県" } を足す。位置は従来の4県（東京・神奈川・埼玉・千葉）のあと、
//      都道府県コード（prefs.ts の PREF_CODES）の順（2026-12-09。足した順にしない）。PREF_CODES に無い slug は足さない
//   2. public/_redirects に小文字の県slugからの転送（/hyogo/*  /Hyogo/:splat  301）を足す
//   3. src/app/<Slug>/ に Kanagawa と同じ薄いラッパー一式を作る。ただし**データに合わせて**作る:
//        - 県トップ・区市・エリア … public/data/ward-slug-index.json にその県の区市が1つ以上あるとき
//        - 粗大ごみ（[ward]/sodaigomi） … その県に has_oversized（粗大ごみ詳細データ）の区市が1つ以上あるとき
//      output:"export" は generateStaticParams が空のルートがあるとビルドを止める
//      （Page "/Hyogo/[ward]/sodaigomi" is missing "generateStaticParams()"）ため、
//      データが無いルートは作らない。データを足したあとにもう一度実行すれば、足りないルートが作られる。
//
// 手順（新しい県を載せるとき）:
//   1) public/data/wards/<slug>.json と 3つの索引（ward-index / ward-slug-index / region-index）にデータを入れる
//   2) node scripts/add-pref.mjs <Slug> <日本語名>
//   3) npm run build → gomicale\ で predeploy_check.py local → プレビューのブランチへ push（gomicale\CLAUDE.md の手順）
//
// 逆方向（データが無くなったのにルートが残っている）はビルドが止まるので、--check で警告する。

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_DIR = join(__dirname, "..");
const PREFS_TS = join(APP_DIR, "src", "lib", "prefs.ts");
const REDIRECTS = join(APP_DIR, "public", "_redirects");
const APP_ROUTES = join(APP_DIR, "src", "app");
const DATA_DIR = join(APP_DIR, "public", "data");
const TEMPLATE_PREF = "Kanagawa";

// ラッパー一式（Kanagawa の相対パス）。役割ごとに「どのデータがあれば作るか」を持つ
const WRAPPERS = [
  { rel: "page.tsx", need: "wards" },
  { rel: join("[ward]", "page.tsx"), need: "wards" },
  { rel: join("[ward]", "[area]", "page.tsx"), need: "wards" },
  { rel: join("[ward]", "sodaigomi", "page.tsx"), need: "oversized" },
];

function readText(p) {
  // 改行コードはファイルのものを保つ
  return readFileSync(p, "utf-8");
}

function eolOf(text) {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

/** prefs.ts の PREFS から { slug: 名前 } を読む */
function readPrefs() {
  const src = readText(PREFS_TS);
  const block = src.match(/export const PREFS = \{([\s\S]*?)\} as const;/);
  if (!block) throw new Error("prefs.ts に `export const PREFS = { ... } as const;` が見つかりません");
  const prefs = {};
  for (const m of block[1].matchAll(/^\s*([A-Za-z]+):\s*"([^"]+)",?\s*$/gm)) prefs[m[1]] = m[2];
  return prefs;
}

/** prefs.ts の PREF_CODES から { slug: 都道府県コード } を読む */
function readPrefCodes() {
  const src = readText(PREFS_TS);
  const block = src.match(/export const PREF_CODES[^=]*= \{([\s\S]*?)\};/);
  if (!block) throw new Error("prefs.ts に `export const PREF_CODES ... = { ... };` が見つかりません");
  const codes = {};
  for (const m of block[1].matchAll(/^\s*([A-Za-z]+):\s*(\d+),?\s*$/gm)) codes[m[1]] = Number(m[2]);
  return codes;
}

/** 従来の4県（PREFS の先頭。並びを変えない） */
const LEGACY_PREFS = ["Tokyo", "Kanagawa", "Saitama", "Chiba"];

/** PREFS のあるべき並び（従来の4県のあと、都道府県コードの順） */
function expectedPrefOrder(slugs, codes) {
  const legacy = LEGACY_PREFS.filter((s) => slugs.includes(s));
  const rest = slugs.filter((s) => !LEGACY_PREFS.includes(s)).sort((a, b) => (codes[a] ?? 1e9) - (codes[b] ?? 1e9));
  return [...legacy, ...rest];
}

/** データにある県ごとの区市数・粗大ごみ詳細の区市数 */
function dataStats() {
  const slugIndex = JSON.parse(readFileSync(join(DATA_DIR, "ward-slug-index.json"), "utf-8"));
  const wardIndex = JSON.parse(readFileSync(join(DATA_DIR, "ward-index.json"), "utf-8"));
  const stats = {};
  for (const [slug, e] of Object.entries(slugIndex)) {
    stats[e.pref] ??= { wards: 0, oversized: 0, areas: 0 };
    stats[e.pref].wards++;
  }
  for (const info of Object.values(wardIndex)) {
    const pref = slugIndex[info.slug]?.pref;
    if (!pref) continue;
    stats[pref].areas += info.areas.length;
    if (info.has_oversized) stats[pref].oversized++;
  }
  return stats;
}

function addToPrefs(slug, name) {
  const src = readText(PREFS_TS);
  const prefs = readPrefs();
  if (prefs[slug] !== undefined) {
    if (prefs[slug] !== name) throw new Error(`prefs.ts の ${slug} は「${prefs[slug]}」です（指定は「${name}」）。手で確かめてください`);
    console.log(`  prefs.ts: ${slug}（${name}）は登録済み`);
    return;
  }
  const codes = readPrefCodes();
  if (codes[slug] === undefined) throw new Error(`${slug} は prefs.ts の PREF_CODES に無い slug です（綴りを PREF_CODES に合わせてください）`);
  const eol = eolOf(src);
  // 従来の4県のあと、都道府県コードの順の位置に入れる（PREFS 全体を並べ直して書く）
  const entries = { ...prefs, [slug]: name };
  const order = expectedPrefOrder(Object.keys(entries), codes);
  const body = order.map((s) => `  ${s}: "${entries[s]}",`).join(eol);
  const next = src.replace(/export const PREFS = \{[\s\S]*?\} as const;/, `export const PREFS = {${eol}${body}${eol}} as const;`);
  writeFileSync(PREFS_TS, next, "utf-8");
  console.log(`  prefs.ts: ${slug}: "${name}" を追加（並び: ${order.join(", ")}）`);
}

function addRedirect(slug) {
  const src = readText(REDIRECTS);
  const lower = slug.toLowerCase();
  if (lower === slug) {
    console.log(`  _redirects: ${slug} は小文字と同じなので転送は不要`);
    return;
  }
  const re = new RegExp(`^/${lower}/\\*\\s`, "m");
  if (re.test(src)) {
    console.log(`  _redirects: /${lower}/* は登録済み`);
    return;
  }
  const eol = eolOf(src);
  const line = `${`/${lower}/*`.padEnd(13)}${`/${slug}/:splat`.padEnd(18)}301`;
  const next = (src.endsWith(eol) ? src : src + eol) + line + eol;
  writeFileSync(REDIRECTS, next, "utf-8");
  console.log(`  _redirects: ${line.replace(/\s+/g, " ")} を追加`);
}

function writeWrappers(slug, stat) {
  for (const w of WRAPPERS) {
    const dst = join(APP_ROUTES, slug, w.rel);
    const has = w.need === "wards" ? stat.wards > 0 : stat.oversized > 0;
    if (existsSync(dst)) {
      console.log(`  src/app/${slug}/${w.rel.replace(/\\/g, "/")}: あり`);
      continue;
    }
    if (!has) {
      console.log(
        `  src/app/${slug}/${w.rel.replace(/\\/g, "/")}: 作らない（${w.need === "wards" ? "この県の区市データが無い" : "粗大ごみ詳細データ（has_oversized）の区市が無い"}）`,
      );
      continue;
    }
    const tpl = readText(join(APP_ROUTES, TEMPLATE_PREF, w.rel));
    const body = tpl.replace(new RegExp(`\\b${TEMPLATE_PREF}\\b`, "g"), slug);
    mkdirSync(dirname(dst), { recursive: true });
    writeFileSync(dst, body, "utf-8");
    console.log(`  src/app/${slug}/${w.rel.replace(/\\/g, "/")}: 作成`);
  }
}

/** 全県の状態（データとルートの食い違いを警告する） */
function check() {
  const prefs = readPrefs();
  const stats = dataStats();
  // fatal: ビルドが止まる食い違い／warn: 県を順に足している途中には出てよいが、push の前には0にする
  let fatal = 0;
  let warn = 0;
  console.log("県        名前      区市  エリア  粗大詳細  ルート（県トップ・区市・エリア・粗大ごみ）");
  for (const [slug, name] of Object.entries(prefs)) {
    const st = stats[slug] ?? { wards: 0, oversized: 0, areas: 0 };
    const routes = WRAPPERS.map((w) => (existsSync(join(APP_ROUTES, slug, w.rel)) ? "○" : "－")).join("");
    console.log(`${slug.padEnd(10)}${name.padEnd(5, "　")}${String(st.wards).padStart(5)}${String(st.areas).padStart(8)}${String(st.oversized).padStart(10)}  ${routes}`);
    for (const w of WRAPPERS) {
      const has = w.need === "wards" ? st.wards > 0 : st.oversized > 0;
      if (existsSync(join(APP_ROUTES, slug, w.rel)) && !has) {
        console.log(`  ⚠ src/app/${slug}/${w.rel.replace(/\\/g, "/")} があるのにデータが無い（ビルドが止まります）`);
        fatal++;
      }
    }
  }
  // PREFS の並び（従来の4県のあと、都道府県コードの順）
  const codes = readPrefCodes();
  for (const s of Object.keys(prefs)) {
    if (codes[s] === undefined) {
      console.log(`  ⚠ prefs.ts の ${s} が PREF_CODES に無い（並びが決まりません）`);
      warn++;
    }
  }
  const order = expectedPrefOrder(Object.keys(prefs), codes);
  if (order.join(",") !== Object.keys(prefs).join(",")) {
    console.log(`  ⚠ prefs.ts の PREFS の並びが決まった順ではない（期待: ${order.join(", ")}）`);
    warn++;
  }
  for (const pref of Object.keys(stats)) {
    if (!prefs[pref]) {
      console.log(`  ⚠ データに県 ${pref} があるのに prefs.ts に無い（ページが作られず、サイトマップのURLが404になります。add-pref で足してください）`);
      warn++;
    }
  }
  // src/app 直下の県らしきディレクトリが prefs.ts に無い
  for (const d of readdirSync(APP_ROUTES)) {
    if (/^[A-Z][a-z]+$/.test(d) && statSync(join(APP_ROUTES, d)).isDirectory() && !prefs[d]) {
      console.log(`  ⚠ src/app/${d}/ があるのに prefs.ts に無い`);
      warn++;
    }
  }
  return { fatal, warn };
}

function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--check") {
    const { fatal, warn } = check();
    process.exit(fatal + warn > 0 ? 1 : 0);
  }
  const [slug, name] = args;
  if (!slug || !name) {
    console.error("使い方: node scripts/add-pref.mjs <Slug> <日本語名>   例: node scripts/add-pref.mjs Hyogo 兵庫県");
    console.error("        node scripts/add-pref.mjs --check");
    process.exit(2);
  }
  if (!/^[A-Z][a-z]+$/.test(slug)) {
    console.error(`県slugは先頭大文字の英字だけにしてください（例: Hyogo）: ${slug}`);
    process.exit(2);
  }
  if (!/^.+(都|道|府|県)$/.test(name)) {
    console.error(`日本語名は「〜都・道・府・県」で終わる形にしてください（例: 兵庫県）: ${name}`);
    process.exit(2);
  }
  console.log(`▶ ${slug}（${name}）`);
  addToPrefs(slug, name);
  addRedirect(slug);
  const stat = dataStats()[slug] ?? { wards: 0, oversized: 0, areas: 0 };
  console.log(`  データ: 区市 ${stat.wards}・エリア ${stat.areas}・粗大ごみ詳細 ${stat.oversized}`);
  writeWrappers(slug, stat);
  console.log("");
  const { fatal } = check();
  process.exit(fatal > 0 ? 1 : 0);
}

main();
