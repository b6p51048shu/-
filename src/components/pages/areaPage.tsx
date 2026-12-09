// 地域ページ（日本語）の共有実装。
// 各県ディレクトリ（src/app/{Pref}/[ward]/[area]/page.tsx）から createAreaPage(pref) で生成する。
// 東京のみのデータ状態でも従来の /Tokyo/... と同一出力になること（P0受け入れ条件）。

import RecommerceAd from "@/components/RecommerceAd";
import type { Metadata } from "next";
import { getWardBySlug, getAreaBySlug } from "@/lib/data";
import type { AreaSchedule } from "@/lib/data";
import IcsButton from "@/components/IcsButton";
import GarbageCalendar from "@/components/GarbageCalendar";
import BagsPanel from "@/components/BagsPanel";
import SourceNote from "@/components/SourceNote";
import TodayTomorrow from "@/components/TodayTomorrow";
import YearEndBanner from "@/components/YearEndBanner";
import { getYearEndInfo } from "@/lib/nenmatsu";
import { breadcrumbJsonLd, nearbyAreas } from "@/lib/jsonld";
import { formatISODate, garbageLabel, getUndeterminedBiweeklyKeys, jstToday } from "@/lib/garbageSchedule";
import { notFound } from "next/navigation";
import type { PrefSlug } from "@/lib/prefs";

type Props = { params: Promise<{ ward: string; area: string }> };

/** 「火曜日・金曜日」→「火・金」のように曜日文字だけ抽出して短縮する */
function shortDays(s: string): string {
  // 「曜日」「曜」を先に除去してから1文字マッチ（「火曜日」の"日"を誤検出しない）
  const normalized = s.replace(/曜日/g, "").replace(/曜/g, "");
  const matches = normalized.match(/[月火水木金土日]/g);
  return matches ? [...new Set(matches)].join("・") : s;
}

const SCHEDULE_DEFAULTS = [
  { key: "burnable" as const, label: "燃やすごみ", icon: "🔥", color: "#ef4444" },
  { key: "unburnable" as const, label: "燃やさないごみ", icon: "🧊", color: "#3b82f6" },
  { key: "recyclable" as const, label: "資源ごみ", icon: "♻️", color: "#10b981" },
  { key: "plastic" as const, label: "プラスチック", icon: "🛍️", color: "#8b5cf6" },
  { key: "pet" as const, label: "ペットボトル", icon: "🍾", color: "#f59e0b" },
  { key: "oversized" as const, label: "粗大ごみ", icon: "🪑", color: "#6b7280" },
];

function getScheduleItems(schedule: AreaSchedule) {
  return SCHEDULE_DEFAULTS.map((def) => {
    const customLabel = def.key !== "oversized"
      ? schedule.labels?.[def.key as keyof NonNullable<AreaSchedule["labels"]>]
      : undefined;
    return customLabel ? { ...def, label: customLabel } : def;
  });
}

