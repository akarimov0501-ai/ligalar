"use client";

import { useI18n } from "@/components/locale-provider";
import { useEffect, useState, type FormEvent } from "react";
import { Plus, Trash2, UserRound } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { describeRosterError, playerPositionLabels, playerPositions, validatePlayerDraft, type PlayerDraft } from "@/lib/roster";
import type { Player } from "@/lib/supabase/types";

type RosterPanelProps = {
  organizationId: string;
  tournamentId: string;
  teamId: string;
  rosterLimit: number;
  canEdit: boolean;
  preview?: boolean;
};

const emptyDraft: PlayerDraft = { fullName: "", shirtNumber: "", position: "" };

export function RosterPanel({ organizationId, tournamentId, teamId, rosterLimit, canEdit, preview = false }: RosterPanelProps) {
  const { t, localize } = useI18n();
  const [players, setPlayers] = useState<Player[]>([]);
  const [draft, setDraft] = useState<PlayerDraft>(emptyDraft);
  const [isLoading, setIsLoading] = useState(!preview);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (preview) return;
    let cancelled = false;
    createSupabaseBrowserClient()
      .from("players")
      .select("*")
      .eq("team_id", teamId)
      .order("shirt_number", { ascending: true, nullsFirst: false })
      .order("full_name", { ascending: true })
      .then(({ data, error: loadError }) => {
        if (cancelled) return;
        if (loadError) setError(describeRosterError(loadError));
        else setPlayers(data ?? []);
        setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [preview, teamId]);

  async function addPlayer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const result = validatePlayerDraft(draft);
    if (!result.ok) return setError(result.error);
    if (players.length >= rosterLimit) return setError("Jamoa tarkibi limitga yetdi.");

    setIsSaving(true);
    if (preview) {
      const now = new Date().toISOString();
      setPlayers((current) => [...current, { id: crypto.randomUUID(), organization_id: organizationId, tournament_id: tournamentId, team_id: teamId, created_at: now, updated_at: now, ...result.value }]);
      setDraft(emptyDraft);
      setIsSaving(false);
      return;
    }

    const { data, error: insertError } = await createSupabaseBrowserClient()
      .from("players")
      .insert({ organization_id: organizationId, tournament_id: tournamentId, team_id: teamId, ...result.value })
      .select("*")
      .single();
    if (insertError) setError(describeRosterError(insertError));
    else if (data) {
      setPlayers((current) => [...current, data].sort((a, b) => (a.shirt_number ?? 100) - (b.shirt_number ?? 100) || a.full_name.localeCompare(b.full_name, "uz")));
      setDraft(emptyDraft);
    }
    setIsSaving(false);
  }

  async function removePlayer(player: Player) {
    setError(null);
    setIsSaving(true);
    if (!preview) {
      // RLS turns an unauthorized delete into a silent no-op, so confirm a row was removed.
      const { data: deleted, error: deleteError } = await createSupabaseBrowserClient().from("players").delete().eq("id", player.id).select("id");
      if (deleteError || !deleted || deleted.length === 0) {
        setError(describeRosterError(deleteError));
        setIsSaving(false);
        return;
      }
    }
    setPlayers((current) => current.filter((item) => item.id !== player.id));
    setIsSaving(false);
  }

  return (
    <div className="roster-panel">
      <p className="form-hint">
        {t("Tarkib: ")}<strong>{players.length}</strong> / {rosterLimit} {t(" futbolchi ")}</p>

      {canEdit && (
        <form className="manager-form" onSubmit={addPlayer}>
          <div className="manager-form__row">
            <div className="form-field">
              <label className="form-label" htmlFor={`player-name-${teamId}`}>{t("Futbolchi ismi")}</label>
              <input className="form-control" id={`player-name-${teamId}`} value={draft.fullName} onChange={(event) => setDraft((current) => ({ ...current, fullName: event.target.value }))} maxLength={160} placeholder={t("Masalan: Jasur Umarov")} disabled={isSaving} required />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor={`player-number-${teamId}`}>{t("Raqam")}</label>
              <input className="form-control" id={`player-number-${teamId}`} type="number" min={1} max={99} value={draft.shirtNumber} onChange={(event) => setDraft((current) => ({ ...current, shirtNumber: event.target.value }))} placeholder="10" disabled={isSaving} />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor={`player-position-${teamId}`}>{t("Pozitsiya")}</label>
              <select className="form-control" id={`player-position-${teamId}`} value={draft.position} onChange={(event) => setDraft((current) => ({ ...current, position: event.target.value as PlayerDraft["position"] }))} disabled={isSaving}>
                <option value="">—</option>
                {playerPositions.map((position) => <option value={position} key={position}>{localize(playerPositionLabels[position])}</option>)}
              </select>
            </div>
          </div>
          <div className="modal-actions manager-form__actions">
            <button className="button button--primary" type="submit" disabled={isSaving || players.length >= rosterLimit}><Plus size={16} aria-hidden="true" /> {t(" Qo‘shish")}</button>
          </div>
        </form>
      )}

      {error && <div className="manager-form__error" role="alert">{localize(error)}</div>}

      <div className="standings-table-wrap">
        {isLoading ? <div className="table-empty">{t("Tarkib yuklanmoqda...")}</div> : players.length === 0 ? <div className="table-empty">{t("Hali futbolchi qo‘shilmagan.")}</div> : (
          <table className="standings-table management-table">
            <caption className="sr-only">{t("Jamoa tarkibi")}</caption>
            <thead><tr><th scope="col">№</th><th scope="col">{t("Futbolchi")}</th><th scope="col">{t("Pozitsiya")}</th>{canEdit && <th scope="col">{t("Amal")}</th>}</tr></thead>
            <tbody>
              {players.map((player) => (
                <tr key={player.id}>
                  <td>{player.shirt_number ?? "—"}</td>
                  <td><span className="standings-table__team"><UserRound size={16} aria-hidden="true" /><strong>{player.full_name}</strong></span></td>
                  <td>{localize(player.position ? playerPositionLabels[player.position] : "—")}</td>
                  {canEdit && <td><button className="icon-button" type="button" onClick={() => removePlayer(player)} disabled={isSaving} aria-label={t("{0} ni o‘chirish", player.full_name)}><Trash2 size={16} aria-hidden="true" /></button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
