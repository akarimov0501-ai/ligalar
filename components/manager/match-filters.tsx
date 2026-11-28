"use client";

import { useI18n } from "@/components/locale-provider";
import { matchStageKey, type MatchFilter, type MatchStage, type MatchStatusFilter } from "@/lib/match-list";
import type { MatchRow } from "@/lib/supabase/types";

const matchStatusOptions: Array<[MatchStatusFilter, string]> = [["all", "Barcha holatlar"], ["open", "Natija kutilmoqda"], ["completed", "Natija kiritilgan"]];

export function MatchFilters({ stages, matches, filter, showSearch, onChange }: { stages: MatchStage[]; matches: MatchRow[]; filter: MatchFilter; showSearch: boolean; onChange: (filter: MatchFilter) => void }) {
  const { t, localize } = useI18n();
  const stageCounts = new Map<string, number>();
  for (const match of matches) stageCounts.set(matchStageKey(match), (stageCounts.get(matchStageKey(match)) ?? 0) + 1);
  return <div className="match-filters"><div className="filter-tabs" role="tablist" aria-label={t("O‘yin bosqichlari")}>{[{ key: "all", label: "Barchasi" }, ...stages].map((stage) => <button className={filter.stage === stage.key ? "is-active" : ""} type="button" role="tab" aria-selected={filter.stage === stage.key} key={stage.key} onClick={() => onChange({ ...filter, stage: stage.key })}>{localize(stage.label)}<small>{stage.key === "all" ? matches.length : stageCounts.get(stage.key) ?? 0}</small></button>)}</div><div className="match-filters__row"><label className="filter-select"><span className="sr-only">{t("Holat bo‘yicha saralash")}</span><select value={filter.status} onChange={(event) => onChange({ ...filter, status: event.target.value as MatchStatusFilter })}>{matchStatusOptions.map(([value, label]) => <option value={value} key={value}>{t(label)}</option>)}</select></label>{showSearch && <input className="form-control match-filters__search" type="search" value={filter.query} onChange={(event) => onChange({ ...filter, query: event.target.value })} placeholder={t("Jamoa bo‘yicha qidirish")} aria-label={t("Jamoa bo‘yicha qidirish")} />}</div></div>;
}
