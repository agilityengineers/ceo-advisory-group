import Link from "next/link";
import { redirect } from "next/navigation";
import { PLATFORM } from "@/features/platform/identity";
import { getViewer } from "@/server/auth/viewer";

/**
 * The app host's front door. Signed-in people go straight to their
 * dashboard; everyone else gets a plain page with a sign-in link.
 */
export default async function AppHome() {
  const viewer = await getViewer();
  if (viewer) redirect("/dashboard");
  return (
    <main id="main" style={{ maxWidth: 560, margin: "0 auto", padding: "96px 24px", color: "var(--body)" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={PLATFORM.logo} alt="" style={{ display: "block", height: 56, width: "auto" }} />
      <h1 style={{ margin: "20px 0 0", fontSize: 28, lineHeight: 1.2, fontWeight: 800, color: "var(--ink)" }}>
        {PLATFORM.name}
      </h1>
      <p style={{ margin: "10px 0 0", fontSize: 16, lineHeight: 1.6 }}>
        Sign in to manage your chair site.
      </p>
      <p style={{ margin: "22px 0 0" }}>
        <Link
          href="/admin"
          style={{
            display: "inline-flex",
            alignItems: "center",
            minHeight: 52,
            padding: "14px 26px",
            borderRadius: 12,
            background: "var(--accent)",
            color: "var(--accent-ink)",
            fontSize: 17,
            fontWeight: 700,
            textDecoration: "none",
          }}
        >
          Sign in
        </Link>
      </p>
    </main>
  );
}
