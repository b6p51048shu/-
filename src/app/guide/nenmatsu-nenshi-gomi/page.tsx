import type { Metadata } from "next";
import RecommerceAd from "@/components/RecommerceAd";
import { regionIndex, wardEntryByName } from "@/lib/data";
import { guideContent } from "@/lib/articleContent";
import {
  getNenmatsuData,
  scheduleParts,
  sourceLabel,
  fmtYmdJa,
  seasonYears,
  NENMATSU_PAGE_PATH,
  type NenmatsuWard,
} from "@/lib/nenmatsu";

// 年・日付・曜日・自治体数はすべて public/data/nenmatsu/{年}.json から出す（直書きしない）。
// 参照する年は src/lib/nenmatsu.ts の NENMATSU_DATA_YEAR で切り替える。

const PAGE_PATH = NENMATSU_PAGE_PATH;
const BREADCRUMB = "年末年始のごみ収集";
const DATE_PUBLISHED = "2026-12-08";

const RELATED_GUIDES = ["osouji-gomi", "shogatsu-kazari", "sodaigomi-nenmatsu", "gomi-zenjitsu"];

/** 表の地域区分（区分そのものは region-index.json に従う） */
const SECTIONS: { id: string; title: string; pref: string; groups?: string[] }[] = [
  { id: "tokyo23", title: "東京23区", pref: "Tokyo", groups: ["23区"] },
  { id: "tama", title: "多摩地区", pref: "Tokyo", groups: ["多摩地区"] },
  { id: "kanagawa", title: "神奈川県", pref: "Kanagawa" },
  { id: "chiba", title: "千葉県", pref: "Chiba" },
  { id: "saitama", title: "埼玉県", pref: "Saitama" },
];

type WardLink = { name: string; href: string };
type Row = {
  key: string;
  label: string;
  href?: string;
  wardLinks?: WardLink[];
  w: NenmatsuWard;
};

function wardLink(name: string): WardLink & { slug: string } {
  const e = wardEntryByName(name);
  if (!e) throw new Error(`ward-slug-index に無い自治体: ${name}`);
  return { name, slug: e.slug, href: `/${e.pref}/${e.slug}/` };
}

/** 政令市（区を持つ市）のグループ名か。region-index の「市部」「23区」「多摩地区」は対象外 */
function isDesignatedCityGroup(group: string): boolean {
  return group.endsWith("市") && group !== "市部";
}

function buildRows(pref: string, groups: string[] | undefined): Row[] {
  const wards = getNenmatsuData().wards;
  const prefGroups = regionIndex[pref] ?? {};
  const rows: Row[] = [];
  for (const group of groups ?? Object.keys(prefGroups)) {
    const names = prefGroups[group] ?? [];
    const links = names.map(wardLink);
    if (isDesignatedCityGroup(group) && links.length > 1) {
      const records = links.map((l) => wards[l.slug]);
      const same =
        records.every(Boolean) &&
        records.every((r) => JSON.stringify(r) === JSON.stringify(records[0]));
      if (same) {
        rows.push({
          key: group,
          label: `${group}（全${links.length}区）`,
          wardLinks: links.map((l) => ({ name: l.name.replace(group, ""), href: l.href })),
          w: records[0],
        });
        continue;
      }
    }
    for (const l of links) {
      const w = wards[l.slug];
      if (!w) continue; // データにキーが無い自治体は載せない（推測で埋めない）
      rows.push({ key: l.slug, label: l.name, href: l.href, w });
    }
  }
  return rows;
}

function countMunicipalities(): number {
  return Object.keys(getNenmatsuData().wards).length;
}

function pageMeta(): { title: string; description: string } {
  const data = getNenmatsuData();
  const { startYear, endYear } = seasonYears(data.season);
  const n = countMunicipalities();
  return {
    title: `年末年始のごみ収集 ${data.season}｜1都3県${n}自治体の最終日・開始日`,
    description: `${startYear}年末から${endYear}年始のごみ収集の休みを、東京23区・多摩地区・神奈川・千葉・埼玉の${n}自治体について、各自治体の公式発表から一覧にしました。出典と確認日つき。`,
  };
}

export function generateMetadata(): Metadata {
  const data = getNenmatsuData();
  const { title, description } = pageMeta();
  return {
    title,
    description,
    alternates: { canonical: PAGE_PATH },
    openGraph: {
      title: `年末年始のごみ収集 ${data.season}（自治体別の一覧） | ゴミの日.com`,
      description,
    },
  };
}

function ScheduleCell({ w }: { w: NenmatsuWard }) {
  const { head, lines, tail } = scheduleParts(w);
  return (
    <>
      {head.map((s) => (
        <div key={s}>{s}</div>
      ))}
      {lines.length > 0 && (
        <ul className="nenmatsu-lines">
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      )}
      {tail.map((s) => (
        <div key={s} className="nenmatsu-tail">{s}</div>
      ))}
    </>
  );
}

