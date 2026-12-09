// Hokkaido 区・市ページ（実装は src/components/pages/wardPage.tsx を共有）
import { createWardPage } from "@/components/pages/wardPage";
import { wardParamsFor } from "@/lib/staticParams";

const { generateMetadata, Page } = createWardPage("Hokkaido");
export { generateMetadata };
export default Page;

export function generateStaticParams() {
  return wardParamsFor("Hokkaido");
}
export const dynamicParams = false;
