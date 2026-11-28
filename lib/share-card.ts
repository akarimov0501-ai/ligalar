import { getI18n } from "./i18n/translate.ts";
import type { Locale } from "./i18n/locale";
import { getRoundLabel } from "./bracket.ts";
import { formatTashkentLongDate } from "./date.ts";
import type { MatchRow, TeamRow } from "./supabase/types.ts";
// A raster image (team crest, brand mark) drawn over its SVG placeholder tile after the
// SVG is rasterized. The SVG itself cannot carry it: an SVG drawn through <img> never
// loads external URLs, and Safari draws embedded <image> data URLs blank on the first
// canvas pass. The tile's own SVG content (initials, "L") stays as the fallback.
export type ShareCardImage = {
  url: string;
  x: number;
  y: number;
  size: number;
  radius: number;
  background: string;
  // Inner margin, as a share of the tile size.
  padding: number;
};

export type ShareCard = {
  svg: string;
  width: number;
  height: number;
  filename: string;
  images: ShareCardImage[];
};

export type MatchResultShareInput = {
  locale?: Locale;
  tournamentName: string;
  season: string;
  roundNumber: number;
  roundLabel?: string;
  homeName: string;
  homeShortName: string;
  homeCrestUrl?: string | null;
  awayName: string;
  awayShortName: string;
  awayCrestUrl?: string | null;
  homeScore: number;
  awayScore: number;
  dateLabel: string;
  venue: string;
};

export type StandingShareRow = {
  rank: number;
  name: string;
  shortName: string;
  crestUrl?: string | null;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  difference: number;
  points: number;
  zone: "playoff" | "ordinary";
};

export type StandingsShareInput = {
  locale?: Locale;
  organizationName: string;
  tournamentName: string;
  season: string;
  groupName: string;
  rows: StandingShareRow[];
};

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function clip(value: string, maxLength: number): string {
  const normalized = value.trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}

function safeFilePart(value: string): string {
  return value
    .toLocaleLowerCase("uz")
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "ligalar";
}

function initials(value: string, fallback: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  const result = parts.slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return clip(result || fallback || "LU", 4);
}

function scoreLabel(value: number): string {
  return String(Math.max(0, Math.floor(value)));
}

function hasCrest(url: string | null | undefined): url is string {
  return Boolean(url?.trim().startsWith("https://"));
}

// Only https URLs are fetched; teams.crest_url is already limited to the public
// team-crests bucket by teams_crest_url_storage_check. In the standings a crest tile is
// white, so logos drawn on their own white square blend into it instead of showing a
// box in a box.
function crestImage(
  url: string | null | undefined,
  slot: Pick<ShareCardImage, "x" | "y" | "size" | "radius">,
  background = CREST_TILE_COLOR,
  padding = 0.1
): ShareCardImage[] {
  return hasCrest(url) ? [{ url: url.trim(), ...slot, background, padding }] : [];
}

const CREST_TILE_COLOR = "#ffffff";
// 800×645, the mark above the "Ligalar.uz" wordmark.
const BRAND_LOGO_URL = "/brand/ligalar-logo.png";
const NO_VENUE = "—";

const MATCH_GREEN = "#12a150";
const MATCH_INK = "#0b1f16";
const MATCH_MUTED = "#64748b";
const MATCH_PANEL = "#eef3f0";

// A team name under its crest has about 360px of its panel: 16 bold characters at
// 34px. Longer names wrap onto a second line at a word break and shrink when a line is
// still too long, instead of running off the card.
const NAME_FONT_SIZE = 34;
const NAME_LINE_CHARS = 16;

