export default function OfflinePage() {
  return (
    <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24, textAlign: "center", fontFamily: "sans-serif" }}>
      <section>
        <h1>Internet aloqasi yo‘q</h1>
        <p>Ligalar.uz ma’lumotlarini ko‘rish va yangilash uchun internetga ulaning.</p>
        {/* Retry a full document request: this cached fallback can load without Next.js scripts. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" style={{ color: "#166534" }}>Qayta urinish</a>
      </section>
    </main>
  );
}
