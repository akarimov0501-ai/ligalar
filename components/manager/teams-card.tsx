"use client";

import { Archive, Copy, KeyRound, Pencil, Plus, RotateCcw, Send, Trash2, UserRound, Users } from "lucide-react";
import { useI18n } from "@/components/locale-provider";
import { GuardedButton } from "@/components/manager/guarded-button";
import { TeamCrest } from "@/components/team-crest";
import { buildInviteLink, buildTelegramShareUrl, formatInviteCode } from "@/lib/invite-code";
import type { Invite, TeamRow } from "@/lib/supabase/types";

type TeamsCardProps = {
  teams: TeamRow[];
  activeTeamCount: number;
  // Captain codes whose holder has not created a team yet.
  captainSlots: Invite[];
  origin: string;
  canEdit: boolean;
  isSaving: boolean;
  addDisabledReason?: string;
  onBlocked: (reason: string) => void;
  onAdd: () => void;
  onRoster: (team: TeamRow) => void;
  onEdit: (team: TeamRow) => void;
  onToggleActive: (team: TeamRow) => void;
  onCopySlot: (slot: Invite) => void;
  onDeleteSlot: (slot: Invite) => void;
};

export function TeamsCard({ teams, activeTeamCount, captainSlots, origin, canEdit, isSaving, addDisabledReason, onBlocked, onAdd, onRoster, onEdit, onToggleActive, onCopySlot, onDeleteSlot }: TeamsCardProps) {
  const { t, localize, count } = useI18n();
  return (
    <section className="data-card management-card" aria-labelledby="teams-management-title">
      <div className="data-card-header">
        <div className="data-card-title">
          <span className="data-card-icon"><Users size={20} aria-hidden="true" /></span>
          <div>
            <h2 id="teams-management-title">{t("Jamoalar")}</h2>
            <p>{count(activeTeamCount, "ta faol")}, {teams.length - activeTeamCount} {t("ta arxivlangan")}</p>
          </div>
        </div>
        <GuardedButton className="button button--secondary button--small" reason={addDisabledReason} onBlocked={onBlocked} onClick={onAdd}><Plus size={15} aria-hidden="true" /> {t(" Qo‘shish")}</GuardedButton>
      </div>
      {teams.length > 0 ? (
        <div className="standings-table-wrap">
          <table className="standings-table management-table">
            <caption className="sr-only">{t("Turnir jamoalari")}</caption>
            <thead>
              <tr><th scope="col">#</th><th scope="col">{t("Jamoa")}</th><th scope="col">{t("Guruh")}</th><th scope="col">{t("Holat")}</th><th scope="col">{t("Amal")}</th></tr>
            </thead>
            <tbody>
              {teams.map((team, index) => (
                <tr key={team.id}>
                  <td>{index + 1}</td>
                  <td>
                    <span className="standings-table__team">
                      <TeamCrest name={team.name} shortName={team.short_name} crestUrl={team.crest_url} small />
                      <span><strong>{team.name}</strong><small>{team.short_name}</small></span>
                    </span>
                  </td>
                  <td>{localize(team.group_name)}</td>
                  <td><span className={`status-chip ${team.is_active ? "status-chip--upcoming" : "status-chip--neutral"}`}>{localize(team.is_active ? "Faol" : "Arxiv")}</span></td>
                  <td>
                    <div className="table-actions">
                      <button className="icon-button" type="button" onClick={() => onRoster(team)} aria-label={t("{0} tarkibi va sardori", team.name)} title={t("{0} tarkibi va sardori", team.name)}><UserRound size={16} aria-hidden="true" /></button>
                      <button className="icon-button" type="button" onClick={() => onEdit(team)} disabled={!canEdit} aria-label={t("{0} jamoasini tahrirlash", team.name)} title={t("{0} jamoasini tahrirlash", team.name)}><Pencil size={16} aria-hidden="true" /></button>
                      {team.is_active
                        ? <button className="icon-button" type="button" onClick={() => onToggleActive(team)} disabled={!canEdit || isSaving} aria-label={t("{0} jamoasini arxivlash", team.name)} title={t("{0} jamoasini arxivlash", team.name)}><Archive size={16} aria-hidden="true" /></button>
                        : <button className="icon-button" type="button" onClick={() => onToggleActive(team)} disabled={!canEdit || isSaving} aria-label={t("{0} jamoasini tiklash", team.name)} title={t("{0} jamoasini tiklash", team.name)}><RotateCcw size={16} aria-hidden="true" /></button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <div className="table-empty">{t("Hali jamoa yo‘q. Jamoani o‘zingiz qo‘shing yoki sardorlar kodini yuboring — sardor kod bilan kirib, jamoasini o‘zi tuzadi.")}</div>}
      {captainSlots.length > 0 && (
        <div className="captain-slots">
          <h3>{t("Jamoasini hali yaratmagan sardorlar")}</h3>
          <ul className="archive-list">
            {captainSlots.map((slot) => (
              <li key={slot.id}>
                <div>
                  <code className="invite-code"><KeyRound size={13} aria-hidden="true" /> {formatInviteCode(slot.code)}</code>
                  <small>{localize(slot.holder_user_id ? "Sardor kirgan, jamoa kutilmoqda" : "Kod hali ishlatilmagan")}</small>
                </div>
                <div className="table-actions">
                  <button className="icon-button" type="button" onClick={() => onCopySlot(slot)} aria-label={t("Kodni nusxalash")} title={t("Kodni nusxalash")}><Copy size={16} aria-hidden="true" /></button>
                  <a className="icon-button" href={buildTelegramShareUrl(buildInviteLink(origin, slot.code), t("Ligalar.uz sardor kodi: {0}", formatInviteCode(slot.code)))} target="_blank" rel="noopener noreferrer" aria-label={t("Telegram orqali yuborish")} title={t("Telegram orqali yuborish")}><Send size={16} aria-hidden="true" /></a>
                  <button className="icon-button" type="button" onClick={() => onDeleteSlot(slot)} disabled={!canEdit || isSaving} aria-label={t("Sardor kodini o‘chirish")} title={t("Sardor kodini o‘chirish")}><Trash2 size={16} aria-hidden="true" /></button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