export function teamNameLines(name: string): { lines: string[]; fontSize: number } {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const full = words.join(" ");
  if (full.length <= NAME_LINE_CHARS) return { lines: [full], fontSize: NAME_FONT_SIZE };

  let first = words[0] ?? "";
  let index = 1;
  while (index < words.length && `${first} ${words[index]}`.length <= NAME_LINE_CHARS) {
    first = `${first} ${words[index]}`;
    index += 1;
  }
  const lines = [first, words.slice(index).join(" ")].filter(Boolean);
  const longest = Math.max(...lines.map((line) => line.length));
  const fontSize = longest <= NAME_LINE_CHARS ? NAME_FONT_SIZE : Math.max(26, Math.floor((NAME_FONT_SIZE * NAME_LINE_CHARS) / longest));
  const maxChars = Math.floor((NAME_LINE_CHARS * NAME_FONT_SIZE) / fontSize);
  return { lines: lines.map((line) => clip(line, maxChars)), fontSize };
}

function teamNameSvg(x: number, name: string): string {
  const { lines, fontSize } = teamNameLines(name);
  const lineHeight = Math.round(fontSize * 1.18);
  const spans = lines.map((line, index) => `<tspan x="${x}"${index > 0 ? ` dy="${lineHeight}"` : ""}>${escapeXml(line)}</tspan>`).join("");
  return `<text x="${x}" y="726" text-anchor="middle" fill="${MATCH_INK}" font-size="${fontSize}" font-weight="800">${spans}</text>`;
}

// The score block's narrow top is 290px wide: "2:0" fits at 150px, "10:2" and "10:10"
// need a smaller size.
export function scoreFontSize(score: string): number {
  if (score.length <= 3) return 150;
  if (score.length === 4) return 124;
  return 104;
}

// The result card of a played match, as /schedule and /manage download it.
export function matchResultShareInput(input: {
  locale: Locale;
  tournament: { name: string; season: string };
  match: Pick<MatchRow, "round_number" | "bracket_node_id" | "home_score" | "away_score" | "kickoff_at" | "venue">;
  home?: Pick<TeamRow, "name" | "short_name"> & Partial<Pick<TeamRow, "crest_url">>;
  away?: Pick<TeamRow, "name" | "short_name"> & Partial<Pick<TeamRow, "crest_url">>;
}): MatchResultShareInput {
  const { locale, tournament, match, home, away } = input;
  return {
    locale,
    tournamentName: tournament.name,
    season: tournament.season,
    roundNumber: match.round_number,
    roundLabel: getRoundLabel(match.round_number, Boolean(match.bracket_node_id)),
    homeName: home?.name ?? "Noma’lum jamoa",
    homeShortName: home?.short_name ?? "?",
    homeCrestUrl: home?.crest_url ?? null,
    awayName: away?.name ?? "Noma’lum jamoa",
    awayShortName: away?.short_name ?? "?",
    awayCrestUrl: away?.crest_url ?? null,
    homeScore: match.home_score,
    awayScore: match.away_score,
    dateLabel: formatTashkentLongDate(match.kickoff_at, locale),
    venue: match.venue?.trim() || NO_VENUE
  };
}

