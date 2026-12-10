import Link from "next/link";

export default function NotFound() {
  return (
    <main id="main" style={{ maxWidth: 560, margin: "0 auto", padding: "96px 24px", color: "var(--body)" }}>
      <h1 style={{ margin: 0, fontSize: 28, fontWeight: 800, color: "var(--ink)" }}>Page not found</h1>
      <p style={{ margin: "10px 0 0", fontSize: 16, lineHeight: 1.6 }}>
        That page does not exist, or you do not have access to it.
      </p>
      <p style={{ margin: "18px 0 0", fontSize: 16 }}>
        <Link href="/dashboard" style={{ color: "var(--link)", fontWeight: 700 }}>
          Go to your dashboard
        </Link>
      </p>
    </main>
  );
}
