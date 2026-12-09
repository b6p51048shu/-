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
 * 休止期間による非表示の対象から外す区市（slug → 理由）。外した区市は帯だけを出す。
 * slug は年末年始データにまだ無くてもよい（公開前の区市を先に載せておける。載っていない slug は使われないだけ）。
 *
 * 2026-12-09 の確認（目で読んだ範囲）:
 * - public/data/nenmatsu/2026.json の pause のある64区市（既存105区市のうち）:
 *   - 57区市は公式に書かれた休止期間。quote・note・lines を読み、期間内の日に「収集する」と読める記載は無かった（外す区市なし）。
 *   - 5区市（江東・足立・小平・世田谷・三鷹）は、公式が休止期間を書いておらず、公式の文（quote）の全品目の
 *     年内の最終日と年始の開始日から導いた期間（最も遅い最終日の翌日〜開始日の前日。江東・足立・世田谷 12/31〜1/3、
 *     小平・三鷹 12/30〜1/3）。作り方は gomicale/nenmatsu_2026/build_2026.py の DERIVED_PAUSE（理由もそこに書いてある）。
 *     機械の確かめ（findPauseConflicts）の食い違いは0。台東区は開始日しか書かれていないので導いていない。
 *   - 2市（府中・稲城）は、公式の文に休止期間の言い切りは無いが、地区別の公式カレンダー（令和8年度）の全地区・全品目で
 *     12/31〜1/3 に収集日が無いことを独立検証で確かめた期間（build_2026.py の CALENDAR_PAUSE）。府中の note は
 *     期間の外の 12/27(日) の臨時の収集、稲城の quote は「カレンダーで確認」の文だけで、期間内に収集すると読める記載は無い。
 * - 公開済みの新しい区市（第1波12区市。値は gomicale/nenmatsu_2026/expansion/wards_fragment.json）のうち pause のある10区市:
 *   - 7区市（鎌倉・市川・草加・志木・蕨・札幌市東区・斑鳩）は公式に書かれた休止期間。蕨は下のとおり外した。
 *     残りの6区市は、期間内の収集の記載が無い、または期間の外へ移した収集（鎌倉の「1/1(金)分の振替」など）だけだった。
 *   - 神戸市2区（中央区・兵庫区）は、公式が全域について「年末の特別収集 12/29〜12/31」「年始は1/4から」と書いていて、
 *     そこから導いた 1/1〜1/3（build_2026.py の DERIVED_PAUSE_PUBLISHED。fragment には pause が無い）。
 *     lines の「1/1(金)は収集しないため12/29(火)に前倒し」は期間内に収集しないという記載。
 *   - 習志野市は、市のページの表（21地区×4品目の「年末最後の収集日」「年始最初のごみ収集」）で最も遅い最終日が 12/30、
 *     最も早い開始日が 1/4。年末年始カレンダー（PDF）でも 12/31〜1/3 に「収集あり」の地区は無い。そこから導いた 12/31〜1/3
 *     （DERIVED_PAUSE_PUBLISHED の lines から導く形）。note は 12/31・1/1・1/2 が「収集なし」という記載。
 * - まだ公開していない区市（fragment の残り46区市。pause のある30区市＝大阪市24区・京都市5区・吹田）は、
 *   2026-12-09 に読んだ範囲では外すものは無かった（公開するときに読み直す）。
 */
export const PAUSE_EXCLUDED: Record<string, string> = {
  Warabi:
    "根拠が広報の画像の一文（「休業期間＝31日～1月3日」）だけで、品目・地区ごとの表が無い。昨季は一部の地区で年末の特別収集があり、今季の告知は 12/9 時点で見当たらない（出るかもしれない）。告知と表を確かめるまで帯だけにする",
};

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
 * ただし、期間内の日付の直後が「分」（「1/1(金)分の振替」）のものは、期間の外へ移した収集のもとの日なので数えない。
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
        // 「1/1(金)分の振替」「（1/1(金)分）は12/29に」は、期間の外へ移した収集のもとの日（期間内に収集するという意味ではない）
        if (/^分/.test(after)) continue;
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
