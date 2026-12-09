// 年末年始の休止期間を、エリアページのクライアント部品（今日/明日・カレンダー・.ics・お知らせの帯）で使うための
// 純粋関数と型（node:fs に依存しない。クライアントの JS に入る）。2026-12-09 追加。
//
// データの出どころは public/data/nenmatsu/{年}.json。エリアページ（サーバー側）が
// src/lib/nenmatsu.ts の getYearEndInfo() で区市1つぶんの必要最小限だけを取り出して渡す
// （年末年始データ全体はクライアントの JS に入れない）。
//
// 日付・曜日・年はすべてデータから出す（直書きしない）。休みの日付を推測で補わない。
//
// 要確認の期間（2026-12-09 追加）: 年末年始に「通常と違うかもしれない日」。確かめが要る日だと分かるようにする。
// - 年末年始データの区市に irregular {from, to} があればその期間（公式に「通常と違う」と書かれた期間。根拠は build_2026.py）。
//   irregular は使える休止期間の直前に隣り合う（irregular.to の翌日 = pause.from）区市だけに付ける（build_2026.py とテストで確かめる）。
//   この日は、決まり（毎週・第n・隔週・周期）から出る品目を出さない（休止期間と同じ扱い。hiddenItemsPeriod）。
// - 無くて、使える休止期間（hideInPause）も無い区市は、既定で季節の 12/29〜1/3（行政機関の年末年始の休日の期間）。
//   既定の期間では品目は消さず、日に印を付けるだけ
// - 休止期間（休みと出す日）と重なる日は休みが優先（要確認にしない）
// - 日付で明示された品目（dates）は公式の日付なので、要確認の日でもふつうに出す

import { addDaysYMD, diffDaysYMD, isInPause, parseISODate, type PausePeriod, type YMD } from "./garbageSchedule";

/** エリアページへ渡す、区市1つぶんの年末年始の情報 */
export type YearEndInfo = {
  /** 区市名（帯の文に使う） */
  wardName: string;
  /** 公式に書かれた収集の休止期間（無い区市は null）。表示に使う */
  pause: PausePeriod | null;
  /**
   * 休止期間の日に、決まりから出る品目を出さない（今日/明日・カレンダー・.ics）か。
   * 公式の文と照らして「全域・全品目の休み」と読める区市だけ true（外した区市は src/lib/yearEndPauseReview.ts）。
   */
  hideInPause: boolean;
  /** 公式のお知らせの URL（年末年始データに無い区市は区市の info_url） */
  sourceUrl: string | null;
  /** 公式のお知らせの題名（無ければ null） */
  sourceTitle: string | null;
  /** 確認日 "YYYY-MM-DD"（年末年始データに無い区市は null） */
  checked: string | null;
  /** 季節の始まりの年・終わりの年（"2026-2027" → 2026, 2027） */
  seasonStartYear: number;
  seasonEndYear: number;
  /** 区市ページの年末年始の説明へのリンク（区市ページに年末年始の回答が出る区市だけ） */
  wardFaqHref: string | null;
  /** 年末年始の一覧ページ（年末年始データに無い区市は null） */
  guideHref: string | null;
  /** 一覧に載る県の集まりの呼び方（例: 「1都3県」。年末年始データの区市の県から作る） */
  guideAreaLabel: string;
  /** 要確認の期間（無い区市は null。cautionPeriodFor() で決める） */
  caution?: PausePeriod | null;
  /** caution が年末年始データの irregular（公式に書かれた期間）なら true、既定の季節の期間なら false */
  cautionExplicit?: boolean;
  /** irregular のある区市の補足（年末年始データの note。無ければ null）。今日/明日の要確認の案内に出す */
  cautionNote?: string | null;
};

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

/** "2026-12-31" → "12/31(木)"（読めない値はそのまま返す） */
export function fmtMdWdIso(iso: string): string {
  const ymd = parseISODate(iso);
  if (!ymd) return iso;
  const wd = new Date(Date.UTC(ymd.y, ymd.m - 1, ymd.d)).getUTCDay();
  return `${ymd.m}/${ymd.d}(${WEEKDAYS[wd]})`;
}

