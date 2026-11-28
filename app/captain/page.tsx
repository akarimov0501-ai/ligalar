import { StandaloneLanguageSwitcher } from "@/components/language-switcher";
import { getServerI18n, localizeMetadata } from "@/lib/i18n/server";
import { LoadErrorState, SupabaseConfigState } from "@/components/page-states";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, KeyRound, Lock, Shield } from "lucide-react";
import { redirect } from "next/navigation";
import { Brand } from "@/components/brand";
import { CaptainTeamForm } from "@/components/captain-team-form";
import { RosterPanel } from "@/components/roster-panel";
import { SignOutButton } from "@/components/sign-out-button";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient, getServerUser } from "@/lib/supabase/server";
import { logServerError } from "@/lib/observability";
import { formatInviteCode } from "@/lib/invite-code";

const baseMetadata: Metadata = {
  title: "Sardor kabineti",
  robots: { index: false, follow: false }
};
export const dynamic = "force-dynamic";

export default async function CaptainPage() {
  const { t, localize } = await getServerI18n();
  if (!isSupabaseConfigured) {
    return <SupabaseConfigState />;
  }

  const supabase = await createSupabaseServerClient();
  const user = await getServerUser(supabase);
  if (!user) redirect("/login?next=/captain");

  const [{ data: seats, error }, { data: seatCodes }] = await Promise.all([
    supabase.rpc("get_captain_seats"),
    // Each captain's personal code: the shared tournament code would create a new empty seat on another device.
    supabase.from("invites").select("id, code").eq("kind", "captain").eq("holder_user_id", user.id)
  ]);
  const codesBySeat = new Map((seatCodes ?? []).map((seat) => [seat.id, seat.code]));
  if (error) {
    logServerError("captain", error);
    return <LoadErrorState title="Kabinetni yuklab bo‘lmadi" description="Sahifani yangilab ko‘ring." retryHref="/captain" />;
  }

  return (
    <main className="auth-page"><StandaloneLanguageSwitcher />
      <section className="auth-card" aria-labelledby="captain-title">
        <Link className="login-header__brand" href="/" aria-label={t("Ligalar.uz bosh sahifasi")}><Brand /></Link>
        <div className="auth-page__heading">
          <span className="state-icon"><Shield size={24} aria-hidden="true" /></span>
          <h1 id="captain-title">{t("Sardor kabineti")}</h1>
          <p>{t("Faqat o‘z jamoangiz tarkibini boshqarasiz.")}</p>
        </div>

        {!seats || seats.length === 0 ? (
          <p className="form-hint">{t("Sizga hali jamoa biriktirilmagan. Tashkilotchidan sardor kodini so‘rang va ")}<Link href="/join">{t("kod bilan kiring")}</Link>.</p>
        ) : seats.map((seat) => {
          if (seat.access === "none") {
            return (
              <section key={seat.invite_id} aria-label={seat.tournament_name} className="captain-seat">
                <h2>{localize(seat.team_name ?? seat.tournament_name)}</h2>
                <p className="form-hint"><Lock size={14} aria-hidden="true" /> {t("Tashkilotchining obunasi tugagan. Turnir ma’lumotlari obuna yangilangandan keyin ochiladi.")}</p>
              </section>
            );
          }

          const writable = seat.access === "full";
          const canEditTeam = writable && seat.tournament_status === "draft";
          return (
            <section key={seat.invite_id} aria-label={seat.team_name ?? seat.tournament_name} className="captain-seat">
              <h2>{localize(seat.team_name ?? t("Yangi jamoa"))}</h2>
              <p className="form-hint">{seat.organization_name} • {seat.tournament_name}</p>
              <Link className="button button--secondary button--small" href={`/schedule?tournament=${seat.tournament_id}`}><CalendarDays size={15} aria-hidden="true" /> {t("Turnir jadvali va natijalar")}</Link>
              {codesBySeat.get(seat.invite_id) && <p className="form-hint">{t("Shaxsiy kodingiz: ")}<code className="invite-code"><KeyRound size={13} aria-hidden="true" /> {formatInviteCode(codesBySeat.get(seat.invite_id)!)}</code></p>}
              {!writable && <p className="form-hint" role="status">{t("Obuna muddati tugagan: hozircha faqat ko‘rish mumkin.")}</p>}
              {(canEditTeam || !seat.team_id) && <CaptainTeamForm inviteId={seat.invite_id} organizationId={seat.organization_id} teamId={seat.team_id} initialName={seat.team_name ?? ""} initialShortName={seat.short_name ?? ""} crestUrl={seat.crest_url} disabled={!canEditTeam} />}
              {!seat.team_id && seat.tournament_status !== "draft" && <p className="form-hint">{t("Turnir boshlangan: yangi jamoa yaratib bo‘lmaydi.")}</p>}
              {seat.team_id
                ? <RosterPanel organizationId={seat.organization_id} tournamentId={seat.tournament_id} teamId={seat.team_id} rosterLimit={seat.roster_limit} canEdit={writable && seat.tournament_status !== "completed"} />
                : <p className="form-hint">{t("Tarkibni jamoa yaratilgandan keyin kiritasiz.")}</p>}
            </section>
          );
        })}

        {user.is_anonymous && seats && seats.length > 0 && <p className="form-hint">{t("Boshqa qurilmadan jamoangizga kirish uchun shaxsiy kodingizni saqlab qo‘ying.")}</p>}
        <div className="table-actions"><SignOutButton isAnonymous={user.is_anonymous} seat={seatCodes?.[0] ? { code: seatCodes[0].code, kind: "captain" } : undefined} /></div>
      </section>
    </main>
  );
}

export const generateMetadata = () => localizeMetadata(baseMetadata);
