import { openSans } from "@/ui/fonts";
import "@/ui/base.css";

// Which site to show depends on the address used, so pages are built per request.
export const dynamic = "force-dynamic";

/**
 * Root layout for chair sites: the pages visitors see. Nothing here loads
 * the sign-in service, because nobody signs in on a chair's domain.
 */
export default function SiteRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={openSans.variable}>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
