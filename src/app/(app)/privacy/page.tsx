import type { Metadata } from "next";
import { PlatformLegalPage } from "@/features/front-page/templates/PlatformLegalPage";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "Privacy Policy for CEO Advisory Group websites and application, including Clerk authentication and Google Sign-In.",
  robots: { index: true, follow: true },
};

export default function AppPrivacyPage() {
  return <PlatformLegalPage page="privacy" />;
}
