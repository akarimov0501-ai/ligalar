"use client";

import { useMemo, useState, type FormEvent } from "react";
import { RotateCcw, Shuffle } from "lucide-react";
import { useConfirm } from "@/components/confirm-dialog";
import { useI18n } from "@/components/locale-provider";
import { ManagerActions, ManagerModal } from "@/components/manager/manager-modal";
import { bracketFirstStage, bracketStageLabels, drawPlayoff, findSameGroupPairs, getBracketSizeOptionsWithByes, getDefaultBracketSize, getKnockoutBracketSize, getPlayoffDateWarning, hasEmptyBracketPair, seedPlayoff, type BracketSize } from "@/lib/bracket";
import { formatDateOnly } from "@/lib/date";
import { calculateGroupStandings, type CalculatedStanding } from "@/lib/standings";
import type { MatchRow, TeamRow, TournamentStartStage } from "@/lib/supabase/types";

// The organizer picks how many teams go through; the pairs are seeded from the group tables
// (best places first, group-mates apart) and can be changed before the bracket is saved.
// A tournament that starts with the playoff draws the pairs from all its teams. A bracket with
// more slots than teams has byes ("" in the slots): the team opposite one skips the first round.
export function BracketModal({ teams, matches, startStage, lastGroupDay, endDate, isSaving, error, onEdit, onClose, onSubmit }: { teams: TeamRow[]; matches: MatchRow[]; startStage: TournamentStartStage; lastGroupDay: string | null; endDate: string | null; isSaving: boolean; error: string | null; onEdit: () => void; onClose: () => void; onSubmit: (entrantIds: Array<string | null>) => Promise<void> }) {
  const { t, localize, count } = useI18n();
  const confirm = useConfirm();
  // All teams go in, so results against archived teams still count (calculateGroupStandings).
  const groups = useMemo<Array<{ groupName: string; standings: CalculatedStanding[] }>>(() => Array.from(new Set(teams.filter((team) => team.is_active).map((team) => team.group_name)))
    .sort((first, second) => first.localeCompare(second))
    .map((groupName) => ({ groupName, standings: calculateGroupStandings(teams, matches, groupName) })), [teams, matches]);
  const teamCount = groups.reduce((total, group) => total + group.standings.length, 0);
  // Without a played group stage the tables are alphabetical, so a knockout-only cup is drawn at random.
  const hasGroupResults = matches.some((match) => !match.bracket_node_id && match.status === "completed");
  const sizeOptions = getBracketSizeOptionsWithByes(teamCount);
  const isKnockout = startStage === "playoff";
  const [size, setSize] = useState<BracketSize>(() => (isKnockout ? getKnockoutBracketSize(teamCount) : getDefaultBracketSize(teamCount, groups.length)) ?? 2);
  const [slots, setSlots] = useState<string[]>(() => buildSlots(size));
  const [slotError, setSlotError] = useState<string | null>(null);
  const stageLabel = bracketStageLabels[bracketFirstStage[size]];
  const dateWarning = getPlayoffDateWarning(lastGroupDay, endDate, size);
  const teamName = (teamId: string) => teamId ? teams.find((team) => team.id === teamId)?.name ?? t("Noma’lum") : t("Avtomatik o‘tish");
  const byeCount = slots.filter((slot) => !slot).length;
  const leftOut = groups.flatMap((group) => group.standings).filter((row) => !slots.includes(row.teamId)).map((row) => row.name);
  const groupOfTeam = useMemo(() => new Map(groups.flatMap((group) => group.standings.map((row) => [row.teamId, group.groupName] as const))), [groups]);
  // Seeding keeps group-mates apart; a manual pick swaps two slots and can pair them elsewhere.
  const sameGroupPairs = hasGroupResults && groups.length > 1 ? findSameGroupPairs(slots, (teamId) => groupOfTeam.get(teamId)) : [];
  const sameGroupLabel = sameGroupPairs.map((pair) => `${teamName(slots[pair * 2])} – ${teamName(slots[pair * 2 + 1])}`).join(", ");

  function buildSlots(bracketSize: BracketSize) {
    const seeded = hasGroupResults
      ? seedPlayoff(groups, bracketSize) ?? []
      // Without results every team has the same chance to get a place, an opponent and a bye.
      : drawPlayoff(groups.flatMap((group) => group.standings.map((row) => row.teamId)), bracketSize, Math.random);
    return seeded.map((teamId) => teamId ?? "");
  }

  function changeSize(bracketSize: BracketSize) {
    setSize(bracketSize);
    setSlots(buildSlots(bracketSize));
    setSlotError(null);
  }

  // Picking a team (or a bye) that already has a slot swaps the two, so every team appears once.
  function chooseTeam(index: number, teamId: string) {
    setSlotError(null);
    setSlots((current) => {
      const next = [...current];
      const previousIndex = next.indexOf(teamId);
      if (previousIndex >= 0) next[previousIndex] = next[index];
      next[index] = teamId;
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (hasEmptyBracketPair(slots)) {
      setSlotError("Har bir juftlikda kamida bitta jamoa bo‘lishi kerak.");
      return;
    }
    const pairs = Array.from({ length: size / 2 }, (_, pair) => {
      const [home, away] = [slots[pair * 2], slots[pair * 2 + 1]];
      return `${pair + 1}. ${home && away ? `${teamName(home)} – ${teamName(away)}` : t("{0} — avtomatik keyingi bosqichga o‘tadi", teamName(home || away))}`;
    }).join("\n");
    const outside = leftOut.length > 0 && !hasGroupResults ? `\n\n${t("Pley-offga kirmaydi: {0}", leftOut.join(", "))}` : "";
    const sameGroup = sameGroupPairs.length > 0 ? `\n\n${t("Diqqat: bir guruh jamoalari birinchi bosqichda uchrashadi: {0}.", sameGroupLabel)}` : "";
    if (!(await confirm({ message: t("Pley-off shu juftliklar bilan tuziladi:\n{0}\n\nPley-off o‘yinlari boshlanguncha juftliklarni qayta tuzish mumkin. Davom etilsinmi?", pairs + outside + sameGroup), confirmLabel: t("Pley-offni tuzish") }))) return;
    await onSubmit(slots.map((slot) => slot || null));
  }

  function optionLabel(name: string, groupName: string, rank: number) {
    if (!hasGroupResults) return name;
    return `${name} — ${groups.length > 1 ? t("{0}, {1}-o‘rin", localize(groupName), rank) : t("{0}-o‘rin", rank)}`;
  }

  function sizeLabel(option: BracketSize) {
    const label = `${count(Math.min(option, teamCount), "ta jamoa")} — ${t(bracketStageLabels[bracketFirstStage[option]])}`;
    return option > teamCount ? `${label} ${t("({0} ta avtomatik o‘tish)", option - teamCount)}` : label;
  }

  function renderSlot(index: number, label: string) {
    return <select className="form-control" aria-label={label} value={slots[index] ?? ""} onChange={(event) => chooseTeam(index, event.target.value)} disabled={isSaving}>{size > teamCount && <option value="">{t("Avtomatik o‘tish")}</option>}{groups.map((group) => <optgroup label={localize(group.groupName)} key={group.groupName}>{group.standings.map((row) => <option value={row.teamId} key={row.teamId}>{optionLabel(row.name, group.groupName, row.rank)}</option>)}</optgroup>)}</select>;
  }

  return <ManagerModal title={t("Pley-off tuzish")} onClose={onClose}><form className="manager-form" onSubmit={handleSubmit} onChange={onEdit}><div className="form-field"><label className="form-label" htmlFor="bracket-size">{t("Pley-offga chiqadigan jamoalar")}</label><select className="form-control" id="bracket-size" value={size} onChange={(event) => changeSize(Number(event.target.value) as BracketSize)} disabled={isSaving}>{sizeOptions.map((option) => <option value={option} key={option}>{sizeLabel(option)}</option>)}</select></div><p className="form-hint">{t(isKnockout ? "Turnir pley-offdan boshlanadi: juftliklar qur’a bilan tuzildi." : !hasGroupResults ? "Guruh bosqichi o‘ynalmagan, shuning uchun juftliklar qur’a bilan tuzildi." : groups.length > 1 ? "Har guruhdan eng yuqori o‘rinlar chiqadi; joy qolsa, keyingi o‘rindagi eng yaxshi jamoalar (ochko, to‘p farqi, urilgan to‘p; guruhlar teng bo‘lmasa — o‘yin boshiga) qo‘shiladi. Bir guruh jamoalari birinchi bosqichda uchrashmaydi." : "Jadvaldagi eng yuqori o‘rinlar chiqadi: 1-o‘rin eng quyi o‘ringa qarshi o‘ynaydi, 1- va 2-o‘rin faqat finalda uchrashishi mumkin.")} {t("Juftliklarni qo‘lda o‘zgartirishingiz mumkin.")}</p>{byeCount > 0 && <p className="form-hint" role="note">{t("Pley-off 2, 4, 8 yoki 16 o‘rinli: {0} ta jamoa raqibsiz qoladi va birinchi bosqichni o‘ynamasdan keyingisiga o‘tadi (avtomatik o‘tish).", byeCount)} {t(hasGroupResults ? "Bu imkoniyat guruh jadvalida eng yuqori o‘rinni egallagan jamoalarga beriladi." : "Bu jamoalar qur’a bilan aniqlanadi.")}</p>}{leftOut.length > 0 && !hasGroupResults && <p className="manager-form__warning" role="note">{t("{0} ta jamoa juftliklarga kirmadi: {1}. Hamma o‘ynashi uchun kattaroq pley-offni tanlang yoki jamoalarni ro‘yxatdan qo‘lda almashtiring.", leftOut.length, leftOut.join(", "))}</p>}{sameGroupPairs.length > 0 && <p className="manager-form__warning" role="alert">{t("Bir guruh jamoalari birinchi bosqichda uchrashib qoladi: {0}. Juftliklarni o‘zgartiring yoki “Jadval bo‘yicha qayta tuzish”ni bosing.", sameGroupLabel)}</p>}{dateWarning && <p className="manager-form__warning" role="note">{dateWarning.daysLeft === 0 ? t("Guruh bosqichi turnirning oxirgi kuni ({0}) tugaydi: pley-offning {1} bosqichi ham shu kunga sig‘ishi kerak. Turnir tugash sanasini “Tahrirlash” orqali uzaytirishni tavsiya qilamiz.", formatDateOnly(dateWarning.endDate), dateWarning.stageCount) : t("Guruh bosqichidan keyin turnir tugashigacha {0} kun qoladi, pley-offda esa {1} bosqich bor: ba’zi bosqichlar bir kunda o‘tadi. Kerak bo‘lsa, tugash sanasini ({2}) “Tahrirlash” orqali uzaytiring.", dateWarning.daysLeft, dateWarning.stageCount, formatDateOnly(dateWarning.endDate))}</p>}<div className="bracket-pairs">{Array.from({ length: size / 2 }, (_, pair) => <fieldset className={`bracket-pair${sameGroupPairs.includes(pair) ? " is-conflict" : ""}`} key={pair}><legend>{t(stageLabel)}{size > 2 && ` #${pair + 1}`}</legend>{renderSlot(pair * 2, t("Mezbon jamoa"))}<span>{t("vs")}</span>{renderSlot(pair * 2 + 1, t("Mehmon jamoa"))}</fieldset>)}</div><button className="button button--ghost button--small bracket-pairs__reset" type="button" onClick={() => { setSlots(buildSlots(size)); setSlotError(null); }} disabled={isSaving}>{hasGroupResults ? <RotateCcw size={15} aria-hidden="true" /> : <Shuffle size={15} aria-hidden="true" />} {t(hasGroupResults ? "Jadval bo‘yicha qayta tuzish" : "Qayta qur’a tashlash")}</button>{(slotError || error) && <div className="manager-form__error" role="alert">{localize(slotError ?? error)}</div>}<ManagerActions isSaving={isSaving} onClose={onClose} submitLabel={t("Pley-offni tuzish")} /></form></ManagerModal>;
}
