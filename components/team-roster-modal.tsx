"use client";

import { useI18n } from "@/components/locale-provider";
import { useConfirm } from "@/components/confirm-dialog";
import { useEffect, useState } from "react";
import { Copy, KeyRound, RefreshCw, Send, X } from "lucide-react";
import { RosterPanel } from "@/components/roster-panel";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { buildInviteLink, buildTelegramShareUrl, formatInviteCode } from "@/lib/invite-code";
import { describeAccessError } from "@/lib/subscription";
import type { TeamRow } from "@/lib/supabase/types";
import { copyText } from "@/lib/clipboard";

type TeamRosterModalProps = {
  team: TeamRow;
  rosterLimit: number;
  canManage: boolean;
  canEditRoster: boolean;
  // Regenerating needs a running subscription.
  canEditInvite: boolean;
  preview: boolean;
  onClose: () => void;
};

export function TeamRosterModal({ team, rosterLimit, canManage, canEditRoster, canEditInvite, preview, onClose }: TeamRosterModalProps) {
  const { t, localize } = useI18n();
  const confirm = useConfirm();
  const [inviteId, setInviteId] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(preview ? "ABCDEFGH23" : null);
  const [hasCaptain, setHasCaptain] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (preview || !canManage) return;
    let cancelled = false;
    createSupabaseBrowserClient()
      .from("invites")
      .select("id, code, holder_user_id")
      .eq("team_id", team.id)
      .maybeSingle()
      .then(({ data, error: loadError }) => {
        if (cancelled) return;
        if (loadError) setError("Sardor kodini yuklab bo‘lmadi.");
        else if (data) {
          setInviteId(data.id);
          setCode(data.code);
          setHasCaptain(Boolean(data.holder_user_id));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [canManage, preview, team.id]);

  const inviteLink = code && typeof window !== "undefined" ? buildInviteLink(window.location.origin, code) : "";

  async function copyCode() {
    if (!code) return;
    if (await copyText(formatInviteCode(code))) setNotice("Kod nusxalandi.");
    else setNotice("Nusxalab bo‘lmadi. Kodni qo‘lda belgilab oling.");
  }

  async function resetInvite() {
    if (!(await confirm({ message: t("Yangi kod yaratilsa, hozirgi sardor jamoadan ajratiladi. Davom etasizmi?"), confirmLabel: t("Yangi kod yaratish"), tone: "danger" }))) return;
    setError(null);
    setNotice(null);
    if (preview) {
      setNotice("Preview rejimida takliflar saqlanmaydi.");
      return;
    }
    if (!inviteId) return;
    setIsBusy(true);
    const { data, error: resetError } = await createSupabaseBrowserClient().rpc("regenerate_invite_code", { target_invite_id: inviteId });
    if (resetError || !data) setError(describeAccessError(resetError?.message) ?? "Kodni yangilab bo‘lmadi.");
    else {
      setCode(data.code);
      setHasCaptain(false);
      setNotice("Yangi taklif kodi yaratildi.");
    }
    setIsBusy(false);
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="modal-card manager-modal" role="dialog" aria-modal="true" aria-labelledby="roster-modal-title">
        <div className="modal-header">
          <h2 id="roster-modal-title">{team.name}{t(": tarkib va sardor")}</h2>
          <button className="icon-button" type="button" onClick={onClose} aria-label={t("Yopish")}><X size={19} aria-hidden="true" /></button>
        </div>

        {canManage && (
          <div className="form-field">
            <label className="form-label" htmlFor="captain-invite-link"><KeyRound size={15} aria-hidden="true" /> {t(" Sardor kodi")}</label>
            <input className="form-control" id="captain-invite-link" value={code ? formatInviteCode(code) : ""} readOnly placeholder={t("Yuklanmoqda...")} onFocus={(event) => event.currentTarget.select()} />
            <p className="form-hint">{localize(hasCaptain ? "Sardor biriktirilgan." : "Sardor hali biriktirilmagan.")} {t(" Kod faqat shu jamoaga kirish beradi.")}</p>
            <div className="table-actions">
              <button className="button button--secondary button--small" type="button" onClick={copyCode} disabled={!code}><Copy size={15} aria-hidden="true" /> {t(" Nusxalash")}</button>
              {inviteLink && code && <a className="button button--secondary button--small" href={buildTelegramShareUrl(inviteLink, t("Ligalar.uz sardor kodi: {0}", formatInviteCode(code)))} target="_blank" rel="noopener noreferrer"><Send size={15} aria-hidden="true" /> {t(" Telegram")}</a>}
              <button className="button button--secondary button--small" type="button" onClick={resetInvite} disabled={isBusy || !canEditInvite}><RefreshCw size={15} aria-hidden="true" /> {t(" Yangi kod")}</button>
            </div>
            {notice && <p className="form-hint" role="status">{localize(notice)}</p>}
            {error && <div className="manager-form__error" role="alert">{localize(error)}</div>}
          </div>
        )}

        <RosterPanel organizationId={team.organization_id} tournamentId={team.tournament_id} teamId={team.id} rosterLimit={rosterLimit} canEdit={canEditRoster} preview={preview} />
      </section>
    </div>
  );
}
