"use client";

import { LanguageSwitcher } from "@/components/language-switcher";
import { useI18n } from "@/components/locale-provider";
import { useConfirm } from "@/components/confirm-dialog";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BadgeDollarSign, LayoutDashboard, ListOrdered, LogOut, Menu, Plus, Settings2, Shield, X } from "lucide-react";
import { Brand } from "@/components/brand";
import { SeatCodeCard } from "@/components/seat-code-card";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getCodeSignOutWarning, signOutAndReleaseSeats, type SeatCode } from "@/lib/sign-out";

export type WorkspaceSection = "dashboard" | "manage" | "schedule" | "statistics" | "match-center" | "captain";

export type WorkspaceUser = {
  fullName: string;
  email: string;
  roleLabel?: string;
  // Code-only (anonymous) session: signing out needs the code to come back.
  isAnonymous?: boolean;
  canCreateTournament?: boolean;
  // Captains are not organization members: they get their cabinet and the schedule.
  isCaptain?: boolean;
  // Personal code of the seat a code-only session holds.
  seatCode?: SeatCode;
};

type WorkspaceShellProps = {
  active: WorkspaceSection;
  preview: boolean;
  user?: WorkspaceUser;
  tournamentId?: string;
  tournamentName?: string;
  tournamentSeason?: string;
  children: ReactNode;
};

const navItems = [
  { key: "dashboard" as const, label: "Boshqaruv paneli", href: "/dashboard", icon: LayoutDashboard },
  { key: "manage" as const, label: "Turnir boshqaruvi", href: "/manage", icon: Settings2 },
  { key: "schedule" as const, label: "Turnir jadvali va taqvim", href: "/schedule", icon: ListOrdered }
];

const captainNavItems = [
  { key: "captain" as const, label: "Sardor kabineti", href: "/captain", icon: Shield },
  { key: "schedule" as const, label: "Turnir jadvali va taqvim", href: "/schedule", icon: ListOrdered }
];

export function getInitials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase() || "LU";
}