function SourceCell({ w }: { w: NenmatsuWard }) {
  return (
    <>
      <a href={w.source} target="_blank" rel="noopener noreferrer">
        {sourceLabel(w)}
      </a>
      <div className="nenmatsu-checked">{fmtYmdJa(w.checked)}確認</div>
    </>
  );
}

export default function NenmatsuNenshiGomiPage() {
  const data = getNenmatsuData();
  const n = countMunicipalities();
  const checkedJa = fmtYmdJa(data.checked);
  const h1 = `年末年始のごみ収集 ${data.season}（自治体別の一覧）`;
  const meta = pageMeta();

  const sections = SECTIONS.map((s) => ({ ...s, rows: buildRows(s.pref, s.groups) }));

  const relatedGuides = RELATED_GUIDES.map((s) =>
    guideContent.ja.articles.find((a) => a.slug === s),
  ).filter((a): a is NonNullable<typeof a> => Boolean(a));

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        headline: meta.title,
        description: meta.description,
        datePublished: DATE_PUBLISHED,
        dateModified: data.checked,
        author: { "@type": "Organization", name: "ゴミの日.com" },
        publisher: { "@type": "Organization", name: "ゴミの日.com" },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "ホーム", item: "https://gominohi.com/" },
          { "@type": "ListItem", position: 2, name: "お役立ちガイド", item: "https://gominohi.com/guide/" },
          { "@type": "ListItem", position: 3, name: BREADCRUMB, item: `https://gominohi.com${PAGE_PATH}` },
        ],
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <div className="container-narrow">
        <nav className="breadcrumb" aria-label="パンくず">
          <a href="/">ホーム</a>
          <span><a href="/guide/">お役立ちガイド</a></span>
          <span>{BREADCRUMB}</span>
        </nav>

        <h1 className="section-title">{h1}</h1>
        <p className="article-updated">最終更新日: {checkedJa}</p>

        <article className="article">
          <p>
            多くの自治体は、12月31日から1月3日までごみの収集を休みます。ただし、年内の最終日と年始の開始日は、お住まいの地区の収集曜日で変わります。この一覧は、各自治体の公式発表を{checkedJa}に確認してまとめたものです。ごみを出す前に、表の「出典」にある公式ページで最新の内容を確かめてください。
          </p>

          <nav className="article-toc" aria-label="目次">
            <div className="article-toc-title">この記事の内容（{n}自治体）</div>
            <ol>
              {sections.map((s) => (
                <li key={s.id}><a href={`#${s.id}`}>{s.title}</a></li>
              ))}
              <li><a href="#howto">この一覧の作り方</a></li>
              <li><a href="#tips">年末のごみ出しで気をつけること</a></li>
            </ol>
          </nav>

          {sections.map((s) => (
            <section key={s.id}>
              <h2 id={s.id}>{s.title}</h2>
              <div className="price-table-wrap">
                <table className="price-table nenmatsu-table">
                  <thead>
                    <tr>
                      <th>自治体</th>
                      <th>収集の休みと最終日・開始日</th>
                      <th>粗大ごみ</th>
                      <th>出典・確認日</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.rows.map((r) => (
                      <tr key={r.key}>
                        <td data-label="自治体" className="nenmatsu-name">
                          {r.href ? (
                            <a href={r.href}>{r.label}</a>
                          ) : (
                            <>
                              <span>{r.label}</span>
                              {r.wardLinks && (
                                <div className="nenmatsu-wardlinks">
                                  {r.wardLinks.map((l) => (
                                    <a key={l.href} href={l.href}>{l.name}</a>
                                  ))}
                                </div>
                              )}
                            </>
                          )}
                        </td>
                        <td data-label="収集の休みと最終日・開始日">
                          <ScheduleCell w={r.w} />
                        </td>
                        <td data-label="粗大ごみ">{r.w.oversized ?? "―"}</td>
                        <td data-label="出典・確認日">
                          <SourceCell w={r.w} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}

          <h2 id="howto">この一覧の作り方</h2>
          <p>
            日付は、各自治体の公式ページ・広報・収集カレンダーに書かれているものだけを載せています。地区ごとの表から計算した日付は載せていません。確認できなかった自治体は、公式の収集カレンダーへのリンクだけを載せています。
          </p>

          <RecommerceAd variant="text" />

          <h2 id="tips">年末のごみ出しで気をつけること</h2>
          <div className="article-related-links">
            {relatedGuides.map((g) => (
              <a key={g.slug} href={`/guide/${g.slug}/`} className="btn btn-outline">
                {g.title}
              </a>
            ))}
          </div>
        </article>
      </div>
    </>
  );
}