/** "2026-12-08" → "2026年12月8日" */
export function fmtYmdJaIso(iso: string): string {
  const ymd = parseISODate(iso);
  if (!ymd) return iso;
  return `${ymd.y}年${ymd.m}月${ymd.d}日`;
}

/** "12/31(木)〜1/3(日)"（1日だけなら "12/31(木)"） */
export function pauseRangeText(pause: PausePeriod): string {
  if (pause.from === pause.to) return fmtMdWdIso(pause.from);
  return `${fmtMdWdIso(pause.from)}〜${fmtMdWdIso(pause.to)}`;
}

/** 既定の要確認の期間（季節の始まりの年の 12/29 〜 終わりの年の 1/3。行政機関の年末年始の休日の期間） */
export function defaultCautionPeriod(seasonStartYear: number, seasonEndYear: number): PausePeriod {
  return { from: `${seasonStartYear}-12-29`, to: `${seasonEndYear}-01-03` };
}

/**
 * 区市の要確認の期間を決める（サーバー側の getYearEndInfo から呼ぶ）。
 * - irregular（年末年始データの公式に書かれた期間）があればそれ（explicit）
 * - 無くて、使える休止期間も無い（hideInPause が false）なら既定の 12/29〜1/3
 * - それ以外（使える休止期間があり irregular の無い区市）は無し
 */
export function cautionPeriodFor(args: {
  irregular: PausePeriod | null | undefined;
  hideInPause: boolean;
  seasonStartYear: number;
  seasonEndYear: number;
}): { caution: PausePeriod | null; explicit: boolean } {
  const { irregular, hideInPause, seasonStartYear, seasonEndYear } = args;
  if (irregular && parseISODate(irregular.from) && parseISODate(irregular.to)) {
    return { caution: { from: irregular.from, to: irregular.to }, explicit: true };
  }
  if (!hideInPause) return { caution: defaultCautionPeriod(seasonStartYear, seasonEndYear), explicit: false };
  return { caution: null, explicit: false };
}

/** ymd が要確認の日か（要確認の期間の中で、休みと出す休止期間の日ではない） */
export function isCautionDay(info: YearEndInfo | null | undefined, ymd: YMD): boolean {
  if (!info || !info.caution) return false;
  return isInPause(ymd, info.caution) && !isHiddenPauseDay(info, ymd);
}

/** 今日/明日・カレンダー・.ics の判定に渡す休止期間（使わない区市は null） */
export function effectivePause(info: YearEndInfo | null | undefined): PausePeriod | null {
  return info && info.hideInPause && info.pause ? info.pause : null;
}

/** ymd が休止期間（休みと出す日）の中か。明示の要確認の日は含まない（それは isCautionDay） */
export function isHiddenPauseDay(info: YearEndInfo | null | undefined, ymd: YMD): boolean {
  return isInPause(ymd, effectivePause(info));
}

/** 明示の要確認の期間（irregular）が、使える休止期間の直前に隣り合っているか（irregular.to の翌日 = pause.from） */
export function isExplicitCautionAdjacent(info: YearEndInfo | null | undefined): boolean {
  const pause = effectivePause(info);
  if (!pause || !info?.cautionExplicit || !info.caution) return false;
  const cTo = parseISODate(info.caution.to);
  const pFrom = parseISODate(pause.from);
  const cFrom = parseISODate(info.caution.from);
  if (!cTo || !pFrom || !cFrom || diffDaysYMD(cTo, cFrom) < 0) return false;
  return diffDaysYMD(pFrom, cTo) === 1;
}

/**
 * 決まり（毎週・第n・隔週・周期）から出る品目を出さない期間（今日/明日・カレンダー・.ics に渡す）。
 * - 使える休止期間があり、明示の要確認の期間（irregular）がその直前に隣り合っていれば irregular.from 〜 pause.to
 *   （公式に「通常と違う」と書かれた日は、いつもの曜日の品目を出さない。日付で明示された品目は出す）
 * - それ以外は休止期間（effectivePause）のまま。既定の要確認の期間（12/29〜1/3）では品目を消さない
 */
