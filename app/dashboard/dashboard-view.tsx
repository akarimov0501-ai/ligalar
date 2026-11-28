"use client";

import type { Locale } from "@/lib/i18n/locale";
import { LanguageSwitcher } from "@/components/language-switcher";
import { useI18n } from "@/components/locale-provider";
import { useConfirm } from "@/components/confirm-dialog";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Goal,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  MapPin,
  Menu,
  Plus,
  Search,
  Settings2,
  Shield,
  ShieldCheck,
  Trophy,
  UserPlus,
  X,
  Zap
} from "lucide-react";
import { Brand } from "@/components/brand";
import { getInitials } from "@/components/workspace-shell";
import { SeatCodeCard } from "@/components/seat-code-card";
import { PlayoffBracket } from "@/components/playoff-bracket";
import { TournamentCreateModal, type TournamentDraft } from "@/components/tournament-create-modal";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatTashkentDateTime, formatTashkentDayMonth, formatTashkentTime } from "@/lib/date";
import type { AppRole, SubscriptionStatus, TournamentStatus } from "@/lib/supabase/types";
import { SubscriptionBanner } from "@/components/subscription-banner";
import { withTournament } from "@/lib/tournament-link";
import { describeAccessError, isSequentialPlan, tournamentLimitReached } from "@/lib/subscription";
import { getCodeSignOutWarning, signOutAndReleaseSeats } from "@/lib/sign-out";
import type { DashboardSnapshot, DashboardUser, LiveMatch, StandingRow, TournamentEvent, UpcomingMatch } from "@/lib/dashboard";

type DashboardViewProps = {
  user: DashboardUser;
  snapshot: DashboardSnapshot;
  subscription: SubscriptionStatus | null;
  isOrganizer: boolean;
  error: string | null;
  preview: boolean;
  openCreate?: boolean;
};

type Notice = {
  type: "info" | "success" | "error";
  text: string;
} | null;

type MobileDashboardSection = "overview" | "matches" | "standings" | "events";

// The referee role is not used: no seat or membership can hold it (blocked in the database).
const roleLabels: Partial<Record<AppRole, string>> = {
  admin: "Liga admini",
  captain: "Jamoa sardori",
  viewer: "Kuzatuvchi"
};

const navItems = [
  { label: "Boshqaruv paneli", href: "/dashboard", icon: LayoutDashboard, active: true },
  { label: "Turnir boshqaruvi", href: "/manage", icon: Settings2, active: false },
  { label: "Turnir jadvali va taqvim", href: "/schedule", icon: ListOrdered, active: false }
];

const mobileDashboardSections: Array<{ value: MobileDashboardSection; label: string; icon: typeof LayoutDashboard }> = [
  { value: "overview", label: "Bosh sahifa", icon: LayoutDashboard },
  { value: "matches", label: "O‘yinlar", icon: CalendarDays },
  { value: "standings", label: "Jadval", icon: Trophy },
  { value: "events", label: "Hodisalar", icon: Activity }
];

function formatEventDate(value: string, locale: Locale) {
  return `${formatTashkentDayMonth(value, locale)}, ${formatTashkentTime(value)}`;
}

function getStatusLabel(status: string) {
  if (status === "active") return "Mavsum faol";
  if (status === "completed") return "Mavsum yakunlangan";
  return "Tayyorlanmoqda";
}

function EventIcon({ type }: { type: TournamentEvent["type"] }) {
  if (type === "goal") {
    return <Goal size={21} aria-hidden="true" />;
  }

  if (type === "red_card" || type === "yellow_card") {
    return <AlertTriangle size={21} aria-hidden="true" />;
  }

  return <Activity size={21} aria-hidden="true" />;
}

