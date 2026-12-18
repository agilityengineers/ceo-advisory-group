import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { ViewingAsBar } from "@/features/admin/people/ViewingAsBar";
import { openSans } from "@/ui/fonts";
import "@/ui/base.css";

// Every page here depends on who is signed in, so none is built ahead of time.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: "CEO Advisory Group", template: "%s · CEO Advisory Group" },
  // Sign-in and dashboards are not for search engines.
  robots: { index: false, follow: false },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon.png", type: "image/png", sizes: "192x192" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

/** Root layout for the app hosts: sign-in and every dashboard. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  const useClerk = process.env.AUTH_PROVIDER !== "test";
  return (
    <html lang="en" className={openSans.variable}>
      <body suppressHydrationWarning>
        <a href="#main" className="sr-only">
          Skip to main content
        </a>
        {/* Shown only while the super admin is viewing as someone, on every page there is. */}
        <ViewingAsBar />
        {/* dynamic: the sign-in service's scripts carry this request's nonce (see src/proxy.ts). */}
        {useClerk ? (
          <ClerkProvider dynamic signInUrl="/sign-in">
            {children}
          </ClerkProvider>
        ) : (
          children
        )}
      </body>
    </html>
  );
}