export function createAreaPage(pref: PrefSlug) {
  async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { ward: wardSlug, area: areaSlug } = await params;
    const found = await getAreaBySlug(wardSlug, areaSlug);
    if (!found || found.pref !== pref) return {};

    const { wardName, schedule } = found;
    const burnable = schedule.burnable ? shortDays(schedule.burnable) : "";
    // 種別名は labels 優先（千葉市の plastic=古紙・布類 等）。labels 無しの区市は従来と同一文字列
    const titleSuffix = burnable ? `（${schedule.labels?.burnable ?? "燃やすごみ"}: ${burnable}）` : "";

    const parts = [
      schedule.burnable && `${schedule.labels?.burnable ?? "燃やすごみ"}: ${schedule.burnable}`,
      schedule.unburnable && `${schedule.labels?.unburnable ?? "燃やさないごみ"}: ${schedule.unburnable}`,
      schedule.recyclable && `${schedule.labels?.recyclable ?? "資源"}: ${schedule.recyclable}`,
      schedule.plastic && `${schedule.labels?.plastic ?? "プラスチック"}: ${schedule.plastic}`,
    ].filter(Boolean);

    return {
      title: `${wardName} ${schedule.area}のごみ収集日カレンダー${titleSuffix}`,
      description: `${wardName} ${schedule.area}のごみ収集スケジュール。${parts.join("、")}。`,
      alternates: {
        canonical: `/${pref}/${wardSlug}/${areaSlug}/`,
        languages: {
          ja: `/${pref}/${wardSlug}/${areaSlug}/`,
          "x-default": `/${pref}/${wardSlug}/${areaSlug}/`,
        },
      },
      openGraph: {
        title: `${wardName} ${schedule.area}のごみ収集日カレンダー${titleSuffix} | ゴミの日.com`,
        description: `${parts.join("、")}`,
      },
    };
  }

  async function Page({ params }: Props) {
    const { ward: wardSlug, area: areaSlug } = await params;
    const found = await getAreaBySlug(wardSlug, areaSlug);

    if (!found || found.pref !== pref) notFound();

    const { wardName, schedule } = found;
    const wardInfo = (await getWardBySlug(wardSlug))?.info;
    const areaName = schedule.area;

    const areas = wardInfo?.areas ?? [];
    const currentIdx = areas.findIndex((a) => a.slug === areaSlug);
    const prevArea = currentIdx > 0 ? areas[currentIdx - 1] : null;
    const nextArea = currentIdx < areas.length - 1 ? areas[currentIdx + 1] : null;
    const nearby = nearbyAreas(areas, areaSlug);

    const scheduleItems = getScheduleItems(schedule);

    // 収集曜日データが1つも無い地域（地区番号制などで固定曜日を持たない自治体）
    // この場合はカレンダーを描画せず、公式の収集日案内ページへ誘導する
    const hasAnySchedule = (["burnable","unburnable","recyclable","plastic","pet","oversized"] as const).some(
      (k) => typeof schedule[k] === "string" && (schedule[k] as string).trim() !== ""
    ) || (schedule.extras ?? []).some((e) => (e.value ?? "").trim() !== "");

    // 追加の品目（extras。2026-12）。表にはすべて出し、今日/明日・カレンダー・ics には parsed があるものだけ出る。
    // title・description・JSON-LD には入れない。extras の無い区市（既存の105自治体）は何も出ない。
    const extras = (schedule.extras ?? []).filter((e) => (e.value ?? "").trim() !== "");

    // unknown_parsed があれば公式URLリンクを表示するか判定
    const hasUnknown = (["burnable","unburnable","recyclable","plastic","pet"] as const).some(
      (k) => (schedule[`${k}_parsed` as keyof AreaSchedule] as { type?: string } | undefined)?.type === "unknown"
    );

    // 起点日(anchor)の無い隔週の品目。収集する週が分からないので今日/明日・カレンダー・ics には出さず、
    // 公式の収集カレンダーで確かめるよう案内の1行を出す（unknown と同じく公式URLへのリンクつき）
    const undeterminedBiweeklyLabels = getUndeterminedBiweeklyKeys(schedule).map((k) => garbageLabel(schedule, k));

    // 年末年始（2026-12-09）: 年末年始データから、この区市の休止期間・公式URL・題名・確認日・使ってよいかだけを取り出して
    // クライアントの部品（帯・今日/明日・カレンダー・.ics）へ渡す。データ全体はクライアントへ渡さない
    const yearEnd = getYearEndInfo(wardSlug, wardName, pref, wardInfo?.info_url);

    const jsonLd = {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: scheduleItems
        .filter(({ key }) => schedule[key])
        .map(({ label, key }) => ({
          "@type": "Question",
          name: `${wardName} ${areaName}の${label}は何曜日ですか？`,
          acceptedAnswer: {
            "@type": "Answer",
            text: `${wardName} ${areaName}の${label}は${schedule[key]}です。`,
          },
        })),
    };

    const breadcrumbLd = breadcrumbJsonLd([
      { name: "ホーム", path: "/" },
      { name: wardName, path: `/${pref}/${wardSlug}/` },
      { name: areaName, path: `/${pref}/${wardSlug}/${areaSlug}/` },
    ]);

    return (
      <>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd) }}
        />
        <div className="container-narrow">
          <nav className="breadcrumb" aria-label="パンくず">
            <a href="/">ホーム</a>
            <span><a href={`/${pref}/${wardSlug}/`}>{wardName}</a></span>
            <span>{areaName}</span>
          </nav>

          <h1 className="area-page-title">
            {areaName}のごみ収集日カレンダー
            <span className="area-page-ward">{wardName}</span>
          </h1>

          {/* エリアの範囲（町名・番地・自治会の一覧など。データにある区市だけ） */}
          {schedule.area_detail && (
            <p
              className="area-detail"
              style={{ color: "var(--gray-600)", fontSize: ".9rem", lineHeight: 1.8, margin: "0 0 1.25rem", overflowWrap: "anywhere", wordBreak: "normal" }}
            >
              このエリアの範囲: {schedule.area_detail}
            </p>
          )}

          {/* 年末年始のお知らせの帯（ブラウザの今日で出し分け。季節の外は何も出さない） */}
          <YearEndBanner info={yearEnd} />

          {/* 収集日データが無い地域：公式の収集日案内へ誘導 */}
          {!hasAnySchedule && (
            <div className="noschedule-notice">
              <span className="noschedule-notice-icon" aria-hidden="true">🗑️</span>
              <div className="noschedule-notice-body">
                <p className="noschedule-notice-title">この地域の収集日はカレンダー未対応です</p>
                <p className="noschedule-notice-text">
                  {wardName}は収集地区ごとに収集曜日が分かれており、当サイトのカレンダーには未収録です。
                  お住まいの地区の正確な収集日は、{wardName}公式の収集日案内でご確認ください。
                </p>
                {wardInfo?.info_url && (
                  <a href={wardInfo.info_url} target="_blank" rel="noopener noreferrer" className="noschedule-notice-link">
                    {wardName}の収集日カレンダー（公式）→
                  </a>
                )}
              </div>
            </div>
          )}

          {/* 今日・明日のごみ（収集日データがある場合のみ）。
              静的エクスポートではビルド時の「今日」で固定されてしまうため、
              ブラウザ側でJSTの今日/明日を算出するクライアントコンポーネントに切り出している。 */}
          {hasAnySchedule && (
          <>
          <TodayTomorrow schedule={schedule} yearEnd={yearEnd} />

          {/* 隔週（起点日なし）の案内 */}
          {undeterminedBiweeklyLabels.length > 0 && (
            <div className="unknown-notice">
              <span>📋 </span>
              <span>{undeterminedBiweeklyLabels.join("・")}は隔週のため、収集する週は公式の収集カレンダーで確認してください。</span>
              {wardInfo?.info_url && (
                <a href={wardInfo.info_url} target="_blank" rel="noopener noreferrer" className="unknown-notice-link">
                  {wardName}公式サイトで確認 →
                </a>
              )}
            </div>
          )}

          {/* 収集日要問い合わせ通知 */}
          {hasUnknown && wardInfo?.info_url && (
            <div className="unknown-notice">
              <span>📋 </span>
              <span>このエリアの一部収集スケジュールは固定曜日がなく、カレンダーに表示されません。</span>
              <a href={wardInfo.info_url} target="_blank" rel="noopener noreferrer" className="unknown-notice-link">
                {wardName}公式サイトで確認 →
              </a>
            </div>
          )}

          {/* カレンダービュー */}
          <GarbageCalendar wardName={wardName} areaName={areaName} schedule={schedule} builtOn={formatISODate(jstToday())} yearEnd={yearEnd} />

          {/* カレンダー同期 */}
          <IcsButton wardName={wardName} areaName={areaName} schedule={schedule} yearEnd={yearEnd} />

          {/* 品目ごとの収集日の表（追加の品目 extras がある区市だけ。5つの枠の下に extras の行を足す） */}
          {extras.length > 0 && (
            <section style={{ margin: "2rem 0" }}>
              <h2 className="section-title">{areaName}の品目ごとの収集日</h2>
              <div className="price-table-wrap">
                <table className="price-table">
                  <tbody>
                    {scheduleItems
                      .filter(({ key }) => key !== "oversized" && schedule[key])
                      .map(({ key, label }) => (
                        <tr key={key}>
                          <th scope="row">{label}</th>
                          <td>{schedule[key]}</td>
                        </tr>
                      ))}
                    {extras.map((e, i) => (
                      <tr key={`extra-${i}`}>
                        <th scope="row">{e.label}</th>
                        <td>{e.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          </>
          )}

          {/* 指定ごみ袋情報（あれば表示） */}
          {wardInfo?.bags && <BagsPanel bags={wardInfo.bags} />}

          {/* 粗大ごみ案内（詳細ページがあれば内部リンク、なければ公式リンク） */}
          {(wardInfo?.oversized_detail || wardInfo?.oversized_url) && (
            <div className="oversized-notice">
              <span className="oversized-notice-icon" aria-hidden="true">🪑</span>
              <div className="oversized-notice-body">
                <p className="oversized-notice-title">粗大ごみの出し方</p>
                <p className="oversized-notice-text">
                  {/* 粗大ごみのページ（/sodaigomi/）がある区市だけ「まとめています」。無い区市は公式サイトへのリンクだけなので、そう書く（2026-12-09）。
                      静的HTMLの文字の塊を従来と同じにするため、区市名のあとを1つの文字列にしている */}
                  {wardName}
                  {`の粗大ごみは事前の申し込みが必要な場合が多く、収集日カレンダーには表示されません。${
                    wardInfo?.oversized_detail ? "申し込み方法・手数料・注意点をまとめています。" : "申し込み方法・手数料は、公式サイトで確認できます。"
                  }`}
                </p>
                {wardInfo?.oversized_detail ? (
                  <a href={`/${pref}/${wardSlug}/sodaigomi/`} className="oversized-notice-link">
                    {wardName}の粗大ごみの出し方を見る →
                  </a>
                ) : (
                  <a href={wardInfo!.oversized_url} target="_blank" rel="noopener noreferrer" className="oversized-notice-link">
                    {wardName}の粗大ごみ申し込み（公式）→
                  </a>
                )}
              </div>
            </div>
          )}

          {/* 粗大ごみの案内先が無い区市（oversized_url も oversized_detail も無い。例: 柏市は地域で申込先が違う）:
              ページは作らず、公式サイトでの確認に倒す。既存の105自治体はどれかを持っているので出ない */}
          {!wardInfo?.oversized_detail && !wardInfo?.oversized_url && wardInfo?.info_url && (
            <div className="oversized-notice">
              <span className="oversized-notice-icon" aria-hidden="true">🪑</span>
              <div className="oversized-notice-body">
                <p className="oversized-notice-title">粗大ごみの出し方</p>
                <p className="oversized-notice-text">
                  {wardName}の粗大ごみは事前の申し込みが必要な場合が多く、収集日カレンダーには表示されません。申し込み先・手数料は{wardName}の公式サイトで確認してください。
                </p>
                <a href={wardInfo.info_url} target="_blank" rel="noopener noreferrer" className="oversized-notice-link">
                  {wardName}公式サイトで確認 →
                </a>
              </div>
            </div>
          )}

          {/* FAQ テキスト (SEO) — 収集日データがある場合のみ */}
          {hasAnySchedule && (
          <section className="faq-section">
            <h2 className="section-title">よくある質問</h2>
            {scheduleItems.filter(({ key }) => schedule[key]).map(({ key, label }) => (
              <div key={key} className="faq-item">
                <p className="faq-q">Q. {wardName} {areaName}の{label}は何曜日ですか？</p>
                <p className="faq-a">{wardName} {areaName}の{label}は<strong>{schedule[key]}</strong>です。</p>
              </div>
            ))}
          </section>
          )}

          {/* ごみ出しの基本（エリア固有テキスト） */}
          {hasAnySchedule && (
            <section style={{ margin: "2rem 0" }}>
              <h2 className="section-title">{areaName}（{wardName}）のごみ出しの基本</h2>
              <p style={{ lineHeight: 1.9, marginBottom: "1rem" }}>
                {wardName}{areaName}のごみ収集は、
                {scheduleItems
                  .filter(({ key }) => schedule[key])
                  .map(({ label, key }) => `${label}が${schedule[key]}`)
                  .join("、")}
                です。
                {schedule.collection_note
                  ? `${schedule.collection_note}出す時間・場所の詳細は${wardName}の公式案内をご確認ください。`
                  : "収集日の朝、決められた時間まで（多くの自治体で朝8時まで）に所定の場所へ出してください。"}
                祝日の収集有無や年末年始の特別スケジュールは自治体により異なるため、
                時期によっては{wardName}の公式案内もあわせてご確認ください。
              </p>
              <ul style={{ paddingLeft: "1.4rem", lineHeight: 2 }}>
                <li>
                  {/* 指定袋のデータが無い区市では「指定袋はありません」と言い切らない（有料の指定袋がある市でも
                      データ未整備のことがある）。required: false のデータがあるときだけ「ありません」と書く。 */}
                  {wardInfo?.bags?.required
                    ? `${wardName}では指定収集袋を使用します。袋の種類・購入場所は上記の指定袋情報をご覧ください。`
                    : wardInfo?.bags && wardInfo.bags.required === false
                      ? `${wardName}では中身の見える透明・半透明の袋で出せます（指定袋はありません）。`
                      : `ごみ袋の決まり（指定袋の有無や種類）は自治体ごとに違います。${wardName}の公式案内で確認してください。`}
                </li>
                <li>
                  {/* 粗大ごみの大きさの基準は自治体ごとに違う（30cm・50cm・90cm・指定袋に入らないもの等）ので、
                      区市のデータにある定義を出す。無いときは数字を書かない。 */}
                  {wardInfo?.oversized_detail?.definition
                    ? `${wardName}の粗大ごみは「${wardInfo.oversized_detail.definition}」です。多くの場合、事前の申し込みが必要です`
                    : "大型のごみは「粗大ごみ」となり、多くの場合、事前の申し込みが必要です。大きさの基準は自治体ごとに違います"}
                  {wardInfo?.oversized_detail ? (
                    <>（<a href={`/${pref}/${wardSlug}/sodaigomi/`}>{wardName}の粗大ごみの出し方</a>）</>
                  ) : null}
                  。
                </li>
                <li>
                  テレビ・冷蔵庫・洗濯機・エアコンの家電4品目とパソコンは、法律により自治体では収集されません。
                  処分方法は<a href="/items/">品目別の捨て方</a>で確認できます。
                </li>
              </ul>
            </section>
          )}

          {/* 宅配買取の広告枠（2026-11-01 全ページ設置の方針。テキストリンクのみ） */}
          <RecommerceAd variant="text" />

          {/* 出典・データ確認時期（E-E-A-T表示） */}
          <SourceNote
            entityName={wardName}
            infoUrl={wardInfo?.info_url}
            oversizedUrl={wardInfo?.oversized_url}
            dataChecked={wardInfo?.data_checked}
            sourceCredit={wardInfo?.source_credit}
          />

          {/* 同じ区の近隣エリア（内部リンク） */}
          {nearby.length > 0 && (
            <section style={{ marginTop: "2rem" }}>
              <h2 className="section-title">{wardName}の他のエリア</h2>
              <div className="area-list">
                {nearby.map((a) => (
                  <a key={a.slug} href={`/${pref}/${wardSlug}/${a.slug}/`} className="area-link">
                    {a.area}
                  </a>
                ))}
              </div>
            </section>
          )}

          {/* 前後ナビゲーション */}
          <div style={{ display: "flex", gap: "1rem", marginTop: "2rem", flexWrap: "wrap" }}>
            {prevArea && (
              <a href={`/${pref}/${wardSlug}/${prevArea.slug}/`} className="btn btn-outline">
                ← {prevArea.area}
              </a>
            )}
            <a href={`/${pref}/${wardSlug}/`} className="btn btn-outline">
              {wardName}一覧
            </a>
            {nextArea && (
              <a href={`/${pref}/${wardSlug}/${nextArea.slug}/`} className="btn btn-outline">
                {nextArea.area} →
              </a>
            )}
          </div>
        </div>
      </>
    );
  }

  return { generateMetadata, Page };
}