export function hiddenItemsPeriod(info: YearEndInfo | null | undefined): PausePeriod | null {
  const pause = effectivePause(info);
  if (!pause || !info?.caution || !isExplicitCautionAdjacent(info)) return pause;
  return { from: info.caution.from, to: pause.to };
}

/** ymd が明示の要確認の日で、いつもの品目を出さない日か */
export function isExplicitCautionHiddenDay(info: YearEndInfo | null | undefined, ymd: YMD): boolean {
  return isCautionDay(info, ymd) && isInPause(ymd, hiddenItemsPeriod(info));
}

/** 帯の出し方 */
export type BannerKind =
  /** 休止期間の日付を書く（休止期間による非表示の対象の区市） */
  | "pause"
  /** 日付を書かず、公式のお知らせの確認を案内する（休止期間の無い区市・外した区市） */
  | "general";

/** 休止期間の始まりの何日前から帯を出すか */
export const BANNER_DAYS_BEFORE_PAUSE = 14;

/**
 * 今日（日本時間）に帯を出すか、出すならどちらの文か。
 * - 休止期間の日付を出せる区市: 休止期間の始まりの14日前から終わりの日まで
 * - それ以外: 季節の始まりの年の 12/20 〜 終わりの年の 1/5（休止期間がある区市はその期間も含める）
 * どちらも、公式に書かれた要確認の期間（irregular。cautionExplicit）があればその期間も含める（始まりの14日前から）。
 * 既定の要確認の期間（12/29〜1/3）は 12/20〜1/5 の中なので、帯の期間は変えない。
 */
export function bannerKindOn(info: YearEndInfo, today: YMD): BannerKind | null {
  const from = parseISODate(info.pause?.from);
  const to = parseISODate(info.pause?.to);
  const cFrom = info.cautionExplicit ? parseISODate(info.caution?.from) : null;
  const cTo = info.cautionExplicit ? parseISODate(info.caution?.to) : null;
  /** 期間 [start, end] を、要確認の期間を含むように広げる */
  const widen = (start: YMD, end: YMD): [YMD, YMD] => {
    if (cFrom && diffDaysYMD(addDaysYMD(cFrom, -BANNER_DAYS_BEFORE_PAUSE), start) < 0) {
      start = addDaysYMD(cFrom, -BANNER_DAYS_BEFORE_PAUSE);
    }
    if (cTo && diffDaysYMD(cTo, end) > 0) end = cTo;
    return [start, end];
  };
  if (info.hideInPause && from && to) {
    const [start, end] = widen(addDaysYMD(from, -BANNER_DAYS_BEFORE_PAUSE), to);
    return diffDaysYMD(today, start) >= 0 && diffDaysYMD(end, today) >= 0 ? "pause" : null;
  }
  let start: YMD = { y: info.seasonStartYear, m: 12, d: 20 };
  let end: YMD = { y: info.seasonEndYear, m: 1, d: 5 };
  if (from && diffDaysYMD(addDaysYMD(from, -BANNER_DAYS_BEFORE_PAUSE), start) < 0) {
    start = addDaysYMD(from, -BANNER_DAYS_BEFORE_PAUSE);
  }
  if (to && diffDaysYMD(to, end) > 0) end = to;
  [start, end] = widen(start, end);
  return diffDaysYMD(today, start) >= 0 && diffDaysYMD(end, today) >= 0 ? "general" : null;
}

/**
 * 帯の「お休み」の文のあとに足す文（休止期間の日付を出す帯で、irregular のある区市だけ）。
 * 例: 「12/29(火)〜12/31(木) の収集は公式のお知らせで確認してください。」
 */
export function bannerCautionText(info: YearEndInfo): string | null {
  return info.cautionExplicit && info.caution
    ? `${pauseRangeText(info.caution)} の収集は公式のお知らせで確認してください。`
    : null;
}
