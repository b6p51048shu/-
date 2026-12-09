// 年末年始のごみ収集データ（/guide/nenmatsu-nenshi-gomi/ と区市ページの「よくある質問」用）。
//
// データは public/data/nenmatsu/{年}.json をビルド時に fs で読む（data.ts と同じ作法）。
// 来季は public/data/nenmatsu/2027.json を置き、下の NENMATSU_DATA_YEAR を 2027 に変えるだけでよい。
// ページ側に年・日付・曜日を直書きしないこと（すべてこのデータから出す）。
// 日付は公式に書かれているものだけを載せる。未確認の自治体に日付を補わない。

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cautionPeriodFor, type YearEndInfo } from "./yearEnd";
import { isPauseUsable } from "./yearEndPauseReview";
import { regionIndex, wardEntryByName } from "./data";
import { PREFS, PREF_DISPLAY_ORDER, prefGroupLabel, prefShortName, type PrefSlug } from "./prefs";

/** 参照する年末年始データの年（ここだけ切り替える） */
export const NENMATSU_DATA_YEAR = 2026;

/** 一覧ページのパス（年に依存しない固定URL） */
export const NENMATSU_PAGE_PATH = "/guide/nenmatsu-nenshi-gomi/";

export type NenmatsuWard = {
  status: "published" | "unconfirmed";
  pause: { from: string; to: string } | null;
  last_day: string | null;
  restart: string | null;
  area_dependent: boolean;
  lines: string[];
  oversized: string | null;
  note: string | null;
  quote: string | null;
  source: string;
  source_title: string | null;
  checked: string;
  /**
   * 要確認の期間（任意・2026-12-09）。公式に「この期間は通常と違う」と書かれている区市だけにある
   * （例: 神戸市の「年末の特別収集」12/29〜12/31）。根拠は gomicale/nenmatsu_2026/build_2026.py の IRREGULAR。
   * 使える休止期間の直前に隣り合う期間だけ（irregular.to の翌日 = pause.from。build_2026.py とテストで確かめる）。
   * エリアページで、この期間の日は決まりから出る品目を出さず「公式のお知らせで確認してください」と出す
   * （日付で明示された品目は出す）。src/lib/yearEnd.ts 参照
   */
  irregular?: { from: string; to: string } | null;
};

export type NenmatsuData = {
  season: string;
  checked: string;
  /** この日（日本時間）を過ぎてからのビルドでは、区市ページの年末年始の回答を元の文に戻す */
  faq_until?: string;
  wards: Record<string, NenmatsuWard>;
};

let _cache: NenmatsuData | null = null;

export function getNenmatsuData(): NenmatsuData {
  if (_cache) return _cache;
  const filePath = join(process.cwd(), "public", "data", "nenmatsu", `${NENMATSU_DATA_YEAR}.json`);
  _cache = JSON.parse(readFileSync(filePath, "utf-8")) as NenmatsuData;
  return _cache;
}

export function getNenmatsuWard(wardSlug: string): NenmatsuWard | null {
  return getNenmatsuData().wards[wardSlug] ?? null;
}

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

function parseIso(iso: string): { y: number; m: number; d: number; wd: number } {
  const [y, m, d] = iso.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { y, m, d, wd };
}

/** "2026-12-31" → "12/31(木)" */
export function fmtMdWd(iso: string): string {
  const { m, d, wd } = parseIso(iso);
  return `${m}/${d}(${WEEKDAYS[wd]})`;
}

/** "2026-12-08" → "12/8" */
export function fmtMd(iso: string): string {
  const { m, d } = parseIso(iso);
  return `${m}/${d}`;
}

/** "2026-12-08" → "2026年12月8日" */
export function fmtYmdJa(iso: string): string {
  const { y, m, d } = parseIso(iso);
  return `${y}年${m}月${d}日`;
}

/** "2026-2027" → { startYear: 2026, endYear: 2027 } */
export function seasonYears(season: string): { startYear: number; endYear: number } {
  const [a, b] = season.split("-").map(Number);
  return { startYear: a, endYear: b };
}