export function createMatchResultShareCard(input: MatchResultShareInput): ShareCard {
  const { t } = getI18n(input.locale ?? "uz");
  const width = 1200;
  const height = 1200;
  const tournamentName = escapeXml(clip(input.tournamentName, 42));
  const homeInitials = escapeXml(initials(input.homeName, input.homeShortName));
  const awayInitials = escapeXml(initials(input.awayName, input.awayShortName));
  // The date and venue sit side by side, about 450px and 350px wide at 28px.
  const dateLabel = escapeXml(clip(input.dateLabel, 27));
  const venue = escapeXml(clip(input.venue?.trim() || NO_VENUE, 21));
  const season = escapeXml(clip(input.season, 18));
  const round = input.roundLabel
    ? escapeXml(clip(input.roundLabel, 24))
    : Number.isFinite(input.roundNumber) ? `${Math.max(1, Math.floor(input.roundNumber))}-tur` : "Turnir o‘yini";
  const score = `${scoreLabel(input.homeScore)}:${scoreLabel(input.awayScore)}`;

  // Light card: the logo on top, each team on a grey panel with its crest above its
  // name, the score on a green block between them, then the date and the venue.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#ffffff"/>
  <g font-family="Arial, Helvetica, sans-serif">
    <text x="600" y="175" text-anchor="middle" fill="${MATCH_INK}" font-size="46" font-weight="900">Ligalar<tspan fill="${MATCH_GREEN}">.uz</tspan></text>

    <text x="600" y="335" text-anchor="middle" fill="${MATCH_INK}" font-size="46" font-weight="900">${tournamentName}</text>
    <text x="600" y="385" text-anchor="middle" fill="${MATCH_MUTED}" font-size="26" font-weight="700">${escapeXml(t(round))}  •  ${season}</text>

    <rect x="48" y="450" width="520" height="340" rx="44" fill="${MATCH_PANEL}"/>
    <rect x="632" y="450" width="520" height="340" rx="44" fill="${MATCH_PANEL}"/>

    <rect x="154" y="486" width="180" height="180" rx="44" fill="${CREST_TILE_COLOR}"/>
    <text x="244" y="598" text-anchor="middle" fill="${MATCH_GREEN}" font-size="64" font-weight="900">${homeInitials}</text>
    <rect x="866" y="486" width="180" height="180" rx="44" fill="${CREST_TILE_COLOR}"/>
    <text x="956" y="598" text-anchor="middle" fill="${MATCH_GREEN}" font-size="64" font-weight="900">${awayInitials}</text>

    ${teamNameSvg(244, input.homeName)}
    ${teamNameSvg(956, input.awayName)}

    <path d="M 479 432 H 721 Q 745 432 747 456 L 773 784 Q 775 808 751 808 H 449 Q 425 808 427 784 L 453 456 Q 455 432 479 432 Z" fill="${MATCH_GREEN}"/>
    <text x="600" y="655" text-anchor="middle" fill="#ffffff" font-size="${scoreFontSize(score)}" font-weight="900">${score}</text>
    <text x="600" y="752" text-anchor="middle" fill="#ffffff" fill-opacity=".85" font-size="22" font-weight="900" letter-spacing="3">${escapeXml(t("YAKUNLANGAN"))}</text>

    <rect x="72" y="902" width="64" height="58" rx="12" fill="${MATCH_GREEN}"/>
    <rect x="80" y="920" width="48" height="32" rx="5" fill="#ffffff"/>
    <rect x="87" y="894" width="7" height="16" rx="3.5" fill="${MATCH_GREEN}"/>
    <rect x="114" y="894" width="7" height="16" rx="3.5" fill="${MATCH_GREEN}"/>
    <g fill="${MATCH_GREEN}"><circle cx="92" cy="930" r="3.5"/><circle cx="104" cy="930" r="3.5"/><circle cx="116" cy="930" r="3.5"/><circle cx="92" cy="942" r="3.5"/><circle cx="104" cy="942" r="3.5"/></g>
    <rect x="164" y="894" width="3" height="68" rx="1.5" fill="${MATCH_GREEN}"/>
    <text x="190" y="918" fill="${MATCH_MUTED}" font-size="24" font-weight="600">${escapeXml(t("Sana"))}</text>
    <text x="190" y="958" fill="${MATCH_INK}" font-size="28" font-weight="800">${dateLabel}</text>

    <path d="M 692 962 C 684 950 664 932 664 916 A 28 28 0 1 1 720 916 C 720 932 700 950 692 962 Z" fill="${MATCH_GREEN}"/>
    <circle cx="692" cy="916" r="10" fill="#ffffff"/>
    <rect x="750" y="894" width="3" height="68" rx="1.5" fill="${MATCH_GREEN}"/>
    <text x="776" y="918" fill="${MATCH_MUTED}" font-size="24" font-weight="600">${escapeXml(t("Maydon"))}</text>
    <text x="776" y="958" fill="${MATCH_INK}" font-size="28" font-weight="800">${venue}</text>

    <line x1="72" y1="1060" x2="1128" y2="1060" stroke="#e2e8f0" stroke-width="2"/>
    <text x="600" y="1122" text-anchor="middle" fill="${MATCH_MUTED}" font-size="24" font-weight="600">${escapeXml(t("Ligalar.uz orqali yaratilgan"))}</text>
  </g>
</svg>`;

  return {
    svg,
    width,
    height,
    filename: `natija-${safeFilePart(input.homeName)}-${safeFilePart(input.awayName)}.png`,
    images: [
      // A crest loses its white tile and sits straight on the team's panel.
      ...crestImage(input.homeCrestUrl, { x: 154, y: 486, size: 180, radius: 44 }, MATCH_PANEL, 0.04),
      ...crestImage(input.awayCrestUrl, { x: 866, y: 486, size: 180, radius: 44 }, MATCH_PANEL, 0.04),
      // Covers the text wordmark above, which stays as the fallback.
      { url: BRAND_LOGO_URL, x: 475, y: 34, size: 250, radius: 0, background: "#ffffff", padding: 0 }
    ]
  };
}

export function createStandingsShareCard(input: StandingsShareInput): ShareCard {
  const { t } = getI18n(input.locale ?? "uz");
  const width = 1200;
  const rowHeight = input.rows.length > 14 ? 64 : 74;
  const rowsTop = 500;
  const height = Math.max(960, rowsTop + input.rows.length * rowHeight + 150);
  const tournamentName = escapeXml(clip(input.tournamentName, 42));
  const organizationName = escapeXml(clip(input.organizationName, 38));
  const groupLabel = clip(input.groupName || t("Turnir"), 24);
  const groupName = escapeXml(groupLabel);
  const groupWidth = Math.min(440, Math.max(160, groupLabel.length * 15 + 72));
  const season = escapeXml(clip(input.season, 18));
  // Each row is a grey panel; its contents are centred on the panel's middle line.
  const rowInner = rowHeight - 6;
  const crestSlot = (index: number) => Math.round(rowsTop + index * rowHeight + rowInner / 2 - 24);

  const rows = input.rows.map((row, index) => {
    const y = rowsTop + index * rowHeight;
    const mid = y + rowInner / 2;
    const name = escapeXml(clip(row.name, input.rows.length > 14 ? 24 : 28));
    const shortName = escapeXml(clip(row.shortName || initials(row.name, "LU"), 4));
    const difference = row.difference > 0 ? `+${row.difference}` : String(row.difference);
    const differenceColor = row.difference < 0 ? "#be123c" : row.difference > 0 ? MATCH_GREEN : MATCH_MUTED;
    // A playoff place shows as a green rank badge, the points as a green block like the score.
    const rank = row.zone === "playoff"
      ? `<circle cx="105" cy="${mid}" r="21" fill="${MATCH_GREEN}"/>
      <text x="105" y="${mid + 8}" text-anchor="middle" fill="#ffffff" font-size="22" font-weight="900">${row.rank}</text>`
      : `<text x="105" y="${mid + 8}" text-anchor="middle" fill="${MATCH_INK}" font-size="24" font-weight="900">${row.rank}</text>`;
    return `
      <rect x="58" y="${y}" width="1084" height="${rowInner}" rx="18" fill="${MATCH_PANEL}"/>
      ${rank}
      <rect x="148" y="${crestSlot(index)}" width="48" height="48" rx="14" fill="${CREST_TILE_COLOR}"/>
      <text x="172" y="${mid + 6}" text-anchor="middle" fill="${MATCH_GREEN}" font-size="16" font-weight="900">${shortName}</text>
      <text x="220" y="${mid + 8}" fill="${MATCH_INK}" font-size="24" font-weight="800">${name}</text>
      <text x="672" y="${mid + 8}" text-anchor="middle" fill="#334155" font-size="23" font-weight="700">${row.played}</text>
      <text x="757" y="${mid + 8}" text-anchor="middle" fill="#334155" font-size="23" font-weight="700">${row.wins}</text>
      <text x="836" y="${mid + 8}" text-anchor="middle" fill="#334155" font-size="23" font-weight="700">${row.draws}</text>
      <text x="915" y="${mid + 8}" text-anchor="middle" fill="#334155" font-size="23" font-weight="700">${row.losses}</text>
      <text x="1011" y="${mid + 8}" text-anchor="middle" fill="${differenceColor}" font-size="23" font-weight="800">${escapeXml(difference)}</text>
      <rect x="1056" y="${mid - (rowInner - 20) / 2}" width="68" height="${rowInner - 20}" rx="14" fill="${MATCH_GREEN}"/>
      <text x="1090" y="${mid + 9}" text-anchor="middle" fill="#ffffff" font-size="26" font-weight="900">${row.points}</text>`;
  }).join("");

  const playoffLegend = input.rows.some((row) => row.zone === "playoff")
    ? `<circle cx="70" cy="${height - 61}" r="10" fill="${MATCH_GREEN}"/>
    <text x="90" y="${height - 53}" fill="${MATCH_MUTED}" font-size="21" font-weight="700">${escapeXml(t("Pley-off"))}</text>`
    : "";

  // The match card's light look: the logo on top, the tournament and its group under
  // it, then the table rows as grey panels.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#ffffff"/>
  <g font-family="Arial, Helvetica, sans-serif">
    <text x="600" y="128" text-anchor="middle" fill="${MATCH_INK}" font-size="32" font-weight="900">Ligalar<tspan fill="${MATCH_GREEN}">.uz</tspan></text>

    <text x="600" y="262" text-anchor="middle" fill="${MATCH_INK}" font-size="44" font-weight="900">${tournamentName}</text>
    <text x="600" y="308" text-anchor="middle" fill="${MATCH_MUTED}" font-size="24" font-weight="700">${organizationName}  •  ${season}</text>
    <rect x="${600 - groupWidth / 2}" y="336" width="${groupWidth}" height="52" rx="26" fill="${MATCH_GREEN}"/>
    <text x="600" y="370" text-anchor="middle" fill="#ffffff" font-size="22" font-weight="900">${groupName}</text>

    <text x="105" y="478" text-anchor="middle" fill="${MATCH_MUTED}" font-size="18" font-weight="900">#</text>
    <text x="220" y="478" fill="${MATCH_MUTED}" font-size="18" font-weight="900">${escapeXml(t("JAMOA"))}</text>
    <text x="672" y="478" text-anchor="middle" fill="${MATCH_MUTED}" font-size="18" font-weight="900">${escapeXml(t("O‘"))}</text>
    <text x="757" y="478" text-anchor="middle" fill="${MATCH_MUTED}" font-size="18" font-weight="900">${escapeXml(t("G‘"))}</text>
    <text x="836" y="478" text-anchor="middle" fill="${MATCH_MUTED}" font-size="18" font-weight="900">${escapeXml(t("D"))}</text>
    <text x="915" y="478" text-anchor="middle" fill="${MATCH_MUTED}" font-size="18" font-weight="900">${escapeXml(t("M"))}</text>
    <text x="1011" y="478" text-anchor="middle" fill="${MATCH_MUTED}" font-size="18" font-weight="900">${escapeXml(t("T/N"))}</text>
    <text x="1090" y="478" text-anchor="middle" fill="${MATCH_MUTED}" font-size="18" font-weight="900">${escapeXml(t("OCH"))}</text>

    ${rows}

    <line x1="58" y1="${height - 110}" x2="1142" y2="${height - 110}" stroke="#e2e8f0" stroke-width="2"/>
    ${playoffLegend}
    <text x="1142" y="${height - 53}" text-anchor="end" fill="${MATCH_MUTED}" font-size="21" font-weight="600">${escapeXml(t("Jadval Ligalar.uz orqali yaratilgan"))}</text>
  </g>
</svg>`;

  return {
    svg,
    width,
    height,
    filename: `jadval-${safeFilePart(input.tournamentName)}-${safeFilePart(input.groupName)}.png`,
    images: [
      ...input.rows.flatMap((row, index) => crestImage(row.crestUrl, { x: 148, y: crestSlot(index), size: 48, radius: 14 })),
      // Covers the text wordmark above, which stays as the fallback.
      { url: BRAND_LOGO_URL, x: 510, y: 30, size: 180, radius: 0, background: "#ffffff", padding: 0 }
    ]
  };
}

