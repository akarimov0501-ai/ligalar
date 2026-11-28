"use client";

import { useI18n } from "@/components/locale-provider";
import { useConfirm } from "@/components/confirm-dialog";
import { useEffect, useId, useState } from "react";
import { AlertCircle, CheckCircle2, Copy, Eye, KeyRound, RefreshCw, Send, Shield, Trash2, Users } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useBrowserOrigin } from "@/lib/use-browser-origin";
import { buildInviteLink, buildTelegramShareUrl, formatInviteCode } from "@/lib/invite-code";
import { describeAccessError } from "@/lib/subscription";
import type { Invite, TournamentCode, TournamentCodeKind } from "@/lib/supabase/types";
import type { WorkspaceMember } from "@/lib/tournament-data";
import { copyText } from "@/lib/clipboard";

type InviteManagerProps = {
  tournamentId: string;
  tournamentStatus: string;
  currentUserId: string;
  members: readonly WorkspaceMember[];
  invites: readonly Invite[];
  accessCodes: readonly TournamentCode[];
  seatLimit: number;
  canManage: boolean;
  preview?: boolean;
};

const codeDetails: Record<TournamentCodeKind, { title: string; description: string; share: string }> = {
  captain: {
    title: "Sardorlar kodi",
    description: "Har bir sardor shu kod bilan kirib, o‘z jamoasini tuzadi va tarkibini boshqaradi. Turnirni tahrirlay olmaydi.",
    share: "Ligalar.uz sardorlar kodi: {0}"
  },
  viewer: {
    title: "Kuzatuvchilar kodi",
    description: "Kuzatuvchi jadval, o‘yinlar va natijalarni ko‘radi, PNG yuklab oladi. Hech narsani o‘zgartira olmaydi.",
    share: "Ligalar.uz kuzatuvchi kodi: {0}"
  }
};

const seatRoleLabels: Record<string, string> = {
  viewer: "Kuzatuvchi",
  admin: "Yordamchi admin"
};

function describeError(error: { message?: string } | null | undefined, fallback: string) {
  return describeAccessError(error?.message) ?? fallback;
}

