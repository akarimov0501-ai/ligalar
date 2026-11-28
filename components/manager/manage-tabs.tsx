"use client";

import { useI18n } from "@/components/locale-provider";
import type { ManageTab } from "@/lib/manage-tabs";

const tabLabels: Record<ManageTab, string> = {
  overview: "Umumiy",
  teams: "Jamoalar",
  matches: "O‘yinlar",
  playoff: "Pley-off",
  codes: "Kodlar"
};

type ManageTabsProps = {
  tabs: ManageTab[];
  active: ManageTab;
  counts: Partial<Record<ManageTab, number>>;
  // Tabs with something waiting (e.g. results to enter) get a dot.
  attention: Partial<Record<ManageTab, boolean>>;
  onChange: (tab: ManageTab) => void;
};

export function manageTabPanelId(tab: ManageTab) {
  return `manage-panel-${tab}`;
}

export function ManageTabs({ tabs, active, counts, attention, onChange }: ManageTabsProps) {
  const { t } = useI18n();
  return (
    <div className="manage-tabs" role="tablist" aria-label={t("Turnir bo‘limlari")}>
      {tabs.map((tab) => (
        <button
          key={tab}
          id={`manage-tab-${tab}`}
          className={`manage-tab${active === tab ? " is-active" : ""}`}
          type="button"
          role="tab"
          aria-selected={active === tab}
          aria-controls={manageTabPanelId(tab)}
          onClick={() => onChange(tab)}
        >
          {t(tabLabels[tab])}
          {counts[tab] !== undefined && <span className="manage-tab__count">{counts[tab]}</span>}
          {attention[tab] && <span className="manage-tab__dot" aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}