const IMAGE_LOAD_TIMEOUT_MS = 8000;

async function fetchImageBlob(url: string, cache: RequestCache): Promise<Blob> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), IMAGE_LOAD_TIMEOUT_MS);
  try {
    const response = await fetch(url, { mode: "cors", credentials: "omit", cache, signal: controller.signal });
    if (!response.ok) throw new Error(`Image HTTP ${response.status}`);
    const blob = await response.blob();
    if (!blob.type.startsWith("image/")) throw new Error("Not an image");
    return blob;
  } finally {
    clearTimeout(timer);
  }
}

// Fetching (not <img crossOrigin>) keeps the canvas untainted. A copy cached from the
// page's own non-CORS <img> may lack CORS headers, so a failed read retries past the cache.
async function loadOverlayImage(url: string): Promise<HTMLImageElement | null> {
  let blob: Blob;
  try {
    blob = await fetchImageBlob(url, "default");
  } catch {
    try {
      blob = await fetchImageBlob(url, "no-store");
    } catch {
      return null;
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Image decode failed"));
      image.src = objectUrl;
    });
    return image.naturalWidth > 0 && image.naturalHeight > 0 ? image : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function roundedRectPath(context: CanvasRenderingContext2D, x: number, y: number, size: number, radius: number) {
  const r = Math.min(radius, size / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + size, y, x + size, y + size, r);
  context.arcTo(x + size, y + size, x, y + size, r);
  context.arcTo(x, y + size, x, y, r);
  context.arcTo(x, y, x + size, y, r);
  context.closePath();
}

// Covers the placeholder tile and fits the image inside it. An image that fails to load
// is skipped, so the tile drawn by the SVG stays visible.
function drawOverlayImage(context: CanvasRenderingContext2D, overlay: ShareCardImage, image: HTMLImageElement) {
  const { x, y, size, radius, background } = overlay;
  const padding = Math.round(size * overlay.padding);
  const box = size - padding * 2;
  const scale = Math.min(box / image.naturalWidth, box / image.naturalHeight);
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;

  context.save();
  roundedRectPath(context, x, y, size, radius);
  context.fillStyle = background;
  context.fill();
  context.clip();
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, x + (size - width) / 2, y + (size - height) / 2, width, height);
  context.restore();
}

export async function downloadShareCardPng(card: ShareCard): Promise<void> {
  const blob = new Blob([card.svg], { type: "image/svg+xml;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const overlayImages = Promise.all(card.images.map((overlay) => loadOverlayImage(overlay.url)));

  try {
    const image = new Image();
    image.decoding = "async";

    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Share card tasvirini tayyorlab bo‘lmadi."));
      image.src = objectUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = card.width;
    canvas.height = card.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("PNG canvas yaratib bo‘lmadi.");

    context.drawImage(image, 0, 0, card.width, card.height);
    (await overlayImages).forEach((overlayImage, index) => {
      if (overlayImage) drawOverlayImage(context, card.images[index], overlayImage);
    });

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error("PNG faylini yaratib bo‘lmadi."));
      }, "image/png", 1);
    });

    const downloadUrl = URL.createObjectURL(pngBlob);
    try {
      const anchor = document.createElement("a");
      anchor.href = downloadUrl;
      anchor.download = card.filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } finally {
      URL.revokeObjectURL(downloadUrl);
    }
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
