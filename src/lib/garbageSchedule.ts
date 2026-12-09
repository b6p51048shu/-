// ごみ種別・収集日判定に関する純粋関数（ファイルI/Oに依存しない）。
//
// src/lib/data.ts から分離している理由（静的エクスポート移行 2026-09）:
// data.ts は node:fs でビルド時にデータを読むため、data.ts を import すると
// クライアントバンドルに node:fs が巻き込まれてビルドが壊れる。
// src/components/TodayTomorrow.tsx 等（"use client"）はこのファイルを直接importすることで、
// fsを含まない純粋関数だけをブラウザ側で使う。
// data.ts 側は後方互換のためこのファイルの export を re-export している（呼び出し側は無変更）。
//
// 収集日の判定（2026-12-08 作り直し）:
// 「この日に収集があるか」は isCollectionDay() の1か所だけで決める。
// 今日/明日（TodayTomorrow）・月カレンダー（GarbageCalendar）・ics 書き出し（lib/ics.ts）は
// すべてこの関数（と同じ規則）を使う。表示用の文字列（「第2・4金」等）からは判定しない
// （以前は文字列に曜日の1文字が含まれるかで判定していたため、第2・4金の品目が毎週金曜に出ていた）。
//
// 日付は「日本時間の年月日」（YMD）で扱う。内部の計算は Date.UTC で行い、
// ブラウザやサーバーのタイムゾーンに影響されない。
import type { AreaSchedule, ExtraSchedule, ParsedSchedule } from "./data";

/** 日本時間の年月日（m は 1〜12） */
export type YMD = { y: number; m: number; d: number };

const MS_PER_DAY = 24 * 3600 * 1000;
const JST_OFFSET_MS = 9 * 3600 * 1000;

