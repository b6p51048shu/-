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
import {
  fmtYmdJaIso,
  hiddenItemsPeriod,
  isCautionDay,
  isExplicitCautionHiddenDay,
  isHiddenPauseDay,
  pauseRangeText,
  type YearEndInfo,
} from "@/lib/yearEnd";

type Props = {
  schedule: AreaSchedule;
  /**
   * 年末年始の休止期間（2026-12-09）。休止期間の日は、決まりから出る品目を出さず「休止期間のため収集はありません」と出す。
   * 要確認の日（yearEnd.caution）は、その下に案内と公式のお知らせを出す（品目が無い日も「収集なし」と言い切らない）。
   * - 既定の期間（12/29〜1/3）: 品目はそのまま出し「年末年始は通常と異なる場合があります。」
   * - 公式に書かれた期間（irregular）: 決まりから出る品目は出さず（日付で明示された品目は出す）
   *   「年末年始のため、この日の収集は公式のお知らせで確認してください。」
   */
  yearEnd?: YearEndInfo | null;
};

const DAY_NAMES = ["日曜日", "月曜日", "火曜日", "水曜日", "木曜日", "金曜日", "土曜日"];

/** 出典（公式のお知らせ）のリンクと確認日。休止期間・要確認の案内で同じ出し方 */
function SourceLine({ yearEnd }: { yearEnd: YearEndInfo }) {
  if (!yearEnd.sourceUrl) return null;
  return (
    <span className="today-pause-source">
      出典:{" "}
      <a href={yearEnd.sourceUrl} target="_blank" rel="noopener noreferrer">
        {yearEnd.sourceTitle ?? `${yearEnd.wardName}公式サイト`}
      </a>
      {yearEnd.checked && `（${fmtYmdJaIso(yearEnd.checked)}確認）`}
    </span>
  );
}

/** 要確認の日の案内（品目の下に出す。irregular のある区市は年末年始データの note も出す） */
function CautionNote({ yearEnd, explicitDay }: { yearEnd: YearEndInfo; explicitDay: boolean }) {
  return (
    <p className="today-caution">
      <span className="today-caution-text">
        {explicitDay
          ? "年末年始のため、この日の収集は公式のお知らせで確認してください。"
          : "年末年始は通常と異なる場合があります。"}
      </span>
      {yearEnd.cautionExplicit && yearEnd.cautionNote && (
        <span className="today-caution-note">{yearEnd.cautionNote}</span>
      )}
      <SourceLine yearEnd={yearEnd} />
    </p>
  );
}

/** 休止期間のため収集が無い日の文と出典（日付・出典はデータから） */
function PauseNone({ yearEnd }: { yearEnd: YearEndInfo }) {
  return (
    <span className="today-none today-pause">
      年末年始の休止期間（{pauseRangeText(yearEnd.pause!)}）のため、収集はありません
      <SourceLine yearEnd={yearEnd} />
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
  // 年末年始の休止期間（使ってよいと確かめた区市だけ）の日と、その直前に公式に「通常と違う」と書かれた日（irregular）は、
  // 決まりから出る品目を出さない。日付で明示された品目は出す
  const pause = hiddenItemsPeriod(yearEnd);
  const today = jstToday();
  const tomorrow = addDaysYMD(today, 1);
  const todayItems = getGarbageLabelsOnDate(schedule, today, pause);
  const tomorrowItems = getGarbageLabelsOnDate(schedule, tomorrow, pause);
  const noneText = (day: YMD) =>
    yearEnd && isHiddenPauseDay(yearEnd, day) ? <PauseNone yearEnd={yearEnd} /> : <span className="today-none">収集なし</span>;
  // 要確認の日（年末年始に通常と違うかもしれない日）。既定の期間では品目は消さない
  const todayCaution = Boolean(yearEnd && isCautionDay(yearEnd, today));
  const tomorrowCaution = Boolean(yearEnd && isCautionDay(yearEnd, tomorrow));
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
          ) : todayCaution ? null : (
            noneText(today)
          )}
        </div>
        {todayCaution && yearEnd && (
          <CautionNote yearEnd={yearEnd} explicitDay={isExplicitCautionHiddenDay(yearEnd, today)} />
        )}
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
          ) : tomorrowCaution ? null : (
            noneText(tomorrow)
          )}
        </div>
        {tomorrowCaution && yearEnd && (
          <CautionNote yearEnd={yearEnd} explicitDay={isExplicitCautionHiddenDay(yearEnd, tomorrow)} />
        )}
      </div>
    </>
  );
}
