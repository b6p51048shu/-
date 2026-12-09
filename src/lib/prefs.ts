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
  Hokkaido: "北海道",
  Aichi: "愛知県",
  Kyoto: "京都府",
  Osaka: "大阪府",
  Hyogo: "兵庫県",
  Nara: "奈良県",
  Fukuoka: "福岡県",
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
// 県は scripts/add-pref.mjs で PREFS に足す（従来の4県のあと、都道府県コードの順の位置に入る）。
// 表示側はここから並びを作るので、県が増えたらトップページのプルダウン・「対応エリア」等に自動で増える
// （収録が0の県は呼び出し側でデータを見て出さない）。
// ─────────────────────────────────────────────

/**
 * 都道府県コード（JIS X 0401）。県の並びを足した順ではなく決まった順にするために使う（2026-12-09）。
 * scripts/add-pref.mjs はこの表に無い slug を足さない（slug の綴りはこの表に合わせる）。
 */
export const PREF_CODES: Readonly<Record<string, number>> = {
  Hokkaido: 1,
  Aomori: 2,
  Iwate: 3,
  Miyagi: 4,
  Akita: 5,
  Yamagata: 6,
  Fukushima: 7,
  Ibaraki: 8,
  Tochigi: 9,
  Gunma: 10,
  Saitama: 11,
  Chiba: 12,
  Tokyo: 13,
  Kanagawa: 14,
  Niigata: 15,
  Toyama: 16,
  Ishikawa: 17,
  Fukui: 18,
  Yamanashi: 19,
  Nagano: 20,
  Gifu: 21,
  Shizuoka: 22,
  Aichi: 23,
  Mie: 24,
  Shiga: 25,
  Kyoto: 26,
  Osaka: 27,
  Hyogo: 28,
  Nara: 29,
  Wakayama: 30,
  Tottori: 31,
  Shimane: 32,
  Okayama: 33,
  Hiroshima: 34,
  Yamaguchi: 35,
  Tokushima: 36,
  Kagawa: 37,
  Ehime: 38,
  Kochi: 39,
  Fukuoka: 40,
  Saga: 41,
  Nagasaki: 42,
  Kumamoto: 43,
  Oita: 44,
  Miyazaki: 45,
  Kagoshima: 46,
  Okinawa: 47,
};

/** 従来の表示順（東京→神奈川→千葉→埼玉）。この4県を先に、あとは都道府県コードの順で並べる */
const LEGACY_DISPLAY_ORDER: readonly string[] = ["Tokyo", "Kanagawa", "Chiba", "Saitama"];

function prefCode(slug: string): number {
  return PREF_CODES[slug] ?? Number.MAX_SAFE_INTEGER;
}

/** トップページ等で県を並べる順（従来の4県のあと、北海道・愛知・京都・大阪・兵庫・奈良・福岡…のように都道府県コードの順） */
export const PREF_DISPLAY_ORDER: PrefSlug[] = [
  ...LEGACY_DISPLAY_ORDER.filter(isValidPref),
  ...PREF_SLUGS.filter((s) => !LEGACY_DISPLAY_ORDER.includes(s)).sort((a, b) => prefCode(a) - prefCode(b)),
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

// ─────────────────────────────────────────────
// 収録している県から作る文（2026-12-09）
// 「東京都ごみ収集日カレンダー」「東京都（23区・多摩地区）の」のような東京だけだった頃の文を、
// 収録している県（区市データが1つ以上ある県）から作る。どの県を収録しているかは呼び出し側が
// data.ts の prefsWithData() で渡す（このファイルはデータを読まない）。
// ─────────────────────────────────────────────

/** 収録している県（区市データのある県）を表示の順に並べる */
export function coveredPrefSlugs(withData: Iterable<string>): PrefSlug[] {
  const set = new Set(withData);
  return PREF_DISPLAY_ORDER.filter((p) => set.has(p));
}

/** 短い県名の並び（例: 「東京・神奈川・千葉・埼玉・北海道・兵庫・奈良」） */
export function prefShortNameList(slugs: PrefSlug[]): string {
  return slugs.map((s) => prefShortName(s)).join("・");
}

/** 県名の並び。東京は「東京都（23区・多摩地区）」（例: 「東京都（23区・多摩地区）・神奈川県・千葉県」） */
export function prefFullNameList(slugs: PrefSlug[]): string {
  return slugs.map((s) => (s === "Tokyo" ? `${PREFS[s]}（23区・多摩地区）` : PREFS[s])).join("・");
}

/** 区市の名前の並びに町・村があれば「市区町村」、無ければ「市区」（県トップの「市区一覧」の呼び方） */
export function municipalityKindLabel(wardNames: string[]): "市区町村" | "市区" {
  return wardNames.some((n) => /[町村]$/.test(n)) ? "市区町村" : "市区";
}
