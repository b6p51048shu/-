import RecommerceAd from "@/components/RecommerceAd";
import type { Metadata } from "next";
import { guideContent, fillTemplate } from "@/lib/articleContent";
import { nenmatsuPrefGroupLabel } from "@/lib/nenmatsu";

const c = guideContent.ja;

export const metadata: Metadata = {
  title: c.metaTitle,
  description: c.metaDesc,
  alternates: {
    canonical: "/guide/",
    languages: {
      ja: "/guide/",
      "x-default": "/guide/",
    },
  },
};

export default function GuideIndexPage() {
  // 説明文の {prefGroup}（年末年始の一覧に載る県の集まり。例: 1都3県）を差し込む
  const descVars = { prefGroup: nenmatsuPrefGroupLabel() };
  return (
    <div className="container-narrow">
      <nav className="breadcrumb" aria-label="パンくず">
        <a href="/">{c.bcHome}</a>
        <span>{c.bcCurrent}</span>
      </nav>

      <h1 className="section-title">{c.h1}</h1>
      <p style={{ color: "var(--gray-600)", fontSize: ".95rem" }}>{c.lead}</p>

      <div className="guide-list">
        {c.articles.map((a) => (
          <a key={a.slug} href={`/guide/${a.slug}/`} className="guide-card">
            <div className="guide-card-title">{a.title}</div>
            <div className="guide-card-desc">{fillTemplate(a.desc, descVars)}</div>
          </a>
        ))}
      </div>

      <div style={{ marginTop: "2.5rem" }}>
        <a href="/" className="btn btn-outline">{c.backHome}</a>
      </div>

      <RecommerceAd variant="text" />
    </div>
  );
}
