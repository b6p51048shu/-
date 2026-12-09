"use client";

import { useState, useMemo, useSyncExternalStore } from "react";
import type { AreaSchedule, ParsedSchedule } from "@/lib/data";
import {
  formatISODate,
  getDatedExtras,
  isCollectionDay,
  jstToday,
  parseISODate,
  type PausePeriod,
} from "@/lib/garbageSchedule";
import {
  hiddenItemsPeriod,
  isCautionDay,
  isExplicitCautionAdjacent,
  isHiddenPauseDay,
  pauseRangeText,
  type YearEndInfo,
} from "@/lib/yearEnd";

type Props = {
  wardName: string;
  areaName: string;
  schedule: AreaSchedule;
  /** ビルド時（静的HTMLを作った日）の日本時間の日付 "YYYY-MM-DD"。初回の描画をサーバーとそろえるために使う */
  builtOn?: string;
  /**
   * 年末年始の休止期間（2026-12-09）。期間の日は決まりから出る品目を載せず「休み」と出す。
   * 要確認の日（yearEnd.caution）は品目の札を残したまま「要確認」の札を付け、凡例に期間を出す
   */
  yearEnd?: YearEndInfo | null;
};

type GarbageEvent = { label: string; color: string; bg: string };

type GarbageKey = "burnable" | "unburnable" | "recyclable" | "plastic" | "pet";

const GARBAGE_DEFAULTS: { key: GarbageKey; label: string; short: string; color: string; bg: string }[] = [
  { key: "burnable",   label: "可燃ごみ",    short: "可燃",  color: "#fff", bg: "#ef4444" },
  { key: "unburnable", label: "不燃ごみ",    short: "不燃",  color: "#fff", bg: "#3b82f6" },
  { key: "recyclable", label: "資源ごみ",    short: "資源",  color: "#fff", bg: "#10b981" },
  { key: "plastic",    label: "プラスチック", short: "プラ",  color: "#fff", bg: "#8b5cf6" },
  { key: "pet",        label: "ペットボトル", short: "ペット", color: "#fff", bg: "#f59e0b" },
];

/** schedule.labels があれば上書き、なければデフォルトを使う */
function getGarbageTypes(schedule: AreaSchedule) {
  return GARBAGE_DEFAULTS.map((def) => {
    const labelKey = def.key as keyof NonNullable<AreaSchedule["labels"]>;
    const customLabel = schedule.labels?.[labelKey];
    if (!customLabel) return def;
    // 短縮名: 最大4文字（長い場合は先頭4文字）
    const short = customLabel.length <= 4 ? customLabel : customLabel.slice(0, 4);
    return { ...def, label: customLabel, short };
  });
}

/** 追加の品目（extras）の色。5つの枠と重ならない色を順に使う */
const EXTRA_COLORS = ["#0ea5e9", "#14b8a6", "#ec4899", "#84cc16", "#64748b"];

/** 追加の品目のうちカレンダーに出せるもの（parsed あり）。5つの枠と同じ形にそろえる */
function getExtraTypes(schedule: AreaSchedule) {
  return getDatedExtras(schedule).map((e, i) => ({
    key: `extra-${i}`,
    label: e.label,
    short: e.label.length <= 4 ? e.label : e.label.slice(0, 4),
    color: "#fff",
    bg: EXTRA_COLORS[i % EXTRA_COLORS.length],
    parsed: e.parsed,
  }));
}

/** バッジ表示用: 括弧内を除去して・で分割 */
function splitBadgeLabel(label: string): string[] {
  const stripped = label.replace(/（[^）]*）|\([^)]*\)/g, "").trim();
  return stripped.split("・").filter(Boolean);
}

/**
 * 構造化スケジュールデータから「その月の収集日リスト」を返す。
 * 判定は garbageSchedule.ts の isCollectionDay()（今日/明日・ics と同じ規則）。
 * 起点日の無い隔週・unknown は判定しないので何も出ない（以前は隔週を「第1・3週」とみなしていた＝推測なのでやめた）。
 */
function getCollectionDates(
  parsed: ParsedSchedule | undefined,
  year: number,
  month: number,
  pause: PausePeriod | null,
): number[] {
  if (!parsed) return [];
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const dates: number[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    if (isCollectionDay(parsed, { y: year, m: month, d }, pause)) dates.push(d);
  }
  return dates;
}

/** 日付は外から通知されないので購読は空（useSyncExternalStore 用） */
const subscribeNothing = () => () => {};

