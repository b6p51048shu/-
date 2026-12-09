// 年末年始の休止期間を、エリアページのクライアント部品（今日/明日・カレンダー・.ics・お知らせの帯）で使うための
// 純粋関数と型（node:fs に依存しない。クライアントの JS に入る）。2026-12-09 追加。
//
// データの出どころは public/data/nenmatsu/{年}.json。エリアページ（サーバー側）が
// src/lib/nenmatsu.ts の getYearEndInfo() で区市1つぶんの必要最小限だけを取り出して渡す
// （年末年始データ全体はクライアントの JS に入れない）。
//
// 日付・曜日・年はすべてデータから出す（直書きしない）。休みの日付を推測で補わない。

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

/** "12/31(木)〜1/3(日)" */
export function pauseRangeText(pause: PausePeriod): string {
  return `${fmtMdWdIso(pause.from)}〜${fmtMdWdIso(pause.to)}`;
}

/** 今日/明日・カレンダー・.ics の判定に渡す休止期間（使わない区市は null） */
export function effectivePause(info: YearEndInfo | null | undefined): PausePeriod | null {
  return info && info.hideInPause && info.pause ? info.pause : null;
}

/** ymd が「決まりから出る品目を出さない」休止期間の中か */
export function isHiddenPauseDay(info: YearEndInfo | null | undefined, ymd: YMD): boolean {
  return isInPause(ymd, effectivePause(info));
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
 */
export function bannerKindOn(info: YearEndInfo, today: YMD): BannerKind | null {
  const from = parseISODate(info.pause?.from);
  const to = parseISODate(info.pause?.to);
  if (info.hideInPause && from && to) {
    const start = addDaysYMD(from, -BANNER_DAYS_BEFORE_PAUSE);
    return diffDaysYMD(today, start) >= 0 && diffDaysYMD(to, today) >= 0 ? "pause" : null;
  }
  let start: YMD = { y: info.seasonStartYear, m: 12, d: 20 };
  let end: YMD = { y: info.seasonEndYear, m: 1, d: 5 };
  if (from && diffDaysYMD(addDaysYMD(from, -BANNER_DAYS_BEFORE_PAUSE), start) < 0) {
    start = addDaysYMD(from, -BANNER_DAYS_BEFORE_PAUSE);
  }
  if (to && diffDaysYMD(to, end) > 0) end = to;
  return diffDaysYMD(today, start) >= 0 && diffDaysYMD(end, today) >= 0 ? "general" : null;
}
