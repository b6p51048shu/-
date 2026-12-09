// 年末年始の休止期間の判定のテスト（2026-12-09）。フレームワークは使わない。
//   node scripts/test-yearend.mjs
// src/lib の TypeScript を esbuild（devDependencies にある）でまとめてから読み込み、
// 任意の日付を「今日」として渡して確かめる。失敗があれば終了コード 1。
// あわせて、年末年始データ（public/data/nenmatsu/*.json）の pause のある区市について、
// 休止期間の中の日に「収集する」と読める記載が無いか（機械の確かめ）の結果を一覧で出す。

import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// ── TypeScript をまとめて読み込む ──
const entry = `
export * from "./src/lib/garbageSchedule";
export * from "./src/lib/ics";
export * from "./src/lib/yearEnd";
export { findPauseConflicts, isPauseUsable, PAUSE_EXCLUDED, REVIEWED_SEASON } from "./src/lib/yearEndPauseReview";
`;
const result = await build({
  stdin: { contents: entry, resolveDir: ROOT, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const dir = mkdtempSync(join(tmpdir(), "yearend-test-"));
const bundlePath = join(dir, "bundle.mjs");
writeFileSync(bundlePath, result.outputFiles[0].text);
const lib = await import(pathToFileURL(bundlePath).href);
rmSync(dir, { recursive: true, force: true });

const {
  isCollectionDay,
  getGarbageLabelsOnDate,
  nextCollectionOnOrAfter,
  parseISODate,
  addDaysYMD,
  formatISODate,
  buildIcs,
  bannerKindOn,
  bannerCautionText,
  cautionPeriodFor,
  defaultCautionPeriod,
  isCautionDay,
  pauseRangeText,
  effectivePause,
  hiddenItemsPeriod,
  isExplicitCautionAdjacent,
  isExplicitCautionHiddenDay,
  findPauseConflicts,
  isPauseUsable,
  PAUSE_EXCLUDED,
  REVIEWED_SEASON,
} = lib;

let failed = 0;
let passed = 0;
function check(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    passed++;
  } else {
    failed++;
    console.error(`NG ${name}\n   実際: ${a}\n   期待: ${e}`);
  }
}
const D = (s) => parseISODate(s);

const PAUSE = { from: "2026-12-31", to: "2027-01-03" };

// ── 1. 決まりから出る品目は休止期間に出ない ──
const thu = { type: "weekly", days: [4] }; // 毎週木曜
check("毎週木: 12/24(木) は出る", isCollectionDay(thu, D("2026-12-24"), PAUSE), true);
check("毎週木: 12/31(木) は休止期間なので出ない", isCollectionDay(thu, D("2026-12-31"), PAUSE), false);
check("毎週木: 1/7(木) は出る", isCollectionDay(thu, D("2027-01-07"), PAUSE), true);
check("毎週木: 休止期間を渡さなければ 12/31 も出る（従来どおり）", isCollectionDay(thu, D("2026-12-31")), true);
check("毎週木: pause=null は従来どおり", isCollectionDay(thu, D("2026-12-31"), null), true);

const sat = { type: "weekly", days: [6] };
check("毎週土: 1/2(土) は出ない", isCollectionDay(sat, D("2027-01-02"), PAUSE), false);
check("毎週土: 1/9(土) は出る", isCollectionDay(sat, D("2027-01-09"), PAUSE), true);

const nthFri1 = { type: "nth", days: [5], weeks: [1] }; // 第1金
check("第1金: 1/1(金) は出ない", isCollectionDay(nthFri1, D("2027-01-01"), PAUSE), false);
check("第1金: 12/4(金) は出る", isCollectionDay(nthFri1, D("2026-12-04"), PAUSE), true);
check("第1金: 2/5(金) は出る", isCollectionDay(nthFri1, D("2027-02-05"), PAUSE), true);

// ── 2. dates は日付で明示されているのでそのまま出る ──
const dates = { type: "dates", dates: ["2026-12-26", "2027-01-02", "2027-01-09"] };
check("dates: 12/26 は期間外なので出る", isCollectionDay(dates, D("2026-12-26"), PAUSE), true);
check("dates: 1/2 は期間内でも明示されているので出る", isCollectionDay(dates, D("2027-01-02"), PAUSE), true);
check("dates: 1/1 は一覧に無いので出ない", isCollectionDay(dates, D("2027-01-01"), PAUSE), false);

// ── 3. 隔週（anchor つき）は休止期間を飛ばしても周期がずれない ──
const bi = { type: "biweekly", days: [4], anchor: "2026-12-17" }; // 12/17 から2週ごとの木曜
check("隔週木: 12/17 は出る", isCollectionDay(bi, D("2026-12-17"), PAUSE), true);
check("隔週木: 12/24 は出ない（休みの週）", isCollectionDay(bi, D("2026-12-24"), PAUSE), false);
check("隔週木: 12/31 は休止期間なので出ない", isCollectionDay(bi, D("2026-12-31"), PAUSE), false);
check("隔週木: 1/7 は出ない（休んだ回を後ろへ送らない）", isCollectionDay(bi, D("2027-01-07"), PAUSE), false);
check("隔週木: 1/14 は出る（周期どおり）", isCollectionDay(bi, D("2027-01-14"), PAUSE), true);
check(
  "隔週木: 12/18 以降の次の収集日は 1/14",
  formatISODate(nextCollectionOnOrAfter(bi, D("2026-12-18"), PAUSE)),
  "2027-01-14",
);
check(
  "隔週木: 休止期間なしなら 12/18 以降の次の収集日は 12/31",
  formatISODate(nextCollectionOnOrAfter(bi, D("2026-12-18"))),
  "2026-12-31",
);

// ── 4. n日ごと ──
const cyc = { type: "cycle", interval: 28, anchor: "2026-12-05" }; // 12/5, 1/2, 1/30
check("28日ごと: 1/2 は休止期間なので出ない", isCollectionDay(cyc, D("2027-01-02"), PAUSE), false);
check("28日ごと: 1/30 は出る（ずれない）", isCollectionDay(cyc, D("2027-01-30"), PAUSE), true);
check("28日ごと: 1/3 は出ない（後ろへ送らない）", isCollectionDay(cyc, D("2027-01-03"), PAUSE), false);

// ── 5. 休止期間の外の日付は、渡しても渡さなくても同じ（1年ぶん・全種類） ──
const samples = [thu, sat, nthFri1, dates, bi, cyc, { type: "nth", days: [1, 3], weeks: [2, 4] }, { type: "weekly", days: [1, 4], from: "2026-12-15" }];
let diffOutside = 0;
let start = D("2026-10-01");
for (let i = 0; i < 365; i++) {
  const day = addDaysYMD(start, i);
  const iso = formatISODate(day);
  if (iso >= PAUSE.from && iso <= PAUSE.to) continue;
  for (const p of samples) {
    if (isCollectionDay(p, day, PAUSE) !== isCollectionDay(p, day)) diffOutside++;
  }
}
check("休止期間の外の日は判定が変わらない（365日×8種類）", diffOutside, 0);

// ── 6. 今日/明日の品目（ラベル） ──
const schedule = {
  area: "テスト",
  slug: "test",
  burnable: "月・木",
  burnable_parsed: { type: "weekly", days: [1, 4] },
  recyclable: "土",
  recyclable_parsed: { type: "weekly", days: [6] },
  extras: [
    { label: "臨時収集", value: "1/2", parsed: { type: "dates", dates: ["2027-01-02"] } },
  ],
};
check("12/31 の品目は無い", getGarbageLabelsOnDate(schedule, D("2026-12-31"), PAUSE), []);
check("1/2 は日付で明示された品目だけ出る", getGarbageLabelsOnDate(schedule, D("2027-01-02"), PAUSE), ["臨時収集"]);
check("1/4 は通常に戻る", getGarbageLabelsOnDate(schedule, D("2027-01-04"), PAUSE), ["燃やすごみ"]);
check("休止期間なしなら 12/31 は燃やすごみ", getGarbageLabelsOnDate(schedule, D("2026-12-31")), ["燃やすごみ"]);

// ── 7. .ics: 繰り返しの予定から休止期間の回を除く ──
const now = (iso) => Date.UTC(...iso.split("-").map((v, i) => (i === 1 ? Number(v) - 1 : Number(v)))) - 9 * 3600 * 1000 + 12 * 3600 * 1000; // その日の日本時間 12:00
const icsSchedule = { area: "テスト", slug: "t", burnable: "木", burnable_parsed: thu, unburnable: "隔週木", unburnable_parsed: bi };
const ics1 = buildIcs("テスト区", "テスト", icsSchedule, now("2026-12-20"), PAUSE);
check("ics(12/20): 燃やすごみの1回目は 12/24", ics1.includes("DTSTART;TZID=Asia/Tokyo:20261224T080000"), true);
check("ics(12/20): 12/31 を EXDATE で除く", ics1.includes("EXDATE;TZID=Asia/Tokyo:20261231T080000"), true);
check("ics(12/20): 隔週は 1回目 12/31 が休止期間なので 1/14", ics1.includes("DTSTART;TZID=Asia/Tokyo:20270114T080000"), true);
check("ics(12/20): RRULE は変えない", ics1.includes("RRULE:FREQ=WEEKLY;BYDAY=TH\r\n"), true);
const ics2 = buildIcs("テスト区", "テスト", icsSchedule, now("2026-12-30"), PAUSE);
check("ics(12/30): 1回目は 1/7、EXDATE なし", [ics2.includes("DTSTART;TZID=Asia/Tokyo:20270107T080000"), ics2.includes("EXDATE")], [true, false]);
const ics3 = buildIcs("テスト区", "テスト", icsSchedule, now("2026-12-20"));
check("ics: 休止期間なしなら従来どおり（EXDATE なし）", ics3.includes("EXDATE"), false);
const icsDates = buildIcs("テスト区", "テスト", { area: "t", slug: "t", burnable: "臨時", burnable_parsed: dates }, now("2026-12-20"), PAUSE);
check("ics: dates は期間内の 1/2 も書き出す", icsDates.includes("DTSTART;TZID=Asia/Tokyo:20270102T080000"), true);

// ── 8. 帯を出す期間 ──
const info = {
  wardName: "テスト区",
  pause: PAUSE,
  hideInPause: true,
  sourceUrl: "https://example.invalid/",
  sourceTitle: null,
  checked: "2026-12-08",
  seasonStartYear: 2026,
  seasonEndYear: 2027,
  wardFaqHref: null,
  guideHref: null,
};
check("帯(休止期間あり): 12/10 は出さない", bannerKindOn(info, D("2026-12-10")), null);
check("帯(休止期間あり): 12/16 は出さない", bannerKindOn(info, D("2026-12-16")), null);
check("帯(休止期間あり): 12/17（14日前）から出す", bannerKindOn(info, D("2026-12-17")), "pause");
check("帯(休止期間あり): 12/20", bannerKindOn(info, D("2026-12-20")), "pause");
check("帯(休止期間あり): 1/3 まで", bannerKindOn(info, D("2027-01-03")), "pause");
check("帯(休止期間あり): 1/4 は出さない", bannerKindOn(info, D("2027-01-04")), null);
const noPause = { ...info, pause: null, hideInPause: false };
check("帯(データなし): 12/19 は出さない", bannerKindOn(noPause, D("2026-12-19")), null);
check("帯(データなし): 12/20 から", bannerKindOn(noPause, D("2026-12-20")), "general");
check("帯(データなし): 1/5 まで", bannerKindOn(noPause, D("2027-01-05")), "general");
check("帯(データなし): 1/6 は出さない", bannerKindOn(noPause, D("2027-01-06")), null);
const excluded = { ...info, hideInPause: false };
check("帯(外した区市): 日付を書かない文", bannerKindOn(excluded, D("2026-12-31")), "general");
check("effectivePause: 外した区市は null", effectivePause(excluded), null);
check("effectivePause: 使う区市は期間", effectivePause(info), PAUSE);

// ── 9. 機械の確かめ（作った例で） ──
const base = { status: "published", pause: PAUSE, last_day: null, restart: null, area_dependent: false, lines: [], oversized: null, note: null, quote: null, source: "", source_title: null, checked: "2026-12-08" };
const season = "2026-2027";
check("確かめ: 休みだけの文は食い違いなし", findPauseConflicts({ ...base, quote: "12月31日（木曜日）から1月3日（日曜日）まで、収集をお休みします。" }, season).length, 0);
check("確かめ: 12/31 は燃やすごみのみ収集 → 食い違い", findPauseConflicts({ ...base, note: "12/31(木)は燃やすごみのみ収集します。" }, season).length > 0, true);
check("確かめ: 1/3 から収集 → 食い違い", findPauseConflicts({ ...base, lines: ["燃やすごみ: 12/30(水)まで、1/3(日)から"] }, season).length > 0, true);
check("確かめ: 年内は 1/1 まで → 食い違い", findPauseConflicts({ ...base, lines: ["資源: １月１日（金）まで"] }, season).length > 0, true);
check("確かめ: last_day が期間内 → 食い違い", findPauseConflicts({ ...base, last_day: "2026-12-31" }, season).length > 0, true);
check("確かめ: restart が期間内 → 食い違い", findPauseConflicts({ ...base, restart: "2027-01-02" }, season).length > 0, true);
check("確かめ: 期間外の 12/31 の臨時収集は食い違いではない（休止期間が 1/1〜）", findPauseConflicts({ ...base, pause: { from: "2027-01-01", to: "2027-01-03" }, note: "12/31(木)は一部の地域で可燃ごみだけ収集します。" }, season).length, 0);
check("確かめ: 目で確かめていない季節は使わない", isPauseUsable("X", base, "2027-2028"), false);
check(
  "確かめ: 期間の外へ移した収集（1/1(金)分の振替）は食い違いではない",
  findPauseConflicts({ ...base, lines: ["12/29(火): 大船は容器包装プラスチックだけ収集（1/1(金)分の振替）", "資源: 第1金曜日の地区（1/1(金)分）は12/29(火)に収集"] }, season).length,
  0,
);
check("確かめ: 振替と並んでいても、期間内に収集する文は食い違い", findPauseConflicts({ ...base, lines: ["1/2(土)は燃やすごみだけ収集（1/1(金)分の振替）"] }, season).length > 0, true);
// PAUSE_EXCLUDED には年末年始データにまだ無い slug を載せてよい（載っていても落ちない・使われない）
for (const slug of Object.keys(PAUSE_EXCLUDED)) {
  check(`確かめ: PAUSE_EXCLUDED の ${slug} は使わない（データの有無によらない）`, isPauseUsable(slug, base, season), false);
}

// ── 10. 実データ: pause のある区市の一覧 ──
const nenmatsu = JSON.parse(readFileSync(join(ROOT, "public", "data", "nenmatsu", "2026.json"), "utf-8"));
console.log(`\n年末年始データ: season=${nenmatsu.season}（目で確かめた季節: ${REVIEWED_SEASON}）`);
const withPause = Object.entries(nenmatsu.wards).filter(([, w]) => w.pause);
let usable = 0;
const notUsable = [];
for (const [slug, w] of withPause) {
  const conflicts = findPauseConflicts(w, nenmatsu.season);
  const ok = isPauseUsable(slug, w, nenmatsu.season);
  if (ok) usable++;
  else notUsable.push(`${slug}: ${PAUSE_EXCLUDED[slug] ?? conflicts.map((c) => c.reason).join(" / ") ?? "?"}`);
}
console.log(`pause のある区市 ${withPause.length} のうち、休止期間による非表示の対象 ${usable}、外した区市 ${notUsable.length}`);
for (const line of notUsable) console.log(`  外した: ${line}`);

// ── 11. 公開前の区市（引数で wards_fragment.json を渡したときだけ）──
// 例: node scripts/test-yearend.mjs "../nenmatsu_2026/expansion/wards_fragment.json"
const fragmentPath = process.argv[2];
if (fragmentPath) {
  const fragment = JSON.parse(readFileSync(fragmentPath, "utf-8"));
  const fw = fragment.wards ?? fragment;
  const entries = Object.entries(fw);
  console.log(`
公開前の区市（${fragmentPath}）: ${entries.length} 区市、pause あり ${entries.filter(([, w]) => w.pause).length}`);
  let fUsable = 0;
  for (const [slug, w] of entries) {
    const conflicts = findPauseConflicts(w, nenmatsu.season);
    const ok = isPauseUsable(slug, w, nenmatsu.season);
    if (ok) fUsable++;
    if (!w.pause) continue;
    const why = PAUSE_EXCLUDED[slug] ? `外した（PAUSE_EXCLUDED）: ${PAUSE_EXCLUDED[slug]}` : conflicts.length ? `外した（機械の確かめ）: ${conflicts.map((c) => c.reason).join(" / ")}` : "使う";
    console.log(`  ${slug} ${w.pause.from}〜${w.pause.to}: ${why}`);
  }
  console.log(`  → 休止期間による非表示の対象 ${fUsable}`);
}

// 実データの例: 港区の最初のエリアで 12/31 と 1/4
const minato = JSON.parse(readFileSync(join(ROOT, "public", "data", "wards", "Minato.json"), "utf-8"));
const mArea = minato.areas[0];
const mPause = nenmatsu.wards.Minato.pause;
console.log(`\n港区 ${mArea.area}: 12/31=${JSON.stringify(getGarbageLabelsOnDate(mArea, D("2026-12-31"), mPause))} 1/4=${JSON.stringify(getGarbageLabelsOnDate(mArea, D("2027-01-04"), mPause))}`);
check("実データ 港区: 12/31 は品目なし", getGarbageLabelsOnDate(mArea, D("2026-12-31"), mPause), []);

// ── 12. 実データ: 公式の文から導いた休止期間の5区市（2026-12-09。gomicale/nenmatsu_2026/build_2026.py の DERIVED_PAUSE）──
// エリアページと同じく、見極め（isPauseUsable）に通った区市だけ休止期間を渡す
function realArea(slug, areaSlug) {
  const ward = JSON.parse(readFileSync(join(ROOT, "public", "data", "wards", `${slug}.json`), "utf-8"));
  const area = ward.areas.find((a) => a.slug === areaSlug);
  if (!area) throw new Error(`${slug} に ${areaSlug} がありません`);
  const w = nenmatsu.wards[slug];
  return { area, pause: isPauseUsable(slug, w, nenmatsu.season) ? w.pause : null };
}
const labelsOn = ({ area, pause }, iso) => getGarbageLabelsOnDate(area, D(iso), pause);
const derived = { Koto: ["2026-12-31", "2027-01-03"], Adachi: ["2026-12-31", "2027-01-03"], Kodaira: ["2026-12-30", "2027-01-03"], Setagaya: ["2026-12-31", "2027-01-03"], Mitaka: ["2026-12-30", "2027-01-03"] };
for (const [slug, [from, to]] of Object.entries(derived)) {
  const w = nenmatsu.wards[slug];
  check(`実データ ${slug}: 休止期間は ${from}〜${to}`, w.pause, { from, to });
  check(`実データ ${slug}: 機械の確かめの食い違いなし`, findPauseConflicts(w, nenmatsu.season), []);
  check(`実データ ${slug}: 休止期間による非表示の対象`, isPauseUsable(slug, w, nenmatsu.season), true);
}
// 江東区 有明（燃やすごみ 月・木／容器包装プラ 水）
const kotoAriake = realArea("Koto", "Ariake");
check("実データ 江東区 有明: 12/30(水) は容器包装プラスチックが出る", labelsOn(kotoAriake, "2026-12-30").length > 0, true);
check("実データ 江東区 有明: 12/31(木) は品目なし（毎週木の燃やすごみを出さない）", labelsOn(kotoAriake, "2026-12-31"), []);
check("実データ 江東区 有明: 1/4(月) は燃やすごみが出る", labelsOn(kotoAriake, "2027-01-04"), ["燃やすごみ"]);
check("実データ 江東区 有明: 休止期間なしなら 12/31(木) は燃やすごみ（従来の表示）", getGarbageLabelsOnDate(kotoAriake.area, D("2026-12-31")), ["燃やすごみ"]);
// 足立区 足立1〜4丁目（燃やすごみ 月・木）
const adachi1 = realArea("Adachi", "Adachi1~-4");
check("実データ 足立区: 12/31(木) は品目なし", labelsOn(adachi1, "2026-12-31"), []);
check("実データ 足立区: 1/4(月) は燃やすごみが出る", labelsOn(adachi1, "2027-01-04").length > 0, true);
// 小平市 学園東町（燃やすごみ 火・金／容器包装プラ 水）
const kodairaG = realArea("Kodaira", "Gakuenhigashichou");
check("実データ 小平市 学園東町: 12/29(火) は出る", labelsOn(kodairaG, "2026-12-29").length > 0, true);
check("実データ 小平市 学園東町: 12/30(水) は品目なし（毎週水の品目を出さない）", labelsOn(kodairaG, "2026-12-30"), []);
check("実データ 小平市 学園東町: 1/1(金) は品目なし", labelsOn(kodairaG, "2027-01-01"), []);
// 世田谷区 赤堤（可燃 水・土／資源 木）
const setagayaA = realArea("Setagaya", "Akatsutsumi-1-3~5");
check("実データ 世田谷区 赤堤: 12/30(水) は可燃ごみが出る", labelsOn(setagayaA, "2026-12-30").length > 0, true);
check("実データ 世田谷区 赤堤: 12/31(木) は品目なし", labelsOn(setagayaA, "2026-12-31"), []);
check("実データ 世田谷区 赤堤: 1/2(土) は品目なし", labelsOn(setagayaA, "2027-01-02"), []);
// 三鷹市 井の頭全域（燃やせるごみ 火・金／容器包装プラ 水）
const mitakaI = realArea("Mitaka", "Inogashirazen'iki");
check("実データ 三鷹市 井の頭: 12/29(火) は出る", labelsOn(mitakaI, "2026-12-29").length > 0, true);
check("実データ 三鷹市 井の頭: 12/30(水) は品目なし", labelsOn(mitakaI, "2026-12-30"), []);
// 台東区は導いていない（開始日しか書かれていない）
check("実データ 台東区: 休止期間なし", nenmatsu.wards.Taito.pause, null);

// ── 13. 実データ: 地区別カレンダーで確かめた休止期間（府中・稲城）と、第1波の区市（2026-12-09）──
const more = {
  Fuchu: ["2026-12-31", "2027-01-03"],
  Inagi: ["2026-12-31", "2027-01-03"],
  "Kobe-Chuo": ["2027-01-01", "2027-01-03"],
  "Kobe-Hyogo": ["2027-01-01", "2027-01-03"],
  "Sapporo-Higashi": ["2026-12-30", "2027-01-03"],
  Narashino: ["2026-12-31", "2027-01-03"],
};
for (const [slug, [from, to]] of Object.entries(more)) {
  const w = nenmatsu.wards[slug];
  check(`実データ ${slug}: 休止期間は ${from}〜${to}`, w.pause, { from, to });
  check(`実データ ${slug}: 機械の確かめの食い違いなし`, findPauseConflicts(w, nenmatsu.season), []);
  check(`実データ ${slug}: 休止期間による非表示の対象`, isPauseUsable(slug, w, nenmatsu.season), true);
}
check("実データ 府中市: published", nenmatsu.wards.Fuchu.status, "published");
check("実データ 蕨市: PAUSE_EXCLUDED なので帯だけ", isPauseUsable("Warabi", nenmatsu.wards.Warabi, nenmatsu.season), false);
// 府中市 分梅町、四谷（A3。燃やすごみ 火・金。12/27(日) に臨時の収集）
const fuchuA3 = realArea("Fuchu", "Funumemachi-Yotsuya");
check("実データ 府中市 分梅町: 12/27(日) は臨時の収集が出る（dates）", labelsOn(fuchuA3, "2026-12-27").length > 0, true);
check("実データ 府中市 分梅町: 12/29(火) は燃やすごみが出る", labelsOn(fuchuA3, "2026-12-29").includes("燃やすごみ"), true);
check("実データ 府中市 分梅町: 1/1(金) は品目なし", labelsOn(fuchuA3, "2027-01-01"), []);
check("実データ 府中市 分梅町: 休止期間なしなら 1/1(金) は燃やすごみ（従来の表示）", getGarbageLabelsOnDate(fuchuA3.area, D("2027-01-01")).includes("燃やすごみ"), true);
// 府中市 朝日町ほか（B4。燃やすごみ 月・木）
const fuchuB4 = realArea("Fuchu", "Asahimachi-Sakaemachi1-2-Shinmachi2-3-Tamamachi");
check("実データ 府中市 朝日町: 12/31(木) は品目なし", labelsOn(fuchuB4, "2026-12-31"), []);
check("実データ 府中市 朝日町: 1/4(月) は燃やすごみが出る", labelsOn(fuchuB4, "2027-01-04").includes("燃やすごみ"), true);
// 稲城市 大丸（燃えるごみ 月・木）
const inagiD = realArea("Inagi", "Daimaru");
check("実データ 稲城市 大丸: 12/31(木) は品目なし", labelsOn(inagiD, "2026-12-31"), []);
check("実データ 稲城市 大丸: 1/4(月) は燃えるごみが出る", labelsOn(inagiD, "2027-01-04").includes("燃えるごみ"), true);
// 神戸市中央区 相生町1丁目（燃えるごみ 火・金）
const kobeA = realArea("Kobe-Chuo", "Aioichou-1");
check("実データ 神戸市中央区 相生町1丁目: 休止期間だけなら 12/29(火) は出る（ページでは要確認の期間も渡すので出ない。14-9）", labelsOn(kobeA, "2026-12-29").length > 0, true);
check("実データ 神戸市中央区 相生町1丁目: 1/1(金) は品目なし", labelsOn(kobeA, "2027-01-01"), []);
check("実データ 神戸市中央区 相生町1丁目: 1/5(火) は出る", labelsOn(kobeA, "2027-01-05").length > 0, true);
// 札幌市東区 伏古（燃やせるごみ 月・木）
const sapporoF = realArea("Sapporo-Higashi", "Fukuko1jou10jouno-1to5");
check("実データ 札幌市東区 伏古: 12/28(月) は出る", labelsOn(sapporoF, "2026-12-28").length > 0, true);
check("実データ 札幌市東区 伏古: 12/31(木) は品目なし", labelsOn(sapporoF, "2026-12-31"), []);
check("実データ 札幌市東区 伏古: 1/4(月) は出る", labelsOn(sapporoF, "2027-01-04").length > 0, true);
// 習志野市 花咲（燃えるごみ 火・木・土、資源物 月。市の年末年始カレンダー: 12/29 燃える○・12/31 と 1/2 は×・1/4 資源物○・1/5 燃える○）
const narashinoH = realArea("Narashino", "Hanasaki");
check("実データ 習志野市 花咲: 12/29(火) は出る", labelsOn(narashinoH, "2026-12-29").length > 0, true);
check("実データ 習志野市 花咲: 12/31(木) は品目なし", labelsOn(narashinoH, "2026-12-31"), []);
check("実データ 習志野市 花咲: 1/2(土) は品目なし", labelsOn(narashinoH, "2027-01-02"), []);
check("実データ 習志野市 花咲: 1/4(月) は出る", labelsOn(narashinoH, "2027-01-04").length > 0, true);
check("実データ 習志野市 花咲: 1/5(火) は出る", labelsOn(narashinoH, "2027-01-05").length > 0, true);

// ── 14. 要確認の期間（2026-12-09。年末年始に通常と違うかもしれない日）──
const seasonArgs = { seasonStartYear: 2026, seasonEndYear: 2027 };
// 14-1. 既定の期間（irregular も使える休止期間も無い区市）
const defCaution = cautionPeriodFor({ irregular: null, hideInPause: false, ...seasonArgs });
check("要確認: 既定の期間は 12/29〜1/3", defCaution, { caution: { from: "2026-12-29", to: "2027-01-03" }, explicit: false });
check("要確認: defaultCautionPeriod は季節の年から作る", defaultCautionPeriod(2027, 2028), { from: "2027-12-29", to: "2028-01-03" });
check("要確認: 外した区市（休止期間はあるが使わない）も既定の期間", cautionPeriodFor({ irregular: null, hideInPause: false, ...seasonArgs }).caution, { from: "2026-12-29", to: "2027-01-03" });
// 14-2. 使える休止期間があり irregular の無い区市は無し（港区など。いまの表示のまま）
check("要確認: 使える休止期間があり irregular なしなら無し", cautionPeriodFor({ irregular: null, hideInPause: true, ...seasonArgs }), { caution: null, explicit: false });
// 14-3. irregular を明示した区市
const IRR = { from: "2026-12-29", to: "2026-12-31" };
check("要確認: irregular があればその期間（明示）", cautionPeriodFor({ irregular: IRR, hideInPause: true, ...seasonArgs }), { caution: IRR, explicit: true });
check("要確認: irregular は使える休止期間が無くても優先", cautionPeriodFor({ irregular: IRR, hideInPause: false, ...seasonArgs }), { caution: IRR, explicit: true });
check("要確認: 読めない irregular は無視（既定に倒す）", cautionPeriodFor({ irregular: { from: "x", to: "y" }, hideInPause: false, ...seasonArgs }).explicit, false);

const noInfo = { ...info, pause: null, hideInPause: false, ...(() => { const r = cautionPeriodFor({ irregular: null, hideInPause: false, ...seasonArgs }); return { caution: r.caution, cautionExplicit: r.explicit, cautionNote: null }; })() };
check("要確認(既定): 12/28 は対象外", isCautionDay(noInfo, D("2026-12-28")), false);
check("要確認(既定): 12/29 から", isCautionDay(noInfo, D("2026-12-29")), true);
check("要確認(既定): 12/31", isCautionDay(noInfo, D("2026-12-31")), true);
check("要確認(既定): 1/1", isCautionDay(noInfo, D("2027-01-01")), true);
check("要確認(既定): 1/3 まで", isCautionDay(noInfo, D("2027-01-03")), true);
check("要確認(既定): 1/4 は対象外", isCautionDay(noInfo, D("2027-01-04")), false);
// 14-4. 季節の外では出ない（翌年の 12/30・前年の 12/30・夏）
check("要確認(既定): 翌季の 2027-12-30 は対象外（データの季節だけ）", isCautionDay(noInfo, D("2027-12-30")), false);
check("要確認(既定): 前季の 2025-12-30 は対象外", isCautionDay(noInfo, D("2025-12-30")), false);
check("要確認(既定): 8/1 は対象外", isCautionDay(noInfo, D("2027-08-01")), false);
check("要確認: info が無ければ対象外", isCautionDay(null, D("2026-12-31")), false);
// 14-5. 休みとの重なり（休止期間の日は休みが優先）
const kobeLike = { ...info, pause: { from: "2027-01-01", to: "2027-01-03" }, hideInPause: true, caution: { from: "2026-12-29", to: "2027-01-03" }, cautionExplicit: true, cautionNote: "通常のごみ収集は12/28(月)までです。" };
check("要確認と休みの重なり: 12/31 は要確認", isCautionDay(kobeLike, D("2026-12-31")), true);
check("要確認と休みの重なり: 1/1 は休み（要確認にしない）", isCautionDay(kobeLike, D("2027-01-01")), false);
check("要確認と休みの重なり: 1/1 は休みの日", lib.isHiddenPauseDay(kobeLike, D("2027-01-01")), true);
const excludedPause = { ...kobeLike, hideInPause: false }; // 休止期間を使わない区市なら、期間内でも要確認
check("要確認: 休止期間を使わない区市は、休止期間の日も要確認", isCautionDay(excludedPause, D("2027-01-01")), true);
// 14-6. dates 型は要確認の日でもふつうに出る（品目の出し方は変えない）
const cautionSchedule = {
  area: "テスト", slug: "t",
  burnable: "火・金", burnable_parsed: { type: "weekly", days: [2, 5] },
  extras: [{ label: "年末の特別収集", value: "12/31", parsed: { type: "dates", dates: ["2026-12-31"] } }],
};
check("要確認の日でも dates の品目は出る（12/31）", getGarbageLabelsOnDate(cautionSchedule, D("2026-12-31"), effectivePause(noInfo)), ["年末の特別収集"]);
check("要確認の日でも決まりの品目は消さない（12/29(火)）", getGarbageLabelsOnDate(cautionSchedule, D("2026-12-29"), effectivePause(noInfo)), ["燃やすごみ"]);
// 14-7. 帯
check("帯の文: irregular を明示した区市", bannerCautionText(kobeLike), "12/29(火)〜1/3(日) の収集は公式のお知らせで確認してください。");
check("帯の文: 1日だけの irregular", bannerCautionText({ ...kobeLike, caution: { from: "2026-12-31", to: "2026-12-31" } }), "12/31(木) の収集は公式のお知らせで確認してください。");
check("帯の文: 既定の期間の区市は足さない", bannerCautionText(noInfo), null);
check("帯の文: 港区のような区市（要確認なし）は足さない", bannerCautionText(info), null);
check("pauseRangeText: 1日だけ", pauseRangeText({ from: "2026-12-31", to: "2026-12-31" }), "12/31(木)");
check("pauseRangeText: 期間（従来どおり）", pauseRangeText(PAUSE), "12/31(木)〜1/3(日)");
const earlyIrr = { ...info, pause: { from: "2027-01-01", to: "2027-01-03" }, caution: { from: "2026-12-10", to: "2026-12-12" }, cautionExplicit: true };
check("帯(休止期間あり): 要確認の期間の14日前からも出す", bannerKindOn(earlyIrr, D("2026-11-26")), "pause");
check("帯(休止期間あり): 要確認の期間の15日前は出さない", bannerKindOn(earlyIrr, D("2026-11-25")), null);
check("帯(データなし): 既定の要確認の期間があっても 12/20〜1/5 のまま", [bannerKindOn(noInfo, D("2026-12-19")), bannerKindOn(noInfo, D("2026-12-20")), bannerKindOn(noInfo, D("2027-01-06"))], [null, "general", null]);

// 14-8. 実データ: irregular のある区市
const irrExpected = {
  "Kobe-Chuo": ["2026-12-29", "2026-12-31"],
  "Kobe-Hyogo": ["2026-12-29", "2026-12-31"],
  Kunitachi: ["2026-12-31", "2026-12-31"],
  Itabashi: ["2026-12-31", "2026-12-31"],
  Ikaruga: ["2026-12-29", "2026-12-30"],
  Kamakura: ["2026-12-29", "2026-12-30"],
};
const withIrr = Object.entries(nenmatsu.wards).filter(([, w]) => w.irregular).map(([s]) => s).sort();
check("実データ: irregular のある区市", withIrr, Object.keys(irrExpected).sort());
for (const [slug, [from, to]] of Object.entries(irrExpected)) {
  const w = nenmatsu.wards[slug];
  check(`実データ ${slug}: irregular は ${from}〜${to}`, w.irregular, { from, to });
  check(`実データ ${slug}: irregular は休止期間と重ならない`, !w.pause || to < w.pause.from || from > w.pause.to, true);
}
// 守り: irregular のある区市は、(a) 使える休止期間がある (b) irregular.to の翌日 = pause.from（隣り合う）。
// 外れたら NG（gomicale/nenmatsu_2026/build_2026.py の apply_irregular でも止める）
for (const [slug, w] of Object.entries(nenmatsu.wards).filter(([, w]) => w.irregular)) {
  check(`守り ${slug}: irregular があるなら使える休止期間がある`, Boolean(w.pause) && isPauseUsable(slug, w, nenmatsu.season), true);
  const next = parseISODate(w.irregular.to) ? formatISODate(addDaysYMD(D(w.irregular.to), 1)) : null;
  check(`守り ${slug}: irregular の終わり ${w.irregular.to} の翌日が休止期間の始まり`, next, w.pause?.from ?? "(休止期間なし)");
}
// 実データの区市の数（既定・明示・無し）
const startYear = Number(nenmatsu.season.split("-")[0]);
const endYear = Number(nenmatsu.season.split("-")[1]);
let nDefault = 0, nExplicit = 0, nNone = 0;
for (const [slug, w] of Object.entries(nenmatsu.wards)) {
  const r = cautionPeriodFor({ irregular: w.irregular ?? null, hideInPause: isPauseUsable(slug, w, nenmatsu.season), seasonStartYear: startYear, seasonEndYear: endYear });
  if (!r.caution) nNone++;
  else if (r.explicit) nExplicit++;
  else nDefault++;
}
console.log(`要確認の期間: 既定 ${nDefault}、明示 ${nExplicit}、無し ${nNone}（区市 ${Object.keys(nenmatsu.wards).length}）`);
// 神戸市中央区 相生町1丁目（燃えるごみ 火・金）: 12/31(木) は品目なしだが要確認、1/1 は休み
function realInfo(slug) {
  const w = nenmatsu.wards[slug];
  const hideInPause = isPauseUsable(slug, w, nenmatsu.season);
  const r = cautionPeriodFor({ irregular: w.irregular ?? null, hideInPause, seasonStartYear: startYear, seasonEndYear: endYear });
  return { ...info, wardName: slug, pause: w.pause, hideInPause, caution: r.caution, cautionExplicit: r.explicit, cautionNote: r.explicit ? w.note : null };
}
const kobeInfo = realInfo("Kobe-Chuo");
check("実データ 神戸市中央区: 12/28 は要確認ではない", isCautionDay(kobeInfo, D("2026-12-28")), false);
check("実データ 神戸市中央区: 12/29・12/31 は要確認", [isCautionDay(kobeInfo, D("2026-12-29")), isCautionDay(kobeInfo, D("2026-12-31"))], [true, true]);
check("実データ 神戸市中央区: 1/1 は休み", [isCautionDay(kobeInfo, D("2027-01-01")), lib.isHiddenPauseDay(kobeInfo, D("2027-01-01"))], [false, true]);
check("実データ 神戸市中央区 相生町1丁目: 12/31(木) は決まりの品目なし（要確認の案内だけ）", labelsOn(kobeA, "2026-12-31"), []);
check("実データ 神戸市中央区: 帯の文", bannerCautionText(kobeInfo), "12/29(火)〜12/31(木) の収集は公式のお知らせで確認してください。");
check("実データ 神戸市中央区: 12/20 は帯を出す", bannerKindOn(kobeInfo, D("2026-12-20")), "pause");
// 港区: 使える休止期間があり irregular なし → 要確認なし（いまの表示のまま）
const minatoInfo = realInfo("Minato");
check("実データ 港区: 要確認なし", [minatoInfo.caution, isCautionDay(minatoInfo, D("2026-12-30"))], [null, false]);
// 千代田区: 未確認 → 既定の 12/29〜1/3
const chiyodaInfo = realInfo("Chiyoda");
check("実データ 千代田区: 既定の要確認の期間", [chiyodaInfo.caution, chiyodaInfo.cautionExplicit], [{ from: "2026-12-29", to: "2027-01-03" }, false]);
// 国立市: 12/31 は要確認、1/1 は休み
const kunitachiInfo = realInfo("Kunitachi");
check("実データ 国立市: 12/31 は要確認・1/1 は休み", [isCautionDay(kunitachiInfo, D("2026-12-31")), isCautionDay(kunitachiInfo, D("2027-01-01")), lib.isHiddenPauseDay(kunitachiInfo, D("2027-01-01"))], [true, false, true]);
// 蕨市: 休止期間はあるが外した区市 → 既定の期間
check("実データ 蕨市: 既定の要確認の期間", realInfo("Warabi").caution, { from: "2026-12-29", to: "2027-01-03" });

// ── 15. 明示の要確認の日（irregular）は、決まりから出る品目を出さない（2026-12-09 の直し）──
// 15-1. 期間の決め方
const adjInfo = { ...info, pause: { from: "2027-01-01", to: "2027-01-03" }, hideInPause: true, caution: { from: "2026-12-29", to: "2026-12-31" }, cautionExplicit: true, cautionNote: null };
check("品目を出さない期間: 隣り合う irregular は irregular.from〜pause.to", hiddenItemsPeriod(adjInfo), { from: "2026-12-29", to: "2027-01-03" });
check("品目を出さない期間: 隣り合っていない irregular は休止期間のまま", hiddenItemsPeriod({ ...adjInfo, caution: { from: "2026-12-29", to: "2026-12-30" } }), { from: "2027-01-01", to: "2027-01-03" });
check("品目を出さない期間: 休止期間を使わない区市は null（irregular だけでは消さない）", hiddenItemsPeriod({ ...adjInfo, hideInPause: false }), null);
check("品目を出さない期間: 既定の要確認の区市は null", hiddenItemsPeriod(noInfo), null);
check("品目を出さない期間: 港区のような区市は休止期間のまま", hiddenItemsPeriod(info), PAUSE);
check("品目を出さない期間: info が無ければ null", hiddenItemsPeriod(null), null);
check("隣り合い: adjInfo", isExplicitCautionAdjacent(adjInfo), true);
check("隣り合い: 既定の区市は対象外", isExplicitCautionAdjacent(noInfo), false);
// 15-2. 今日/明日・カレンダーと同じ判定（getGarbageLabelsOnDate に hiddenItemsPeriod を渡す）
const explicitSchedule = {
  area: "テスト", slug: "t",
  burnable: "火・金", burnable_parsed: { type: "weekly", days: [2, 5] },
  recyclable: "木", recyclable_parsed: { type: "weekly", days: [4] },
  unburnable: "第5火", unburnable_parsed: { type: "nth", days: [2], weeks: [5] },
  extras: [{ label: "年末の特別収集", value: "12/30", parsed: { type: "dates", dates: ["2026-12-30"] } }],
};
const hp = hiddenItemsPeriod(adjInfo);
check("明示の日 12/29(火): 毎週・第n の品目は出さない", getGarbageLabelsOnDate(explicitSchedule, D("2026-12-29"), hp), []);
check("明示の日 12/30(水): dates の品目は出す", getGarbageLabelsOnDate(explicitSchedule, D("2026-12-30"), hp), ["年末の特別収集"]);
check("明示の日 12/31(木): 毎週木の品目は出さない", getGarbageLabelsOnDate(explicitSchedule, D("2026-12-31"), hp), []);
check("明示の日 12/31: 要確認の日（休みではない）", [isCautionDay(adjInfo, D("2026-12-31")), lib.isHiddenPauseDay(adjInfo, D("2026-12-31")), isExplicitCautionHiddenDay(adjInfo, D("2026-12-31"))], [true, false, true]);
check("休止期間 1/1(金): 品目なし・休みの日・要確認ではない", [getGarbageLabelsOnDate(explicitSchedule, D("2027-01-01"), hp), isCautionDay(adjInfo, D("2027-01-01")), lib.isHiddenPauseDay(adjInfo, D("2027-01-01"))], [[], false, true]);
check("前の日 12/25(金): ふつうに出る", getGarbageLabelsOnDate(explicitSchedule, D("2026-12-25"), hp), ["燃やすごみ"]);
check("後の日 1/5(火): ふつうに出る", getGarbageLabelsOnDate(explicitSchedule, D("2027-01-05"), hp), ["燃やすごみ"]);
check("隔週・n日ごとも明示の日は出さない", [
  isCollectionDay({ type: "biweekly", days: [2], anchor: "2026-12-29" }, D("2026-12-29"), hp),
  isCollectionDay({ type: "cycle", interval: 3, anchor: "2026-12-28" }, D("2026-12-31"), hp),
  isCollectionDay({ type: "cycle", interval: 3, anchor: "2026-12-28" }, D("2026-12-28"), hp),
], [false, false, true]);
// 15-3. 既定の要確認の日は品目を出す（いまのまま）
check("既定の日 12/29(火): 品目はそのまま", getGarbageLabelsOnDate(explicitSchedule, D("2026-12-29"), hiddenItemsPeriod(noInfo)), ["燃やすごみ", "燃やさないごみ"]);
check("既定の日 12/29: 明示の文ではない", isExplicitCautionHiddenDay(noInfo, D("2026-12-29")), false);

// 15-4. .ics: 明示の日にも予定を書かない（EXDATE）。dates の品目は書き出す
/** .ics の VEVENT を、[from, to] の日に起きる日付の一覧へ広げる（このサイトが書き出す RRULE の形だけ） */
function icsOccurrences(ics, fromIso, toIso) {
  const out = [];
  const from = D(fromIso), to = D(toIso);
  const ymd = (s) => ({ y: Number(s.slice(0, 4)), m: Number(s.slice(4, 6)), d: Number(s.slice(6, 8)) });
  const BYDAY = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
  for (const ev of ics.split("BEGIN:VEVENT").slice(1)) {
    const summary = /SUMMARY:(.*)\r\n/.exec(ev)[1];
    const start = ymd(/DTSTART;TZID=Asia\/Tokyo:(\d{8})/.exec(ev)[1]);
    const rr = /RRULE:(.*)\r\n/.exec(ev)?.[1] ?? null;
    const ex = new Set(((/EXDATE;TZID=Asia\/Tokyo:(.*)\r\n/.exec(ev) ?? [])[1] ?? "").split(",").filter(Boolean).map((v) => v.slice(0, 8)));
    const p = Object.fromEntries((rr ?? "").split(";").filter(Boolean).map((kv) => kv.split("=")));
    for (let day = from; formatISODate(day) <= formatISODate(to); day = addDaysYMD(day, 1)) {
      if (formatISODate(day) < formatISODate(start)) continue;
      const key = formatISODate(day).replaceAll("-", "");
      if (ex.has(key)) continue;
      const wd = new Date(Date.UTC(day.y, day.m - 1, day.d)).getUTCDay();
      const diff = Math.round((Date.UTC(day.y, day.m - 1, day.d) - Date.UTC(start.y, start.m - 1, start.d)) / 86400000);
      let hit = false;
      if (!rr) hit = diff === 0;
      else if (p.FREQ === "WEEKLY") {
        const days = p.BYDAY.split(",").map((b) => BYDAY.indexOf(b));
        const interval = Number(p.INTERVAL ?? 1);
        const wkst = BYDAY.indexOf(p.WKST ?? "MO");
        const sw = (x) => Math.floor((x - ((new Date(Date.UTC(start.y, start.m - 1, start.d)).getUTCDay() - wkst + 7) % 7)) / 7);
        hit = days.includes(wd) && ((sw(diff) % interval) + interval) % interval === 0;
      } else if (p.FREQ === "MONTHLY") {
        const nth = Math.floor((day.d - 1) / 7) + 1;
        hit = p.BYDAY.split(",").some((b) => Number(b.slice(0, -2)) === nth && BYDAY.indexOf(b.slice(-2)) === wd);
      } else if (p.FREQ === "DAILY") {
        hit = diff % Number(p.INTERVAL ?? 1) === 0;
      }
      if (hit) out.push(`${formatISODate(day)} ${summary}`);
    }
  }
  return out;
}
const icsExplicit = buildIcs("テスト区", "テスト", explicitSchedule, now("2026-12-20"), hp);
check("ics(明示): 12/29〜1/3 に決まりの予定なし（dates の 12/30 だけ）", icsOccurrences(icsExplicit, "2026-12-29", "2027-01-03"), ["2026-12-30 年末の特別収集収集（テスト）"]);
check("ics(明示): 12/29・12/31・1/1 を EXDATE で除く", ["20261229T080000", "20261231T080000", "20270101T080000"].every((d) => icsExplicit.includes(d)), true);
check("ics(明示): 1/5(火) からはふつうに出る", icsOccurrences(icsExplicit, "2027-01-04", "2027-01-08").map((s) => s.slice(0, 10)).sort(), ["2027-01-05", "2027-01-07", "2027-01-08"]);
const icsDefault = buildIcs("テスト区", "テスト", explicitSchedule, now("2026-12-20"), hiddenItemsPeriod(noInfo));
check("ics(既定): 12/29 の予定はそのまま", icsOccurrences(icsDefault, "2026-12-29", "2026-12-29").length, 2);

// 15-5. 実データ: irregular のある6区市の全エリアで、明示の日・休止期間に決まりの品目を出さない（今日/明日・カレンダー・.ics）
for (const slug of Object.keys(irrExpected)) {
  const ward = JSON.parse(readFileSync(join(ROOT, "public", "data", "wards", `${slug}.json`), "utf-8"));
  const ri = realInfo(slug);
  const period = hiddenItemsPeriod(ri);
  check(`実データ ${slug}: 品目を出さない期間は irregular.from〜pause.to`, period, { from: ri.caution.from, to: ri.pause.to });
  let shown = 0, before = 0, icsShown = 0;
  for (const area of ward.areas) {
    for (let day = D(ri.caution.from); formatISODate(day) <= ri.pause.to; day = addDaysYMD(day, 1)) {
      shown += getGarbageLabelsOnDate(area, day, period).length;
      before += getGarbageLabelsOnDate(area, day, effectivePause(ri)).length;
    }
    icsShown += icsOccurrences(buildIcs(slug, area.area, area, now("2026-12-20"), period), ri.caution.from, ri.pause.to).length;
  }
  check(`実データ ${slug}: ${ri.caution.from}〜${ri.pause.to} の品目（${ward.areas.length} エリア、直す前は ${before} 件）`, shown, 0);
  check(`実データ ${slug}: .ics も ${ri.caution.from}〜${ri.pause.to} に予定なし`, icsShown, 0);
  check(`実データ ${slug}: 直す前は明示の日に品目が出ていた（確かめの道具が効いている）`, before > 0, true);
}
// 実データの例
const kobePeriod = hiddenItemsPeriod(kobeInfo);
check("実データ 神戸市中央区 相生町1丁目: 12/29(火) は品目なし", getGarbageLabelsOnDate(kobeA.area, D("2026-12-29"), kobePeriod), []);
check("実データ 神戸市中央区 相生町1丁目: 12/29 は明示の要確認の日", isExplicitCautionHiddenDay(kobeInfo, D("2026-12-29")), true);
check("実データ 神戸市中央区 相生町1丁目: 12/25(金)・1/5(火) は出る", [getGarbageLabelsOnDate(kobeA.area, D("2026-12-25"), kobePeriod).length > 0, getGarbageLabelsOnDate(kobeA.area, D("2027-01-05"), kobePeriod).length > 0], [true, true]);
const kobeIcs = buildIcs("神戸市中央区", "相生町1丁目", kobeA.area, now("2026-12-28"), kobePeriod);
check("実データ 神戸市中央区 相生町1丁目: .ics(12/28) は 12/29〜1/3 に予定なし", icsOccurrences(kobeIcs, "2026-12-29", "2027-01-03"), []);
check("実データ 神戸市中央区 相生町1丁目: .ics(12/28) の燃えるごみの1回目は 1/5", icsOccurrences(kobeIcs, "2027-01-04", "2027-01-05").some((s) => s.startsWith("2027-01-05")), true);
// 千代田区 富士見一丁目～二丁目（既定。燃やすごみ 火・金）: 12/29(火) は品目がそのまま出る
const chiyodaF = JSON.parse(readFileSync(join(ROOT, "public", "data", "wards", "Chiyoda.json"), "utf-8")).areas.find((a) => a.slug === "Fujimiitchoume~nichoume");
check("実データ 千代田区 富士見: 12/29(火) は品目が出る（既定の要確認）", getGarbageLabelsOnDate(chiyodaF, D("2026-12-29"), hiddenItemsPeriod(chiyodaInfo)).length > 0, true);
check("実データ 千代田区 富士見: 12/29 は既定の文", [isCautionDay(chiyodaInfo, D("2026-12-29")), isExplicitCautionHiddenDay(chiyodaInfo, D("2026-12-29"))], [true, false]);
// 港区: 変わらない
check("実データ 港区: 品目を出さない期間は休止期間のまま", hiddenItemsPeriod(minatoInfo), nenmatsu.wards.Minato.pause);

console.log(`\n結果: ${passed} 件 OK、${failed} 件 NG`);
process.exit(failed > 0 ? 1 : 0);
