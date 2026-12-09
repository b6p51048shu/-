// 区市ごとのエリアの索引（トップページの「地域・町名を選択」と現在地からの検索で、区市を選んだときに初めて読む）。2026-12-09 追加。
//
// 以前はトップページのクライアント JS に public/data/ward-index.json（全区市・全エリア。約316KB、
// 自治体を増やすと約820KB）が丸ごと入っていた。ここで区市ごとの小さな JSON に分けて、ビルド時に
// out/area-index/<区市slug>.json として書き出す（静的エクスポートの Route Handler。サーバーでは動かない）。
//
// ファイル数は区市の数と同じ（2026-12 時点で105、自治体を増やして約163）。静的ファイルの上限20,000の中で、
// 区市ごとに分けるのは最大200個までとする（超えたらビルドを止める。超えそうなら県ごとのファイルに切り替える）。
// 中身は [{ name, slug }]（ward-index.json の areas と同じ形・同じ順）。

import { readFileSync } from "node:fs";
import { join } from "node:path";

export const dynamic = "force-static";
export const dynamicParams = false;

type WardIndexEntry = { slug: string; areas: { name: string; slug: string }[] };

/** 区市ごとのファイルの上限（静的ファイルの数を増やしすぎない） */
const MAX_FILES = 200;

let _bySlug: Map<string, WardIndexEntry> | null = null;
function bySlug(): Map<string, WardIndexEntry> {
  if (_bySlug) return _bySlug;
  const raw = JSON.parse(
    readFileSync(join(process.cwd(), "public", "data", "ward-index.json"), "utf-8"),
  ) as Record<string, WardIndexEntry>;
  _bySlug = new Map(Object.values(raw).map((w) => [w.slug, w]));
  if (_bySlug.size > MAX_FILES) {
    throw new Error(
      `area-index: 区市が ${_bySlug.size} あり、区市ごとのファイルの上限 ${MAX_FILES} を超えます。県ごとのファイルに切り替えてください。`,
    );
  }
  return _bySlug;
}

export function generateStaticParams(): { file: string }[] {
  return [...bySlug().keys()].map((slug) => ({ file: `${slug}.json` }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const entry = bySlug().get(file.replace(/\.json$/, ""));
  if (!entry) return new Response("Not Found", { status: 404 });
  return Response.json(entry.areas.map((a) => ({ name: a.name, slug: a.slug })));
}