export const AREA_DEPENDENT_TEXT =
  "最終日と開始日は、地区や収集曜日で変わります。公式の一覧で確認してください。";

export function unconfirmedText(w: NenmatsuWard): string {
  return `${fmtMd(w.checked)}時点で、今季の案内を確認できていません。公式の収集カレンダーで確認してください。`;
}

/**
 * 「収集の休みと最終日・開始日」の文を組み立てる。
 * head: 休み・最終日・開始日の文／lines: 箇条書き（データの文そのまま）／tail: 地区で変わる旨・補足
 */
export function scheduleParts(w: NenmatsuWard): { head: string[]; lines: string[]; tail: string[] } {
  if (w.status !== "published") {
    // 未確認の自治体には日付を出さない
    return { head: [unconfirmedText(w)], lines: [], tail: [] };
  }
  const head: string[] = [];
  if (w.pause) head.push(`${fmtMdWd(w.pause.from)}〜${fmtMdWd(w.pause.to)}は収集なし`);
  if (w.last_day) head.push(`年内は${fmtMdWd(w.last_day)}まで`);
  if (w.restart) head.push(`年始は${fmtMdWd(w.restart)}から`);
  const tail: string[] = [];
  if (w.area_dependent) tail.push(AREA_DEPENDENT_TEXT);
  if (w.note) tail.push(w.note);
  return { head, lines: [...w.lines], tail };
}

/** ビルドした日（日本時間）の YYYY-MM-DD */
function todayJst(): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** 区市ページの「よくある質問」をデータで差し替えてよいか（公式に日付・休みの記載がある自治体だけ） */
export function isFaqEligible(w: NenmatsuWard | null): w is NenmatsuWard {
  if (!w || w.status !== "published") return false;
  // 季節が終わったら元の文に戻す（静的サイトなので、切り替わるのは faq_until を過ぎた後の最初のビルド）
  const until = getNenmatsuData().faq_until;
  if (until && todayJst() > until) return false;
  return Boolean(w.pause || w.last_day || w.restart || w.lines.length > 0);
}

function withPeriod(s: string): string {
  return /[。．.]$/.test(s) ? s : `${s}。`;
}

/** 出典名（無ければ「公式ページ」） */
export function sourceLabel(w: NenmatsuWard): string {
  return w.source_title ?? "公式ページ";
}

/** 画面と JSON-LD で同じ内容にするための平文（リンクのHTMLは含めない） */
export function scheduleSentences(w: NenmatsuWard): string[] {
  const { head, lines, tail } = scheduleParts(w);
  return [...head, ...lines, ...tail].map(withPeriod);
}

export function sourceSuffix(w: NenmatsuWard): string {
  return `（出典: ${sourceLabel(w)}、${fmtYmdJa(w.checked)}確認）`;
}

// ─────────────────────────────────────────────
// 一覧に載る範囲（2026-12-09）
// 「1都3県」「東京23区・多摩地区・神奈川・千葉・埼玉」を直書きせず、年末年始データに載っている
// 区市の県から作る。区市の県・区分は region-index.json、県の並びと呼び方は prefs.ts に従う。
// 年末年始データにあっても region-index に無い区市（未公開）は数えない・載せない。
// ─────────────────────────────────────────────

/** 一覧ページの節。東京は「東京23区」「多摩地区」の2節、ほかの県は県ごとに1節（県の並び順） */
export type NenmatsuSection = { id: string; title: string; pref: PrefSlug; groups?: string[] };

/** 一覧の節の候補（データの有無で絞る前） */
function sectionCandidates(): NenmatsuSection[] {
  const out: NenmatsuSection[] = [];
  for (const pref of PREF_DISPLAY_ORDER) {
    if (pref === "Tokyo") {
      out.push({ id: "tokyo23", title: "東京23区", pref, groups: ["23区"] });
      out.push({ id: "tama", title: "多摩地区", pref, groups: ["多摩地区"] });
    } else {
      out.push({ id: pref.toLowerCase(), title: PREFS[pref], pref });
    }
  }
  return out;
}

