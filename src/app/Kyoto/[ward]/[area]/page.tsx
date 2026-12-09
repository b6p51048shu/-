// Kyoto 地域ページ（実装は src/components/pages/areaPage.tsx を共有）
import { createAreaPage } from "@/components/pages/areaPage";
import { areaParamsFor } from "@/lib/staticParams";

const { generateMetadata, Page } = createAreaPage("Kyoto");
export { generateMetadata };
export default Page;

export function generateStaticParams() {
  return areaParamsFor("Kyoto");
}
export const dynamicParams = false;
