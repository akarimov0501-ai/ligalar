"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useI18n } from "@/components/locale-provider";
import { ManagerActions, ManagerModal } from "@/components/manager/manager-modal";
import type { DrawDraft } from "@/components/manager/types";
import { bracketFirstStage, bracketStageLabels, getBracketSizeOptions, getDefaultBracketSize } from "@/lib/bracket";
import { formatDateOnly } from "@/lib/date";
import { countRoundRobin, getDrawDayLoad, getDrawGroupCounts, getGroupStageWindow } from "@/lib/draw";
import type { TeamRow } from "@/lib/supabase/types";

// The draw decides the groups (a random balanced split, or the groups set on the teams) and how a
// round is timed: one pitch (matches an hour apart) or several (the round starts together). The
// planned playoff keeps the last tournament days free, so the group stage does not use them up.
export function DrawModal({ teams, startDate, endDate, isSaving, error, onEdit, onClose, onSubmit }: { teams: TeamRow[]; startDate: string; endDate: string | null; isSaving: boolean; error: string | null; onEdit: () => void; onClose: () => void; onSubmit: (values: DrawDraft) => Promise<void> }) {
  const { t, localize, count } = useI18n();
  const currentGroups = useMemo(() => {
    const sizes = new Map<string, number>();
    for (const team of teams) sizes.set(team.group_name, (sizes.get(team.group_name) ?? 0) + 1);
    return [...sizes.entries()].sort(([first], [second]) => first.localeCompare(second));
  }, [teams]);
  const groupCounts = getDrawGroupCounts(teams.length);
  const [choice, setChoice] = useState(currentGroups.length > 1 ? "keep" : "1");
  const [sequential, setSequential] = useState(true);
  // One league out of teams already in one group keeps that group's name.
  const groupCount = choice === "keep" || (choice === "1" && currentGroups.length === 1) ? null : Number(choice);
  const groupSizes = groupCount === null
    ? currentGroups.map(([, size]) => size)
    : Array.from({ length: groupCount }, (_, index) => Math.floor(teams.length / groupCount) + (index < teams.length % groupCount ? 1 : 0));
  const plan = countRoundRobin(groupSizes);
  const playoffOptions = getBracketSizeOptions(teams.length);
  // Until the organizer picks a size, follow the group choice (two teams per group).
  const [playoffChoice, setPlayoffChoice] = useState<string | null>(null);
  const playoffSize = playoffChoice === null ? getDefaultBracketSize(teams.length, groupSizes.length) ?? 0 : Number(playoffChoice);
  const groupWindow = getGroupStageWindow(startDate, endDate, playoffSize);
  const dayLoad = getDrawDayLoad(groupSizes, startDate, groupWindow.endDate, sequential);
  // Kickoffs under an hour apart cannot be played: the dates are too short for the matches.
  const isCrowded = dayLoad.minGapMinutes !== null && dayLoad.minGapMinutes < 60;
  const playoffHint = playoffSize === 0 ? t("Faqat guruh bosqichi: o‘yinlar turnirning butun muddatiga taqsimlanadi.")
    : !groupWindow.fits ? null
    : groupWindow.reservedDays > 0 ? t("Guruh o‘yinlari {0} gacha tugaydi; oxirgi {1} kun pley-off uchun bo‘sh qoladi.", formatDateOnly(groupWindow.endDate), groupWindow.reservedDays)
    : t("Turnir tugash sanasi yo‘q: har tur bir haftadan keyin, pley-off sanasini keyin belgilaysiz.");
  const sizeLabel = (count: number) => {
    const small = Math.floor(teams.length / count);
    const large = Math.ceil(teams.length / count);
    return small === large ? t("{0} tadan", small) : t("{0}–{1} tadan", small, large);
  };
  const hint = choice === "keep" ? "Jamoalar hozirgi guruhlarida qoladi; har guruhda hamma hamma bilan bir marta o‘ynaydi."
    : choice === "1" ? "Barcha jamoalar bitta ligada: har biri qolganlari bilan bir marta o‘ynaydi."
    : "Jamoalar guruhlarga tasodifiy bo‘linadi; har guruhda hamma hamma bilan bir marta o‘ynaydi.";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (plan.matches === 0) return;
    await onSubmit({ groupCount, sequential, playoffSize });
  }

  return <ManagerModal title={t("Qur’a tashlash")} onClose={onClose}><form className="manager-form" onSubmit={handleSubmit} onChange={onEdit}><div className="form-field"><label className="form-label" htmlFor="draw-groups">{t("Guruhlar")}</label><select className="form-control" id="draw-groups" value={choice} onChange={(event) => setChoice(event.target.value)} disabled={isSaving}>{currentGroups.length > 1 && <option value="keep">{t("Hozirgi guruhlar: {0}", currentGroups.map(([name, size]) => `${localize(name)} (${size})`).join(", "))}</option>}{groupCounts.map((count) => <option value={String(count)} key={count}>{count === 1 ? t("Bitta liga — {0} ta jamoa", teams.length) : t("{0} ta guruh ({1})", count, sizeLabel(count))}</option>)}</select><p className="form-hint">{t(hint)}</p></div><div className="form-field"><label className="form-label" htmlFor="draw-playoff">{t("Pley-off")}</label><select className="form-control" id="draw-playoff" value={String(playoffSize)} onChange={(event) => setPlayoffChoice(event.target.value)} disabled={isSaving}><option value="0">{t("Pley-off yo‘q")}</option>{playoffOptions.map((size) => <option value={String(size)} key={size}>{count(size, "ta jamoa")} — {t(bracketStageLabels[bracketFirstStage[size]])}</option>)}</select>{playoffHint ? <p className="form-hint">{playoffHint}</p> : <p className="manager-form__warning" role="note">{t("Pley-off uchun alohida kun qolmaydi: uning o‘yinlari guruh bosqichining oxirgi kunida, guruh o‘yinlaridan keyin o‘tadi. Alohida kun kerak bo‘lsa, “Tahrirlash” orqali tugash sanasini {0} kunga uzaytiring.", Math.round(Math.log2(playoffSize)))}</p>}</div><fieldset className="tournament-status-fieldset"><legend>{t("Bir turdagi o‘yinlar")}</legend><div className="tournament-status-options"><label className={`tournament-status-option${sequential ? " is-selected" : ""}`}><input type="radio" name="draw-timing" checked={sequential} onChange={() => setSequential(true)} disabled={isSaving} /><span><strong>{t("Ketma-ket")}</strong><small>{t("Bitta maydon: 18:00 dan boshlab har soatda bitta o‘yin")}</small></span></label><label className={`tournament-status-option${!sequential ? " is-selected" : ""}`}><input type="radio" name="draw-timing" checked={!sequential} onChange={() => setSequential(false)} disabled={isSaving} /><span><strong>{t("Bir vaqtda")}</strong><small>{t("Bir nechta maydon: turning barcha o‘yinlari birga boshlanadi")}</small></span></label></div></fieldset>{isCrowded && <p className="manager-form__warning" role="note">{t(sequential ? "Sanalar yetmaydi: eng band kunda {0} ta o‘yin, ular orasida atigi {1} daqiqa bo‘ladi. Turnir tugash sanasini “Tahrirlash” orqali uzaytiring, guruhlar sonini oshiring yoki “Bir vaqtda” (bir nechta maydon) rejimini tanlang." : "Sanalar yetmaydi: eng band kunda {0} ta o‘yin, turlar orasida atigi {1} daqiqa bo‘ladi. Turnir tugash sanasini “Tahrirlash” orqali uzaytiring yoki guruhlar sonini oshiring.", dayLoad.maxMatchesPerDay, dayLoad.minGapMinutes ?? 0)}</p>}<p className="draw-summary"><strong>{t("{0} ta o‘yin, {1} ta tur", plan.matches, plan.rounds)}</strong> {t("Sanalar guruh bosqichi muddatiga teng taqsimlanadi; har bir o‘yin vaqtini keyin o‘zgartirish mumkin.")}</p>{error && <div className="manager-form__error" role="alert">{localize(error)}</div>}<ManagerActions isSaving={isSaving} onClose={onClose} submitLabel={t("Qur’a tashlash")} /></form></ManagerModal>;
}
