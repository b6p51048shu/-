"use client";

// トップページの本体（2026-12-09 に src/app/page.tsx から移した。中身・見た目・操作は以前と同じ）。
//
// 以前は全区市・全エリアの索引（public/data/ward-index.json。約316KB、自治体を増やすと約820KB）を
// ここで import していたため、トップページのクライアント JS に丸ごと入っていた。
// いまは src/app/page.tsx（サーバー側・ビルド時）が索引から区市ごとの要約（slug・地域数・指定袋/粗大ごみの有無）
// だけを作って props で渡し、エリアの一覧は区市を選んだとき（現在地からの検索で区市が分かったとき）に
// /area-index/<区市slug>.json を読む（src/app/area-index/[file]/route.ts がビルド時に書き出す）。
// 読み込み中は「読み込み中…」、失敗したときは区市ページへのリンクで先へ進める。

import RecommerceAd from "@/components/RecommerceAd";
import { useState, useEffect, useRef } from "react";
import regionIndex from "../../public/data/region-index.json";
import wardSlugIndex from "../../public/data/ward-slug-index.json";
import { PREFS, PREF_DISPLAY_ORDER, prefGroupLabel, prefShortName } from "@/lib/prefs";
import type { PrefSlug } from "@/lib/prefs";

/** 区市ごとの要約（src/app/page.tsx が ward-index.json から作る） */
export type WardSummary = {
  slug: string;
  /** 地域の数 */
  count: number;
  has_bags?: boolean;
  has_oversized?: boolean;
};

type Area = { name: string; slug: string };

/** 区市ごとのエリアの一覧を読む（同じ区市は1回だけ。失敗した読み込みは覚えず、次に選んだときに読み直す） */
const areaCache = new Map<string, Promise<Area[]>>();
function loadAreas(wardSlug: string): Promise<Area[]> {
  let p = areaCache.get(wardSlug);
  if (!p) {
    p = fetch(`/area-index/${encodeURIComponent(wardSlug)}.json`).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<Area[]>;
    });
    p.catch(() => areaCache.delete(wardSlug));
    areaCache.set(wardSlug, p);
  }
  return p;
}

// region-index は県階層（例: { Tokyo: { "23区": [...], "多摩地区": [...] } }）
const regionData = regionIndex as Record<string, Record<string, string[]>>;
const wardSlugData = wardSlugIndex as unknown as Record<string, { name: string; pref: string }>;

/** ドロップダウン・対応エリアの表示順（東京→神奈川→千葉→埼玉→あとは prefs.ts に足した順。県が増えたら自動で増える） */
const PREF_ORDER: PrefSlug[] = PREF_DISPLAY_ORDER;

/** 従来の1都3県（この4県だけのときは、対象エリアの文を従来どおりの文にする） */
const LEGACY_PREFS: PrefSlug[] = ["Tokyo", "Kanagawa", "Chiba", "Saitama"];

/** 「今後は〜への対応エリア拡大を検討」に挙げる主要都市（その県を収録したら文から外す） */
const PLANNED_CITIES: { pref: string; city: string }[] = [
  { pref: "Osaka", city: "大阪" },
  { pref: "Aichi", city: "名古屋" },
  { pref: "Fukuoka", city: "福岡" },
];

/** optgroupのラベル。県をまたいで同名になりうる汎用グループ名（23区・市部・町村）だけ県名を前置して曖昧さを解消する */
function groupLabel(pref: PrefSlug, groupName: string): string {
  if (groupName === "23区" || groupName === "市部" || groupName === "町村") {
    return `${prefShortName(pref)}${groupName}`;
  }
  return groupName;
}

/** ward_slug → 所属県slug（不明時は Tokyo にフォールバック） */
function prefOf(wardSlug: string): string {
  return wardSlugData[wardSlug]?.pref ?? "Tokyo";
}

/** 町名の「〇丁目」数字部分を除いたベース名を返す */
function baseTown(s: string): string {
  return s.replace(/[0-9０-９一二三四五六七八九]+丁目.*$/, "").replace(/[0-9０-９]+番地.*$/, "").trim();
}

/** Nominatim の近傍フィールドからエリアを推定する */
function guessArea(areaList: { name: string; slug: string }[], addr: Record<string, string>): { name: string; slug: string } | null {
  const candidates = [
    addr.neighbourhood,
    addr.suburb,
    addr.quarter,
    addr.city_district,
  ].filter(Boolean) as string[];

  for (const cand of candidates) {
    const base = baseTown(cand);
    if (!base) continue;
    const exact = areaList.find((a) => a.name === base || a.name === cand);
    if (exact) return exact;
    const partial = areaList.find((a) => a.name.startsWith(base) || base.startsWith(baseTown(a.name)));
    if (partial) return partial;
  }
  return null;
}