// The tournament's two shared codes (captains, viewers) and the people who
// hold the organization's extra seats (viewers and older staff seats).
export function InviteManager({ tournamentId, tournamentStatus, currentUserId, members, invites: initialInvites, accessCodes: initialCodes, seatLimit, canManage, preview = false }: InviteManagerProps) {
  const { t, localize } = useI18n();
  const confirm = useConfirm();
  const headingId = useId();
  const [codes, setCodes] = useState(initialCodes);
  const [seats, setSeats] = useState(() => initialInvites.filter((invite) => invite.kind === "viewer" || invite.kind === "staff"));
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const origin = useBrowserOrigin();

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const memberNames = new Map(members.map((member) => [member.user_id, member.full_name?.trim() || null]));
  const isBusy = busyId !== null;

  async function run(id: string, action: () => Promise<void>) {
    if (preview) {
      setNotice("Preview rejimida kodlar saqlanmaydi.");
      return;
    }
    setBusyId(id);
    setError(null);
    try {
      await action();
    } finally {
      setBusyId(null);
    }
  }

  async function regenerate(kind: TournamentCodeKind) {
    if (!(await confirm({ message: t("Eski kod ishlamay qoladi. Kirib bo‘lganlar o‘z o‘rnida qoladi. Davom etasizmi?"), confirmLabel: t("Yangi kod yaratish") }))) return;
    void run(kind, async () => {
      const { data, error: regenerateError } = await createSupabaseBrowserClient().rpc("regenerate_tournament_code", { target_tournament_id: tournamentId, code_kind: kind });
      if (regenerateError || !data) {
        setError(describeError(regenerateError, "Kodni yangilab bo‘lmadi."));
        return;
      }
      setCodes((current) => [...current.filter((item) => item.kind !== kind), data]);
      setNotice("Yangi kod yaratildi.");
    });
  }

  async function remove(seat: Invite) {
    if (!(await confirm({ message: t("Bu odam kirish huquqini yo‘qotadi. Davom etasizmi?"), confirmLabel: t("O‘chirish"), tone: "danger" }))) return;
    void run(seat.id, async () => {
      const { error: deleteError } = await createSupabaseBrowserClient().rpc("delete_invite", { target_invite_id: seat.id });
      if (deleteError) {
        setError(describeError(deleteError, "O‘rinni o‘chirib bo‘lmadi."));
        return;
      }
      setSeats((current) => current.filter((item) => item.id !== seat.id));
      setNotice("O‘rin bo‘shatildi.");
    });
  }

  async function copy(code: string) {
    if (await copyText(formatInviteCode(code))) setNotice("Kod nusxalandi.");
    else setError("Nusxalab bo‘lmadi. Kodni qo‘lda yozib oling.");
  }

  return (
    <section className="members-section" aria-labelledby={headingId}>
      <div className="section-page-header">
        <div>
          <span className="page-eyebrow">{t("Kirish kodlari")}</span>
          <h2 className="page-title" id={headingId}>{t("Sardorlar va kuzatuvchilar")}</h2>
          <p className="page-description">{t("Kodlarni kerakli odamlarga yuboring. Kod bilan kirgan odam o‘z rolini oladi.")}</p>
        </div>
      </div>

      {notice && <div className="inline-alert dashboard-alert" role="status"><span className="state-icon"><CheckCircle2 size={18} aria-hidden="true" /></span><div className="state-body"><p>{localize(notice)}</p></div></div>}
      {error && <div className="inline-alert inline-alert--error dashboard-alert" role="alert"><span className="state-icon"><AlertCircle size={18} aria-hidden="true" /></span><div className="state-body"><p>{localize(error)}</p></div></div>}

      <div className="data-card management-card">
        <ul className="archive-list">
          {(["captain", "viewer"] as const).map((kind) => {
            const item = codes.find((code) => code.kind === kind);
            const details = codeDetails[kind];
            const link = item && origin ? buildInviteLink(origin, item.code) : "";
            return (
              <li key={kind}>
                <div>
                  <strong>{kind === "captain" ? <Shield size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />} {t(details.title)}</strong>
                  {item ? <code className="invite-code"><KeyRound size={13} aria-hidden="true" /> {formatInviteCode(item.code)}</code> : <small>{t("Kod hali yaratilmagan")}</small>}
                  <small>{t(details.description)}</small>
                  {kind === "captain" && tournamentStatus !== "draft" && <small>{t("Turnir boshlangan: sardorlar yangi jamoa yarata olmaydi.")}</small>}
                </div>
                <div className="table-actions">
                  {busyId === kind ? <span className="spinner" aria-hidden="true" /> : <>
                    {item && <button className="icon-button" type="button" onClick={() => copy(item.code)} aria-label={t("Kodni nusxalash")} title={t("Kodni nusxalash")}><Copy size={16} aria-hidden="true" /></button>}
                    {item && link && <a className="icon-button" href={buildTelegramShareUrl(link, t(details.share, formatInviteCode(item.code)))} target="_blank" rel="noopener noreferrer" aria-label={t("Telegram orqali yuborish")} title={t("Telegram orqali yuborish")}><Send size={16} aria-hidden="true" /></a>}
                    {canManage && <button className="icon-button" type="button" onClick={() => regenerate(kind)} disabled={isBusy} aria-label={t("Yangi kod yaratish")} title={t("Yangi kod yaratish")}><RefreshCw size={16} aria-hidden="true" /></button>}
                  </>}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="data-card management-card">
        <div className="data-card-header">
          <div className="data-card-title">
            <span className="data-card-icon"><Users size={20} aria-hidden="true" /></span>
            <div>
              <h3>{t("Kuzatuvchilar")}</h3>
              <p>{t("{0} / {1} ta ishlatilgan", seats.length, seatLimit)}</p>
            </div>
          </div>
        </div>
        {seats.length > 0 ? (
          <ul className="archive-list">
            {seats.map((seat) => (
              <li key={seat.id}>
                <div>
                  <strong>{seat.holder_user_id ? memberNames.get(seat.holder_user_id) ?? t("Ismsiz a’zo") : t("Hali hech kim kirmagan")}</strong>
                  <small>{localize(seatRoleLabels[seat.role ?? "viewer"] ?? "Kuzatuvchi")}</small>
                </div>
                <div className="table-actions">
                  {busyId === seat.id ? <span className="spinner" aria-hidden="true" /> : canManage && seat.holder_user_id !== currentUserId && <button className="icon-button" type="button" onClick={() => remove(seat)} disabled={isBusy} aria-label={t("O‘rinni bo‘shatish")} title={t("O‘rinni bo‘shatish")}><Trash2 size={16} aria-hidden="true" /></button>}
                </div>
              </li>
            ))}
          </ul>
        ) : <div className="table-empty">{t("Hali hech kim kuzatuvchi kodi bilan kirmagan.")}</div>}
      </div>
    </section>
  );
}
