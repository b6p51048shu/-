"use client";

// 年末年始のお知らせの帯（エリアページ。2026-12-09 追加）。
//
// ページは静的HTMLなので、出すか出さないかはブラウザで「今日」（日本時間）を見て決める
// （作り直しなしで、季節になれば出て、過ぎれば消える）。マウント前は何も出さない（静的HTMLは変わらない）。
// - 休止期間を使ってよい区市: 休止期間の始まりの14日前から終わりの日まで、休止期間の日付を出す
// - それ以外（休止期間のデータが無い・外した・未確認・新しい自治体）: 12/20〜1/5 に、日付を書かずに公式の確認を案内する
// 日付・年はデータ（YearEndInfo）から出す。休みの日付を推測で書かない。
// 休止期間の日付を出す帯で、公式に「通常と違う」期間（irregular）がある区市は、そのあとに「12/29(火)〜12/31(木) の収集は公式のお知らせで確認してください。」を足す。

import { useSyncExternalStore } from "react";
import { jstToday } from "@/lib/garbageSchedule";
import {
  bannerCautionText,
  bannerKindOn,
  fmtYmdJaIso,
  pauseRangeText,
  type BannerKind,
  type YearEndInfo,
} from "@/lib/yearEnd";

/** 日付は外から通知されないので購読は空（useSyncExternalStore 用） */
const subscribeNothing = () => () => {};

export default function YearEndBanner({ info }: { info: YearEndInfo }) {
  // 静的HTML（サーバー）とハイドレーション中は null（何も出さない）。その後ブラウザの今日（日本時間）で決める
  const kind = useSyncExternalStore<BannerKind | null>(
    subscribeNothing,
    () => bannerKindOn(info, jstToday()),
    () => null,
  );

  if (!kind) return null;

  const sourceText = info.sourceTitle ?? `${info.wardName}公式サイト`;

  return (
    <div className="yearend-banner" role="note">
      <p className="yearend-banner-title">
        {kind === "pause" && info.pause
          ? `📢 ${info.wardName}のごみ収集は、${pauseRangeText(info.pause)} がお休みです。${bannerCautionText(info) ?? ""}`
          : "📢 年末年始は収集日が変わることがあります。公式のお知らせを確認してください。"}
      </p>
      <p className="yearend-banner-links">
        {info.sourceUrl && (
          <span>
            <a href={info.sourceUrl} target="_blank" rel="noopener noreferrer">
              {sourceText}
            </a>
            {info.checked && <span className="yearend-banner-checked">（{fmtYmdJaIso(info.checked)}確認）</span>}
          </span>
        )}
        {info.wardFaqHref && <a href={info.wardFaqHref}>{info.wardName}の年末年始の収集</a>}
        {info.guideHref && (kind === "pause" || info.wardFaqHref) && (
          <a href={info.guideHref}>{`${info.guideAreaLabel}の年末年始の一覧`}</a>
        )}
      </p>
    </div>
  );
}
