"use client";

import { useI18n } from "@/components/locale-provider";
import { useConfirm } from "@/components/confirm-dialog";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, CheckCircle2, Info, Plus, Shuffle, Trophy, Users, X } from "lucide-react";
import { InviteManager } from "@/components/invite-manager";
import { SubscriptionBanner } from "@/components/subscription-banner";
import { TeamRosterModal } from "@/components/team-roster-modal";
import { TopScorersCard } from "@/components/top-scorers-card";
import { WorkspaceShell } from "@/components/workspace-shell";
import { ArchiveCard } from "@/components/manager/archive-card";
import { BracketCard } from "@/components/manager/bracket-card";
import { BracketModal } from "@/components/manager/bracket-modal";
import { describeDatabaseError } from "@/components/manager/database-errors";
import { DrawModal } from "@/components/manager/draw-modal";
import { GuardedButton } from "@/components/manager/guarded-button";
import { ManageTabs, manageTabPanelId } from "@/components/manager/manage-tabs";
import { MatchEventsModal } from "@/components/manager/match-events-modal";
import { MatchesCard } from "@/components/manager/matches-card";
import { MatchModal } from "@/components/manager/match-modal";
import { NextStepCard, type NextStepView } from "@/components/manager/next-step-card";
import { createPreviewWorkspace, previewTeams } from "@/components/manager/preview-workspace";
import { ResultModal } from "@/components/manager/result-modal";
import { TeamModal } from "@/components/manager/team-modal";
import { TeamsCard } from "@/components/manager/teams-card";
import { TournamentModal } from "@/components/manager/tournament-modal";
import { TournamentOutcome } from "@/components/manager/tournament-outcome";
import { TournamentSummary } from "@/components/manager/tournament-summary";
import type { DrawDraft, MatchDraft, MatchEventDraft, ResultDraft, TeamDraft, TournamentDraft } from "@/components/manager/types";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { removeTeamCrest, uploadTeamCrest } from "@/lib/team-crest";
import { formatTashkentDateTime, suggestPlayoffKickoff, tashkentDateOf, tashkentDateTimeInputToIso } from "@/lib/date";
import { assignRandomGroups, generateRandomRoundRobinDraw, getGroupStageWindow, scheduleDrawFixtures } from "@/lib/draw";
import { advanceLocalBracket, bracketStageLabels, bracketStageRound, buildLocalBracket, getRoundLabel, resolvePlayoffWinner } from "@/lib/bracket";
import { filterMatches, findNextOpenMatch, isOpenMatch, listMatchStages, sortMatchesByKickoff, type MatchFilter } from "@/lib/match-list";
import type { AppRole, BracketNodeRow, Invite, MatchEvent, MatchRow, Player, TeamRow, Tournament } from "@/lib/supabase/types";
import { ARCHIVE_RETENTION_DAYS, getArchiveDeletionTime } from "@/lib/tournament-archive";
import { buildTournamentExportSheets, tournamentExportFilename } from "@/lib/tournament-export";
import { getTournamentOutcome } from "@/lib/tournament-outcome";
import { getNextStep, type NextStep } from "@/lib/next-step";
import { listManageTabs, manageTabSearch, resolveManageTab, type ManageTab } from "@/lib/manage-tabs";
import { createXlsx } from "@/lib/xlsx";
import { createMatchResultShareCard, downloadShareCardPng, matchResultShareInput } from "@/lib/share-card";
import { formatInviteCode } from "@/lib/invite-code";
import { canWrite, hasTournamentSlot } from "@/lib/subscription";
import { useBrowserOrigin } from "@/lib/use-browser-origin";
import type { SeatCode } from "@/lib/sign-out";
import type { TournamentWorkspace } from "@/lib/tournament-data";
import { copyText } from "@/lib/clipboard";

const roleLabels: Partial<Record<AppRole, string>> = {
  admin: "Liga admini",
  captain: "Jamoa sardori",
  viewer: "Kuzatuvchi"
};

type ManagerUser = {
  id: string;
  fullName: string;
  email: string;
  role: AppRole | null;
  isAnonymous?: boolean;
  seatCode?: SeatCode;
};

type TournamentManagerProps = {
  preview: boolean;
  // /manage?result=<match id>: the dashboard's "enter result" shortcut opens that match's result form.
  initialResultMatchId?: string;
  // /manage?tab=…: the open section (lib/manage-tabs.ts).
  initialTab?: string;
  user: ManagerUser;
  workspace: TournamentWorkspace | null;
};

// A short confirmation shown as a toast; "finish" offers to complete the tournament.
type Notice = { id: number; text: string; action?: "finish"; tone?: "info" };

type ModalState =
  | { type: "tournament" }
  | { type: "team"; team?: TeamRow }
  | { type: "match"; match?: MatchRow; bracketNode?: BracketNodeRow }
  | { type: "bracket" }
  | { type: "draw" }
  | { type: "events"; match: MatchRow }
  | { type: "roster"; team: TeamRow }
  | { type: "result"; match: MatchRow }
  | null;

function withoutKey<T>(record: Record<string, T>, key: string) {
  const next = { ...record };
  delete next[key];
  return next;
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  return "Amalni bajarib bo‘lmadi. Qayta urinib ko‘ring.";
}

