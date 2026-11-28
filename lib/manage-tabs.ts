// The sections of /manage. "overview" is the default and has no ?tab= value.
export const manageTabs = ["overview", "teams", "matches", "playoff", "codes"] as const;
export type ManageTab = (typeof manageTabs)[number];

export type ManageTabOptions = {
  // The bracket section shows once a bracket exists or the cup can (or must) get one.
  showPlayoff: boolean;
  // Access codes are for the organizer of a tournament that is not archived.
  showCodes: boolean;
};

export function listManageTabs({ showPlayoff, showCodes }: ManageTabOptions): ManageTab[] {
  return manageTabs.filter((tab) => (tab !== "playoff" || showPlayoff) && (tab !== "codes" || showCodes));
}

// A ?tab= value that is unknown or not shown falls back to the overview.
export function resolveManageTab(value: string | null | undefined, available: readonly ManageTab[]): ManageTab {
  return available.find((tab) => tab === value) ?? "overview";
}

// The query string for a tab, keeping the other parameters (?tournament=…).
export function manageTabSearch(search: string, tab: ManageTab) {
  const params = new URLSearchParams(search);
  if (tab === "overview") params.delete("tab");
  else params.set("tab", tab);
  const query = params.toString();
  return query ? `?${query}` : "";
}