export function WorkspaceShell({ active, preview, user, tournamentId, tournamentName, tournamentSeason, children }: WorkspaceShellProps) {
  const { t, localize } = useI18n();
  const confirm = useConfirm();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const displayName = preview ? t("Preview admin") : user?.fullName ?? t("Liga admini");
  const displayEmail = preview ? "preview@example.com" : user?.email ?? "";
  const displayRole = t(preview ? "Preview rejimi" : user?.roleLabel ?? "Turnir boshqaruvchisi");
  const displayTournamentName = tournamentName ?? t("Turnirni tanlang");
  const displayTournamentSeason = tournamentSeason ?? t("Turnir mavsumi");
  const items = user?.isCaptain ? captainNavItems : navItems;
  const homeHref = user?.isCaptain ? "/captain" : "/dashboard";
  const scheduleHref = tournamentId ? `/schedule?tournament=${tournamentId}` : "/schedule";

  async function handleLogout() {
    if (user?.isAnonymous && !(await confirm({ message: t(...getCodeSignOutWarning(user.seatCode)), confirmLabel: t("Chiqish") }))) return;
    if (preview) {
      router.replace("/login");
      router.refresh();
      return;
    }

    setIsLoggingOut(true);
    try {
      await signOutAndReleaseSeats(createSupabaseBrowserClient(), Boolean(user?.isAnonymous));
      router.replace("/login");
      router.refresh();
    } catch {
      router.replace("/login");
      router.refresh();
    } finally {
      setIsLoggingOut(false);
    }
  }

  const sidebar = (
    <div className="sidebar__inner">
      <div className="sidebar__brand-wrap"><Link href={homeHref} aria-label={t("Ligalar.uz dashboard")}><Brand tone="dark" /></Link></div>
      <div className="sidebar__section">
        <p className="sidebar__section-label">{t("Boshqaruv menyusi")}</p>
        <nav className="sidebar__nav" aria-label={t("Boshqaruv menyusi")}>
          {items.map(({ key, label, href, icon: Icon }) => (
            <Link className={`sidebar__link${active === key ? " is-active" : ""}`} href={(href === "/schedule" || href === "/manage") && tournamentId ? `${href}?tournament=${tournamentId}` : href} key={label} onClick={() => setMenuOpen(false)} aria-current={active === key ? "page" : undefined}>
              <span className="sidebar__link-icon"><Icon size={19} aria-hidden="true" /></span>
              <span className="sidebar__link-label">{localize(label)}</span>
            </Link>
          ))}
          <Link className="sidebar__link" href="/pricing" onClick={() => setMenuOpen(false)}>
            <span className="sidebar__link-icon"><BadgeDollarSign size={19} aria-hidden="true" /></span>
            <span className="sidebar__link-label">{t("Tariflar")}</span>
          </Link>
        </nav>
      </div>
      <div className="sidebar__footer">
        <div className="sidebar__season-card"><span className="sidebar__season-dot" aria-hidden="true" /><span>{displayTournamentSeason}</span></div>
        {user?.isAnonymous && user.seatCode && <SeatCodeCard code={user.seatCode.code} />}
        <div className="sidebar__user"><span className="sidebar__avatar">{preview ? "PV" : getInitials(displayName)}</span><span className="sidebar__user-body"><span className="sidebar__user-name">{displayName}</span><span className="sidebar__user-role">{displayEmail}</span></span><button className="sidebar__logout" type="button" onClick={handleLogout} disabled={isLoggingOut} aria-label={t("Tizimdan chiqish")}><LogOut size={17} aria-hidden="true" /></button></div>
      </div>
    </div>
  );

  return (
    <div className="dashboard-page">
      <div className="dashboard-layout">
        <aside className="dashboard-sidebar" aria-label={t("Asosiy menyu")}>{sidebar}</aside>
        <div className={`mobile-offcanvas${menuOpen ? " is-open" : ""}`} aria-hidden={!menuOpen} inert={!menuOpen}>
          <div className="mobile-offcanvas__header"><span className="mobile-offcanvas__title">{t("Menyu")}</span><button className="mobile-offcanvas__close" type="button" onClick={() => setMenuOpen(false)} aria-label={t("Menyuni yopish")}><X size={20} aria-hidden="true" /></button></div>
          <div className="mobile-offcanvas__body">{sidebar}</div>
        </div>
        <button className={`mobile-offcanvas__backdrop${menuOpen ? " is-open" : ""}`} type="button" aria-label={t("Menyuni yopish")} onClick={() => setMenuOpen(false)} />
        <div className="dashboard-main">
          <header className="dashboard-topbar"><div className="dashboard-topbar__inner">
            <div className="dashboard-topbar__leading"><button className="mobile-menu-button" type="button" onClick={() => setMenuOpen(true)} aria-label={t("Menyuni ochish")}><Menu size={20} aria-hidden="true" /></button><Link className="tournament-switcher" href={user?.isCaptain ? scheduleHref : "/manage"} aria-label={t("Joriy turnir: {0}", displayTournamentName)}><span className="tournament-switcher__icon"><Shield size={16} aria-hidden="true" /></span><span>{displayTournamentName}</span></Link></div>
            <div className="dashboard-topbar__trailing"><LanguageSwitcher />{(preview || user?.canCreateTournament) && <Link className="button button--primary button--small dashboard-create-button" href="/dashboard?new=1" aria-label={t("Yangi turnir yaratish")}><Plus size={16} aria-hidden="true" /> {t(" Yangi turnir")}</Link>}<span className="profile-button profile-button--static"><span className="user-avatar">{preview ? "PV" : getInitials(displayName)}</span><span className="profile-button__copy"><strong>{displayName}</strong><small>{displayRole}</small></span></span></div>
          </div></header>
          <main className="dashboard-content"><div className="dashboard-content__inner">{children}</div></main>
        </div>
      </div>
    </div>
  );
}