export default function TopPageClient({ wards: wardIndexData }: { wards: Record<string, WardSummary> }) {
  const WARD_NAMES = Object.keys(wardIndexData);
  const [selectedWard, setSelectedWard] = useState("");
  const [selectedAreaSlug, setSelectedAreaSlug] = useState("");
  const [areas, setAreas] = useState<Area[]>([]);
  /** エリアの一覧の読み込み（idle: 区市が未選択 / loading / ready / error） */
  const [areasState, setAreasState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [gpsStatus, setGpsStatus] = useState("");
  const pendingAreaRef = useRef<Area | null>(null);

  /** 区市を選ぶ（エリアの一覧は下の effect で読む）。pendingArea は現在地から推定したエリア */
  const selectWard = (name: string, pendingArea: Area | null = null) => {
    pendingAreaRef.current = pendingArea;
    setSelectedWard(name);
    setSelectedAreaSlug("");
    setAreas([]);
    setAreasState(name && wardIndexData[name] ? "loading" : "idle");
  };

  useEffect(() => {
    if (!selectedWard || !wardIndexData[selectedWard]) return;
    let cancelled = false;
    loadAreas(wardIndexData[selectedWard].slug).then(
      (list) => {
        if (cancelled) return;
        setAreas(list);
        setAreasState("ready");
        if (pendingAreaRef.current) {
          setSelectedAreaSlug(pendingAreaRef.current.slug);
          pendingAreaRef.current = null;
        }
      },
      () => {
        if (!cancelled) setAreasState("error");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [selectedWard, wardIndexData]);

  const handleSearch = () => {
    if (selectedWard && selectedAreaSlug) {
      const wardSlug = wardIndexData[selectedWard].slug;
      window.location.href = `/${prefOf(wardSlug)}/${wardSlug}/${selectedAreaSlug}`;
    } else if (selectedWard) {
      const wardSlug = wardIndexData[selectedWard].slug;
      window.location.href = `/${prefOf(wardSlug)}/${wardSlug}`;
    }
  };

  const handleGPS = () => {
    if (!navigator.geolocation) {
      setGpsStatus("お使いのブラウザはGPSに対応していません");
      return;
    }
    setGpsStatus("現在地を取得中...");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude: lat, longitude: lng } = pos.coords;
        try {
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&accept-language=ja`
          );
          const data = await res.json();
          const addr = data.address || {};
          const city = addr.city || addr.town || addr.county || "";
          const matched = WARD_NAMES.find((w) => city.includes(w));
          if (matched) {
            // エリアの一覧はこの区市のぶんだけ読む（読めなければ区市だけ選んだ状態にする）
            let guessed: Area | null = null;
            try {
              guessed = guessArea(await loadAreas(wardIndexData[matched].slug), addr);
            } catch {
              guessed = null;
            }
            if (guessed) {
              setGpsStatus(`📍 ${matched} ${guessed.name}を検出しました`);
            } else {
              setGpsStatus(`📍 ${matched}を検出しました`);
            }
            selectWard(matched, guessed);
          } else {
            setGpsStatus(`現在地: ${city || "不明"} — 現在対象外のエリアです`);
          }
        } catch {
          setGpsStatus("位置情報の解析に失敗しました");
        }
      },
      () => setGpsStatus("位置情報の取得が拒否されました")
    );
  };

  const wards23 = regionData["Tokyo"]?.["23区"] ?? [];
  const tamaCities = regionData["Tokyo"]?.["多摩地区"] ?? [];

  // ドロップダウン用: 全県をループしてoptgroupを動的生成（ハードコード禁止・新県追加で自動反映）
  const dropdownData = PREF_ORDER.filter((p) => regionData[p]).map((p) => ({
    pref: p,
    groups: Object.entries(regionData[p])
      .map(([groupName, wardNames]) => ({
        key: `${p}-${groupName}`,
        label: groupLabel(p, groupName),
        wards: wardNames.filter((w) => wardIndexData[w]),
      }))
      .filter((g) => g.wards.length > 0),
  })).filter((p) => p.groups.length > 0);

  // 「対応エリア」セクション用: 県ごとの対応自治体数
  const prefLinks = PREF_ORDER.filter((p) => regionData[p]).map((p) => ({
    pref: p,
    name: PREFS[p],
    count: Object.values(regionData[p]).reduce(
      (sum, wardNames) => sum + wardNames.filter((w) => wardIndexData[w]).length,
      0
    ),
  })).filter((p) => p.count > 0);
  const totalMunicipalities = prefLinks.reduce((sum, p) => sum + p.count, 0);
  const countByPref = Object.fromEntries(prefLinks.map((p) => [p.pref, p.count])) as Partial<Record<PrefSlug, number>>;

  // 本文の県名の並び（収録している県だけ。従来の4県だけなら「東京・神奈川・千葉・埼玉」「1都3県」で従来と同じ文）
  const coveredPrefs = prefLinks.map((p) => p.pref);
  const coveredShortNames = coveredPrefs.map((p) => prefShortName(p)).join("・");
  const coveredGroupLabel = prefGroupLabel(coveredPrefs);
  const isLegacyCoverage =
    coveredPrefs.length === LEGACY_PREFS.length && LEGACY_PREFS.every((p) => coveredPrefs.includes(p));
  const plannedCities = PLANNED_CITIES.filter((c) => !(coveredPrefs as string[]).includes(c.pref)).map((c) => c.city);

  return (
    <>
      {/* ── Hero ── */}
      <section className="hero">
        <h1 className="hero-title">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/raccoon.png" className="hero-raccoon" alt="" width={56} height={56} />
          ゴミの日.com
        </h1>
        <p className="hero-sub">{`${coveredShortNames}のごみ収集日・指定ごみ袋を地域別に検索`}</p>

        <div className="search-box">
          <h2>🔍 地域から調べる</h2>
          <div className="form-row">
            <button className="btn btn-gps" onClick={handleGPS}>
              📍 現在地から自動検索
            </button>
            {gpsStatus && <p style={{ fontSize: ".85rem", color: "#374151" }}>{gpsStatus}</p>}

            <div className="form-group">
              <label>区・市を選択</label>
              <select value={selectedWard} onChange={(e) => selectWard(e.target.value)}>
                <option value="">-- 区・市を選択 --</option>
                {dropdownData.map((p) =>
                  p.groups.map((g) => (
                    <optgroup key={g.key} label={g.label}>
                      {g.wards.map((w) => (
                        <option key={w} value={w}>{w}</option>
                      ))}
                    </optgroup>
                  ))
                )}
              </select>
            </div>

            <div className="form-group">
              <label>地域・町名を選択</label>
              <select
                value={selectedAreaSlug}
                onChange={(e) => setSelectedAreaSlug(e.target.value)}
                disabled={!selectedWard || areasState === "loading"}
              >
                <option value="">{areasState === "loading" ? "読み込み中…" : "-- 地域を選択 --"}</option>
                {areas.map((a) => (
                  <option key={a.slug} value={a.slug}>{a.name}</option>
                ))}
              </select>
              {areasState === "error" && wardIndexData[selectedWard] && (
                <p style={{ fontSize: ".85rem", color: "#374151", marginTop: ".35rem" }}>
                  地域の一覧を読み込めませんでした。{" "}
                  <a href={`/${prefOf(wardIndexData[selectedWard].slug)}/${wardIndexData[selectedWard].slug}/`}>
                    {selectedWard}のページから地域を選ぶ →
                  </a>
                </p>
              )}
            </div>

            <button className="btn btn-primary" onClick={handleSearch} disabled={!selectedWard}>
              収集日を確認する →
            </button>

            {selectedWard && wardIndexData[selectedWard] && wardIndexData[selectedWard].has_oversized && (
              <a
                href={`/${prefOf(wardIndexData[selectedWard].slug)}/${wardIndexData[selectedWard].slug}/sodaigomi/`}
                className="search-sodai-link"
              >
                🪑 {selectedWard}の粗大ごみの出し方・申し込み方法を見る →
              </a>
            )}
          </div>
        </div>
      </section>

      {/* ── Ward Grid ── */}
      <div className="container">
        <h2 className="section-title">23区から選ぶ</h2>
        <div className="ward-grid">
          {wards23.filter((w) => wardIndexData[w]).map((ward) => (
            <a
              key={ward}
              href={`/${prefOf(wardIndexData[ward].slug)}/${wardIndexData[ward].slug}/`}
              className="ward-card"
            >
              {ward}
              <div className="ward-card-count">
                {wardIndexData[ward].count}地域
              </div>
            </a>
          ))}
        </div>

        {/* ── 多摩地区グリッド ── */}
        {tamaCities.some((w) => wardIndexData[w]) && (
          <>
            <h2 className="section-title" style={{ marginTop: "2.5rem" }}>多摩地区から選ぶ</h2>
            <div className="ward-grid">
              {tamaCities.filter((w) => wardIndexData[w]).map((city) => (
                <a
                  key={city}
                  href={`/${prefOf(wardIndexData[city].slug)}/${wardIndexData[city].slug}/`}
                  className="ward-card"
                >
                  {city}
                  <div className="ward-card-count">
                    {wardIndexData[city].count}地域
                    {wardIndexData[city].has_bags && (
                      <span className="ward-card-bags" title="指定ごみ袋情報あり"> 🛍️</span>
                    )}
                  </div>
                </a>
              ))}
            </div>
          </>
        )}

        {/* ── 対応エリア（県トップへの導線） ── */}
        <section aria-label="対応エリア">
          <h2 className="section-title" style={{ marginTop: "2.5rem" }}>対応エリア</h2>
          <div className="ward-grid">
            {prefLinks.map((p) => (
              <a key={p.pref} href={`/${p.pref}/`} className="ward-card">
                {p.name}
                <div className="ward-card-count">{p.count}自治体</div>
              </a>
            ))}
          </div>
        </section>

        <RecommerceAd variant="text" />

        {/* ── 粗大ごみ・不用品の導線（お役立ち情報） ── */}
        <section aria-label="粗大ごみ・不用品の処分について">
          <h2 className="section-title" style={{ marginTop: "2.5rem" }}>粗大ごみ・不用品の処分でお困りの方へ</h2>
          <div className="oversized-notice">
            <span className="oversized-notice-icon" aria-hidden="true">🪑</span>
            <div className="oversized-notice-body">
              <p className="oversized-notice-title">粗大ごみは申込制。収集日カレンダーには表示されません</p>
              <p className="oversized-notice-text">
                家具・寝具・自転車などの粗大ごみは、多くの自治体で事前の申し込みが必要で、通常のごみ収集日とは別の扱いです。各区・市のページから、申し込み方法・手数料・受付電話番号を確認できます。
              </p>
              <p className="oversized-notice-text">
                また、戸別収集では原則として申込者が建物の外まで自分で運び出しておく必要があります。タンスやベッド、大型の家電などを運び出すのが難しい場合は、部屋の中から搬出まで対応してくれる不用品回収を利用するという選択肢もあります。費用の目安は下記のガイドでまとめています。
              </p>
              <div className="article-related-links">
                <a href="/guide/funyohin-hiyo/" className="btn btn-outline">不用品回収の費用相場を見る</a>
                <a href="/guide/" className="btn btn-outline">ごみ・不用品のお役立ちガイド</a>
              </div>
            </div>
          </div>
        </section>

        {/* ── FAQ / SEO ── */}
        <section className="faq-section" aria-label="よくある質問">
          <h2 className="section-title">よくある質問</h2>
          <div className="faq-item">
            <p className="faq-q">Q. ゴミの日.comとは？</p>
            <p className="faq-a">{`${coveredShortNames}（${coveredGroupLabel}）のごみ収集日を地域別に検索できる無料サービスです。燃やすごみ・燃やさないごみ・資源ごみ・プラスチックの収集曜日を一覧表示します。多摩地区では指定ごみ袋の種類・価格情報も確認できます。`}</p>
          </div>
          <div className="faq-item">
            <p className="faq-q">Q. GPS機能はどのように使いますか？</p>
            <p className="faq-a">「現在地から自動検索」ボタンを押すと、ブラウザの位置情報を使って現在地の区・市を自動判定します。許可を求めるダイアログが表示されたら「許可」を選んでください。</p>
          </div>
          <div className="faq-item">
            <p className="faq-q">Q. 指定ごみ袋とは何ですか？</p>
            <p className="faq-a">多摩地区の多くの市では、ごみを捨てる際に自治体が指定した専用袋（有料）の使用が義務付けられています。袋の色や価格は市によって異なります。対応市のページでサイズ・価格・販売場所を確認できます。</p>
          </div>
          <div className="faq-item">
            <p className="faq-q">Q. データはいつ更新されますか？</p>
            <p className="faq-a">各区・市の公式サイトに基づき随時更新しています。祝日や年末年始の特別スケジュールは各自治体の公式サイトでご確認ください。</p>
          </div>
          <div className="faq-item">
            <p className="faq-q">Q. 対象エリアはどこですか？</p>
            {isLegacyCoverage ? (
              <p className="faq-a">
                東京都（23区・多摩地区）・神奈川県・千葉県・埼玉県の1都3県、計{totalMunicipalities}自治体
                （東京{countByPref.Tokyo ?? 0}・神奈川{countByPref.Kanagawa ?? 0}・千葉{countByPref.Chiba ?? 0}・埼玉{countByPref.Saitama ?? 0}）
                に対応しています。今後は大阪・名古屋・福岡など主要都市への対応エリア拡大を検討しています。
              </p>
            ) : (
              <p className="faq-a">
                {`${prefLinks.map((p) => (p.pref === "Tokyo" ? `${p.name}（23区・多摩地区）` : p.name)).join("・")}の${coveredGroupLabel}、計${totalMunicipalities}自治体（${prefLinks.map((p) => `${prefShortName(p.pref)}${p.count}`).join("・")}）に対応しています。${plannedCities.length > 0 ? `今後は${plannedCities.join("・")}など主要都市への対応エリア拡大を検討しています。` : "今後も対応エリアの拡大を検討しています。"}`}
              </p>
            )}
          </div>
        </section>
      </div>
    </>
  );
}
