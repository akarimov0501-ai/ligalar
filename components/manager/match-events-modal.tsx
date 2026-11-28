"use client";

import { useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import { useI18n } from "@/components/locale-provider";
import { ManagerActions, ManagerModal } from "@/components/manager/manager-modal";
import type { MatchEventDraft, ProtocolEventType } from "@/components/manager/types";
import { isOpenMatch } from "@/lib/match-list";
import type { MatchEvent, MatchEventType, MatchRow, TeamRow } from "@/lib/supabase/types";

export function MatchEventsModal({ match, home, away, events, isLoading, isSaving, canDelete, error, onEdit, onClose, onSubmit, onDelete }: { match: MatchRow; home?: TeamRow; away?: TeamRow; events: MatchEvent[]; isLoading: boolean; isSaving: boolean; canDelete: boolean; error: string | null; onEdit: () => void; onClose: () => void; onSubmit: (values: MatchEventDraft) => Promise<boolean>; onDelete: (event: MatchEvent) => Promise<void> }) {
  const { t, localize } = useI18n();
  const [teamId, setTeamId] = useState(match.home_team_id);
  const [eventType, setEventType] = useState<ProtocolEventType>("goal");
  const [playerName, setPlayerName] = useState("");
  const [minute, setMinute] = useState(match.minute?.toString() ?? "");
  const [note, setNote] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedPlayerName = playerName.trim();
    const parsedMinute = minute.trim() ? Number(minute) : null;
    if (!normalizedPlayerName) {
      setValidationError("Futbolchi ismini kiriting.");
      return;
    }
    if (!teamId || (teamId !== match.home_team_id && teamId !== match.away_team_id)) {
      setValidationError("O‘yinda qatnashayotgan jamoani tanlang.");
      return;
    }
    if (parsedMinute !== null && (!Number.isFinite(parsedMinute) || parsedMinute < 0 || parsedMinute > 150)) {
      setValidationError("Daqiqani 0–150 oralig‘ida kiriting.");
      return;
    }

    setValidationError(null);
    const saved = await onSubmit({
      matchId: match.id,
      teamId,
      eventType,
      playerName: normalizedPlayerName,
      minute: parsedMinute === null ? null : Math.floor(parsedMinute),
      note: note.trim()
    });
    if (!saved) return;
    setPlayerName("");
    setNote("");
  }

  const displayedError = validationError ?? error;
  const eventLabel = (type: MatchEventType) => type === "goal" ? "Gol" : type === "yellow_card" ? "Sariq kartochka" : type === "red_card" ? "Qizil kartochka" : type;
  const eventTeamName = (event: MatchEvent) => event.team_id === match.home_team_id ? home?.name ?? t("Mezbon") : away?.name ?? t("Mehmon");

  const scoreLine = <p className="manager-result-teams"><strong>{home?.name ?? t("Mezbon")}</strong><span>{match.home_score} : {match.away_score}</span><strong>{away?.name ?? t("Mehmon")}</strong></p>;
  const errorAlert = displayedError && <div className="manager-form__error" role="alert">{localize(displayedError)}</div>;

  return <ManagerModal title={t("O‘yin protokoli: gol va kartochkalar")} onClose={onClose}>{!isOpenMatch(match) ? <div className="manager-form">{scoreLine}<p className="form-hint">{t(match.status === "completed" ? "O‘yin yakunlangan: yangi hodisa qo‘shilmaydi, xato hodisani o‘chirsangiz natija o‘zgarmaydi. Hisobni “Natija” orqali tahrirlang." : "O‘yin bekor qilingan: yangi hodisa qo‘shib bo‘lmaydi, xato hodisani o‘chirishingiz mumkin.")}</p>{errorAlert}<div className="modal-actions manager-form__actions"><button className="button button--secondary" type="button" onClick={onClose} disabled={isSaving}>{t("Yopish")}</button></div></div> : <form className="manager-form" onSubmit={handleSubmit} onChange={() => { setValidationError(null); onEdit(); }}>{scoreLine}<div className="manager-form__row"><div className="form-field"><label className="form-label" htmlFor="event-team">{t("Jamoa")}</label><select className="form-control" id="event-team" value={teamId} onChange={(event) => setTeamId(event.target.value)} disabled={isSaving}><option value={match.home_team_id}>{home?.name ?? t("Mezbon")}</option><option value={match.away_team_id}>{away?.name ?? t("Mehmon")}</option></select></div><div className="form-field"><label className="form-label" htmlFor="event-type">{t("Hodisa")}</label><select className="form-control" id="event-type" value={eventType} onChange={(event) => setEventType(event.target.value as ProtocolEventType)} disabled={isSaving}><option value="goal">{t("Gol")}</option><option value="yellow_card">{t("Sariq kartochka")}</option><option value="red_card">{t("Qizil kartochka")}</option></select></div></div><div className="manager-form__row"><div className="form-field"><label className="form-label" htmlFor="event-player">{t("Futbolchi")}</label><input className="form-control" id="event-player" value={playerName} onChange={(event) => setPlayerName(event.target.value)} placeholder={t("Masalan: Jasur Umarov")} maxLength={160} required disabled={isSaving} /></div><div className="form-field"><label className="form-label" htmlFor="event-minute">{t("Daqiqa")}</label><input className="form-control" id="event-minute" type="number" min={0} max={150} value={minute} onChange={(event) => setMinute(event.target.value)} placeholder="69" disabled={isSaving} /></div></div><div className="form-field"><label className="form-label" htmlFor="event-note">{t("Izoh")}</label><input className="form-control" id="event-note" value={note} onChange={(event) => setNote(event.target.value)} placeholder={t(eventType === "goal" ? "Penalti, assist va hokazo" : "Kartochka sababi")} maxLength={1000} disabled={isSaving} /></div>{errorAlert}<ManagerActions isSaving={isSaving} onClose={onClose} submitLabel={t(eventType === "goal" ? "Golni qo‘shish" : "Kartochkani qo‘shish")} /></form>}<div className="standings-table-wrap">{isLoading ? <div className="table-empty">{t("Protokol yuklanmoqda...")}</div> : events.length === 0 ? <div className="table-empty">{t("Hali gol yoki kartochka qayd etilmagan.")}</div> : <table className="standings-table management-table"><caption className="sr-only">{t("O‘yin protokoli hodisalari")}</caption><thead><tr><th>{t("Daqiqa")}</th><th>{t("Hodisa")}</th><th>{t("Jamoa")}</th><th>{t("Futbolchi")}</th><th>{t("Izoh")}</th>{canDelete && <th>{t("Amal")}</th>}</tr></thead><tbody>{events.map((event) => <tr key={event.id}><td>{localize(event.minute === null ? "—" : `${event.minute}′`)}</td><td><strong>{localize(eventLabel(event.event_type))}</strong></td><td>{eventTeamName(event)}</td><td>{event.player_name}</td><td>{localize(event.note ?? "—")}</td>{canDelete && <td><button className="icon-button" type="button" onClick={() => void onDelete(event)} disabled={isSaving} aria-label={t("{0} hodisasini o‘chirish", event.player_name)} title={t("{0} hodisasini o‘chirish", event.player_name)}><Trash2 size={16} aria-hidden="true" /></button></td>}</tr>)}</tbody></table>}</div></ManagerModal>;
}