export function TournamentManager({ preview, user, workspace: initialWorkspace, initialResultMatchId, initialTab }: TournamentManagerProps) {
  const { t, localize, locale } = useI18n();
  const confirm = useConfirm();
  const router = useRouter();
  const workspace = useMemo(() => preview ? createPreviewWorkspace() : initialWorkspace, [initialWorkspace, preview]);
  const [tournament, setTournament] = useState<Tournament | null>(workspace?.tournament ?? null);
  const [teams, setTeams] = useState<TeamRow[]>(workspace?.teams ?? []);
  const [matches, setMatches] = useState<MatchRow[]>(workspace?.matches ?? []);
  const [bracketNodes, setBracketNodes] = useState<BracketNodeRow[]>(workspace?.bracketNodes ?? []);
  const [matchEvents, setMatchEvents] = useState<Record<string, MatchEvent[]>>({});
  const [modal, setModal] = useState<ModalState>(() => {
    const target = initialResultMatchId ? workspace?.matches.find((match) => match.id === initialResultMatchId) : undefined;
    return target && isOpenMatch(target) && (preview || user.role === "admin") ? { type: "result", match: target } : null;
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isEventsLoading, setIsEventsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The dashboard's ?result= shortcut opens on the matches, where the result lands.
  const [tabParam, setTabParam] = useState<string | undefined>(initialTab ?? (initialResultMatchId ? "matches" : undefined));
  const [matchFilter, setMatchFilter] = useState<MatchFilter>({ stage: "all", status: "all", query: "" });
  // Result entry walks through the open matches one after another unless switched off.
  const [openNextResult, setOpenNextResult] = useState(true);
  // Bumped whenever goals reach or leave the protocol, so the top scorers reload. A counter, not
  // the number of loaded events: dropping a match's cached events could cancel out a new goal.
  const [scorersVersion, setScorersVersion] = useState(0);
  const canManage = preview || user.role === "admin";
  // A started or finished playoff match has already moved winners forward, so the bracket then stays.
  const bracketInPlay = matches.some((match) => match.bracket_node_id && match.status !== "scheduled" && match.status !== "cancelled");
  // Writes need a running subscription (read-only for 2 days after it ends).
  const hasWriteAccess = preview || canWrite(workspace?.subscription.access ?? "none");
  // Completed tournaments are locked in the database; only name/season stay editable.
  const canEdit = canManage && hasWriteAccess && tournament?.status !== "completed";
  // Mirrors private.delete_tournament: only the organizer, and completed tournaments use the archive.
  const canDeleteTournament = (preview || Boolean(workspace?.isOrganizer)) && hasWriteAccess && tournament?.status !== "completed";
  const origin = useBrowserOrigin();

  // The dashboard's ?result= shortcut has done its job once the form is open; a reload or the back
  // button should not reopen it.
  useEffect(() => {
    if (!initialResultMatchId) return;
    const params = new URLSearchParams(window.location.search);
    params.delete("result");
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${params.size > 0 ? `?${params}` : ""}`);
  }, [initialResultMatchId]);
  const [captainSlots, setCaptainSlots] = useState<Invite[]>(() => (workspace?.invites ?? []).filter((invite) => invite.kind === "captain" && invite.team_id === null && invite.tournament_id === workspace?.tournament?.id));

  const teamMap = useMemo(() => new Map(teams.map((team) => [team.id, team])), [teams]);
  const outcome = useMemo(() => getTournamentOutcome(teams, matches, bracketNodes), [teams, matches, bracketNodes]);
  const champion = outcome.championTeamId ? teamMap.get(outcome.championTeamId) : undefined;

  // The section stays in the URL (?tab=), so a reload or a refresh after a save keeps it open.
  function selectTab(tab: ManageTab) {
    setTabParam(tab);
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${manageTabSearch(window.location.search, tab)}`);
  }

  function showNotice(text: string, action?: Notice["action"]) {
    setNotice((current) => ({ id: (current?.id ?? 0) + 1, text, action }));
  }

  // Unavailable actions stay tappable and say why: a tooltip never shows on a phone.
  function explain(reason: string) {
    setNotice((current) => ({ id: (current?.id ?? 0) + 1, text: reason, tone: "info" }));
  }

  // Each new notice restarts the timer, so an older one never hides it early.
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), notice.action ? 9000 : 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function clearError() {
    setError(null);
  }

  function openTournament() {
    if (!canManage) return;
    setError(null);
    setModal({ type: "tournament" });
  }

  function openTeam(team?: TeamRow) {
    if (!canManage) return;
    if (!team && tournament?.status !== "draft") {
      setError("Turnir boshlanganidan keyin yangi jamoa qo‘shib bo‘lmaydi.");
      return;
    }
    setError(null);
    setModal({ type: "team", team });
  }

  function openMatch(match?: MatchRow, bracketNode?: BracketNodeRow) {
    if (!canManage) return;
    setError(null);
    // An existing playoff match stays tied to its bracket slot: teams and stage cannot be edited.
    const node = bracketNode ?? (match?.bracket_node_id ? bracketNodes.find((item) => item.id === match.bracket_node_id) : undefined);
    setModal({ type: "match", match, bracketNode: node });
  }

  // Finished and cancelled matches open the protocol too, so wrong events can be removed.
  async function openEvents(match: MatchRow) {
    if (!canManage) return;
    setError(null);
    setModal({ type: "events", match });

    if (preview) {
      setMatchEvents((current) => ({ ...current, [match.id]: current[match.id] ?? [] }));
      return;
    }

    setIsEventsLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: loadError } = await supabase
        .from("match_events")
        .select("*")
        .eq("organization_id", workspace?.organizationId ?? "")
        .eq("tournament_id", tournament?.id ?? "")
        .eq("match_id", match.id)
        .order("minute", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: true });

      if (loadError) throw new Error("O‘yin protokolini yuklab bo‘lmadi.");
      setMatchEvents((current) => ({ ...current, [match.id]: data ?? [] }));
    } catch (loadError) {
      setError(getErrorMessage(loadError));
    } finally {
      setIsEventsLoading(false);
    }
  }

  function openResult(match: MatchRow) {
    if (!canManage) return;
    // The bracket is seeded from the final group tables (group_stage_locked_by_playoff).
    if (!match.bracket_node_id && bracketNodes.length > 0) {
      setError(bracketInPlay
        ? "Pley-off boshlangan: guruh natijalari qulflangan va endi o‘zgartirilmaydi."
        : "Pley-off tuzilgan: guruh natijalari qulflangan. Natijani tuzatish uchun avval pley-offni “Qayta tuzish” orqali bekor qiling, so‘ng uni qaytadan tuzing.");
      return;
    }
    setError(null);
    setModal({ type: "result", match });
  }

  // A modal shows its own error; closing it drops the error instead of moving it to the page.
  function closeModal() {
    if (isSaving) return;
    setModal(null);
    setError(null);
  }

  async function saveTournament(values: TournamentDraft) {
    if (!workspace || !tournament || !canManage) return;
    setIsSaving(true);
    setError(null);

    try {
      const nextTournament: Tournament = {
        ...tournament,
        name: values.name,
        season: values.season,
        status: values.status,
        start_stage: values.startStage,
        start_date: values.startDate || null,
        end_date: values.endDate || null,
        updated_at: new Date().toISOString()
      };

      if (!preview) {
        const supabase = createSupabaseBrowserClient();
        const { error: updateError } = await supabase
          .from("tournaments")
          .update({ name: values.name, season: values.season, status: values.status, start_stage: values.startStage, start_date: values.startDate || null, end_date: values.endDate || null })
          .eq("id", tournament.id)
          .eq("organization_id", workspace.organizationId);
        if (updateError) throw new Error(describeDatabaseError(updateError, "Turnir ma’lumotlarini yangilab bo‘lmadi."));
      }

      setTournament(nextTournament);
      setModal(null);
      showNotice("Turnir ma’lumotlari yangilandi.");
    } catch (saveError) {
      setError(getErrorMessage(saveError));
    } finally {
      setIsSaving(false);
    }
  }

  async function saveTeam(values: TeamDraft) {
    if (!workspace || !tournament || !canManage) return;
    if (!values.id && tournament.status !== "draft") {
      setError("Turnir boshlanganidan keyin yangi jamoa qo‘shib bo‘lmaydi.");
      return;
    }
    const tournamentId = tournament.id;
    setIsSaving(true);
    setError(null);

    try {
      if (preview) {
        const nextTeam: TeamRow = values.id ? teamMap.get(values.id) ?? previewTeams[0] : {
          id: `preview-team-${Date.now()}`,
          organization_id: workspace.organizationId,
          tournament_id: tournamentId,
          name: values.name,
          short_name: values.shortName,
          group_name: values.groupName,
          crest_url: null,
          is_active: values.isActive,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };
        const updatedTeam = { ...nextTeam, name: values.name, short_name: values.shortName, group_name: values.groupName, is_active: values.isActive, updated_at: new Date().toISOString() };
        setTeams((current) => values.id ? current.map((team) => team.id === values.id ? updatedTeam : team) : [...current, updatedTeam]);
      } else {
        const supabase = createSupabaseBrowserClient();
        if (values.id) {
          let crestUrl: string | null;
          const existing = teamMap.get(values.id);
          crestUrl = existing?.crest_url ?? null;
          if (values.crestFile) {
            crestUrl = await uploadTeamCrest(supabase, workspace.organizationId, values.id, values.crestFile);
          } else if (values.crestRemoved && crestUrl) {
            await removeTeamCrest(supabase, workspace.organizationId, crestUrl);
            crestUrl = null;
          }
          const { error: updateError } = await supabase.from("teams").update({ name: values.name, short_name: values.shortName, group_name: values.groupName, crest_url: crestUrl, is_active: values.isActive }).eq("id", values.id).eq("organization_id", workspace.organizationId).eq("tournament_id", tournamentId);
          if (updateError) throw new Error(describeDatabaseError(updateError, "Jamoani yangilab bo‘lmadi."));
          setTeams((current) => current.map((team) => team.id === values.id ? { ...team, name: values.name, short_name: values.shortName, group_name: values.groupName, crest_url: crestUrl, is_active: values.isActive, updated_at: new Date().toISOString() } : team));
        } else {
          const { data, error: insertError } = await supabase.from("teams").insert({ organization_id: workspace.organizationId, tournament_id: tournamentId, name: values.name, short_name: values.shortName, group_name: values.groupName, crest_url: null, is_active: values.isActive }).select("*").single();
          if (insertError || !data) throw new Error(describeDatabaseError(insertError, "Jamoani qo‘shib bo‘lmadi. Nomi yoki qisqartmasini tekshiring."));
          let created = data;
          setTeams((current) => [...current, created]);
          // A failed upload must leave an editable saved team, so retrying
          // updates this row instead of inserting another team.
          setModal({ type: "team", team: created });
          if (values.crestFile) {
            const uploadedUrl = await uploadTeamCrest(supabase, workspace.organizationId, data.id, values.crestFile);
            const { data: withCrest, error: crestError } = await supabase.from("teams").update({ crest_url: uploadedUrl }).eq("id", data.id).eq("organization_id", workspace.organizationId).select("*").single();
            if (crestError || !withCrest) throw new Error("Jamoa qo‘shildi, lekin logotipni saqlab bo‘lmadi.");
            created = withCrest;
          }
          setTeams((current) => current.map((team) => team.id === created.id ? created : team));
        }
      }
      setModal(null);
      if (!values.id) selectTab("teams");
      showNotice(values.id ? "Jamoa ma’lumotlari yangilandi." : "Jamoa turnirga qo‘shildi.");
    } catch (saveError) {
      setError(getErrorMessage(saveError));
    } finally {
      setIsSaving(false);
    }
  }

  async function toggleTeamStatus(team: TeamRow) {
    if (!workspace || !tournament || !canManage) return;
    const nextStatus = !team.is_active;
    setIsSaving(true);
    setError(null);
    try {
      if (!preview) {
        const supabase = createSupabaseBrowserClient();
        const { error: updateError } = await supabase.from("teams").update({ is_active: nextStatus }).eq("id", team.id).eq("organization_id", workspace.organizationId).eq("tournament_id", tournament.id);
        if (updateError) throw new Error(describeDatabaseError(updateError, "Jamoa holatini yangilab bo‘lmadi."));
      }
      setTeams((current) => current.map((item) => item.id === team.id ? { ...item, is_active: nextStatus, updated_at: new Date().toISOString() } : item));
      showNotice(nextStatus ? "Jamoa faol ro‘yxatga qaytarildi." : "Jamoa arxivlandi.");
    } catch (statusError) {
      setError(getErrorMessage(statusError));
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteCaptainSlot(slot: Invite) {
    if (!canEdit || preview) return;
    if (slot.holder_user_id && !(await confirm({ message: t("Sardor kirib bo‘lgan, lekin jamoa yaratmagan. Kod o‘chirilsinmi?"), confirmLabel: t("O‘chirish"), tone: "danger" }))) return;
    setIsSaving(true);
    setError(null);
    try {
      const { error: deleteError } = await createSupabaseBrowserClient().rpc("delete_invite", { target_invite_id: slot.id });
      if (deleteError) throw new Error(describeDatabaseError(deleteError, "Sardor kodini o‘chirib bo‘lmadi."));
      setCaptainSlots((current) => current.filter((item) => item.id !== slot.id));
      showNotice("Sardor kodi o‘chirildi.");
    } catch (deleteError) {
      setError(getErrorMessage(deleteError));
    } finally {
      setIsSaving(false);
    }
  }

  async function copyCaptainSlot(slot: Invite) {
    if (await copyText(formatInviteCode(slot.code))) showNotice("Kod nusxalandi.");
    else setError("Nusxalab bo‘lmadi. Kodni qo‘lda yozib oling.");
  }

  function openDraw() {
    if (!workspace || !tournament || !canManage) return;
    // A cup that starts with the playoff draws its bracket instead of group fixtures.
    if (tournament.start_stage === "playoff") {
      openBracket();
      return;
    }
    if (teams.filter((team) => team.is_active).length < 2) {
      setError("Qur’a tashlash uchun kamida 2 ta faol jamoa kerak.");
      return;
    }
    if (matches.length > 0) {
      setError("Qur’a tashlash faqat o‘yin jadvali hali yaratilmagan turnirda ishlaydi.");
      return;
    }
    if (bracketNodes.length > 0) {
      setError("Pley-off tuzilganidan keyin liga/guruh jadvaliga qur’a tashlab bo‘lmaydi.");
      return;
    }
    if (!tournament.start_date) {
      setError("Avval turnir boshlanish sanasini kiriting.");
      return;
    }
    setError(null);
    setModal({ type: "draw" });
  }

  // Splits the teams into groups at random (or keeps the groups set on the teams), then builds a
  // round robin per group spread over the tournament dates.
  async function createRandomDraw(values: DrawDraft) {
    if (!workspace || !tournament || !canManage || tournament.start_stage === "playoff" || !tournament.start_date || matches.length > 0 || bracketNodes.length > 0) return;
    const entrants = teams.filter((team) => team.is_active);
    const assignment = values.groupCount === null ? null : assignRandomGroups(entrants.map((team) => team.id), values.groupCount);
    const grouped = entrants.map((team) => ({ ...team, group_name: assignment?.get(team.id) ?? team.group_name }));
    const fixtures = generateRandomRoundRobinDraw(grouped.map((team) => ({ id: team.id, groupName: team.group_name })));

    if (fixtures.length === 0) {
      setError("Jadval tuzish uchun bir guruhda kamida 2 ta faol jamoa bo‘lishi kerak.");
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      // The planned playoff keeps the last days free (the draw modal warns when they do not fit).
      const groupStage = getGroupStageWindow(tournament.start_date, tournament.end_date, values.playoffSize);
      const kickoffs = scheduleDrawFixtures(fixtures, tournament.start_date, groupStage.endDate, values.sequential);

      const rows = fixtures.map((fixture, index) => {
        const kickoffAt = tashkentDateTimeInputToIso(kickoffs[index]);
        if (!kickoffAt) throw new Error("Qur’a jadvali uchun o‘yin vaqtini hisoblab bo‘lmadi.");

        return {
          organization_id: workspace.organizationId,
          tournament_id: tournament.id,
          home_team_id: fixture.homeTeamId,
          away_team_id: fixture.awayTeamId,
          kickoff_at: kickoffAt,
          status: "scheduled" as const,
          home_score: 0,
          away_score: 0,
          venue: null,
          referee_id: null,
          minute: null,
          round_number: fixture.roundNumber,
          bracket_node_id: null,
          winner_team_id: null
        };
      });
      const regrouped = grouped.filter((team) => team.group_name !== teamMap.get(team.id)?.group_name);

      if (preview) {
        const now = new Date().toISOString();
        setTeams((current) => current.map((team) => ({ ...team, group_name: assignment?.get(team.id) ?? team.group_name })));
        setMatches(rows.map((row, index) => ({
          id: `preview-draw-match-${index + 1}`,
          ...row,
          created_at: now,
          updated_at: now
        })));
      } else {
        const supabase = createSupabaseBrowserClient();
        if (regrouped.length > 0) {
          const results = await Promise.all(regrouped.map((team) => supabase.from("teams").update({ group_name: team.group_name }).eq("id", team.id).eq("organization_id", workspace.organizationId).eq("tournament_id", tournament.id)));
          // Show the groups exactly as saved, even when some updates failed.
          const { data: freshTeams } = await supabase.from("teams").select("*").eq("organization_id", workspace.organizationId).eq("tournament_id", tournament.id).order("name", { ascending: true });
          if (freshTeams) setTeams(freshTeams);
          const failed = results.find((result) => result.error);
          if (failed) throw new Error(describeDatabaseError(failed.error, "Jamoalarni guruhlarga bo‘lib bo‘lmadi. Qur’ani qayta tashlang."));
        }
        const { data, error: insertError } = await supabase.from("matches").insert(rows).select("*");
        if (insertError || !data) throw new Error(describeDatabaseError(insertError, "Qur’a natijasidagi o‘yin jadvalini saqlab bo‘lmadi."));
        setMatches(data);
      }

      setModal(null);
      selectTab("matches");
      const groupCount = new Set(grouped.map((team) => team.group_name)).size;
      showNotice(groupCount > 1 ? `Qur’a tashlandi: ${groupCount} ta guruh, ${fixtures.length} ta o‘yin rejalashtirildi.` : `Qur’a tashlandi: ${fixtures.length} ta o‘yinlik random jadval yaratildi.`);
    } catch (drawError) {
      setError(getErrorMessage(drawError));
    } finally {
      setIsSaving(false);
    }
  }

  function openBracket() {
    if (!canManage) return;
    setError(null);
    setModal({ type: "bracket" });
  }

  // entrantIds come in bracket order, seeded from the group tables (lib/bracket.ts).
  async function createBracket(entrantIds: Array<string | null>) {
    if (!workspace || !tournament || !canManage || bracketNodes.length > 0) return;
    setIsSaving(true);
    setError(null);
    try {
      if (preview) {
        setBracketNodes(buildLocalBracket(entrantIds, { organization_id: workspace.organizationId, tournament_id: tournament.id }, new Date().toISOString()));
        setModal(null);
        selectTab("playoff");
        showNotice("Pley-off tuzildi.");
        return;
      }

      const supabase = createSupabaseBrowserClient();
      const { data: created, error: createError } = await supabase.rpc("create_tournament_bracket", {
        target_tournament_id: tournament.id,
        entrant_ids: entrantIds
      });
      if (createError || !created) throw new Error(describeDatabaseError(createError, "Pley-offni tuzib bo‘lmadi. Jamoalar va ruxsatlarni tekshiring."));
      setBracketNodes(created);
      setModal(null);
      selectTab("playoff");
      showNotice("Pley-off tuzildi.");
    } catch (createError) {
      setError(getErrorMessage(createError));
    } finally {
      setIsSaving(false);
    }
  }

  async function saveMatch(values: MatchDraft) {
    if (!workspace || !tournament || !canManage) return;
    const tournamentId = tournament.id;
    if (values.homeTeamId === values.awayTeamId) {
      setError("Mezbon va mehmon jamoani bir xil tanlab bo‘lmaydi.");
      return;
    }
    if (!values.kickoffAt) {
      setError("O‘yin vaqtini tanlang.");
      return;
    }
    const duplicateFixture = matches.some((match) => match.id !== values.id && match.round_number === values.roundNumber && ((match.home_team_id === values.homeTeamId && match.away_team_id === values.awayTeamId) || (match.home_team_id === values.awayTeamId && match.away_team_id === values.homeTeamId)));
    if (duplicateFixture) {
      setError("Bu turda ushbu jamoalar o‘zaro allaqachon o‘ynalgan.");
      return;
    }
    setIsSaving(true);
    setError(null);

    try {
      const kickoffAt = tashkentDateTimeInputToIso(values.kickoffAt);
      if (!kickoffAt) {
        setError("O‘yin vaqtini to‘g‘ri tanlang.");
        return;
      }
      const venue = values.venue.trim() || null;
      const bracketNodeId = values.bracketNodeId ?? null;
      if (preview) {
        if (values.id) {
          setMatches((current) => current.map((match) => match.id === values.id ? { ...match, kickoff_at: kickoffAt, round_number: values.roundNumber, venue: venue, updated_at: new Date().toISOString() } : match));
        } else {
          setMatches((current) => [...current, {
            id: `preview-match-${Date.now()}`,
            organization_id: workspace.organizationId,
            tournament_id: tournamentId,
            home_team_id: values.homeTeamId,
            away_team_id: values.awayTeamId,
            kickoff_at: kickoffAt,
            status: "scheduled",
            home_score: 0,
            away_score: 0,
            venue: venue,
            referee_id: null,
            minute: null,
            round_number: values.roundNumber,
            bracket_node_id: bracketNodeId,
            winner_team_id: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          }]);
        }
      } else {
        const supabase = createSupabaseBrowserClient();
        if (values.id) {
          const { error: updateError } = await supabase.from("matches").update({ kickoff_at: kickoffAt, round_number: values.roundNumber, venue: venue }).eq("id", values.id).eq("organization_id", workspace.organizationId).eq("tournament_id", tournamentId);
          if (updateError) throw new Error(describeDatabaseError(updateError, "O‘yin vaqtini yangilab bo‘lmadi."));
          setMatches((current) => current.map((match) => match.id === values.id ? { ...match, kickoff_at: kickoffAt, round_number: values.roundNumber, venue: venue, updated_at: new Date().toISOString() } : match));
        } else {
          const { data, error: insertError } = await supabase.from("matches").insert({ organization_id: workspace.organizationId, tournament_id: tournamentId, home_team_id: values.homeTeamId, away_team_id: values.awayTeamId, kickoff_at: kickoffAt, status: "scheduled", home_score: 0, away_score: 0, venue: venue, referee_id: null, minute: null, round_number: values.roundNumber, bracket_node_id: bracketNodeId, winner_team_id: null }).select("*").single();
          if (insertError || !data) throw new Error(describeDatabaseError(insertError, "O‘yinni qo‘shib bo‘lmadi. Jamoalar va vaqtni tekshiring."));
          setMatches((current) => [...current, data]);
        }
      }
      setModal(null);
      if (!values.id && !bracketNodeId) selectTab("matches");
      showNotice(values.id ? "O‘yin ma’lumotlari yangilandi." : "Yangi o‘yin rejalashtirildi.");
    } catch (saveError) {
      setError(getErrorMessage(saveError));
    } finally {
      setIsSaving(false);
    }
  }

  // Returns how many of the typed scorers (home first, then away) reached the protocol,
  // so a retry after a failure does not record them twice.
  async function saveResult(values: ResultDraft): Promise<number> {
    if (!workspace || !tournament || !canManage) return 0;
    const existingMatch = matches.find((match) => match.id === values.matchId);
    if (!existingMatch) return 0;
    const homeScore = Math.min(99, Math.max(0, Math.floor(values.homeScore)));
    const awayScore = Math.min(99, Math.max(0, Math.floor(values.awayScore)));
    const isPlayoff = Boolean(existingMatch.bracket_node_id);
    const winnerTeamId = isPlayoff ? resolvePlayoffWinner(existingMatch, homeScore, awayScore, values.penaltyWinnerId) : null;
    if (isPlayoff && !winnerTeamId) {
      setError("Durang bo‘lsa, penaltilar seriyasi g‘olibini tanlang.");
      return 0;
    }
    const resultChanged = existingMatch.status === "completed" && (existingMatch.home_score !== homeScore || existingMatch.away_score !== awayScore || existingMatch.winner_team_id !== winnerTeamId);
    if (resultChanged && !(await confirm({ message: t("Yakunlangan natijani o‘zgartirmoqchimisiz? Bu jadval hisobini darhol yangilaydi."), confirmLabel: t("O‘zgartirish") }))) return 0;
    // Goals reach the protocol only while the match is open (record_match_event raises the score);
    // the result update then sets the final score and completes the match.
    const scorers = isOpenMatch(existingMatch)
      ? [...values.homeScorers.map((playerName) => ({ teamId: existingMatch.home_team_id, playerName })), ...values.awayScorers.map((playerName) => ({ teamId: existingMatch.away_team_id, playerName }))]
      : [];
    const nextMatch = openNextResult ? getNextResultMatch(existingMatch.id) : null;

    setIsSaving(true);
    setError(null);
    let recorded = 0;
    const supabase = preview ? null : createSupabaseBrowserClient();
    try {
      if (!supabase) {
        const now = new Date().toISOString();
        if (scorers.length > 0) {
          setMatchEvents((current) => ({
            ...current,
            [existingMatch.id]: [...(current[existingMatch.id] ?? []), ...scorers.map((scorer, index) => ({ id: `preview-event-${Date.now()}-${index}`, organization_id: workspace.organizationId, tournament_id: tournament.id, match_id: existingMatch.id, team_id: scorer.teamId, player_name: scorer.playerName, event_type: "goal" as const, minute: null, note: null, created_at: now }))]
          }));
          recorded = scorers.length;
        }
        setMatches((current) => current.map((match) => match.id === values.matchId ? { ...match, home_score: homeScore, away_score: awayScore, status: "completed", minute: null, winner_team_id: winnerTeamId, updated_at: now } : match));
        if (existingMatch.bracket_node_id && winnerTeamId) setBracketNodes((current) => advanceLocalBracket(current, existingMatch.bracket_node_id!, winnerTeamId));
      } else {
        for (const scorer of scorers) {
          const { error: recordError } = await supabase.rpc("record_match_event", {
            target_match_id: existingMatch.id,
            target_team_id: scorer.teamId,
            target_event_type: "goal",
            target_player_name: scorer.playerName,
            target_minute: null,
            target_note: null
          });
          if (recordError) throw new Error(describeDatabaseError(recordError, "Gol muallifini protokolga saqlab bo‘lmadi."));
          recorded += 1;
        }
        const { error: updateError } = await supabase.from("matches").update({ home_score: homeScore, away_score: awayScore, status: "completed", minute: null, winner_team_id: winnerTeamId }).eq("id", values.matchId).eq("organization_id", workspace.organizationId).eq("tournament_id", tournament.id);
        if (updateError) throw new Error(describeDatabaseError(updateError, "Natija saqlanib, yakunlanmadi."));
        setMatches((current) => current.map((match) => match.id === values.matchId ? { ...match, home_score: homeScore, away_score: awayScore, status: "completed", minute: null, winner_team_id: winnerTeamId, updated_at: new Date().toISOString() } : match));
        if (isPlayoff) {
          const [{ data: freshNodes }, { data: freshMatches }] = await Promise.all([
            supabase.from("bracket_nodes").select("*").eq("organization_id", workspace.organizationId).eq("tournament_id", tournament.id).order("stage", { ascending: true }).order("slot_number", { ascending: true }),
            supabase.from("matches").select("*").eq("organization_id", workspace.organizationId).eq("tournament_id", tournament.id).order("kickoff_at", { ascending: true })
          ]);
          if (freshNodes) setBracketNodes(freshNodes);
          if (freshMatches) setMatches(freshMatches);
        }
      }
      if (recorded > 0) {
        setScorersVersion((version) => version + 1);
        // The protocol modal reloads this match's events next time it opens.
        if (supabase) setMatchEvents((current) => withoutKey(current, existingMatch.id));
      }
      setModal(nextMatch ? { type: "result", match: nextMatch } : null);
      const isFinal = Boolean(existingMatch.bracket_node_id && bracketNodes.some((node) => node.id === existingMatch.bracket_node_id && node.stage === "final"));
      const finalWinner = isFinal && winnerTeamId ? teamMap.get(winnerTeamId) : undefined;
      showNotice(finalWinner ? `Final yakunlandi! Chempion: ${finalWinner.name} 🏆` : recorded > 0 ? "Natija va gol mualliflari saqlandi." : "O‘yin natijasi saqlandi va jadvalga qo‘shildi.", finalWinner ? "finish" : undefined);
    } catch (saveError) {
      if (recorded > 0 && supabase) {
        // The recorded goals already raised the score: show the match as the database has it.
        const { data: freshMatch } = await supabase.from("matches").select("*").eq("id", existingMatch.id).eq("organization_id", workspace.organizationId).eq("tournament_id", tournament.id).maybeSingle();
        if (freshMatch) setMatches((current) => current.map((match) => match.id === freshMatch.id ? freshMatch : match));
        setScorersVersion((version) => version + 1);
        setMatchEvents((current) => withoutKey(current, existingMatch.id));
        setError(t("{0} ta gol muallifi protokolga saqlandi, natija saqlanmadi: {1}", recorded, t(getErrorMessage(saveError))));
      } else {
        setError(getErrorMessage(saveError));
      }
    } finally {
      setIsSaving(false);
    }
    return recorded;
  }

  async function saveMatchEvent(values: MatchEventDraft) {
    if (!workspace || !tournament || !canManage) return false;
    const match = matches.find((item) => item.id === values.matchId);
    if (!match || match.status === "cancelled" || match.status === "completed") {
      setError("Yakunlangan yoki bekor qilingan o‘yinga yangi hodisa qo‘shib bo‘lmaydi.");
      return false;
    }

    setIsSaving(true);
    setError(null);
    try {
      if (preview) {
        const now = new Date().toISOString();
        const created: MatchEvent = {
          id: `preview-event-${Date.now()}`,
          organization_id: workspace.organizationId,
          tournament_id: tournament.id,
          match_id: values.matchId,
          team_id: values.teamId,
          player_name: values.playerName,
          event_type: values.eventType,
          minute: values.minute,
          note: values.note || null,
          created_at: now
        };
        setMatchEvents((current) => ({
          ...current,
          [values.matchId]: [...(current[values.matchId] ?? []), created].sort((a, b) => (a.minute ?? 999) - (b.minute ?? 999))
        }));
        setMatches((current) => current.map((item) => {
          if (item.id !== values.matchId) return item;
          const isHomeGoal = values.eventType === "goal" && values.teamId === item.home_team_id;
          const isAwayGoal = values.eventType === "goal" && values.teamId === item.away_team_id;
          return {
            ...item,
            home_score: item.home_score + (isHomeGoal ? 1 : 0),
            away_score: item.away_score + (isAwayGoal ? 1 : 0),
            status: item.status === "scheduled" ? "live" : item.status,
            minute: values.minute ?? item.minute,
            updated_at: now
          };
        }));
      } else {
        const supabase = createSupabaseBrowserClient();
        const { error: recordError } = await supabase.rpc("record_match_event", {
          target_match_id: values.matchId,
          target_team_id: values.teamId,
          target_event_type: values.eventType,
          target_player_name: values.playerName,
          target_minute: values.minute,
          target_note: values.note || null
        });
        if (recordError) throw new Error(describeDatabaseError(recordError, "Gol yoki kartochkani protokolga saqlab bo‘lmadi."));

        const [{ data: freshMatch, error: matchError }, { data: freshEvents, error: eventsError }] = await Promise.all([
          supabase.from("matches").select("*").eq("id", values.matchId).eq("organization_id", workspace.organizationId).eq("tournament_id", tournament.id).single(),
          supabase.from("match_events").select("*").eq("organization_id", workspace.organizationId).eq("tournament_id", tournament.id).eq("match_id", values.matchId).order("minute", { ascending: true, nullsFirst: false }).order("created_at", { ascending: true })
        ]);

        if (matchError || !freshMatch || eventsError) throw new Error("Protokol saqlandi, lekin yangilangan o‘yinni qayta yuklab bo‘lmadi.");
        setMatches((current) => current.map((item) => item.id === values.matchId ? freshMatch : item));
        setMatchEvents((current) => ({ ...current, [values.matchId]: freshEvents ?? [] }));
      }

      if (values.eventType === "goal") setScorersVersion((version) => version + 1);
      showNotice(values.eventType === "goal" ? "Gol protokolga qo‘shildi va hisob yangilandi." : "Kartochka protokolga qo‘shildi.");
      return true;
    } catch (saveError) {
      setError(getErrorMessage(saveError));
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteMatchEvent(event: MatchEvent) {
    if (!workspace || !tournament || !canManage) return;
    const match = matches.find((item) => item.id === event.match_id);
    if (!match) return;
    // While the match is open its score follows the protocol; a finished match keeps the entered result.
    const lowersScore = event.event_type === "goal" && isOpenMatch(match);
    if (!(await confirm({ message: t(lowersScore ? "Gol protokoldan o‘chiriladi va hisob 1 taga kamayadi. Davom etilsinmi?" : "Hodisa protokoldan o‘chiriladi. Davom etilsinmi?"), confirmLabel: t("O‘chirish"), tone: "danger" }))) return;

    setIsSaving(true);
    setError(null);
    try {
      if (preview) {
        setMatchEvents((current) => ({ ...current, [match.id]: (current[match.id] ?? []).filter((item) => item.id !== event.id) }));
        if (lowersScore) {
          setMatches((current) => current.map((item) => item.id !== match.id ? item : {
            ...item,
            home_score: Math.max(0, item.home_score - (event.team_id === item.home_team_id ? 1 : 0)),
            away_score: Math.max(0, item.away_score - (event.team_id === item.away_team_id ? 1 : 0)),
            updated_at: new Date().toISOString()
          }));
        }
      } else {
        const supabase = createSupabaseBrowserClient();
        const { error: deleteError } = await supabase.rpc("delete_match_event", { target_event_id: event.id });
        if (deleteError) throw new Error(describeDatabaseError(deleteError, "Hodisani protokoldan o‘chirib bo‘lmadi."));

        const [{ data: freshMatch, error: matchError }, { data: freshEvents, error: eventsError }] = await Promise.all([
          supabase.from("matches").select("*").eq("id", match.id).eq("organization_id", workspace.organizationId).eq("tournament_id", tournament.id).single(),
          supabase.from("match_events").select("*").eq("organization_id", workspace.organizationId).eq("tournament_id", tournament.id).eq("match_id", match.id).order("minute", { ascending: true, nullsFirst: false }).order("created_at", { ascending: true })
        ]);
        if (matchError || !freshMatch || eventsError) throw new Error("Hodisa o‘chirildi, lekin yangilangan o‘yinni qayta yuklab bo‘lmadi.");
        setMatches((current) => current.map((item) => item.id === match.id ? freshMatch : item));
        setMatchEvents((current) => ({ ...current, [match.id]: freshEvents ?? [] }));
      }
      if (event.event_type === "goal") setScorersVersion((version) => version + 1);
      showNotice(lowersScore ? "Gol protokoldan o‘chirildi va hisob yangilandi." : "Hodisa protokoldan o‘chirildi.");
    } catch (deleteError) {
      setError(getErrorMessage(deleteError));
    } finally {
      setIsSaving(false);
    }
  }

  // A cancelled match goes back to the schedule; its result is then entered as usual.
  async function restoreMatch(match: MatchRow) {
    if (!workspace || !tournament || !canManage || match.status !== "cancelled") return;
    if (!teamMap.get(match.home_team_id)?.is_active || !teamMap.get(match.away_team_id)?.is_active) {
      setError("Arxivlangan jamoaning o‘yinini tiklab bo‘lmaydi. Avval jamoani tiklang.");
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      if (!preview) {
        const { error: updateError } = await createSupabaseBrowserClient().from("matches").update({ status: "scheduled" }).eq("id", match.id).eq("organization_id", workspace.organizationId).eq("tournament_id", tournament.id);
        if (updateError) throw new Error(describeDatabaseError(updateError, "O‘yinni tiklab bo‘lmadi."));
      }
      setMatches((current) => current.map((item) => item.id === match.id ? { ...item, status: "scheduled", updated_at: new Date().toISOString() } : item));
      showNotice("O‘yin qayta rejalashtirildi.");
    } catch (restoreError) {
      setError(getErrorMessage(restoreError));
    } finally {
      setIsSaving(false);
    }
  }

  async function cancelMatch(match: MatchRow) {
    // A playoff match must produce a winner (a walkover is entered as a result), so it is never cancelled.
    if (!workspace || !tournament || !canManage || match.status === "completed" || match.bracket_node_id) return;
    setIsSaving(true);
    setError(null);
    if (preview) {
      setMatches((current) => current.map((item) => item.id === match.id ? { ...item, status: "cancelled", updated_at: new Date().toISOString() } : item));
      showNotice("O‘yin bekor qilindi.");
      setIsSaving(false);
      return;
    }
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: updateError } = await supabase.from("matches").update({ status: "cancelled" }).eq("id", match.id).eq("organization_id", workspace.organizationId).eq("tournament_id", tournament.id);
      if (updateError) throw new Error(describeDatabaseError(updateError, "O‘yinni bekor qilib bo‘lmadi."));
      setMatches((current) => current.map((item) => item.id === match.id ? { ...item, status: "cancelled", updated_at: new Date().toISOString() } : item));
      showNotice("O‘yin bekor qilindi.");
    } catch (cancelError) {
      setError(getErrorMessage(cancelError));
    } finally {
      setIsSaving(false);
    }
  }

  // Draft -> active: new teams can no longer be added (guard_tournament_lifecycle).
  async function activateTournament() {
    if (!workspace || !tournament || !canEdit || tournament.status !== "draft") return;
    // Teams can no longer be added once it starts, so an empty tournament would stay empty.
    if (activeTeams.length < 2) {
      setError("Turnirni boshlash uchun kamida 2 ta jamoa kerak: boshlangandan keyin jamoa qo‘shib bo‘lmaydi.");
      return;
    }
    if (!(await confirm({ message: t("Turnir boshlanadi va holati “Faol” bo‘ladi. Shundan keyin yangi jamoa qo‘shib bo‘lmaydi. Davom etilsinmi?"), confirmLabel: t("Turnirni boshlash") }))) return;
    setIsSaving(true);
    setError(null);
    try {
      if (!preview) {
        const { error: updateError } = await createSupabaseBrowserClient().from("tournaments").update({ status: "active" }).eq("id", tournament.id).eq("organization_id", workspace.organizationId);
        if (updateError) throw new Error(describeDatabaseError(updateError, "Turnirni boshlab bo‘lmadi."));
      }
      setTournament({ ...tournament, status: "active", updated_at: new Date().toISOString() });
      showNotice("Turnir boshlandi: holati “Faol”.");
    } catch (activateError) {
      setError(getErrorMessage(activateError));
    } finally {
      setIsSaving(false);
    }
  }

  // The database only completes an active tournament, so a draft is activated first.
  async function completeTournament() {
    if (!workspace || !tournament || !canEdit || (tournament.status !== "active" && tournament.status !== "draft")) return;
    const confirmText = champion
      ? `Turnir yakunlanadi. Chempion: ${champion.name}. Yakunlangandan keyin natijalarni o‘zgartirib bo‘lmaydi. Davom etilsinmi?`
      : "Turnir yakunlanadi. Yakunlangandan keyin natijalarni o‘zgartirib bo‘lmaydi. Davom etilsinmi?";
    if (!(await confirm({ message: t(confirmText), confirmLabel: t("Yakunlash") }))) return;

    setIsSaving(true);
    setError(null);
    let current = tournament;
    try {
      if (!preview) {
        const supabase = createSupabaseBrowserClient();
        if (current.status === "draft") {
          const { error: activateError } = await supabase.from("tournaments").update({ status: "active" }).eq("id", current.id).eq("organization_id", workspace.organizationId);
          if (activateError) throw new Error(describeDatabaseError(activateError, "Turnirni yakunlab bo‘lmadi."));
          current = { ...current, status: "active", updated_at: new Date().toISOString() };
        }
        const { error: updateError } = await supabase.from("tournaments").update({ status: "completed" }).eq("id", current.id).eq("organization_id", workspace.organizationId);
        if (updateError) throw new Error(describeDatabaseError(updateError, "Turnirni yakunlab bo‘lmadi."));
      }
      setTournament({ ...current, status: "completed", updated_at: new Date().toISOString() });
      setNotice(null);
      showNotice(champion ? `Turnir yakunlandi! Chempion: ${champion.name} 🏆` : "Turnir yakunlandi!");
    } catch (completeError) {
      setTournament(current);
      setError(getErrorMessage(completeError));
    } finally {
      setIsSaving(false);
    }
  }

  // Until a playoff match is in play the organizer can drop the bracket and pick the pairs again.
  async function resetBracket() {
    if (!workspace || !tournament || !canEdit || bracketNodes.length === 0) return;
    if (!(await confirm({ message: t("Pley-off juftliklari va rejalashtirilgan pley-off o‘yinlari o‘chiriladi, keyin juftliklarni qaytadan tanlaysiz. Davom etilsinmi?"), confirmLabel: t("Qayta tuzish"), tone: "danger" }))) return;
    setIsSaving(true);
    setError(null);
    try {
      if (!preview) {
        const { error: resetError } = await createSupabaseBrowserClient().rpc("reset_tournament_bracket", { target_tournament_id: tournament.id });
        if (resetError) throw new Error(describeDatabaseError(resetError, "Pley-offni qayta tuzib bo‘lmadi."));
      }
      setBracketNodes([]);
      setMatches((current) => current.filter((match) => !match.bracket_node_id));
      setMatchFilter((current) => ({ ...current, stage: "all" }));
      setModal({ type: "bracket" });
    } catch (resetError) {
      setError(getErrorMessage(resetError));
    } finally {
      setIsSaving(false);
    }
  }

  async function archiveTournament() {
    if (!workspace || !tournament || !canManage || tournament.status !== "completed" || tournament.archived_at) return;
    if (!(await confirm({ message: t("“{0}” arxivga o‘tkaziladi va {1} kundan keyin butunlay o‘chiriladi. Shu muddat ichida uni tiklash mumkin. Avval Excel faylni yuklab olishni tavsiya qilamiz. Davom etilsinmi?", tournament.name, ARCHIVE_RETENTION_DAYS), confirmLabel: t("Arxivlash") }))) return;

    setIsSaving(true);
    setError(null);
    try {
      let archivedAt = new Date().toISOString();
      if (!preview) {
        const { data, error: archiveError } = await createSupabaseBrowserClient().rpc("archive_tournament", { target_tournament_id: tournament.id });
        if (archiveError || !data) throw new Error(describeDatabaseError(archiveError, "Turnirni arxivlab bo‘lmadi."));
        archivedAt = data;
      }
      setTournament({ ...tournament, archived_at: archivedAt });
      showNotice(`Turnir arxivlandi. ${formatTashkentDateTime(getArchiveDeletionTime(archivedAt))} gacha tiklash mumkin.`);
      // Pin the URL to this tournament: the default selection skips archived ones.
      if (!preview) router.replace(`/manage?tournament=${tournament.id}`);
    } catch (archiveError) {
      setError(getErrorMessage(archiveError));
    } finally {
      setIsSaving(false);
    }
  }

  async function restoreTournament(target: Tournament) {
    if (!canManage || !target.archived_at) return;
    setIsSaving(true);
    setError(null);
    try {
      if (!preview) {
        const { error: restoreError } = await createSupabaseBrowserClient().rpc("restore_tournament", { target_tournament_id: target.id });
        if (restoreError) throw new Error(describeDatabaseError(restoreError, "Turnirni arxivdan tiklab bo‘lmadi."));
      }
      if (tournament?.id === target.id) setTournament({ ...tournament, archived_at: null });
      showNotice(`“${target.name}” arxivdan tiklandi.`);
      if (!preview) router.refresh();
    } catch (restoreError) {
      setError(getErrorMessage(restoreError));
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteTournament() {
    if (!workspace || !tournament || !canDeleteTournament) return;
    if (!(await confirm({ message: t("“{0}” turniri jamoalar, o‘yinchilar, o‘yinlar, pley-off va kodlari bilan birga butunlay o‘chiriladi. Bu amalni qaytarib bo‘lmaydi. Tasdiqlash uchun turnir nomini yozing:", tournament.name), requireText: tournament.name, confirmLabel: t("Butunlay o‘chirish"), tone: "danger" }))) return;

    setIsSaving(true);
    setError(null);
    try {
      if (preview) {
        showNotice(`“${tournament.name}” turniri o‘chirildi.`);
        return;
      }
      const { error: deleteError } = await createSupabaseBrowserClient().rpc("delete_tournament", { target_tournament_id: tournament.id });
      if (deleteError) throw new Error(describeDatabaseError(deleteError, "Turnirni o‘chirib bo‘lmadi."));
      router.replace("/manage");
      router.refresh();
    } catch (deleteError) {
      setError(getErrorMessage(deleteError));
    } finally {
      setIsSaving(false);
    }
  }

  async function downloadTournament() {
    if (!workspace || !tournament) return;
    setIsExporting(true);
    setError(null);
    try {
      let events: MatchEvent[] = Object.values(matchEvents).flat();
      let players: Player[] = [];
      if (!preview) {
        const supabase = createSupabaseBrowserClient();
        const [eventsResult, playersResult] = await Promise.all([
          supabase.from("match_events").select("*").eq("organization_id", workspace.organizationId).eq("tournament_id", tournament.id),
          supabase.from("players").select("*").eq("organization_id", workspace.organizationId).eq("tournament_id", tournament.id)
        ]);
        if (eventsResult.error || playersResult.error) throw new Error("Turnir ma’lumotlarini faylga tayyorlab bo‘lmadi.");
        events = eventsResult.data ?? [];
        players = playersResult.data ?? [];
      }

      const workbook = createXlsx(buildTournamentExportSheets({ locale, organizationName: workspace.organizationName, tournament, teams, matches, bracketNodes, events, players }));
      const url = URL.createObjectURL(new Blob([workbook], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = tournamentExportFilename(tournament);
        document.body.append(link);
        link.click();
        link.remove();
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      showNotice("Turnir Excel fayli yuklab olindi.");
    } catch (exportError) {
      setError(getErrorMessage(exportError));
    } finally {
      setIsExporting(false);
    }
  }

  const activeTeams = teams.filter((team) => team.is_active);
  const canAddTeam = tournament?.status === "draft";
  const canCreateMatch = activeTeams.length >= 2;
  // Seeding needs the final group tables, as public.create_tournament_bracket checks.
  const groupStageUnfinished = matches.some((match) => !match.bracket_node_id && isOpenMatch(match));
  const lockedReason = !tournament ? "Avval turnir yarating"
    : !canManage ? "Bu amal faqat liga adminiga ochiq"
    : !hasWriteAccess ? "Obuna faqat o‘qish rejimida: o‘zgartirish uchun obunani uzaytiring"
    : tournament?.status === "completed" ? "Yakunlangan turnirni o‘zgartirib bo‘lmaydi"
    : undefined;
  const bracketDisabledReason = lockedReason
    ?? (activeTeams.length < 2 ? "Pley-off uchun kamida 2 ta faol jamoa kerak"
    : groupStageUnfinished ? "Avval guruh bosqichidagi barcha o‘yinlarni yakunlang"
    : undefined);
  const canCreateBracket = bracketNodes.length === 0 && !bracketDisabledReason;
  const startsWithPlayoff = tournament?.start_stage === "playoff";
  const showCodesTab = Boolean(workspace && tournament && canManage && !tournament.archived_at);
  const availableTabs = listManageTabs({ showPlayoff: bracketNodes.length > 0 || startsWithPlayoff || canCreateBracket, showCodes: showCodesTab });
  const activeTab = resolveManageTab(tabParam, availableTabs);
  const drawDisabledReason = lockedReason
    ?? (activeTeams.length < 2 ? "Qur’a uchun kamida 2 ta faol jamoa kerak"
    : startsWithPlayoff && bracketNodes.length > 0 ? "Pley-off juftliklari allaqachon tuzilgan"
    : startsWithPlayoff ? undefined
    : matches.length > 0 ? "O‘yin jadvali allaqachon tuzilgan: qur’a faqat bo‘sh jadvalga tashlanadi"
    : bracketNodes.length > 0 ? "Pley-off tuzilgan"
    : undefined);
  const teamDisabledReason = lockedReason ?? (!canAddTeam ? "Turnir boshlanganidan keyin jamoa qo‘shish yopiladi" : undefined);
  const matchDisabledReason = lockedReason
    ?? (startsWithPlayoff ? "Turnir pley-offdan boshlanadi: o‘yinlar pley-off juftliklaridan rejalashtiriladi"
    : !canCreateMatch ? "O‘yin uchun kamida 2 ta faol jamoa kerak"
    : undefined);
  const nextStep = canEdit && tournament && !tournament.archived_at
    ? getNextStep({ status: tournament.status, startStage: tournament.start_stage, startDate: tournament.start_date, activeTeamCount: activeTeams.length, matches, bracketNodes, finished: outcome.finished })
    : null;
  const archivedTournaments = (workspace?.tournaments ?? []).filter((item) => item.archived_at && item.id !== tournament?.id);
  const downloadButton = <button className="button button--secondary button--small" type="button" onClick={downloadTournament} disabled={isExporting}><Download size={15} aria-hidden="true" /> {localize(isExporting ? "Tayyorlanmoqda..." : "Excel yuklab olish")}</button>;
  const canResetBracket = canEdit && bracketNodes.length > 0 && !bracketInPlay;
  const canFinishTournament = canEdit && (tournament?.status === "active" || tournament?.status === "draft") && outcome.finished;
  const teamNames = new Map(teams.map((team) => [team.id, team.name]));
  const sortedMatches = sortMatchesByKickoff(matches);
  const matchStages = listMatchStages(matches);
  const activeMatchFilter: MatchFilter = matchStages.some((stage) => stage.key === matchFilter.stage) ? matchFilter : { ...matchFilter, stage: "all" };
  const visibleMatches = filterMatches(sortedMatches, activeMatchFilter, teamNames);
  const latestKickoff = (include: (match: MatchRow) => boolean) => matches
    .filter((match) => match.status !== "cancelled" && include(match))
    .reduce<string | null>((latest, match) => !latest || Date.parse(match.kickoff_at) > Date.parse(latest) ? match.kickoff_at : latest, null);
  const lastGroupKickoff = latestKickoff((match) => !match.bracket_node_id);
  // Playoff rounds are reserved per stage (bracketStageRound), so earlier stages have lower rounds.
  const suggestBracketKickoff = (node: BracketNodeRow) => {
    const round = bracketStageRound[node.stage];
    return suggestPlayoffKickoff(latestKickoff((match) => match.round_number < round), latestKickoff((match) => Boolean(match.bracket_node_id) && match.round_number === round), tournament?.start_date ?? null, tournament?.end_date ?? null);
  };
  const nextStepView = nextStep ? describeNextStep(nextStep) : null;
  const resultMatch = modal?.type === "result" ? matches.find((item) => item.id === modal.match.id) ?? modal.match : null;
  const resultNextMatch = resultMatch ? getNextResultMatch(resultMatch.id) : null;

  // Result entry follows the list on screen; a match outside the current filter walks the whole schedule.
  function getNextResultMatch(currentId: string) {
    return findNextOpenMatch(visibleMatches.some((match) => match.id === currentId) ? visibleMatches : sortedMatches, currentId);
  }

  // What the "next step" card says and which form its button opens.
  function describeNextStep(step: NextStep): NextStepView {
    switch (step.key) {
      case "add_teams":
        return { title: t("Jamoalarni qo‘shing"), description: t("Kamida 2 ta jamoa kerak, hozir {0} ta. Jamoani o‘zingiz qo‘shing yoki pastdagi sardorlar kodini yuboring — sardor jamoasini o‘zi tuzadi.", step.teamCount), action: t("Jamoa qo‘shish"), onAction: () => openTeam(), secondary: showCodesTab ? { label: t("Sardorlar kodi"), onClick: () => selectTab("codes") } : undefined };
      case "set_dates":
        return { title: t("Turnir sanalarini kiriting"), description: t("O‘yin jadvali turnirning boshlanish va tugash sanalariga taqsimlanadi."), action: t("Sanalarni kiritish"), onAction: openTournament };
      case "draw":
        return { title: t("O‘yin jadvalini tuzing"), description: t("Qur’a jamoalarni guruhlarga bo‘ladi va barcha o‘yinlarni turnir sanalariga joylaydi. Xohlasangiz, o‘yinlarni qo‘lda ham qo‘shishingiz mumkin."), action: t("Qur’a tashlash"), onAction: openDraw, secondary: { label: t("O‘yinni qo‘lda qo‘shish"), onClick: () => openMatch() } };
      case "bracket":
        return { title: t("Pley-off juftliklarini tuzing"), description: t("Turnir pley-offdan boshlanadi: qur’a jamoalarni chiqib ketish juftliklariga bo‘ladi. Har bir o‘yin sanasini keyin belgilaysiz."), action: t("Pley-off tuzish"), onAction: openBracket };
      case "start":
        return { title: t("Turnirni boshlang"), description: t("Jamoalar va jadval tayyor. Turnir boshlangach yangi jamoa qo‘shib bo‘lmaydi."), action: t("Turnirni boshlash"), onAction: () => void activateTournament() };
      case "results":
        return { title: t("Natijalarni kiriting"), description: t("{0} ta o‘yin natijasi kutilmoqda. Navbatdagisi: {1}, {2}.", step.pendingCount, matchLabel(step.match), formatTashkentDateTime(step.match.kickoff_at)), action: t("Natija kiritish"), onAction: () => openResult(step.match) };
      case "schedule_playoff":
        return { title: t("Pley-off o‘yinini rejalashtiring"), description: t("{0}: {1} – {2}. Sana va maydonni belgilang.", t(bracketStageLabels[step.node.stage]), teamMap.get(step.node.home_team_id ?? "")?.name ?? t("Noma’lum"), teamMap.get(step.node.away_team_id ?? "")?.name ?? t("Noma’lum")), action: t("O‘yinni rejalashtirish"), onAction: () => openMatch(undefined, step.node) };
      case "playoff_results":
        return { title: t("Pley-off natijasini kiriting"), description: t("{0}: {1}, {2}.", t(getRoundLabel(step.match.round_number, true)), matchLabel(step.match), formatTashkentDateTime(step.match.kickoff_at)), action: t("Natija kiritish"), onAction: () => openResult(step.match) };
    }
  }

  async function downloadMatchPng(match: MatchRow) {
    if (!tournament || match.status !== "completed") return;
    try {
      await downloadShareCardPng(createMatchResultShareCard(matchResultShareInput({ locale, tournament, match, home: teamMap.get(match.home_team_id), away: teamMap.get(match.away_team_id) })));
      showNotice("O‘yin natijasi PNG yuklandi");
    } catch {
      setError("PNG yaratib bo‘lmadi");
    }
  }

  function matchLabel(match: MatchRow) {
    return `${teamMap.get(match.home_team_id)?.name ?? t("Noma’lum")} – ${teamMap.get(match.away_team_id)?.name ?? t("Noma’lum")}`;
  }

  return (
    <WorkspaceShell active="manage" preview={preview} user={{ fullName: user.fullName, email: user.email, roleLabel: (user.role && roleLabels[user.role]) || "Turnir boshqaruvchisi", isAnonymous: user.isAnonymous, canCreateTournament: preview || Boolean(workspace?.isOrganizer && hasTournamentSlot(workspace.subscription)), seatCode: user.seatCode }} tournamentId={tournament?.id} tournamentName={tournament?.name} tournamentSeason={tournament?.season}>
      <div className="section-page-header">
        <div>
          <div className="page-eyebrow">
            <span className="status-chip status-chip--upcoming">{localize(tournament ? `${tournament.season} mavsumi` : "Turnir tanlanmagan")}</span>
            <span>•</span>
            <span>{localize(workspace?.organizationName ?? "Liga boshqaruvi")}</span>
          </div>
          <h1 className="page-title">{t("Turnir boshqaruvi")}</h1>
          <p className="page-description">{t("Jamoalar, qur’a, avtomatik o‘yin jadvali, natijalar hamda gol va kartochkalarni bitta joydan boshqaring.")}</p>
        </div>
        <div className="section-page-actions">
          {workspace && workspace.tournaments.length > 1 && (
            <label className="filter-select">
              <span className="sr-only">{t("Turnirni tanlang")}</span>
              <select value={tournament?.id ?? ""} onChange={(event) => { if (!preview) router.push(`/manage?tournament=${event.target.value}`); }} disabled={preview}>
                <option value="" disabled>{t("Turnirni tanlang")}</option>
                {workspace.tournaments.map((item) => <option value={item.id} key={item.id}>{item.name} • {item.season}{localize(item.archived_at ? " (arxiv)" : "")}</option>)}
              </select>
            </label>
          )}
          <GuardedButton className="button button--secondary" reason={teamDisabledReason} onBlocked={explain} onClick={() => openTeam()} disabled={!tournament}><Users size={17} aria-hidden="true" /> {t(" Jamoa qo‘shish")}</GuardedButton>
          <GuardedButton className="button button--secondary" reason={drawDisabledReason} onBlocked={explain} onClick={openDraw} disabled={!tournament || isSaving}><Shuffle size={17} aria-hidden="true" /> {t(" Qur’a tashlash")}</GuardedButton>
          <GuardedButton className="button button--primary" reason={matchDisabledReason} onBlocked={explain} onClick={() => openMatch()} disabled={!tournament}><Plus size={17} aria-hidden="true" /> {t(" O‘yin qo‘shish")}</GuardedButton>
        </div>
      </div>

      {workspace && !preview && <SubscriptionBanner subscription={workspace.subscription} isOrganizer={workspace.isOrganizer} organizationId={workspace.organizationId} />}

      {!tournament ? (
        <section className="empty-state empty-state--compact">
          <span className="empty-state__icon"><Trophy size={24} aria-hidden="true" /></span>
          <h2 className="empty-state__title">{t("Avval turnir yarating")}</h2>
          <p className="empty-state__description">{t("Jamoalar va o‘yinlar turnirga bog‘langan. Boshqaruv panelidagi “Yangi turnir” tugmasi orqali turnir yarating.")}</p>
          <Link className="button button--primary" href="/dashboard">{t("Boshqaruv paneliga o‘tish")}</Link>
        </section>
      ) : <>
        {/* The guided next action and the tournament's outcome stay above the sections. */}
        {nextStepView && nextStep && <NextStepCard step={nextStep.step} view={nextStepView} isSaving={isSaving} />}

        <TournamentOutcome tournament={tournament} outcome={outcome} champion={champion} teamMap={teamMap} hasBracket={bracketNodes.length > 0} canManage={canManage} canFinish={canFinishTournament} canCreateBracket={canCreateBracket} isSaving={isSaving} exportButton={downloadButton} onRestore={() => restoreTournament(tournament)} onArchive={archiveTournament} onComplete={completeTournament} onCreateBracket={openBracket} />

        <ManageTabs tabs={availableTabs} active={activeTab} counts={{ teams: activeTeams.length, matches: matches.length }} attention={{ matches: nextStep?.key === "results", playoff: nextStep?.key === "schedule_playoff" || nextStep?.key === "playoff_results" }} onChange={selectTab} />

        <div className="manage-panel" role="tabpanel" id={manageTabPanelId(activeTab)} aria-labelledby={`manage-tab-${activeTab}`}>
          {activeTab === "overview" && <TournamentSummary tournament={tournament} finished={outcome.finished} activeTeamCount={activeTeams.length} matches={matches} canEdit={canEdit} canManage={canManage} canDelete={canDeleteTournament} isSaving={isSaving} exportButton={downloadButton} onStart={activateTournament} onEdit={openTournament} onDelete={deleteTournament} />}
          {activeTab === "teams" && <TeamsCard teams={teams} activeTeamCount={activeTeams.length} captainSlots={captainSlots} origin={origin} canEdit={canEdit} isSaving={isSaving} addDisabledReason={teamDisabledReason} onBlocked={explain} onAdd={() => openTeam()} onRoster={(team) => { setError(null); setModal({ type: "roster", team }); }} onEdit={(team) => openTeam(team)} onToggleActive={toggleTeamStatus} onCopySlot={copyCaptainSlot} onDeleteSlot={deleteCaptainSlot} />}
          {activeTab === "matches" && <>
            <MatchesCard matches={matches} visibleMatches={visibleMatches} stages={matchStages} filter={activeMatchFilter} onFilterChange={setMatchFilter} teamMap={teamMap} canEdit={canEdit} isSaving={isSaving} addDisabledReason={matchDisabledReason} onBlocked={explain} onAdd={() => openMatch()} onEdit={(match) => openMatch(match)} onEvents={openEvents} onResult={openResult} onCancel={cancelMatch} onRestore={restoreMatch} onDownload={downloadMatchPng} />
            <TopScorersCard organizationId={tournament.organization_id} tournamentId={tournament.id} teams={teams} preview={preview} refreshKey={scorersVersion} emptyHint={canManage ? "Gol mualliflarini natija kiritishda (“Gol mualliflarini qo‘shish”) yoki o‘yin protokolida (gol belgisi tugmasi) kiriting. Natija saqlangan o‘yinga keyin gol muallifi qo‘shib bo‘lmaydi." : undefined} />
          </>}
          {activeTab === "playoff" && <BracketCard bracketNodes={bracketNodes} matches={matches} teamMap={teamMap} startsWithPlayoff={startsWithPlayoff} canEdit={canEdit} canReset={canResetBracket} isSaving={isSaving} disabledReason={bracketDisabledReason} onBlocked={explain} onCreate={openBracket} onReset={resetBracket} onScheduleMatch={(node) => openMatch(undefined, node)} onEditMatch={(match) => openMatch(match)} onOpenResult={openResult} onRestoreMatch={restoreMatch} />}
          {activeTab === "codes" && workspace && <div id="access-codes"><InviteManager key={tournament.id} preview={preview} tournamentId={tournament.id} tournamentStatus={tournament.status} currentUserId={user.id} members={workspace.members} invites={workspace.invites} accessCodes={workspace.accessCodes} seatLimit={workspace.subscription.staff_invite_limit ?? 0} canManage={hasWriteAccess} /></div>}
        </div>
      </>}

      {archivedTournaments.length > 0 && <ArchiveCard tournaments={archivedTournaments} canManage={canManage} isSaving={isSaving} onRestore={restoreTournament} />}

      {modal?.type === "tournament" && <TournamentModal tournament={tournament} startStageLocked={matches.length > 0 || bracketNodes.length > 0} isSaving={isSaving} error={error} onEdit={clearError} onClose={closeModal} onSubmit={saveTournament} />}
      {modal?.type === "team" && <TeamModal team={modal.team} existingGroups={Array.from(new Set(teams.map((team) => team.group_name)))} takenShortNames={teams.filter((team) => team.is_active && team.id !== modal.team?.id).map((team) => team.short_name)} isSaving={isSaving} error={error} onClose={closeModal} onSubmit={saveTeam} />}
      {modal?.type === "draw" && <DrawModal teams={activeTeams} startDate={tournament?.start_date ?? ""} endDate={tournament?.end_date ?? null} isSaving={isSaving} error={error} onEdit={clearError} onClose={closeModal} onSubmit={createRandomDraw} />}
      {modal?.type === "bracket" && <BracketModal teams={teams} matches={matches} startStage={tournament?.start_stage ?? "group"} lastGroupDay={lastGroupKickoff ? tashkentDateOf(lastGroupKickoff) : null} endDate={tournament?.end_date ?? null} isSaving={isSaving} error={error} onEdit={clearError} onClose={closeModal} onSubmit={createBracket} />}
      {modal?.type === "match" && <MatchModal match={modal.match} bracketNode={modal.bracketNode} teams={activeTeams} startDate={tournament?.start_date ?? null} endDate={tournament?.end_date ?? null} suggestedKickoff={modal.bracketNode ? suggestBracketKickoff(modal.bracketNode) : ""} isSaving={isSaving} error={error} onEdit={clearError} onClose={closeModal} onSubmit={saveMatch} />}
      {modal?.type === "roster" && tournament && <TeamRosterModal team={modal.team} rosterLimit={tournament.roster_limit} canManage={canManage} canEditRoster={canManage && hasWriteAccess && tournament.status !== "completed"} canEditInvite={hasWriteAccess} preview={preview} onClose={closeModal} />}
      {modal?.type === "events" && <MatchEventsModal match={matches.find((item) => item.id === modal.match.id) ?? modal.match} home={teamMap.get(modal.match.home_team_id)} away={teamMap.get(modal.match.away_team_id)} events={matchEvents[modal.match.id] ?? []} isLoading={isEventsLoading} isSaving={isSaving} canDelete={canEdit} error={error} onEdit={clearError} onClose={closeModal} onSubmit={saveMatchEvent} onDelete={deleteMatchEvent} />}
      {resultMatch && <ResultModal key={resultMatch.id} match={resultMatch} home={teamMap.get(resultMatch.home_team_id)?.name ?? t("Noma’lum")} away={teamMap.get(resultMatch.away_team_id)?.name ?? t("Noma’lum")} isFinal={bracketNodes.some((node) => node.id === resultMatch.bracket_node_id && node.stage === "final")} nextLabel={resultNextMatch ? matchLabel(resultNextMatch) : null} openNext={openNextResult} onOpenNextChange={setOpenNextResult} isSaving={isSaving} error={error} onEdit={clearError} onClose={closeModal} onSubmit={saveResult} />}

      <div className="toast-region" aria-live="polite">
        {notice && (
          <div className={`toast${notice.tone === "info" ? " toast--info" : ""}`} role="status" key={notice.id}>
            {notice.tone === "info" ? <Info size={18} aria-hidden="true" /> : <CheckCircle2 size={18} aria-hidden="true" />}
            <p>{localize(notice.text)}</p>
            {notice.action === "finish" && canFinishTournament && <button className="button button--primary button--small" type="button" onClick={completeTournament} disabled={isSaving}>{t("Turnirni yakunlash")}</button>}
            <button className="icon-button toast__close" type="button" onClick={() => setNotice(null)} aria-label={t("Yopish")}><X size={16} aria-hidden="true" /></button>
          </div>
        )}
        {error && !modal && (
          <div className="toast toast--error" role="alert">
            <X size={18} aria-hidden="true" />
            <p>{localize(error)}</p>
            <button className="icon-button toast__close" type="button" onClick={clearError} aria-label={t("Yopish")}><X size={16} aria-hidden="true" /></button>
          </div>
        )}
      </div>
    </WorkspaceShell>
  );
}