/** 節に入る区市の slug（region-index の並び。年末年始データにあるものだけ） */
export function sectionWardSlugs(s: Pick<NenmatsuSection, "pref" | "groups">): string[] {
  const wards = getNenmatsuData().wards;
  const prefGroups = regionIndex[s.pref] ?? {};
  const slugs: string[] = [];
  for (const group of s.groups ?? Object.keys(prefGroups)) {
    for (const name of prefGroups[group] ?? []) {
      const slug = wardEntryByName(name)?.slug;
      if (slug && wards[slug]) slugs.push(slug);
    }
  }
  return slugs;
}

/** 年末年始の一覧に載る節（年末年始データに区市が1つ以上ある節だけ） */
export function nenmatsuSections(): NenmatsuSection[] {
  return sectionCandidates().filter((s) => sectionWardSlugs(s).length > 0);
}

/** 年末年始の一覧に載る自治体の数 */
export function nenmatsuMunicipalityCount(): number {
  return new Set(nenmatsuSections().flatMap(sectionWardSlugs)).size;
}

/** 一覧に載る県の集まりの呼び方（従来の4県なら「1都3県」） */
export function nenmatsuPrefGroupLabel(): string {
  const prefs = [...new Set(nenmatsuSections().map((s) => s.pref))];
  return prefGroupLabel(prefs);
}

/** 一覧に載る地域の並び（従来の4県なら「東京23区・多摩地区・神奈川・千葉・埼玉」） */
export function nenmatsuAreaList(): string {
  return nenmatsuSections()
    .map((s) => (s.pref === "Tokyo" ? s.title : prefShortName(s.pref)))
    .join("・");
}

/** 区市ページの年末年始の回答（よくある質問）に付ける id。エリアページの帯からここへリンクする */
export const NENMATSU_FAQ_ID = "nenmatsu";

/**
 * エリアページ（サーバー側）からクライアントの部品へ渡す、区市1つぶんの年末年始の情報（2026-12-09）。
 * 年末年始データ全体はクライアントへ渡さず、ここで必要最小限だけを取り出す。
 * - pause は公式に書かれた休止期間（published の区市だけ）。日付を補わない
 * - hideInPause は src/lib/yearEndPauseReview.ts の見極めに通った区市だけ true
 * - 年末年始データに無い区市（新しい自治体など）は、公式の URL に区市の info_url を使う
 * - caution は要確認の期間（irregular があればそれ、無くて使える休止期間も無ければ既定の 12/29〜1/3。yearEnd.ts の cautionPeriodFor）
 */
export function getYearEndInfo(
  wardSlug: string,
  wardName: string,
  pref: string,
  infoUrl: string | undefined,
): YearEndInfo {
  const data = getNenmatsuData();
  const { startYear, endYear } = seasonYears(data.season);
  const w = getNenmatsuWard(wardSlug);
  const pause = w && w.status === "published" && w.pause ? { from: w.pause.from, to: w.pause.to } : null;
  const hideInPause = isPauseUsable(wardSlug, w, data.season);
  const { caution, explicit } = cautionPeriodFor({
    irregular: w?.irregular ?? null,
    hideInPause,
    seasonStartYear: startYear,
    seasonEndYear: endYear,
  });
  return {
    wardName,
    pause,
    hideInPause,
    sourceUrl: w?.source ?? infoUrl ?? null,
    sourceTitle: w ? w.source_title : null,
    checked: w?.checked ?? null,
    seasonStartYear: startYear,
    seasonEndYear: endYear,
    wardFaqHref: isFaqEligible(w) ? `/${pref}/${wardSlug}/#${NENMATSU_FAQ_ID}` : null,
    guideHref: w ? NENMATSU_PAGE_PATH : null,
    guideAreaLabel: nenmatsuPrefGroupLabel(),
    caution,
    cautionExplicit: explicit,
    cautionNote: explicit && w?.note ? w.note : null,
  };
}
