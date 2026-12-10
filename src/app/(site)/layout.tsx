import { Open_Sans } from "next/font/google";
import "@/ui/base.css";

const openSans = Open_Sans({
  subsets: ["latin"],
  weight: ["400", "600", "700", "800"],
  style: ["normal", "italic"],
  variable: "--font-open-sans",
  display: "swap",
});

// Which site to show depends on the address used, so pages are built per request.
export const dynamic = "force-dynamic";

/**
 * Root layout for chair sites: the pages visitors see. Nothing here loads
 * the sign-in service, because nobody signs in on a chair's domain.
 */
export default function SiteRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={openSans.variable}>
      <body>{children}</body>
    </html>
  );
}
