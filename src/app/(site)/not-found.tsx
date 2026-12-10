export default function SiteNotFound() {
  return (
    <main style={{ maxWidth: 560, margin: "0 auto", padding: "96px 24px", color: "var(--body)" }}>
      <h1 style={{ margin: 0, fontSize: 28, fontWeight: 800, color: "var(--ink)" }}>Page not found</h1>
      <p style={{ margin: "10px 0 0", fontSize: 16, lineHeight: 1.6 }}>
        There is nothing at this address.
      </p>
    </main>
  );
}