function SidebarContent({ user, tournamentId, onLogout, isLoggingOut, preview }: { user: DashboardUser; tournamentId: string | null; onLogout: () => void; isLoggingOut: boolean; preview: boolean }) {
  const { t, localize } = useI18n();
  return (
    <div className="sidebar__inner">
      <div className="sidebar__brand-wrap">
        <a href="/dashboard" aria-label={t("Ligalar.uz dashboard")}>
          <Brand tone="dark" />
        </a>
      </div>
      <div className="sidebar__section">
        <p className="sidebar__section-label">{t("Boshqaruv menyusi")}</p>
        <nav className="sidebar__nav" aria-label={t("Boshqaruv menyusi")}>
          {navItems.map(({ label, href, icon: Icon, active }) => (
            <Link className={`sidebar__link${active ? " is-active" : ""}`} href={href === "/dashboard" ? href : withTournament(href, tournamentId)} key={label} aria-current={active ? "page" : undefined}>
              <span className="sidebar__link-icon"><Icon size={19} aria-hidden="true" /></span>
              <span className="sidebar__link-label">{localize(label)}</span>
            </Link>
          ))}
        </nav>
      </div>
      <div className="sidebar__footer">
        <div className="sidebar__season-card">
          <span className="sidebar__season-dot" aria-hidden="true" />
          <span>{localize((user.role && roleLabels[user.role]) || "Rol biriktirilmagan")}</span>
          <ShieldCheck size={15} aria-hidden="true" className="ml-auto opacity-70" />
        </div>
        {user.isAnonymous && user.seatCode && <SeatCodeCard code={user.seatCode.code} />}
        <div className="sidebar__user">
          <span className="sidebar__avatar">{getInitials(user.fullName)}</span>
          <span className="sidebar__user-body">
            <span className="sidebar__user-name">{user.fullName}</span>
            <span className="sidebar__user-role">{user.email}</span>
          </span>
          <button className="sidebar__logout" type="button" onClick={onLogout} disabled={isLoggingOut} aria-label={t(preview ? "Preview rejimidan chiqish" : "Tizimdan chiqish")} title={t(preview ? "Preview rejimi" : "Tizimdan chiqish")}>
            <LogOut size={17} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

function LiveMatchCard({ match }: { match: LiveMatch }) {
  const { t, localize } = useI18n();
  return (
    <article className="live-match-card live-match-card--live" aria-label={t("Jonli o‘yin")}>
      <div className="live-match-card__topline">
        <div className="live-match-card__status-group">
          <span className="status-chip status-chip--live"><span className="live-dot" aria-hidden="true" /> {t(" Jonli efir")}</span>
          <span className="status-chip status-chip--upcoming">{localize(match.minute ? `${match.minute}′ daqiqa` : "Jonli")}</span>
        </div>
        {match.venue && <span className="live-match-card__location"><MapPin size={15} aria-hidden="true" /> {match.venue}</span>}
      </div>
      <div className="live-match-card__scoreboard">
        <div className="live-match-team live-match-team--home">
          <div>
            <strong className="live-match-team__name">{match.homeTeam}</strong>
            <span className="live-match-team__meta">{t("Uy jamoasi")}</span>
          </div>
          <span className="live-match-team__crest">{match.homeShortName}</span>
        </div>
        <div className="live-match-score live-match-score--live" aria-label={t("{0} dan {1}", match.homeScore, match.awayScore)}>
          <div className="live-match-score__values"><strong>{match.homeScore}</strong><span>:</span><strong>{match.awayScore}</strong></div>
          <span className="live-match-score__time">{localize(match.status === "halftime" ? "Tanaffus" : match.minute ? `${match.minute}′` : "Jonli")}</span>
        </div>
        <div className="live-match-team live-match-team--away">
          <span className="live-match-team__crest">{match.awayShortName}</span>
          <div>
            <strong className="live-match-team__name">{match.awayTeam}</strong>
            <span className="live-match-team__meta">{t("Mehmon jamoa")}</span>
          </div>
        </div>
      </div>
      {match.events.length > 0 && <div className="live-match-card__events"><div className="live-match-card__event"><Zap size={16} aria-hidden="true" /><span>{localize(match.events.join(" — "))}</span></div></div>}
    </article>
  );
}

// The default link manages the schedule; a pending match links straight to its result form instead.
function FixtureCard({ match, action }: { match: UpcomingMatch; action?: { href: string; label: string } }) {
  const { t, locale } = useI18n();
  return (
    <article className="fixture-card">
      <div className="fixture-card__main">
        <time className="fixture-card__time" dateTime={match.kickoffAt}>
          <strong>{formatTashkentTime(match.kickoffAt)}</strong>
          <span>{formatTashkentDayMonth(match.kickoffAt, locale)}</span>
        </time>
        <div className="fixture-card__teams">
          <span>{match.homeTeam}</span>
          <span className="fixture-card__versus">{t("vs")}</span>
          <span>{match.awayTeam}</span>
        </div>
      </div>
      <div className="fixture-card__details">
        {match.venue && <span className="fixture-card__location"><MapPin size={15} aria-hidden="true" /><span>{match.venue}</span></span>}
        <Link className={`button ${action ? "button--primary" : "button--secondary"} button--small`} href={action?.href ?? "/manage"}>{t(action?.label ?? "Boshqarish")}</Link>
      </div>
    </article>
  );
}

function StandingsTable({ rows, groupName }: { rows: StandingRow[]; groupName: string }) {
  const { t, localize } = useI18n();
  return (
    <div className="standings-table-wrap">
      <table className="standings-table">
        <caption className="sr-only">{localize(groupName)} {t(" bo‘yicha turnir jadvali")}</caption>
        <thead>
          <tr><th scope="col">#</th><th scope="col">{t("Jamoa")}</th><th scope="col">{t("O‘")}</th><th scope="col">{t("T/N")}</th><th scope="col">{t("Ochko")}</th></tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.teamId} data-zone={row.zone}>
              <td className="standings-table__position">{index + 1}</td>
              <td><span className="standings-table__team"><span className="team-crest team-crest--small">{row.shortName}</span><span>{row.name}</span></span></td>
              <td>{row.played}</td>
              <td>{row.goalDifference > 0 ? `+${row.goalDifference}` : row.goalDifference}</td>
              <td className="standings-table__points">{row.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EventCard({ event }: { event: TournamentEvent }) {
  const { localize, locale } = useI18n();
  const eventClass = event.type === "red_card" ? "event-card--error" : event.type === "yellow_card" ? "event-card--warning" : event.type === "note" ? "event-card--info" : "";
  const badgeClass = event.type === "red_card" ? "status-chip--live" : event.type === "yellow_card" ? "status-chip--upcoming" : "status-chip--neutral";

  return (
    <article className={`event-card ${eventClass}`}>
      <span className="event-card__icon"><EventIcon type={event.type} /></span>
      <div className="event-card__body">
        <div className="event-card__top">
          <span className={`status-chip ${badgeClass}`}>{localize(event.type === "red_card" ? "Qizil kartochka" : event.type === "yellow_card" ? "Sariq kartochka" : "Turnir hodisasi")}</span>
          <time className="event-card__time" dateTime={event.createdAt}>{localize(formatEventDate(event.createdAt, locale))}</time>
        </div>
        <h3 className="event-card__title">{localize(event.title)}</h3>
        <p className="event-card__description">{localize(event.description)}</p>
        {event.teamName && <p className="event-card__team">{event.teamName}</p>}
      </div>
    </article>
  );
}

export function DashboardView({ user, snapshot, subscription, isOrganizer, error, preview, openCreate = false }: DashboardViewProps) {
  const { t, localize, unit, count } = useI18n();
  const confirm = useConfirm();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileSection, setMobileSection] = useState<MobileDashboardSection>("overview");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState<Notice>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [tournamentModalOpen, setTournamentModalOpen] = useState(openCreate && (preview || user.canCreateTournament));
  const [tournamentSubmitting, setTournamentSubmitting] = useState(false);
  const [tournamentError, setTournamentError] = useState<string | null>(null);
  const [previewTournament, setPreviewTournament] = useState<{ name: string; season: string; status: TournamentStatus } | null>(null);

  const filteredUpcoming = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return snapshot.upcomingMatches;
    return snapshot.upcomingMatches.filter((match) => `${match.homeTeam} ${match.awayTeam} ${match.venue ?? ""}`.toLowerCase().includes(query));
  }, [search, snapshot.upcomingMatches]);

  const filteredPending = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return snapshot.pendingResults;
    return snapshot.pendingResults.filter((match) => `${match.homeTeam} ${match.awayTeam} ${match.venue ?? ""}`.toLowerCase().includes(query));
  }, [search, snapshot.pendingResults]);

  const filteredStandings = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return snapshot.standings;
    return snapshot.standings.filter((row) => row.name.toLowerCase().includes(query));
  }, [search, snapshot.standings]);

  const cardCount = snapshot.redCards + snapshot.yellowCards;
  // Results are entered on /manage, which only league admins can open.
  const canEnterResults = user.role === "admin";
  const showPlayoffLegend = filteredStandings.some((row) => row.zone === "playoff");
  // A cup that starts with the playoff has no group table: its bracket takes the table's place.
  const startsWithPlayoff = snapshot.startStage === "playoff";
  const progress = snapshot.totalMatches > 0 ? Math.round((snapshot.completedMatches / snapshot.totalMatches) * 100) : 0;
  const averageGoals = snapshot.completedMatches > 0 ? (snapshot.goals / snapshot.completedMatches).toFixed(1) : "0.0";

  const organizationId = snapshot.organizationId;
  useEffect(() => {
    if (preview || !organizationId) return;

    let active = true;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const supabase = createSupabaseBrowserClient();
    const scheduleRefresh = () => {
      if (!active || refreshTimer) return;
      refreshTimer = setTimeout(() => {
        refreshTimer = undefined;
        router.refresh();
      }, 800);
    };
    // Only this organization's rows: unfiltered subscriptions make Realtime
    // evaluate every change in every organization for each open dashboard.
    const filter = `organization_id=eq.${organizationId}`;
    const channel = supabase
      .channel(`dashboard-live-data:${organizationId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "matches", filter }, scheduleRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "match_events", filter }, scheduleRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "teams", filter }, scheduleRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "tournaments", filter }, scheduleRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "bracket_nodes", filter }, scheduleRefresh)
      .subscribe();

    return () => {
      active = false;
      if (refreshTimer) clearTimeout(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [organizationId, preview, router]);

  async function handleLogout() {
    if (preview) {
      router.replace("/login");
      return;
    }
    if (user.isAnonymous && !(await confirm({ message: t(...getCodeSignOutWarning(user.seatCode)), confirmLabel: t("Chiqish") }))) return;

    setIsLoggingOut(true);
    try {
      await signOutAndReleaseSeats(createSupabaseBrowserClient(), user.isAnonymous);
      router.replace("/login");
      router.refresh();
    } catch {
      setNotice({ type: "error", text: "Tizimdan chiqib bo‘lmadi. Qayta urinib ko‘ring." });
    } finally {
      setIsLoggingOut(false);
    }
  }

  function selectMobileSection(section: MobileDashboardSection) {
    setMobileSection(section);
    setSearch("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Without a tournament the snapshot carries a placeholder title, which is translated; real names are not.
  const currentTournamentName = previewTournament?.name ?? (snapshot.hasTournament ? snapshot.tournamentName : t(snapshot.tournamentName));
  const currentTournamentSeason = previewTournament?.season ?? snapshot.tournamentSeason;
  const currentTournamentStatus = previewTournament?.status ?? snapshot.tournamentStatus;
  // Shortcuts that fit the stage: building the tournament, playing it, or wrapping it up.
  const quickActions = currentTournamentStatus === "completed"
    ? [{ href: withTournament("/manage", snapshot.tournamentId), icon: Trophy, label: "Turnir yakuni", meta: "Chempion, Excel fayl va arxiv" }, { href: withTournament("/schedule", snapshot.tournamentId), icon: ListOrdered, label: "Turnir jadvali", meta: "Guruhlar, taqvim va PNG" }]
    : currentTournamentStatus === "active"
      ? [{ href: withTournament("/manage", snapshot.tournamentId), icon: CalendarDays, label: "Natija kiritish", meta: "O‘yin natijalari, gollar va kartochkalar" }, { href: withTournament("/schedule", snapshot.tournamentId), icon: ListOrdered, label: "Turnir jadvali", meta: "Guruhlar, taqvim va PNG" }]
      : [{ href: withTournament("/manage", snapshot.tournamentId), icon: UserPlus, label: "Jamoalarni boshqarish", meta: "Turnirga jamoa qo‘shish yoki arxivlash" }, { href: withTournament("/manage", snapshot.tournamentId), icon: CalendarDays, label: "O‘yin qo‘shish", meta: "Reja va natijani boshqarish" }];

  function openTournamentCreate() {
    setTournamentError(null);
    setTournamentModalOpen(true);
  }

  function closeTournamentCreate() {
    if (tournamentSubmitting) return;
    setTournamentError(null);
    setTournamentModalOpen(false);
    if (openCreate && !preview) router.replace("/dashboard", { scroll: false });
  }

  async function handleCreateTournament(values: TournamentDraft) {
    setTournamentSubmitting(true);
    setTournamentError(null);

    try {
      if (preview) {
        setPreviewTournament({ name: values.name, season: values.season, status: "draft" });
        setTournamentModalOpen(false);
        setNotice({ type: "success", text: `${values.name} turniri preview rejimida yaratildi.` });
        return;
      }

      if (!user.canCreateTournament) {
        setTournamentError("Bu amalni faqat liga admini bajarishi mumkin.");
        return;
      }

      const supabase = createSupabaseBrowserClient();
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) {
        setTournamentError("Sessiya muddati tugagan. Qayta kiring.");
        return;
      }

      const { data: membership, error: membershipError } = await supabase
        .from("organization_members")
        .select("organization_id, role")
        .eq("user_id", userData.user.id)
        .eq("status", "active")
        .order("created_at", { ascending: true })
        .order("organization_id", { ascending: true })
        .limit(1)
        .maybeSingle();

      if (membershipError || !membership || membership.role !== "admin") {
        setTournamentError("Turnir yaratish huquqi faqat liga adminida mavjud.");
        return;
      }

      const { error: insertError } = await supabase
        .from("tournaments")
        .insert({
          organization_id: membership.organization_id,
          name: values.name,
          season: values.season,
          // Teams are added only while a tournament is a draft; it is started from /manage.
          status: "draft",
          team_entry_mode: values.teamEntryMode,
          start_stage: values.startStage,
          start_date: values.startDate,
          end_date: values.endDate,
          created_by: userData.user.id
        })
        .select("id")
        .single();

      if (insertError) {
        const reason = insertError.message.toLowerCase();
        setTournamentError(describeAccessError(insertError.message) ?? (reason.includes("duplicate") || reason.includes("unique") ? "Bunday nom va mavsumdagi turnir allaqachon mavjud." : "Turnirni saqlab bo‘lmadi. Ma’lumotlarni tekshirib, qayta urinib ko‘ring."));
        return;
      }

      setTournamentModalOpen(false);
      setNotice({ type: "success", text: `${values.name} turniri muvaffaqiyatli yaratildi.` });
      // Back to the top, where the notice is, and drop ?new=1 so a reload does not reopen the form.
      // The URL changes without a navigation: a router.replace racing router.refresh could show
      // a cached dashboard from before the tournament existed.
      window.scrollTo({ top: 0 });
      window.history.replaceState(null, "", "/dashboard");
      router.refresh();
    } catch {
      setTournamentError("Turnirni saqlab bo‘lmadi. Qayta urinib ko‘ring.");
    } finally {
      setTournamentSubmitting(false);
    }
  }

  return (
    <div className="dashboard-page" data-mobile-section={mobileSection}>
      <div className="dashboard-layout">
        <aside className="dashboard-sidebar" aria-label={t("Asosiy menyu")}>
          <SidebarContent user={user} tournamentId={snapshot.tournamentId} onLogout={handleLogout} isLoggingOut={isLoggingOut} preview={preview} />
        </aside>

        <div className={`mobile-offcanvas${mobileMenuOpen ? " is-open" : ""}`} aria-hidden={!mobileMenuOpen} inert={!mobileMenuOpen}>
          <div className="mobile-offcanvas__header">
            <span className="mobile-offcanvas__title">{t("Menyu")}</span>
            <button className="mobile-offcanvas__close" type="button" onClick={() => setMobileMenuOpen(false)} aria-label={t("Menyuni yopish")}><X size={20} aria-hidden="true" /></button>
          </div>
          <div className="mobile-offcanvas__body"><SidebarContent user={user} tournamentId={snapshot.tournamentId} onLogout={handleLogout} isLoggingOut={isLoggingOut} preview={preview} /></div>
        </div>
        <button className={`mobile-offcanvas__backdrop${mobileMenuOpen ? " is-open" : ""}`} type="button" aria-label={t("Menyuni yopish")} onClick={() => setMobileMenuOpen(false)} />

        <div className="dashboard-main">
          <header className="dashboard-topbar">
            <div className="dashboard-topbar__inner">
              <div className="dashboard-topbar__leading">
                <button className="mobile-menu-button" type="button" onClick={() => setMobileMenuOpen(true)} aria-label={t("Menyuni ochish")}><Menu size={20} aria-hidden="true" /></button>
                <div className="dashboard-topbar__title-wrap">
                  <strong className="dashboard-topbar__title">{snapshot.organizationName}</strong>
                  <span className="dashboard-topbar__subtitle">{currentTournamentName}</span>
                </div>
              </div>
              {preview && <span className="preview-badge">{t("Preview rejimi")}</span>}
              <div className="dashboard-search">
                <label className="sr-only" htmlFor="dashboard-search">{t("Jamoalar va o‘yinlar qidirish")}</label>
                <div className="input-shell">
                  <span className="input-shell__icon"><Search size={17} aria-hidden="true" /></span>
                  <input className="form-control" id="dashboard-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("Jamoalar yoki o‘yinlar...")} />
                </div>
              </div>
              <div className="dashboard-topbar__trailing"><LanguageSwitcher />
                <button className="button button--primary button--small dashboard-create-button" type="button" onClick={openTournamentCreate} disabled={!user.canCreateTournament} title={t(user.canCreateTournament ? "Yangi turnir yaratish" : !isOrganizer ? "Turnirni faqat tashkilotchi yaratadi" : subscription && tournamentLimitReached(subscription) ? (isSequentialPlan(subscription) ? "Yangi turnir uchun avval joriy turnirni yakunlang" : "Tarifdagi turnirlar limiti tugadi") : "Turnir yaratish uchun faol obuna kerak")}><Plus size={16} aria-hidden="true" /> {t(" Yangi turnir")}</button>
                <div className="profile-button">
                  <span className="user-avatar">{getInitials(user.fullName)}</span>
                  <span className="profile-button__copy"><strong>{user.fullName}</strong><small>{localize((user.role && roleLabels[user.role]) || "Rol yo‘q")}</small></span>
                </div>
              </div>
            </div>
          </header>

          <main className="dashboard-content">
            <div className="dashboard-content__inner">
              {subscription && <SubscriptionBanner subscription={subscription} isOrganizer={isOrganizer} organizationId={organizationId} />}
              {error && <div className="inline-alert inline-alert--error dashboard-alert" role="alert"><span className="state-icon"><AlertTriangle size={18} aria-hidden="true" /></span><div className="state-body"><strong>{localize(snapshot.hasTournament ? "Ma’lumotlar to‘liq emas" : "Tizimni sozlash kerak")}</strong><p>{localize(error)}</p></div></div>}
              {notice && <div className={`inline-alert${notice.type === "error" ? " inline-alert--error" : ""} dashboard-alert`} role="status" aria-live="polite"><span className="state-icon"><CheckCircle2 size={18} aria-hidden="true" /></span><div className="state-body"><p>{localize(notice.text)}</p></div></div>}

              <section className="dashboard-banner mobile-dashboard-section mobile-dashboard-section--overview" aria-labelledby="tournament-title">
                <div className="dashboard-banner__content">
                  <div className="dashboard-banner__copy">
                    <div className="dashboard-banner__eyebrow">
                      {snapshot.hasTournament && <span className="status-chip status-chip--upcoming"><span className="status-chip__dot" aria-hidden="true" /> {localize(getStatusLabel(currentTournamentStatus))}</span>}
                      {currentTournamentSeason && <span>• {currentTournamentSeason}</span>}
                    </div>
                    <h1 className="dashboard-banner__title" id="tournament-title">{currentTournamentName}</h1>
                    {currentTournamentStatus === "completed" && snapshot.championName && <p className="dashboard-banner__champion"><Trophy size={18} aria-hidden="true" /> {t("Chempion: {0}", snapshot.championName)} 🏆</p>}
                    <p className="dashboard-banner__subtitle">{t(!snapshot.hasTournament ? (user.canCreateTournament ? "Boshlash uchun turnir yarating: nomi va sanalarini kiriting, keyin jamoalarni qo‘shasiz." : "Hozircha turnir yo‘q. Tashkilotchi turnir yaratgach, u shu yerda ko‘rinadi.") : currentTournamentStatus === "completed" ? "Turnir yakunlandi: natijalar qulflangan. Jadval, Excel fayl va arxiv turnir boshqaruvida." : "Turnir holati, o‘yinlar va tashkilot amallarini bir markazdan boshqaring.")}</p>
                  </div>
                  <div className="dashboard-banner__actions">
                    {snapshot.tournaments.length > 1 && (
                      <label className="filter-select dashboard-banner__tournament">
                        <span className="sr-only">{t("Turnirni tanlang")}</span>
                        <select value={snapshot.tournamentId ?? ""} onChange={(event) => router.push(`/dashboard?tournament=${event.target.value}`)}>
                          {snapshot.tournaments.map((item) => <option value={item.id} key={item.id}>{item.name} • {item.season}{localize(item.status === "active" ? " (faol)" : item.status === "completed" ? " (yakunlangan)" : " (tayyorlov)")}</option>)}
                        </select>
                      </label>
                    )}
                    {!snapshot.hasTournament
                      ? user.canCreateTournament && <button className="button button--success" type="button" onClick={openTournamentCreate}><Plus size={17} aria-hidden="true" /> {t(" Yangi turnir yaratish")}</button>
                      : <Link className="button button--secondary" href={withTournament("/manage", snapshot.tournamentId)}><Settings2 size={17} aria-hidden="true" /> {t(" Turnir boshqaruvi")}</Link>}
                    {!snapshot.hasTournament ? null : currentTournamentStatus === "draft" && user.role === "admin"
                      ? <Link className="button button--success" href={withTournament("/manage", snapshot.tournamentId)}><UserPlus size={17} aria-hidden="true" /> {t(" Jamoa qo‘shish")}</Link>
                      : <Link className="button button--success" href={withTournament("/schedule", snapshot.tournamentId)}><ListOrdered size={17} aria-hidden="true" /> {t(" Turnir jadvali")}</Link>}
                  </div>
                </div>
              </section>

              <section className="kpi-grid mobile-dashboard-section mobile-dashboard-section--overview" aria-label={t("Turnir ko‘rsatkichlari")}>
                <article className="kpi-card"><div className="kpi-card__header"><span className="kpi-card__label">{t("Faol jamoalar")}</span><span className="kpi-card__icon"><Shield size={20} aria-hidden="true" /></span></div><div className="kpi-card__value-row"><strong className="kpi-card__value">{snapshot.activeTeams}</strong><span className="kpi-card__unit">{unit(snapshot.activeTeams, "ta jamoa")}</span></div><div className="kpi-card__footer"><span>{t("Turnir ro‘yxati")}</span><span className="kpi-card__meta-value">{snapshot.totalTeams} {t(" ta")}</span></div></article>
                <article className="kpi-card"><div className="kpi-card__header"><span className="kpi-card__label">{t("Bo‘lib o‘tgan o‘yinlar")}</span><span className="kpi-card__icon"><CalendarDays size={20} aria-hidden="true" /></span></div><div className="kpi-card__value-row"><strong className="kpi-card__value">{snapshot.completedMatches}</strong><span className="kpi-card__unit">/ {count(snapshot.totalMatches, "o‘yin")}</span></div><div className="kpi-card__footer"><div className="progress-track" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label={t("Turnir yakunlanishi")}><div className="progress-value" style={{ width: `${progress}%` }} /></div><span>{progress}%</span></div></article>
                <article className="kpi-card"><div className="kpi-card__header"><span className="kpi-card__label">{t("Kiritilgan gollar")}</span><span className="kpi-card__icon"><Goal size={20} aria-hidden="true" /></span></div><div className="kpi-card__value-row"><strong className="kpi-card__value">{snapshot.goals}</strong><span className="kpi-card__unit">{unit(snapshot.goals, "ta gol")}</span></div><div className="kpi-card__footer"><span>{t("O‘yin o‘rtacha")}</span><span className="kpi-card__meta-value">{averageGoals} {t(" / o‘yin")}</span></div></article>
                <article className={`kpi-card${cardCount > 0 ? " kpi-card--warning" : ""}`}><div className="kpi-card__header"><span className="kpi-card__label">{t("Kartochkalar")}</span><span className="kpi-card__icon"><AlertTriangle size={20} aria-hidden="true" /></span></div><div className="kpi-card__value-row"><strong className="kpi-card__value">{cardCount}</strong><span className="kpi-card__unit">{unit(cardCount, "ta kartochka")}</span></div><div className="kpi-card__footer"><span>{t("Intizomiy nazorat")}</span><span className="kpi-card__meta-value">{snapshot.yellowCards} {t(" sariq, ")}{snapshot.redCards} {t(" qizil")}</span></div></article>
              </section>

              <div className="dashboard-grid">
                <div className="dashboard-main-column">
                  {snapshot.pendingResults.length > 0 && <section className="pending-results mobile-dashboard-section mobile-dashboard-section--overview mobile-dashboard-section--matches" aria-labelledby="pending-title">
                    <div className="section-header"><h2 className="section-heading" id="pending-title"><CheckCircle2 className="section-heading__icon" size={22} aria-hidden="true" /> {t(" Natija kutilmoqda")}</h2><span className="status-chip status-chip--upcoming">{count(snapshot.pendingResultCount, "o‘yin")}</span></div>
                    <p className="pending-results__hint">{t(canEnterResults ? "Bugungi va o‘tgan o‘yinlar. O‘yin tugagach “Natija kiritish”ni bosing — natija oynasi darhol ochiladi." : "Bugungi va o‘tgan o‘yinlar: natijasi hali kiritilmagan.")}</p>
                    {filteredPending.length > 0 ? <div className="fixtures-list">{filteredPending.map((match) => <FixtureCard key={match.id} match={match} action={canEnterResults ? { href: withTournament(`/manage?result=${match.id}`, snapshot.tournamentId), label: "Natija kiritish" } : undefined} />)}</div> : <div className="empty-state empty-state--compact"><h3 className="empty-state__title">{t("Qidiruv bo‘yicha o‘yin topilmadi")}</h3></div>}
                    {canEnterResults && snapshot.pendingResultCount > snapshot.pendingResults.length && <Link className="button button--ghost button--small" href={withTournament("/manage", snapshot.tournamentId)}>{t("Barcha {0} ta o‘yin", snapshot.pendingResultCount)} <ArrowRight size={15} aria-hidden="true" /></Link>}
                  </section>}

                  <section className="matches-stack mobile-dashboard-section mobile-dashboard-section--matches" aria-labelledby="matches-title">
                    <div className="section-header"><h2 className="section-heading" id="matches-title"><Activity className="section-heading__icon" size={22} aria-hidden="true" /> {t(" Jonli va bugungi o‘yinlar")}</h2><span className="section-header__meta">{localize(snapshot.hasTournament ? `Yangilangan ${formatTashkentDateTime(snapshot.lastUpdated)}` : "Turnir tanlanmagan")}</span></div>
                    {snapshot.liveMatch ? <LiveMatchCard match={snapshot.liveMatch} /> : <div className="empty-state empty-state--compact"><span className="empty-state__icon"><Clock3 size={22} aria-hidden="true" /></span><h3 className="empty-state__title">{t("Hozir jonli o‘yin yo‘q")}</h3><p className="empty-state__description">{t("Yangi o‘yin boshlanganda jonli hisob shu yerda ko‘rinadi.")}</p></div>}
                    <div className="fixtures-section"><h3 className="section-heading"><CalendarDays className="section-heading__icon" size={20} aria-hidden="true" /> {t(" Navbatdagi o‘yinlar")}</h3>{filteredUpcoming.length > 0 ? <div className="fixtures-list">{filteredUpcoming.map((match) => <FixtureCard key={match.id} match={match} />)}</div> : <div className="empty-state empty-state--compact"><h3 className="empty-state__title">{t("Navbatda o‘yin yo‘q")}</h3><p className="empty-state__description">{t("Yangi o‘yin qo‘shilgach u shu yerda ko‘rinadi.")}</p></div>}</div>
                  </section>

                  <section className="events-section mobile-dashboard-section mobile-dashboard-section--events" aria-labelledby="events-title">
                    <div className="events-header"><h2 className="section-heading" id="events-title"><Activity className="section-heading__icon" size={22} aria-hidden="true" /> {t(" So‘nggi turnir hodisalari")}</h2></div>
                    {snapshot.events.length > 0 ? <div className="events-grid">{snapshot.events.map((event) => <EventCard key={event.id} event={event} />)}</div> : <div className="empty-state empty-state--compact"><h3 className="empty-state__title">{t("Hodisa yo‘q")}</h3><p className="empty-state__description">{t("Turnir faollashgach yangi hodisalar shu yerda ko‘rinadi.")}</p></div>}
                  </section>
                </div>

                <aside className="dashboard-side-column" aria-label={t("Turnir jadvali va protokollar")}>
                  <section className="standings-section mobile-dashboard-section mobile-dashboard-section--standings" aria-labelledby="standings-title">
                    {startsWithPlayoff ? <>
                    <div className="standings-header"><h2 className="section-heading" id="standings-title"><Trophy className="section-heading__icon" size={22} aria-hidden="true" /> {t(" Pley-off")}</h2><span className="status-chip status-chip--neutral">{t("Kubok")}</span></div>
                    <div className="standings-card"><PlayoffBracket stages={snapshot.playoff} compact /><div className="standings-footer"><span className="standings-legend">{t("Turnir pley-off tizimida o‘tadi")}</span><Link className="button button--ghost button--small" href={withTournament("/schedule", snapshot.tournamentId)}>{t("To‘liq setka ")}<ArrowRight size={15} aria-hidden="true" /></Link></div></div>
                    </> : <>
                    <div className="standings-header"><h2 className="section-heading" id="standings-title"><Trophy className="section-heading__icon" size={22} aria-hidden="true" /> {t(" Turnir jadvali")}</h2><span className="status-chip status-chip--neutral">{localize(snapshot.activeGroup)}</span></div>
                    <div className="standings-card">{filteredStandings.length > 0 ? <StandingsTable rows={filteredStandings} groupName={snapshot.activeGroup} /> : <div className="empty-state empty-state--compact"><h3 className="empty-state__title">{t("Jadval tayyor emas")}</h3><p className="empty-state__description">{t("Jamoalar qo‘shilgach jadval avtomatik hisoblanadi.")}</p></div>}<div className="standings-footer"><span className="standings-legend">{showPlayoffLegend && <span className="zone-legend__item"><span className="zone-legend__swatch" aria-hidden="true" /> {t(" Pley-off zonasi")}</span>}</span><Link className="button button--ghost button--small" href={withTournament("/schedule", snapshot.tournamentId)}>{t("Barcha guruhlar ")}<ArrowRight size={15} aria-hidden="true" /></Link></div></div>
                    </>}
                  </section>
                   <section className="dashboard-widget mobile-dashboard-section mobile-dashboard-section--overview"><div className="dashboard-widget__header"><h2 className="dashboard-widget__title"><Settings2 size={18} aria-hidden="true" /> {t(" Tezkor amallar")}</h2><BadgeCheck size={18} className="text-primary" aria-hidden="true" /></div><div className="quick-action-list">{quickActions.map(({ href, icon: Icon, label, meta }) => <Link className="quick-action" href={href} key={label}><span className="quick-action__icon"><Icon size={18} aria-hidden="true" /></span><span className="quick-action__body"><span className="quick-action__label">{t(label)}</span><span className="quick-action__meta">{t(meta)}</span></span><ArrowRight size={16} aria-hidden="true" /></Link>)}</div></section>
                </aside>
              </div>
            </div>
          </main>
        </div>
      </div>
      <nav className="mobile-dashboard-nav" aria-label={t("Boshqaruv paneli bo‘limlari")}>
        {mobileDashboardSections.map(({ value, label, icon: Icon }) => {
          const active = mobileSection === value;
          return (
            <button
              className={`mobile-dashboard-nav__item${active ? " is-active" : ""}`}
              type="button"
              key={value}
              onClick={() => selectMobileSection(value)}
              aria-pressed={active}
            >
              <Icon size={20} aria-hidden="true" />
              <span>{localize(value === "standings" && startsWithPlayoff ? "Pley-off" : label)}</span>
            </button>
          );
        })}
      </nav>
      {tournamentModalOpen && <TournamentCreateModal preview={preview} archivesFinished={subscription ? isSequentialPlan(subscription) : false} serverError={tournamentError} isSubmitting={tournamentSubmitting} onClose={closeTournamentCreate} onClearError={() => setTournamentError(null)} onSubmit={handleCreateTournament} />}
    </div>
  );
}
