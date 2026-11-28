"use client";

import { useI18n } from "@/components/locale-provider";
import { useEffect, useMemo, useState } from "react";
import { Award } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { calculateTopScorers } from "@/lib/scorers";
import type { MatchEvent, TeamRow } from "@/lib/supabase/types";

type TopScorersCardProps = {
  organizationId: string;
  tournamentId: string;
  teams: TeamRow[];
  preview: boolean;
  refreshKey: number;
  // Shown to organizers while no goal is recorded: where scorers are entered.
  emptyHint?: string;
};

type GoalEvent = Pick<MatchEvent, "team_id" | "player_name" | "event_type">;

export function TopScorersCard({ organizationId, tournamentId, teams, preview, refreshKey, emptyHint }: TopScorersCardProps) {
  const { t } = useI18n();
  const [events, setEvents] = useState<GoalEvent[]>([]);
  const [isLoading, setIsLoading] = useState(!preview);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (preview) return;
    let cancelled = false;
    createSupabaseBrowserClient()
      .from("match_events")
      .select("team_id, player_name, event_type")
      .eq("organization_id", organizationId)
      .eq("tournament_id", tournamentId)
      .eq("event_type", "goal")
      .then(({ data, error }) => {
        if (cancelled) return;
        setFailed(Boolean(error));
        setEvents(data ?? []);
        setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [organizationId, tournamentId, preview, refreshKey]);

  const scorers = useMemo(() => calculateTopScorers(events, teams), [events, teams]);

  return (
    <section className="data-card management-card" aria-labelledby="top-scorers-title">
      <div className="data-card-header">
        <div className="data-card-title">
          <span className="data-card-icon"><Award size={20} aria-hidden="true" /></span>
          <div><h2 id="top-scorers-title">{t("Top to‘purarlar")}</h2><p>{t("Protokoldagi gollar asosida")}</p></div>
        </div>
      </div>
      {isLoading ? <div className="table-empty">{t("Yuklanmoqda...")}</div> : failed ? <div className="table-empty">{t("To‘purarlarni yuklab bo‘lmadi.")}</div> : scorers.length === 0 ? <div className="table-empty"><strong>{t("Hali gol qayd etilmagan.")}</strong>{emptyHint && <span className="table-empty__hint">{t(emptyHint)}</span>}</div> : (
        <div className="standings-table-wrap">
          <table className="standings-table management-table">
            <caption className="sr-only">{t("Top to‘purarlar")}</caption>
            <thead><tr><th scope="col">#</th><th scope="col">{t("Futbolchi")}</th><th scope="col">{t("Jamoa")}</th><th scope="col">{t("Gol")}</th></tr></thead>
            <tbody>{scorers.map((row) => <tr key={`${row.teamId}-${row.playerName}`}><td>{row.rank}</td><td><strong>{row.playerName}</strong></td><td>{row.teamName}</td><td><strong className="score-cell">{row.goals}</strong></td></tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}
