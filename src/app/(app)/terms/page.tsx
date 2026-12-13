import type { Metadata } from "next";
import { PlatformLegalPage } from "@/features/front-page/templates/PlatformLegalPage";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "Terms of Service for CEO Advisory Group websites and application.",
  robots: { index: true, follow: true },
};

export default function AppTermsPage() {
  return <PlatformLegalPage page="terms" />;
}
