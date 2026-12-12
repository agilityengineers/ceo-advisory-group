import { StatusPage } from "@/ui/StatusPage";

/** Any address on a chair's site that does not exist, or that is switched off. */
export default function SiteNotFound() {
  return (
    <>
      <title>Page not found</title>
      <meta name="robots" content="noindex" />
      <StatusPage title="Page not found" text="There is nothing at this address." home={{ href: "/", label: "Go to the home page" }} />
    </>
  );
}
