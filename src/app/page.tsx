// トップページ（2026-12-09 にサーバー部品へ変更。表示と操作は src/components/TopPageClient.tsx で以前と同じ）。
//
// 全区市・全エリアの索引（public/data/ward-index.json）はここ（ビルド時）だけで読み、
// クライアントへは区市ごとの要約（slug・地域数・指定袋/粗大ごみの有無）だけを渡す。
// エリアの一覧は、区市を選んだときに /area-index/<区市slug>.json を読む（src/app/area-index/[file]/route.ts）。

import TopPageClient, { type WardSummary } from "@/components/TopPageClient";
import wardIndex from "../../public/data/ward-index.json";

type WardIndexEntry = {
  slug: string;
  areas: { name: string; slug: string }[];
  has_bags?: boolean;
  has_oversized?: boolean;
};

export default function TopPage() {
  const wards: Record<string, WardSummary> = Object.fromEntries(
    Object.entries(wardIndex as Record<string, WardIndexEntry>).map(([name, w]) => [
      name,
      {
        slug: w.slug,
        count: w.areas.length,
        ...(w.has_bags ? { has_bags: true } : {}),
        ...(w.has_oversized ? { has_oversized: true } : {}),
      },
    ]),
  );
  return <TopPageClient wards={wards} />;
}
