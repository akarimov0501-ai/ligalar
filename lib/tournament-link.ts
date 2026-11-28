// A link to /manage or /schedule that opens the given tournament. An organization can run
// several tournaments at once, so a link without ?tournament= would open the newest active one.
export function withTournament(href: string, tournamentId: string | null | undefined) {
  if (!tournamentId) return href;
  const [path, hash = ""] = href.split("#", 2);
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}tournament=${encodeURIComponent(tournamentId)}${hash ? `#${hash}` : ""}`;
}
