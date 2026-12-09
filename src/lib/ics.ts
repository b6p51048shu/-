// エリアの収集日を iCalendar（.ics）にする純粋関数（ファイルI/Oに依存しない。IcsButton から使う）。
//
// 周期は garbageSchedule.ts の isCollectionDay() と同じ規則で書き出す（2026-12-08）:
//   weekly   → FREQ=WEEKLY;BYDAY=MO,TH
//   nth      → FREQ=MONTHLY;BYDAY=2FR,4FR（月ごとの第n曜）
//   biweekly → FREQ=WEEKLY;INTERVAL=2;BYDAY=..;WKST=<anchorの曜日>（anchor がある場合だけ）
//   cycle    → FREQ=DAILY;INTERVAL=<interval>
//   dates    → 日付ごとに個別の予定
//   biweekly（anchor なし）・unknown は書き出さない。
// 1回目（DTSTART）は「明日以降、かつ from 以降」で最初の収集日（従来も翌日以降の最初の該当曜日だった）。
// 休止期間（年末年始。2026-12-09 追加）: 繰り返しの予定は、期間内の回を EXDATE で除く。1回目も期間内なら飛ばす。
// dates（日付の一覧）は公式の日付なので、期間内でもそのまま書き出す（isCollectionDay と同じ規則）。
// except（除く日。2026-12-09）: 繰り返しの予定の回を EXDATE で除く（休止期間の回と1つの EXDATE にまとめる。重ならない）。
// also（足す日。2026-12-09）: 繰り返しの予定に入らない日（決まりで当たらない日）を、日付ごとの予定として足す。
// except・also の無いデータでは、書き出す中身は従来と同じ。
//
// 時刻は日本時間 8:00〜9:00。以前は UTC（…Z）で書いていたが、8:00 JST は UTC では前日 23:00 になり、
// 「第2金曜」のような曜日つきの規則が UTC の曜日（木曜）で展開されて1日ずれるため、
// TZID=Asia/Tokyo で書く（VTIMEZONE を同梱）。題名・説明文は従来どおり。
import type { AreaSchedule, ParsedSchedule } from "./data";
import {
  addDaysYMD,
  dayOfWeekYMD,
  diffDaysYMD,
  getDatedExtras,
  isCollectionDay,
  isScheduleDeterminable,
  jstToday,
  matchesRule,
  nextCollectionOnOrAfter,
  parseISODate,
  type PausePeriod,
  type YMD,
} from "./garbageSchedule";

const ICS_BYDAY = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

const VTIMEZONE_TOKYO = [
  "BEGIN:VTIMEZONE",
  "TZID:Asia/Tokyo",
  "BEGIN:STANDARD",
  "DTSTART:19700101T000000",
  "TZOFFSETFROM:+0900",
  "TZOFFSETTO:+0900",
  "TZNAME:JST",
  "END:STANDARD",
  "END:VTIMEZONE",
].join("\r\n");

function icsLocal(ymd: YMD, hour: number): string {
  return `${ymd.y}${String(ymd.m).padStart(2, "0")}${String(ymd.d).padStart(2, "0")}T${String(hour).padStart(2, "0")}0000`;
}

/** 周期ごとの RRULE（dates・判定できない型は null） */
export function rruleFor(parsed: ParsedSchedule): string | null {
  if (!isScheduleDeterminable(parsed)) return null;
  const sortedDays = (days: number[]) => [...new Set(days)].sort((a, b) => a - b);
  switch (parsed.type) {
    case "weekly":
      return `FREQ=WEEKLY;BYDAY=${sortedDays(parsed.days).map((d) => ICS_BYDAY[d]).join(",")}`;
    case "nth": {
      const weeks = [...new Set(parsed.weeks)].sort((a, b) => a - b);
      const byday = sortedDays(parsed.days).flatMap((d) => weeks.map((w) => `${w}${ICS_BYDAY[d]}`));
      return `FREQ=MONTHLY;BYDAY=${byday.join(",")}`;
    }
    case "biweekly": {
      // 「anchor から始まる7日間」を2週ごとに繰り返す規則なので、週の始まり(WKST)を anchor の曜日にそろえる
      const anchor = parseISODate(parsed.anchor)!;
      return `FREQ=WEEKLY;INTERVAL=2;BYDAY=${sortedDays(parsed.days).map((d) => ICS_BYDAY[d]).join(",")};WKST=${ICS_BYDAY[dayOfWeekYMD(anchor)]}`;
    }
    case "cycle":
      return `FREQ=DAILY;INTERVAL=${parsed.interval}`;
    default:
      return null;
  }
}

/**
 * 繰り返しの予定のうち、出さない回（first 以降。EXDATE に書く日）:
 * 決まり（RRULE）では当たるが、休止期間・except で isCollectionDay が「収集なし」にする日。
 * 調べる範囲は first から「休止期間の終わり」と「except の最後の日」の遅いほうまで（どちらも無ければ無し）。
 * except・also の無いデータでは、従来どおり「休止期間の中の決まりの回」だけになる。
 */
function skippedOccurrences(parsed: ParsedSchedule, first: YMD, pause: PausePeriod | null | undefined): YMD[] {
  const ends = [parseISODate(pause?.to), ...(parsed.except ?? []).map((s) => parseISODate(s))].filter(
    (d): d is YMD => d !== null,
  );
  if (ends.length === 0) return [];
  const last = ends.reduce((a, b) => (diffDaysYMD(a, b) >= 0 ? a : b));
  const out: YMD[] = [];
  for (let day = first; diffDaysYMD(last, day) >= 0; day = addDaysYMD(day, 1)) {
    if (matchesRule(parsed, day) && !isCollectionDay(parsed, day, pause)) out.push(day);
  }
  return out;
}

