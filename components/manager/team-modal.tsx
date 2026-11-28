"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { useI18n } from "@/components/locale-provider";
import { TeamCrest } from "@/components/team-crest";
import { ManagerActions, ManagerModal } from "@/components/manager/manager-modal";
import type { TeamDraft } from "@/components/manager/types";
import { validateTeamCrestFile } from "@/lib/team-crest";
import { suggestShortName } from "@/lib/team-name";
import type { TeamRow } from "@/lib/supabase/types";

export function TeamModal({ team, existingGroups, takenShortNames = [], isSaving, error, onClose, onSubmit }: { team?: TeamRow; existingGroups: string[]; takenShortNames?: string[]; isSaving: boolean; error: string | null; onClose: () => void; onSubmit: (values: TeamDraft) => Promise<void> }) {
  const { t, localize } = useI18n();
  const [values, setValues] = useState<TeamDraft>({ id: team?.id, name: team?.name ?? "", shortName: team?.short_name ?? "", groupName: team?.group_name ?? existingGroups[0] ?? "A guruhi", isActive: team?.is_active ?? true });
  // A new team gets a short name from its name until the organizer types one.
  const [shortNameEdited, setShortNameEdited] = useState(Boolean(team));
  const [crestFile, setCrestFile] = useState<File | null>(null);
  const [crestRemoved, setCrestRemoved] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const crestPreviewUrl = useMemo(() => crestFile ? URL.createObjectURL(crestFile) : null, [crestFile]);

  useEffect(() => {
    if (!crestPreviewUrl) return;
    return () => URL.revokeObjectURL(crestPreviewUrl);
  }, [crestPreviewUrl]);

  function handleCrestChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;
    const fileError = validateTeamCrestFile(file);
    if (fileError) {
      setValidationError(fileError);
      event.target.value = "";
      return;
    }
    setValidationError(null);
    setCrestFile(file);
    setCrestRemoved(false);
  }

  function handleCrestRemove() {
    setCrestFile(null);
    setCrestRemoved(Boolean(team?.crest_url));
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = values.name.trim();
    const shortName = values.shortName.trim().toUpperCase();
    const groupName = values.groupName.trim();
    if (!name || !shortName || !groupName) {
      setValidationError("Jamoa nomi, qisqartmasi va guruhi to‘ldirilishi shart.");
      return;
    }
    if (shortName.length > 24) {
      setValidationError("Qisqartma 24 ta belgidan oshmasligi kerak.");
      return;
    }
    setValidationError(null);
    await onSubmit({ ...values, id: team?.id ?? values.id, name, shortName, groupName, crestFile, crestRemoved });
  }

  const displayedError = validationError ?? error;
  const shownCrestUrl = crestPreviewUrl ?? (!crestRemoved ? team?.crest_url ?? null : null);
  return <ManagerModal title={t(team ? "Jamoani tahrirlash" : "Jamoa qo‘shish")} onClose={onClose}><form className="manager-form" onSubmit={handleSubmit} noValidate><div className="form-field"><span className="form-label" id="team-crest-label">{t("Jamoa logotipi")}</span><div className="crest-upload" role="group" aria-labelledby="team-crest-label"><span className="crest-upload__preview">{shownCrestUrl ? <TeamCrest name={values.name || "Jamoa"} shortName={values.shortName || "?"} crestUrl={shownCrestUrl} /> : <TeamCrest name={values.name || "Jamoa"} shortName={values.shortName || "?"} crestUrl={null} />}</span><div className="crest-upload__controls"><input ref={fileInputRef} className="sr-only" id="team-crest" type="file" accept="image/png,image/jpeg,image/webp" onChange={handleCrestChange} disabled={isSaving} /><label className="button button--secondary button--small" htmlFor="team-crest"><ImagePlus size={15} aria-hidden="true" /> {localize(shownCrestUrl ? "Logotipni almashtirish" : "Logotip yuklash")}</label>{shownCrestUrl && <button className="button button--ghost button--small" type="button" onClick={handleCrestRemove} disabled={isSaving}><Trash2 size={15} aria-hidden="true" /> {t(" O‘chirish")}</button>}<p className="form-hint">{t("PNG, JPG yoki WebP — 2 MB gacha. Yuklanmasa qisqartma ko‘rsatiladi.")}</p></div></div></div><div className="form-field"><label className="form-label" htmlFor="team-name">{t("Jamoa nomi")}</label><input className="form-control" id="team-name" autoFocus={!team} value={values.name} onChange={(event) => { const name = event.target.value; setValues((current) => ({ ...current, name, shortName: shortNameEdited ? current.shortName : suggestShortName(name, takenShortNames) })); }} placeholder={t("Masalan: Phoenix FC")} maxLength={160} required disabled={isSaving} /></div><div className="manager-form__row"><div className="form-field"><label className="form-label" htmlFor="team-short-name">{t("Qisqartma")}</label><input className="form-control" id="team-short-name" value={values.shortName} onChange={(event) => { setShortNameEdited(true); setValues((current) => ({ ...current, shortName: event.target.value })); }} placeholder="PF" maxLength={24} required disabled={isSaving} /></div><div className="form-field"><label className="form-label" htmlFor="team-group">{t("Guruh")}</label><input className="form-control" id="team-group" list="team-group-options" value={values.groupName} onChange={(event) => setValues((current) => ({ ...current, groupName: event.target.value }))} placeholder={t("A guruhi")} maxLength={80} required disabled={isSaving} /><datalist id="team-group-options">{existingGroups.map((group) => <option value={group} key={group} />)}</datalist></div></div><label className="checkbox"><input type="checkbox" checked={values.isActive} onChange={(event) => setValues((current) => ({ ...current, isActive: event.target.checked }))} disabled={isSaving} /><span>{t("Faol jamoalar ro‘yxatida ko‘rsatish")}</span></label>{displayedError && <div className="manager-form__error" role="alert">{localize(displayedError)}</div>}<ManagerActions isSaving={isSaving} onClose={onClose} submitLabel={t(team ? "Saqlash" : "Jamoani qo‘shish")} /></form></ManagerModal>;
}
