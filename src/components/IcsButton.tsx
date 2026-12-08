"use client";

import type { AreaSchedule } from "@/lib/data";
import { buildIcs } from "@/lib/ics";

type Props = { wardName: string; areaName: string; schedule: AreaSchedule };

// .ics の中身は src/lib/ics.ts の buildIcs()（収集日の規則は garbageSchedule.ts の isCollectionDay() と共通）。
// 第n曜・隔週（起点日あり）・n日ごと・日付の一覧を、それぞれの周期で書き出す（2026-12-08）。

export default function IcsButton({ wardName, areaName, schedule }: Props) {
  const handleDownload = () => {
    const ics = buildIcs(wardName, areaName, schedule);

    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `gomicale_${wardName}_${areaName}.ics`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <button className="ics-btn" onClick={handleDownload}>
      📅 カレンダーに追加（.ics）
    </button>
  );
}