/** 繰り返しの1回目: start 以降で、決まりで当たり、かつ出す日（also の日は RRULE に合わないので1回目にしない） */
function firstRuleOccurrence(parsed: ParsedSchedule, start: YMD, pause: PausePeriod | null | undefined): YMD | null {
  for (let i = 0; i <= 400; i++) {
    const day = addDaysYMD(start, i);
    if (matchesRule(parsed, day) && isCollectionDay(parsed, day, pause)) return day;
  }
  return null;
}

/** 書き出しの起点（明日、from が後ならその日） */
function startDate(parsed: ParsedSchedule, today: YMD): YMD {
  const tomorrow = addDaysYMD(today, 1);
  const from = parseISODate(parsed.from);
  return from && diffDaysYMD(from, tomorrow) > 0 ? from : tomorrow;
}

/** 1品目ぶんの VEVENT（書き出さない型なら空配列） */
export function buildEvents(
  parsed: ParsedSchedule | undefined,
  summary: string,
  description: string,
  today: YMD,
  pause?: PausePeriod | null,
): string[] {
  if (!parsed || !isScheduleDeterminable(parsed)) return [];
  const start = startDate(parsed, today);
  const vevent = (day: YMD, rrule: string | null, exdates: YMD[] = []) =>
    [
      "BEGIN:VEVENT",
      `SUMMARY:${summary}`,
      `DTSTART;TZID=Asia/Tokyo:${icsLocal(day, 8)}`,
      `DTEND;TZID=Asia/Tokyo:${icsLocal(day, 9)}`,
      `DESCRIPTION:${description}`,
      ...(rrule ? [`RRULE:${rrule}`] : []),
      // 休止期間（年末年始）に当たる回を除く。時刻は DTSTART と同じ日本時間 8:00
      ...(exdates.length > 0 ? [`EXDATE;TZID=Asia/Tokyo:${exdates.map((d) => icsLocal(d, 8)).join(",")}`] : []),
      "END:VEVENT",
    ].join("\r\n");

  // also（足す日）: 公式の日付なので、start（明日）以降なら from より前でも書き出す
  const alsoDays = (parsed.also ?? [])
    .map((s) => parseISODate(s))
    .filter((d): d is YMD => d !== null && diffDaysYMD(d, addDaysYMD(today, 1)) >= 0);

  if (parsed.type === "dates") {
    const days = [...new Set([...parsed.dates, ...(parsed.also ?? [])])]
      .map((s) => parseISODate(s))
      .filter(
        (d): d is YMD =>
          d !== null && isCollectionDay(parsed, d) && (diffDaysYMD(d, start) >= 0 || alsoDays.some((a) => diffDaysYMD(a, d) === 0)),
      )
      .sort((a, b) => diffDaysYMD(a, b));
    return days.map((d) => vevent(d, null));
  }

  const rrule = rruleFor(parsed);
  if (!rrule) return [];
  // 1回目は休止期間・except を飛ばした最初の決まりの回。周期は anchor・曜日で決まるので、1回目を後ろへずらしても規則は変わらない
  // （except・also の無いデータでは nextCollectionOnOrAfter と同じ日）
  const first =
    parsed.except === undefined && parsed.also === undefined
      ? nextCollectionOnOrAfter(parsed, start, pause, 400)
      : firstRuleOccurrence(parsed, start, pause);
  const events = first ? [vevent(first, rrule, skippedOccurrences(parsed, first, pause))] : [];
  // also の日のうち、繰り返しの予定に入らない日（決まりで当たらない・1回目より前）は1日だけの予定にする
  for (const d of alsoDays) {
    const inRule = first !== null && matchesRule(parsed, d) && diffDaysYMD(d, first) >= 0;
    if (!inRule) events.push(vevent(d, null));
  }
  return events;
}

/** エリアの .ics 全文 */
export function buildIcs(
  wardName: string,
  areaName: string,
  schedule: AreaSchedule,
  now: number = Date.now(),
  pause?: PausePeriod | null,
): string {
  const today = jstToday(now);
  const events: string[] = [];
  // 種別名は labels 優先（千葉市の plastic=古紙・布類 等）。labels 無しの区市は従来と同一
  // 対象の品目は従来どおり（燃やす・燃やさない・資源・プラスチックの4つ）
  const entries: { label: string; value: string; parsed: ParsedSchedule | undefined }[] = [
    { label: `${schedule.labels?.burnable ?? "燃やすごみ"}収集`, value: schedule.burnable, parsed: schedule.burnable_parsed },
    { label: `${schedule.labels?.unburnable ?? "燃やさないごみ"}収集`, value: schedule.unburnable ?? "", parsed: schedule.unburnable_parsed },
    { label: `${schedule.labels?.recyclable ?? "資源ごみ"}収集`, value: schedule.recyclable ?? "", parsed: schedule.recyclable_parsed },
    { label: `${schedule.labels?.plastic ?? "プラスチック"}収集`, value: schedule.plastic ?? "", parsed: schedule.plastic_parsed },
    // 追加の品目（extras）のうち parsed があるもの（2026-12。extras が無い区市は従来と同一）
    ...getDatedExtras(schedule).map((e) => ({ label: `${e.label}収集`, value: e.value, parsed: e.parsed })),
  ].filter((e) => e.value);

  for (const { label, value, parsed } of entries) {
    events.push(
      ...buildEvents(parsed, `${label}（${areaName}）`, `${wardName} ${areaName}の${label}\\n収集日: ${value}`, today, pause),
    );
  }

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ゴミの日.com//GOMINOHI//JA",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    VTIMEZONE_TOKYO,
    ...events,
    "END:VCALENDAR",
  ].join("\r\n");
}
