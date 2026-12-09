// Fukuoka 地域ページ（実装は src/components/pages/areaPage.tsx を共有）
import { createAreaPage } from "@/components/pages/areaPage";
import { areaParamsFor } from "@/lib/staticParams";

const { generateMetadata, Page } = createAreaPage("Fukuoka");
export { generateMetadata };
export default Page;

export function generateStaticParams() {
  return areaParamsFor("Fukuoka");
}
export const dynamicParams = false;