/** 日本時間の「今日」を返す（now はテスト用に注入できる。省略時は Date.now()） */
export function jstToday(now: number = Date.now()): YMD {
  const t = new Date(now + JST_OFFSET_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

/** YMD を通し番号の日数（1970-01-01 = 0）にする */
function dayNumber(ymd: YMD): number {
  return Math.round(Date.UTC(ymd.y, ymd.m - 1, ymd.d) / MS_PER_DAY);
}

function fromDayNumber(n: number): YMD {
  const t = new Date(n * MS_PER_DAY);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

/** n 日後（負なら前）の年月日。月末・年末をまたいでも正しい */
export function addDaysYMD(ymd: YMD, n: number): YMD {
  return fromDayNumber(dayNumber(ymd) + n);
}

/** 曜日（0=日 … 6=土） */
export function dayOfWeekYMD(ymd: YMD): number {
  return new Date(Date.UTC(ymd.y, ymd.m - 1, ymd.d)).getUTCDay();
}

/** "YYYY-MM-DD" → YMD（形式が違う・存在しない日付なら null） */
export function parseISODate(s: string | undefined | null): YMD | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((s ?? "").trim());
  if (!m) return null;
  const ymd = { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  const back = fromDayNumber(dayNumber(ymd));
  if (back.y !== ymd.y || back.m !== ymd.m || back.d !== ymd.d) return null;
  return ymd;
}

/** YMD → "YYYY-MM-DD" */
export function formatISODate(ymd: YMD): string {
  return `${ymd.y}-${String(ymd.m).padStart(2, "0")}-${String(ymd.d).padStart(2, "0")}`;
}

/** 日数の差（a - b） */
export function diffDaysYMD(a: YMD, b: YMD): number {
  return dayNumber(a) - dayNumber(b);
}

/** 正の剰余 */
function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

/**
 * この型の品目は日付で判定できるか。
 * unknown（要問合せ等）と、起点日(anchor)の無い隔週は判定しない
 * （今日/明日・カレンダー・ics のどれにも出さない）。
 */
export function isScheduleDeterminable(parsed: ParsedSchedule | undefined): boolean {
  if (!parsed) return false;
  // except・also の形が違うデータは、誤った日を出さないよう判定しない（保守側。生成とテストで止める）
  if (scheduleAdjustmentErrors(parsed).length > 0) return false;
  switch (parsed.type) {
    case "weekly":
    case "nth":
      return true;
    case "biweekly":
      return parseISODate(parsed.anchor) !== null;
    case "cycle":
      return parseISODate(parsed.anchor) !== null && Number.isInteger(parsed.interval) && parsed.interval > 0;
    case "dates":
      return Array.isArray(parsed.dates) && parsed.dates.some((s) => parseISODate(s) !== null);
    default:
      return false;
  }
}

/**
 * except・also（除く日・足す日。2026-12-09）のデータの誤り。無ければ空配列。
 * どちらも "YYYY-MM-DD" の配列で、存在する日付であること・同じ配列の中で重ならないこと・両方に同じ日が無いこと。
 * 生成（generate_data.py・gen_expansion.py）とテスト（scripts/test-yearend.mjs）でこれが空であることを確かめる。
 */
export function scheduleAdjustmentErrors(parsed: ParsedSchedule | undefined): string[] {
  if (!parsed || (parsed.except === undefined && parsed.also === undefined)) return [];
  const errs: string[] = [];
  const seen = new Map<string, string>();
  for (const key of ["except", "also"] as const) {
    const list = parsed[key];
    if (list === undefined) continue;
    if (!Array.isArray(list)) {
      errs.push(`${key} が配列ではない`);
      continue;
    }
    for (const s of list) {
      if (typeof s !== "string" || !parseISODate(s) || s !== s.trim()) {
        errs.push(`${key} の日付の形が違う: ${String(s)}`);
        continue;
      }
      const prev = seen.get(s);
      if (prev === key) errs.push(`${key} に同じ日が2回: ${s}`);
      else if (prev) errs.push(`except と also の両方にある: ${s}`);
      seen.set(s, key);
    }
  }
  return errs;
}

/**
 * 収集の休止期間（年末年始など）。from・to は "YYYY-MM-DD"（日本時間・両端を含む）。
 * 2026-12-09 追加。データは public/data/nenmatsu/{年}.json の pause（エリアページがサーバー側で取り出して渡す）。
 */
export type PausePeriod = { from: string; to: string };

/** ymd が休止期間の中か（pause が無い・読めない値なら false） */
export function isInPause(ymd: YMD, pause: PausePeriod | null | undefined): boolean {
  if (!pause) return false;
  const from = parseISODate(pause.from);
  const to = parseISODate(pause.to);
  if (!from || !to) return false;
  return diffDaysYMD(ymd, from) >= 0 && diffDaysYMD(to, ymd) >= 0;
}

/**
 * 収集日の判定（唯一の判定関数）。ymd は日本時間の年月日。
 *
 * - pause（任意）: 休止期間。期間内の日は、決まりから出る品目（weekly・nth・biweekly・cycle）を出さない。
 *             dates は日付で明示された収集日（公式の臨時収集日を含む）なので、期間内でもそのまま出す。
 *             周期（隔週・n日ごと）は anchor から数えるので、休んだ回を後ろへ送らない（周期はずれない）
 * - weekly:   曜日が days に入っていれば収集あり
 * - nth:      その月の中でその曜日が何回目か（1〜5）が weeks に入っていれば収集あり
 * - biweekly: anchor（1回目の収集日）から14日ごとの7日間のうち、曜日が days に入る日。
 *             days が1つで anchor と同じ曜日なら「anchor から14日ごと」と同じ。anchor が無ければ判定しない
 * - cycle:    anchor から interval 日ごと
 * - dates:    一覧にある日だけ（一覧の最後の日より後は出ない）
 * - unknown:  判定しない
 * - from（全型共通・任意）: この日より前は収集なし
 * - also（全型共通・任意）: 公式が「収集する」と書いた日（振替の日）。決まり・休止期間・from に関係なく出す
 * - except（全型共通・任意）: 公式が「収集しない」と書いた日。決まりで当たっても出さない
 *   （except・also の無いデータでは、従来とまったく同じ結果）
 */
export function isCollectionDay(
  parsed: ParsedSchedule | undefined,
  ymd: YMD,
  pause?: PausePeriod | null,
): boolean {
  if (!parsed || !isScheduleDeterminable(parsed)) return false;
  if (parsed.also !== undefined || parsed.except !== undefined) {
    const iso = formatISODate(ymd);
    if (parsed.also?.includes(iso)) return true;
    if (parsed.except?.includes(iso)) return false;
  }
  if (parsed.type !== "dates" && isInPause(ymd, pause)) return false;
  return matchesRule(parsed, ymd);
}

/**
 * 決まり（型ごとの規則と from）だけで収集日に当たるか。休止期間・except・also は見ない。
 * isCollectionDay の中身と、ics の RRULE・EXDATE を作るのに使う。
 */
export function matchesRule(parsed: ParsedSchedule | undefined, ymd: YMD): boolean {
  if (!parsed || !isScheduleDeterminable(parsed)) return false;
  if (parsed.from) {
    const from = parseISODate(parsed.from);
    // from が読めない値なら、開始前に出してしまわないよう判定しない（保守側）
    if (!from || diffDaysYMD(ymd, from) < 0) return false;
  }
  const dow = dayOfWeekYMD(ymd);
  switch (parsed.type) {
    case "weekly":
      return parsed.days.includes(dow);
    case "nth":
      return parsed.days.includes(dow) && parsed.weeks.includes(Math.floor((ymd.d - 1) / 7) + 1);
    case "biweekly": {
      const anchor = parseISODate(parsed.anchor)!;
      return parsed.days.includes(dow) && mod(diffDaysYMD(ymd, anchor), 14) < 7;
    }
    case "cycle": {
      const anchor = parseISODate(parsed.anchor)!;
      return mod(diffDaysYMD(ymd, anchor), parsed.interval) === 0;
    }
    case "dates": {
      const iso = formatISODate(ymd);
      return parsed.dates.some((s) => s.trim() === iso);
    }
    default:
      return false;
  }
}

/** 収集スケジュールを持つごみ種別キー（表示順） */
export const GARBAGE_KEYS = ["burnable", "unburnable", "recyclable", "plastic", "pet"] as const;
export type GarbageKey = (typeof GARBAGE_KEYS)[number];

/** ごみ種別のデフォルト表示名（labels が無い区市で使用。従来のハードコード文字列と同一） */
export const GARBAGE_DEFAULT_LABELS: Record<GarbageKey, string> = {
  burnable: "燃やすごみ",
  unburnable: "燃やさないごみ",
  recyclable: "資源ごみ",
  plastic: "プラスチック",
  pet: "ペットボトル",
};

/**
 * ごみ種別の表示名を返す。schedule.labels があればそれを優先する。
 * 千葉市のように plastic=古紙・布類 等、フィールドと実区分が違う自治体で
 * 誤った種別名を表示しないための共通ヘルパー（カレンダー等と同じ優先順位）。
 */
export function garbageLabel(schedule: AreaSchedule, key: GarbageKey): string {
  return schedule.labels?.[key] ?? GARBAGE_DEFAULT_LABELS[key];
}

/** 品目の構造化スケジュール（*_parsed）を返す */
export function getParsedSchedule(schedule: AreaSchedule, key: GarbageKey): ParsedSchedule | undefined {
  return schedule[`${key}_parsed`];
}

/** 指定日（日本時間の年月日）に収集があるごみ種別キーを返す（pause は休止期間。isCollectionDay を参照） */
export function getGarbageKeysOnDate(schedule: AreaSchedule, ymd: YMD, pause?: PausePeriod | null): GarbageKey[] {
  return GARBAGE_KEYS.filter((key) => isCollectionDay(getParsedSchedule(schedule, key), ymd, pause));
}

/**
 * 追加の品目（extras）のうち、日付で判定できるもの（parsed があり、判定できる型のもの）。
 * 今日/明日・カレンダー・ics に出すのはこれだけ。parsed が無いものはエリアページの表にだけ出す。
 */
export function getDatedExtras(schedule: AreaSchedule): ExtraSchedule[] {
  return (schedule.extras ?? []).filter(
    (e) => (e.value ?? "").trim() !== "" && isScheduleDeterminable(e.parsed),
  );
}

/**
 * 指定日（日本時間の年月日）に収集がある品目の表示名。
 * 5つの枠（labels 優先）→ 追加の品目（extras）の順。extras が無い区市は getGarbageKeysOnDate と同じ結果。
 */
export function getGarbageLabelsOnDate(schedule: AreaSchedule, ymd: YMD, pause?: PausePeriod | null): string[] {
  return [
    ...getGarbageKeysOnDate(schedule, ymd, pause).map((key) => garbageLabel(schedule, key)),
    ...getDatedExtras(schedule)
      .filter((e) => isCollectionDay(e.parsed, ymd, pause))
      .map((e) => e.label),
  ];
}

/**
 * start 以降で最初の収集日（休止期間の中の日は、dates で明示された日を除いて飛ばす）。
 * maxDays 日先まで探して無ければ null。
 */
export function nextCollectionOnOrAfter(
  parsed: ParsedSchedule | undefined,
  start: YMD,
  pause?: PausePeriod | null,
  maxDays = 400,
): YMD | null {
  if (!parsed || !isScheduleDeterminable(parsed)) return null;
  for (let i = 0; i <= maxDays; i++) {
    const day = addDaysYMD(start, i);
    if (isCollectionDay(parsed, day, pause)) return day;
  }
  return null;
}

/**
 * 起点日(anchor)の無い隔週で、日付を判定できない品目のキー。
 * エリアページで「隔週のため、収集する週は公式の収集カレンダーで確認してください」を出すのに使う。
 */
export function getUndeterminedBiweeklyKeys(schedule: AreaSchedule): GarbageKey[] {
  return GARBAGE_KEYS.filter((key) => {
    const p = getParsedSchedule(schedule, key);
    return p?.type === "biweekly" && !isScheduleDeterminable(p);
  });
}

/** 今日（日本時間）収集があるごみ種別キーを返す（表示名は呼び出し側で garbageLabel か多言語辞書を使う） */
export function getTodayGarbageKeys(schedule: AreaSchedule, now: number = Date.now()): GarbageKey[] {
  return getGarbageKeysOnDate(schedule, jstToday(now));
}

/** 明日（日本時間）収集があるごみ種別キーを返す */
export function getTomorrowGarbageKeys(schedule: AreaSchedule, now: number = Date.now()): GarbageKey[] {
  return getGarbageKeysOnDate(schedule, addDaysYMD(jstToday(now), 1));
}

/** 今日収集があるごみ種別の表示名を返す（labels優先。追加の品目 extras も含む） */
export function getTodayGarbage(schedule: AreaSchedule, now: number = Date.now()): string[] {
  return getGarbageLabelsOnDate(schedule, jstToday(now));
}

/** 明日収集があるごみ種別の表示名を返す（labels優先。追加の品目 extras も含む） */
export function getTomorrowGarbage(schedule: AreaSchedule, now: number = Date.now()): string[] {
  return getGarbageLabelsOnDate(schedule, addDaysYMD(jstToday(now), 1));
}
