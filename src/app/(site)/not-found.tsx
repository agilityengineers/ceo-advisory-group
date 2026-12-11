import { StatusPage } from "@/ui/StatusPage";

export const metadata = { title: "Page not found", robots: { index: false } };

/** Any address on a chair's site that does not exist, or that is switched off. */
export default function SiteNotFound() {
  return <StatusPage title="Page not found" text="There is nothing at this address." home={{ href: "/", label: "Go to the home page" }} />;
}
