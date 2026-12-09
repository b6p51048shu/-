// 年末年始の休止期間（public/data/nenmatsu/{年}.json の pause）を、エリアページで
// 「全域・全品目の休み」として使ってよいか（＝その期間の日に、決まりから出る品目を出さないか）の見極め。2026-12-09 追加。
//
// 決まり:
// 1. 目で確かめた季節（REVIEWED_SEASON）のデータだけに使う。来季のデータに入れ替えたら、
//    pause のある区市の quote・note・lines を読み直して PAUSE_EXCLUDED を見直し、REVIEWED_SEASON を変える。
//    （変えるまでは、すべての区市が「帯だけ」になる＝出しすぎない側）
// 2. PAUSE_EXCLUDED に載せた区市は使わない（帯だけ）。理由を必ず書く。
// 3. 機械の確かめ（findPauseConflicts）で食い違いが1つでも見つかった区市も使わない（データが変わったときの歯止め）。
//
// データファイルは書き換えない。

import type { NenmatsuWard } from "./nenmatsu";

/** 目で確かめた季節（public/data/nenmatsu/{年}.json の season） */
export const REVIEWED_SEASON = "2026-2027";

/**
 * 休止期間による非表示の対象から外す区市（slug → 理由）。
 * 2026-12-09 の確認: pause のある57区市の quote・note・lines を読み、期間内の日に「収集する」と読める記載は
 * 見つからなかったため、いまは空。外すときはここに足す（例: "Xxx": "12/31 は燃やすごみのみ収集と書かれている"）。
 */
export const PAUSE_EXCLUDED: Record<string, string> = {};

const ZEN = "０１２３４５６７８９／";
const HAN = "0123456789/";

function toHalfWidth(s: string): string {
  return s.replace(/[０-９／]/g, (c) => HAN[ZEN.indexOf(c)]);
}

/** 収集する・行うと読める語（期間内の日付と同じ文にあれば食い違い） */
const POSITIVE = /(収集します|収集を行います|収集を行う|行います|のみ収集|だけ収集|収集する|臨時収集|回収します)/;
/** 休み・無しと読める語（同じ文にあれば「収集する」とは読まない） */
const NEGATIVE = /(休|ありません|しません|していません|なし|無し|ない)/;

export type PauseConflict = { text: string; reason: string };

/**
 * 休止期間の中の日に「収集する」と読める記載を機械で探す（見つかったら食い違い）。
 * - last_day（年内の最終日）が休止期間の始まり以降、restart（年始の開始日）が終わり以前
 * - 文中の日付（12月31日・12/31 など。全角も読む）が期間内で、直後が「まで」（期間の終わりの日を除く）・
 *   「から／より」（期間の始まりの日を除く）
 * - 期間内の日付と同じ文に「収集します」「のみ収集」などがあり、「休」「ありません」などが無い
 * 目での確認の代わりではない（目で確かめた結果は PAUSE_EXCLUDED に書く）。
 */
export function findPauseConflicts(w: NenmatsuWard, season: string): PauseConflict[] {
  const pause = w.pause;
  if (!pause) return [];
  const [startYear, endYear] = season.split("-").map(Number);
  const out: PauseConflict[] = [];
  if (w.last_day && w.last_day >= pause.from) out.push({ text: `last_day=${w.last_day}`, reason: "年内の最終日が休止期間の中" });
  if (w.restart && w.restart <= pause.to) out.push({ text: `restart=${w.restart}`, reason: "年始の開始日が休止期間の中" });

  const texts = [w.quote, w.note, ...w.lines].filter((t): t is string => Boolean(t));
  const dateRe = /(\d{1,2})\s*(?:月\s*(\d{1,2})\s*日|\/\s*(\d{1,2}))/g;
  for (const raw of texts) {
    const text = toHalfWidth(raw);
    // 文に分ける（。／ と改行・行頭の記号）
    const sentences = text.split(/[。／\n]|(?:\s{2,})/).filter((s) => s.trim() !== "");
    for (const sentence of sentences) {
      for (const m of sentence.matchAll(dateRe)) {
        const month = Number(m[1]);
        const day = Number(m[2] ?? m[3]);
        const year = month === 12 ? startYear : month === 1 ? endYear : null;
        if (year === null) continue;
        const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        if (iso < pause.from || iso > pause.to) continue;
        // 直後（曜日の括弧を飛ばす）
        const after = sentence
          .slice((m.index ?? 0) + m[0].length)
          .replace(/^\s*[（(][^）)]*[）)]\s*/, "")
          .trimStart();
        if (/^まで/.test(after) && iso !== pause.to) {
          out.push({ text: raw, reason: `${month}/${day} までと書かれている（休止期間の中）` });
        }
        if (/^(から|より)/.test(after) && iso !== pause.from) {
          out.push({ text: raw, reason: `${month}/${day} からと書かれている（休止期間の中）` });
        }
        if (POSITIVE.test(sentence) && !NEGATIVE.test(sentence)) {
          out.push({ text: raw, reason: `${month}/${day} と同じ文に「収集する」と読める語がある` });
        }
      }
    }
  }
  return out;
}

/** この区市の休止期間を「全域・全品目の休み」として使ってよいか */
export function isPauseUsable(slug: string, w: NenmatsuWard | null, season: string): boolean {
  if (!w || w.status !== "published" || !w.pause) return false;
  if (season !== REVIEWED_SEASON) return false;
  if (Object.prototype.hasOwnProperty.call(PAUSE_EXCLUDED, slug)) return false;
  return findPauseConflicts(w, season).length === 0;
}
