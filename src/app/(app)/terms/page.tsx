import type { Metadata } from "next";
import { PlatformLegalPage } from "@/features/front-page/templates/PlatformLegalPage";
import { legalMetadata, platformContact } from "@/server/platform-pages";

export function generateMetadata(): Promise<Metadata> {
  return legalMetadata("terms", "app");
}

/** The platform's Terms of Service, on the address sign-in lives at. Anyone may read it. */
export default async function AppTermsPage() {
  return <PlatformLegalPage page="terms" links={{ home: "/sign-in", signIn: "/sign-in", terms: "/terms", privacy: "/privacy" }} contact={await platformContact()} />;
}
