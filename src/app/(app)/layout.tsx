import type { Metadata } from "next";
import { Open_Sans } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import "@/ui/base.css";

const openSans = Open_Sans({
  subsets: ["latin"],
  weight: ["400", "600", "700", "800"],
  style: ["normal", "italic"],
  variable: "--font-open-sans",
  display: "swap",
});

// Every page here depends on who is signed in, so none is built ahead of time.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: "CEO Advisory Group", template: "%s · CEO Advisory Group" },
  // Sign-in and dashboards are not for search engines.
  robots: { index: false, follow: false },
};

/** Root layout for the app hosts: sign-in and every dashboard. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  const useClerk = process.env.AUTH_PROVIDER !== "test";
  return (
    <html lang="en" className={openSans.variable}>
      <body>
        <a href="#main" className="sr-only">
          Skip to main content
        </a>
        {useClerk ? <ClerkProvider>{children}</ClerkProvider> : children}
      </body>
    </html>
  );
}
