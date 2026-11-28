import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { OG_IMAGE_ALT, OG_IMAGE_SIZE } from "@/lib/seo";

// The preview Telegram and other apps show when a Ligalar.uz link is shared.
export const alt = OG_IMAGE_ALT;
export const size = OG_IMAGE_SIZE;
export const contentType = "image/png";

export default async function OpenGraphImage() {
  // 800×645: the mark above the "Ligalar.uz" wordmark.
  const logo = `data:image/png;base64,${(await readFile(join(process.cwd(), "public/brand/ligalar-logo.png"))).toString("base64")}`;
  // The light look of the share cards: white, dark ink, one green accent.
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#ffffff", color: "#0b1f16", fontFamily: "sans-serif" }}>
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 56, padding: "56px 80px" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 24, width: 680 }}>
            <div style={{ display: "flex", fontSize: 68, fontWeight: 800, lineHeight: 1.1 }}>Futbol ligangizni bir joyda boshqaring</div>
            <div style={{ display: "flex", fontSize: 32, color: "#64748b" }}>Turnirlar · jamoalar · jadval · natijalar · pley-off</div>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain img only */}
          <img src={logo} width={320} height={258} alt="" />
        </div>
        <div style={{ display: "flex", height: 18, background: "#12a150" }} />
      </div>
    ),
    size
  );
}
