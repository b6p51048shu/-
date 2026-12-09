/**
 * 都道府県の許可リスト（多県対応の基盤）。
 *
 * URL 上の県スラッグ（/Tokyo/... /Kanagawa/...）はこのリストにあるものだけを公開する。
 * 新しい県を追加するときは、ここに追加した上で
 * src/app/{Pref}/ に薄いラッパーページ一式を作る
 * （既存の Kanagawa 等のディレクトリをコピーするだけでよい。実装は共有コンポーネント側にある）。
 *
 * ※ 動的セグメント {pref} 方式ではなく「許可リスト＋県ごとの静的ディレクトリ」方式を採用している。
 *   許可外の県（/Osaka/ 等）はルートが存在しないため自然に 404 になる。
 */
export const PREFS = {
  Tokyo: "東京都",
  Kanagawa: "神奈川県",
  Saitama: "埼玉県",
  Chiba: "千葉県",
  Hyogo: "兵庫県",
  Nara: "奈良県",
  Hokkaido: "北海道",
} as const;

export type PrefSlug = keyof typeof PREFS;

export const PREF_SLUGS = Object.keys(PREFS) as PrefSlug[];

export function isValidPref(s: string): s is PrefSlug {
  return Object.prototype.hasOwnProperty.call(PREFS, s);
}

/** 県スラッグ → 表示名（例: Tokyo → 東京都）。許可外は null */
export function prefName(slug: string): string | null {
  return isValidPref(slug) ? PREFS[slug] : null;
}

// ─────────────────────────────────────────────
// 県の並び・短い名前（2026-12 多県対応）
// 県は scripts/add-pref.mjs で PREFS の末尾に足す。表示側はここから並びを作るので、
// 県が増えたらトップページのプルダウン・「対応エリア」等に自動で増える
// （収録が0の県は呼び出し側でデータを見て出さない）。
// ─────────────────────────────────────────────

/** 従来の表示順（東京→神奈川→千葉→埼玉）。この4県を先に、あとは PREFS に足した順で並べる */
const LEGACY_DISPLAY_ORDER: readonly string[] = ["Tokyo", "Kanagawa", "Chiba", "Saitama"];

/** トップページ等で県を並べる順 */
export const PREF_DISPLAY_ORDER: PrefSlug[] = [
  ...LEGACY_DISPLAY_ORDER.filter(isValidPref),
  ...PREF_SLUGS.filter((s) => !LEGACY_DISPLAY_ORDER.includes(s)),
];

/** 短い県名（東京都→東京、神奈川県→神奈川、大阪府→大阪。北海道はそのまま） */
export function prefShortName(slug: PrefSlug): string {
  const name: string = PREFS[slug];
  return name === "北海道" ? name : name.replace(/[都府県]$/, "");
}

/** 県の集まりの呼び方（例: 東京都・神奈川県・千葉県・埼玉県 → 「1都3県」、北海道と兵庫県が加わると「1都1道4県」） */
export function prefGroupLabel(slugs: PrefSlug[]): string {
  const count = { 都: 0, 道: 0, 府: 0, 県: 0 };
  for (const s of slugs) {
    const name: string = PREFS[s];
    const kind = name === "北海道" ? "道" : (name.slice(-1) as keyof typeof count);
    if (kind in count) count[kind]++;
  }
  return (Object.keys(count) as (keyof typeof count)[])
    .filter((k) => count[k] > 0)
    .map((k) => `${count[k]}${k}`)
    .join("");
}