export default function GarbageCalendar({ wardName, areaName, schedule, builtOn, yearEnd }: Props) {
  // 「今日」は日本時間（今日/明日の枠と同じ基準）。
  // 静的HTMLはビルド日の月で描かれているので、ハイドレーション中はビルド日（builtOn）を使ってサーバーとそろえ、
  // その後はブラウザの日本時間の今日に切り替わる（以前はビルド日の「今日」の印が残ることがあった）。
  const todayISO = useSyncExternalStore(
    subscribeNothing,
    () => formatISODate(jstToday()),
    () => builtOn ?? formatISODate(jstToday()),
  );
  const today = parseISODate(todayISO) ?? jstToday();
  // 表示中の月は「今日の月から何か月ずらしたか」で持つ
  const [monthOffset, setMonthOffset] = useState(0);
  const shifted = today.m - 1 + monthOffset;
  const year = today.y + Math.floor(shifted / 12);
  const month = (((shifted % 12) + 12) % 12) + 1;

  // 年末年始の休止期間（使ってよいと確かめた区市だけ）と、その直前に公式に「通常と違う」と書かれた期間（irregular）。
  // 期間の日は、決まりから出る品目を載せない（dates の品目は載せる）
  const pause = useMemo(() => hiddenItemsPeriod(yearEnd), [yearEnd]);

  const calendarData = useMemo(() => {
    const map: Record<number, GarbageEvent[]> = {};
    for (const { key, label: _label, color, bg } of getGarbageTypes(schedule)) {
      const parsed = schedule[`${key}_parsed` as keyof AreaSchedule] as ParsedSchedule | undefined;
      if (!parsed) continue;
      const dates = getCollectionDates(parsed, year, month, pause);
      for (const d of dates) {
        if (!map[d]) map[d] = [];
        map[d].push({ label: _label, color, bg });
      }
    }
    // 追加の品目（extras）。5つの枠の後ろに同じ規則（isCollectionDay）で載せる
    for (const { label, color, bg, parsed } of getExtraTypes(schedule)) {
      for (const d of getCollectionDates(parsed, year, month, pause)) {
        if (!map[d]) map[d] = [];
        map[d].push({ label, color, bg });
      }
    }
    return map;
  }, [year, month, schedule, pause]);

  /** この月のうち休止期間の日 */
  const isPauseDay = (d: number) => isHiddenPauseDay(yearEnd, { y: year, m: month, d });
  /** この月のうち要確認の日（年末年始に通常と違うかもしれない日。休止期間の日は除く） */
  const isCautionCell = (d: number) => isCautionDay(yearEnd, { y: year, m: month, d });

  const firstDow = new Date(year, month - 1, 1).getDay(); // 0=Sun
  const daysInMonth = new Date(year, month, 0).getDate();
  // カレンダーは月曜始まり: 月=0, 火=1, ..., 日=6
  const startOffset = (firstDow + 6) % 7;

  const prevMonth = () => setMonthOffset((o) => o - 1);
  const nextMonth = () => setMonthOffset((o) => o + 1);

  const isToday = (d: number) =>
    d === today.d && month === today.m && year === today.y;

  const cells: (number | null)[] = [
    ...Array(startOffset).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  return (
    <div className="calendar-wrap">
      <div className="calendar-header">
        <button className="cal-nav" onClick={prevMonth} aria-label="前月">‹</button>
        <h2 className="cal-title">{year}年{month}月</h2>
        <button className="cal-nav" onClick={nextMonth} aria-label="翌月">›</button>
      </div>

      <div className="calendar-grid">
        {["月","火","水","木","金","土","日"].map((d, i) => (
          <div key={d} className={`cal-dow ${i === 5 ? "sat" : i === 6 ? "sun" : ""}`}>{d}</div>
        ))}
        {cells.map((d, i) => {
          const col = i % 7;
          const events = d ? (calendarData[d] ?? []) : [];
          return (
            <div
              key={i}
              className={[
                "cal-cell",
                !d ? "empty" : "",
                d && isToday(d) ? "today" : "",
                d && isPauseDay(d) ? "cal-pause-day" : "",
                d && isCautionCell(d) ? "cal-caution-day" : "",
                col === 5 ? "sat" : col === 6 ? "sun" : "",
              ].join(" ")}
            >
              {d && (
                <>
                  <span className="cal-day">{d}</span>
                  <div className="cal-events">
                    {isPauseDay(d) && events.length === 0 && (
                      <span className="cal-badge cal-pause-badge">休み</span>
                    )}
                    {isCautionCell(d) && <span className="cal-badge cal-caution-badge">要確認</span>}
                    {events.flatMap((ev, j) =>
                      splitBadgeLabel(ev.label).map((part, k) => (
                        <span key={`${j}-${k}`} className="cal-badge" style={{ background: ev.bg, color: ev.color }}>
                          {part}
                        </span>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* 凡例 */}
      <div className="cal-legend">
        {getGarbageTypes(schedule).filter(({ key }) => schedule[key as keyof AreaSchedule]).map(({ label, short, bg }) => (
          <span key={label} className="cal-legend-item">
            <span className="cal-legend-badge" style={{ background: bg, color: "#fff" }}>{short}</span>
            <span style={{ fontSize: ".8rem", color: "var(--gray-600)" }}>{label}</span>
          </span>
        ))}
        {getExtraTypes(schedule).map(({ key, label, short, bg }) => (
          <span key={key} className="cal-legend-item">
            <span className="cal-legend-badge" style={{ background: bg, color: "#fff" }}>{short}</span>
            <span style={{ fontSize: ".8rem", color: "var(--gray-600)" }}>{label}</span>
          </span>
        ))}
        {/* 休止期間（年末年始）がこの月にあるときだけ */}
        {yearEnd?.pause && cells.some((d) => d !== null && isPauseDay(d)) && (
          <span className="cal-legend-item">
            <span className="cal-legend-badge" style={{ background: "#6b7280", color: "#fff" }}>休み</span>
            <span style={{ fontSize: ".8rem", color: "var(--gray-600)" }}>
              年末年始の休止期間（{pauseRangeText(yearEnd.pause)}）
            </span>
          </span>
        )}
        {/* 要確認の期間（年末年始）がこの月にあるときだけ。期間・曜日はデータから */}
        {yearEnd?.caution && cells.some((d) => d !== null && isCautionCell(d)) && (
          <span className="cal-legend-item cal-legend-caution">
            <span className="cal-legend-badge cal-caution-badge">要確認</span>
            <span style={{ fontSize: ".8rem", color: "var(--gray-600)" }}>
              {isExplicitCautionAdjacent(yearEnd)
                ? `年末年始（${pauseRangeText(yearEnd.caution)}）は通常の収集日を表示していません。公式のお知らせで確認してください`
                : `年末年始（${pauseRangeText(yearEnd.caution)}）は通常と異なる場合があります。公式のお知らせで確認してください`}
            </span>
          </span>
        )}
      </div>
    </div>
  );
}
