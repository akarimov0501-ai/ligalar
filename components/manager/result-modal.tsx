"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Goal } from "lucide-react";
import { useI18n } from "@/components/locale-provider";
import { ManagerActions, ManagerModal } from "@/components/manager/manager-modal";
import type { ResultDraft } from "@/components/manager/types";
import { getPenaltyWinnerId } from "@/lib/bracket";
import { formatTashkentDateTime } from "@/lib/date";
import { isOpenMatch } from "@/lib/match-list";
import { parseScorerNames } from "@/lib/scorers";
import type { MatchRow } from "@/lib/supabase/types";

const digitsOnly = (value: string) => value.replace(/\D/g, "").slice(0, 2);

export function ResultModal({ match, home, away, isFinal, nextLabel, openNext, onOpenNextChange, isSaving, error, onEdit, onClose, onSubmit }: { match: MatchRow; home: string; away: string; isFinal: boolean; nextLabel: string | null; openNext: boolean; onOpenNextChange: (value: boolean) => void; isSaving: boolean; error: string | null; onEdit: () => void; onClose: () => void; onSubmit: (values: ResultDraft) => Promise<number> }) {
  const { t, localize } = useI18n();
  const homeInputRef = useRef<HTMLInputElement>(null);
  // A match not yet started has no score to show: empty fields, so a typed "1" is not read as "10".
  const unscored = match.status === "scheduled" && match.home_score === 0 && match.away_score === 0;
  const [homeScore, setHomeScore] = useState(unscored ? "" : String(match.home_score));
  const [awayScore, setAwayScore] = useState(unscored ? "" : String(match.away_score));
  const [penaltyWinnerId, setPenaltyWinnerId] = useState<string | null>(() => getPenaltyWinnerId(match));
  const [scorersOpen, setScorersOpen] = useState(false);
  const [homeScorers, setHomeScorers] = useState("");
  const [awayScorers, setAwayScorers] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  // The first home digit moves the cursor to the away goals once; back in the home field a
  // two-digit score can then be typed.
  const [advanced, setAdvanced] = useState(false);
  const isPlayoff = Boolean(match.bracket_node_id);
  // Results are usually entered after the match; an early entry is allowed but flagged.
  const [openedAt] = useState(() => Date.now());
  const notStartedYet = isOpenMatch(match) && Date.parse(match.kickoff_at) > openedAt;
  const homeValue = homeScore === "" ? null : Number(homeScore);
  const awayValue = awayScore === "" ? null : Number(awayScore);
  // A level playoff score is decided on penalties: the organizer picks who went through.
  const needsPenaltyWinner = isPlayoff && homeValue !== null && homeValue === awayValue;
  // Scorers go to the protocol, which accepts goals only while the match is open. Its goals are
  // already in the score (record_match_event), so only the new goals need a name.
  const canAddScorers = isOpenMatch(match);
  const homeScorerLimit = Math.max(0, (homeValue ?? 0) - match.home_score);
  const awayScorerLimit = Math.max(0, (awayValue ?? 0) - match.away_score);
  const homeScorerNames = parseScorerNames(homeScorers);
  const awayScorerNames = parseScorerNames(awayScorers);

  // Keyboard entry: the home goals, the away goals (the cursor moves on its own), Enter.
  useEffect(() => {
    homeInputRef.current?.focus();
    homeInputRef.current?.select();
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (homeValue === null || awayValue === null) {
      setValidationError("Ikkala jamoaning golini kiriting (0–99).");
      return;
    }
    if (needsPenaltyWinner && !penaltyWinnerId) {
      setValidationError("Durang bo‘lsa, penaltilar seriyasi g‘olibini tanlang.");
      return;
    }
    const withScorers = canAddScorers && scorersOpen;
    const homeNames = withScorers ? homeScorerNames : [];
    const awayNames = withScorers ? awayScorerNames : [];
    for (const [name, names, limit] of [[home, homeNames, homeScorerLimit], [away, awayNames, awayScorerLimit]] as const) {
      if (names.length > limit) {
        setValidationError(t("{0}: {1} ta gol muallifi yozildi, lekin yangi gollar {2} ta.", name, names.length, limit));
        return;
      }
    }
    if ([...homeNames, ...awayNames].some((name) => name.length > 160)) {
      setValidationError("Futbolchi ismi 160 ta belgidan oshmasligi kerak.");
      return;
    }
    setValidationError(null);
    const recorded = await onSubmit({ matchId: match.id, homeScore: homeValue, awayScore: awayValue, penaltyWinnerId: needsPenaltyWinner ? penaltyWinnerId : null, homeScorers: homeNames, awayScorers: awayNames });
    // After a partial failure only the scorers that did not reach the protocol stay in the fields.
    if (recorded > 0) {
      setHomeScorers(homeNames.slice(recorded).join(", "));
      setAwayScorers(awayNames.slice(Math.max(0, recorded - homeNames.length)).join(", "));
    }
  }

  function changeHomeScore(value: string, input: HTMLInputElement) {
    setHomeScore(value);
    if (value.length === 1 && !advanced) {
      setAdvanced(true);
      input.form?.querySelector<HTMLInputElement>("#result-away-score")?.focus();
    }
  }

  const displayedError = validationError ?? error;
  const penaltyOptions = [{ teamId: match.home_team_id, name: home }, { teamId: match.away_team_id, name: away }];
  const scoreInput = (id: string, label: string, value: string, setValue: (value: string, input: HTMLInputElement) => void, ref?: typeof homeInputRef) => <div className="form-field"><label className="form-label" htmlFor={id}>{label}</label><input ref={ref} className="form-control result-score-input" id={id} type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" maxLength={2} value={value} onChange={(event) => setValue(digitsOnly(event.target.value), event.currentTarget)} onFocus={(event) => event.currentTarget.select()} aria-describedby="result-keyboard-hint" required disabled={isSaving} /></div>;
  const scorerInput = (id: string, label: string, value: string, setValue: (value: string) => void, count: number, limit: number, autoFocus: boolean) => <div className="form-field"><label className="form-label result-scorers__label" htmlFor={id}><span>{t("{0} gol mualliflari", label)}</span><small className={count > limit ? "is-over" : undefined}>{count}/{limit}</small></label><input className="form-control" id={id} value={value} onChange={(event) => setValue(event.target.value)} placeholder={t("Masalan: Jasur, Aziz")} maxLength={1000} autoComplete="off" autoFocus={autoFocus} disabled={isSaving} /></div>;

  return <ManagerModal title={t("O‘yin natijasini kiritish")} onClose={onClose}><form className="manager-form" onSubmit={handleSubmit} onChange={() => { setValidationError(null); onEdit(); }} noValidate><p className="manager-result-teams"><strong>{home}</strong><span>{t("vs")}</span><strong>{away}</strong></p>{notStartedYet && <p className="manager-form__warning" role="note">{t("Bu o‘yin {0} ga rejalashtirilgan va hali boshlanmagan. Natijani odatda o‘yin tugagach kiriting.", formatTashkentDateTime(match.kickoff_at))}</p>}<div className="result-score-grid">{scoreInput("result-home-score", home, homeScore, changeHomeScore, homeInputRef)}<span className="result-score-separator">:</span>{scoreInput("result-away-score", away, awayScore, setAwayScore)}</div>{isPlayoff && <fieldset className={`tournament-status-fieldset result-penalty${needsPenaltyWinner ? "" : " is-inactive"}`} disabled={isSaving || !needsPenaltyWinner}><legend>{t("Penaltilar seriyasi g‘olibi")} <small>{t(needsPenaltyWinner ? "— hisob teng, g‘olibni tanlang" : "— faqat durang bo‘lsa")}</small></legend><div className="tournament-status-options">{penaltyOptions.map((option) => <label className={`tournament-status-option${needsPenaltyWinner && penaltyWinnerId === option.teamId ? " is-selected" : ""}`} key={option.teamId}><input type="radio" name="penalty-winner" value={option.teamId} checked={needsPenaltyWinner && penaltyWinnerId === option.teamId} onChange={() => setPenaltyWinnerId(option.teamId)} /><span><strong>{option.name}</strong><small>{t(isFinal ? "Chempion bo‘ladi" : "Keyingi bosqichga o‘tadi")}</small></span></label>)}</div></fieldset>}{canAddScorers ? scorersOpen ? <div className="result-scorers"><div className="manager-form__row">{scorerInput("result-home-scorers", home, homeScorers, setHomeScorers, homeScorerNames.length, homeScorerLimit, true)}{scorerInput("result-away-scorers", away, awayScorers, setAwayScorers, awayScorerNames.length, awayScorerLimit, false)}</div><p className="form-hint">{t("Har gol uchun bitta ism, vergul bilan: “Jasur, Jasur, Aziz”. Ismlar protokolga va top to‘purarlarga qo‘shiladi.")}</p></div> : <button className="button button--ghost button--small result-scorers__toggle" type="button" onClick={() => setScorersOpen(true)} disabled={isSaving}><Goal size={15} aria-hidden="true" />{t(" Gol mualliflarini qo‘shish (ixtiyoriy)")}</button> : <p className="form-hint">{t("Natija saqlangan: bu o‘yin protokoli yopiq, yangi gol muallifi qo‘shib bo‘lmaydi.")}</p>}<p className="form-hint" id="result-keyboard-hint">{t(isFinal ? "Final durang tugasa, penaltilar seriyasi g‘olibini tanlang. G‘olib turnir chempioni bo‘ladi." : isPlayoff ? "Pley-off o‘yini durang tugasa, penaltilar seriyasi g‘olibini tanlang. G‘olib keyingi bosqichga avtomatik o‘tadi." : "Natija saqlanganda o‘yin yakunlangan deb belgilanadi va jadval hisoblanadi.")} {t("Mezbon golini yozgach, kursor o‘zi keyingi maydonga o‘tadi. Enter — saqlash, Esc — yopish.")}</p>{nextLabel && <label className="checkbox result-next"><input type="checkbox" checked={openNext} onChange={(event) => onOpenNextChange(event.target.checked)} disabled={isSaving} /><span>{t("Saqlagach keyingi o‘yinni ochish:")} <strong>{nextLabel}</strong></span></label>}{displayedError && <div className="manager-form__error" role="alert">{localize(displayedError)}</div>}<ManagerActions isSaving={isSaving} onClose={onClose} submitLabel={t(nextLabel && openNext ? "Saqlash va keyingisi" : "Natija saqlash")} /></form></ManagerModal>;
}
