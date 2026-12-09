"use client";

// 「今日/明日は何ゴミ」表示ブロック（静的エクスポート対応・2026-09）。
//
// 背景: このブロックは元々 areaPage.tsx がサーバーで getCurrentDayOfWeekJST()/getTodayGarbage() を
// 呼んで描画していたが、静的エクスポートではページはビルド時に1回だけHTML化されるため、
// サーバー側で計算すると「ビルド日の今日」のまま固定されてしまう。
// そのためこのブロックだけクライアントコンポーネントに切り出し、マウント後にブラウザの
// Date（jstToday は内部で Date.now() を使う）で今日/明日を算出する。
// マウント前（SSGされた初期HTML）は同じ枠の高さを持つ空要素を出し、レイアウトシフトを防ぐ。
//
// 曜日の表・FAQ・本文などSEOに関わる部分は areaPage.tsx 側のサーバー静的HTMLに残したまま。

import { useEffect, useState } from "react";
import {
  addDaysYMD,
  dayOfWeekYMD,
  getGarbageLabelsOnDate,
  jstToday,
  type YMD,
} from "@/lib/garbageSchedule";
import type { AreaSchedule } from "@/lib/data";
import { effectivePause, fmtYmdJaIso, isHiddenPauseDay, pauseRangeText, type YearEndInfo } from "@/lib/yearEnd";

type Props = {
  schedule: AreaSchedule;
  /** 年末年始の休止期間（2026-12-09）。休止期間の日は、決まりから出る品目を出さず「休止期間のため収集はありません」と出す */
  yearEnd?: YearEndInfo | null;
};

const DAY_NAMES = ["日曜日", "月曜日", "火曜日", "水曜日", "木曜日", "金曜日", "土曜日"];

/** 休止期間のため収集が無い日の文と出典（日付・出典はデータから） */
function PauseNone({ yearEnd }: { yearEnd: YearEndInfo }) {
  return (
    <span className="today-none today-pause">
      年末年始の休止期間（{pauseRangeText(yearEnd.pause!)}）のため、収集はありません
      {yearEnd.sourceUrl && (
        <span className="today-pause-source">
          出典:{" "}
          <a href={yearEnd.sourceUrl} target="_blank" rel="noopener noreferrer">
            {yearEnd.sourceTitle ?? `${yearEnd.wardName}公式サイト`}
          </a>
          {yearEnd.checked && `（${fmtYmdJaIso(yearEnd.checked)}確認）`}
        </span>
      )}
    </span>
  );
}

export default function TodayTomorrow({ schedule, yearEnd }: Props) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    // マウント前: レイアウトシフトを起こさないよう、従来と同じ枠だけ出す（文言は出さない）
    return (
      <>
        <div className="today-section" aria-hidden="true">
          <h2>&nbsp;</h2>
          <div className="today-items">
            <span className="today-badge" style={{ visibility: "hidden" }}>
              ✅
            </span>
          </div>
        </div>
        <div className="today-section" style={{ borderLeftColor: "#f59e0b" }} aria-hidden="true">
          <h2>&nbsp;</h2>
          <div className="today-items">
            <span className="today-badge" style={{ visibility: "hidden" }}>
              ⚠️
            </span>
          </div>
        </div>
      </>
    );
  }

  // 今日・明日は日本時間の年月日で決め、収集の有無は isCollectionDay()（getGarbageLabelsOnDate 経由）で判定する。
  // 第n曜・隔週（起点日あり）・n日ごと・日付の一覧・開始日(from)もここで正しく反映される。
  // 追加の品目（extras）も parsed があるものは同じ規則で出す（5つの枠の後ろに並ぶ）。
  // 起点日の無い隔週と unknown はここには出さない（areaPage 側に案内の1行を出す）。
  // 年末年始の休止期間（使ってよいと確かめた区市だけ）の日は、決まりから出る品目を出さない。日付で明示された品目は出す
  const pause = effectivePause(yearEnd);
  const today = jstToday();
  const tomorrow = addDaysYMD(today, 1);
  const todayItems = getGarbageLabelsOnDate(schedule, today, pause);
  const tomorrowItems = getGarbageLabelsOnDate(schedule, tomorrow, pause);
  const noneText = (day: YMD) =>
    yearEnd && isHiddenPauseDay(yearEnd, day) ? <PauseNone yearEnd={yearEnd} /> : <span className="today-none">収集なし</span>;
  const todayName = DAY_NAMES[dayOfWeekYMD(today)];
  const tomorrowName = DAY_NAMES[dayOfWeekYMD(tomorrow)];

  return (
    <>
      <div className="today-section">
        <h2>📅 今日（{todayName}）のごみ</h2>
        <div className="today-items">
          {todayItems.length > 0 ? (
            todayItems.map((item, i) => (
              <span key={`${i}-${item}`} className="today-badge">✅ {item}</span>
            ))
          ) : (
            noneText(today)
          )}
        </div>
      </div>
      <div className="today-section" style={{ borderLeftColor: "#f59e0b" }}>
        <h2>📅 明日（{tomorrowName}）のごみ</h2>
        <div className="today-items">
          {tomorrowItems.length > 0 ? (
            tomorrowItems.map((item, i) => (
              <span key={`${i}-${item}`} className="today-badge" style={{ background: "#fffbeb", color: "#92400e" }}>
                ⚠️ {item}
              </span>
            ))
          ) : (
            noneText(tomorrow)
          )}
        </div>
      </div>
    </>
  );
}
