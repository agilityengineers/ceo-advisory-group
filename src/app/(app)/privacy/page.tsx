import type { Metadata } from "next";
import { PlatformLegalPage } from "@/features/front-page/templates/PlatformLegalPage";
import { legalMetadata, platformContact } from "@/server/platform-pages";

export function generateMetadata(): Promise<Metadata> {
  return legalMetadata("privacy", "app");
}

/** The platform's Privacy Policy, on the address sign-in lives at. Anyone may read it. */
export default async function AppPrivacyPage() {
  return <PlatformLegalPage page="privacy" links={{ home: "/sign-in", signIn: "/sign-in", terms: "/terms", privacy: "/privacy" }} contact={await platformContact()} />;
}
