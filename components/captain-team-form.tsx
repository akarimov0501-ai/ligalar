"use client";

import { useI18n } from "@/components/locale-provider";
import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Save } from "lucide-react";
import { TeamCrest } from "@/components/team-crest";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { describeAccessError } from "@/lib/subscription";
import { uploadTeamCrest, validateTeamCrestFile } from "@/lib/team-crest";

type CaptainTeamFormProps = {
  inviteId: string;
  organizationId: string;
  teamId: string | null;
  initialName: string;
  initialShortName: string;
  crestUrl: string | null;
  disabled: boolean;
};

function describeTeamError(message: string | undefined) {
  if (message?.includes("teams_crest_url_storage_check") || message?.includes("invalid_team_crest")) return "Logotip manzili noto‘g‘ri: logotipni qaytadan yuklang.";
  if (message?.includes("teams_organization_tournament_name_key") || message?.includes("teams_active_name_ci_key")) return "Bu nomdagi jamoa turnirda allaqachon bor.";
  if (message?.includes("teams_organization_tournament_short_name_key") || message?.includes("teams_active_short_name_ci_key")) return "Bu qisqartma turnirda band.";
  if (message?.includes("teams_can_only_be_added_while_tournament_is_draft")) return "Turnir boshlangan: jamoani endi o‘zgartirib bo‘lmaydi.";
  return describeAccessError(message) ?? "Jamoani saqlab bo‘lmadi. Qayta urinib ko‘ring.";
}

// Captain-entry tournaments: the captain creates (and, while the tournament is
// a draft, renames) their own team, optionally with a crest.
export function CaptainTeamForm({ inviteId, organizationId, teamId, initialName, initialShortName, crestUrl, disabled }: CaptainTeamFormProps) {
  const { t, localize } = useI18n();
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [shortName, setShortName] = useState(initialShortName);
  const [crestFile, setCrestFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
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
      setError(fileError);
      event.target.value = "";
      return;
    }
    setError(null);
    setCrestFile(file);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanShortName = shortName.trim().toUpperCase();
    if (!cleanName || !cleanShortName) {
      setError("Jamoa nomi va qisqartmasini kiriting.");
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data: savedTeamId, error: saveError } = await supabase.rpc("save_captain_team", { target_invite_id: inviteId, team_name: cleanName, team_short_name: cleanShortName });
      if (saveError || !savedTeamId) {
        setError(describeTeamError(saveError?.message));
        return;
      }
      if (crestFile) {
        // The crest path is keyed by team id, so a new team is created first and
        // the crest is attached right after.
        const crestSaved = await uploadTeamCrest(supabase, organizationId, savedTeamId, crestFile)
          .then((uploadedUrl) => supabase.rpc("save_captain_team", { target_invite_id: inviteId, team_name: cleanName, team_short_name: cleanShortName, team_crest_url: uploadedUrl }))
          .then(({ error: crestError }) => !crestError, () => false);
        if (!crestSaved) {
          setError("Jamoa saqlandi, lekin logotipni saqlab bo‘lmadi.");
          router.refresh();
          return;
        }
        setCrestFile(null);
      }
      router.refresh();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Jamoani saqlab bo‘lmadi. Qayta urinib ko‘ring.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form className="manager-form" onSubmit={handleSubmit}>
      <div className="manager-form__row">
        <div className="form-field">
          <label className="form-label" htmlFor={`captain-team-name-${inviteId}`}>{t("Jamoa nomi")}</label>
          <input className="form-control" id={`captain-team-name-${inviteId}`} value={name} onChange={(event) => setName(event.target.value)} placeholder={t("Masalan: Phoenix FC")} maxLength={160} required disabled={disabled || isSaving} />
        </div>
        <div className="form-field">
          <label className="form-label" htmlFor={`captain-team-short-${inviteId}`}>{t("Qisqartma")}</label>
          <input className="form-control" id={`captain-team-short-${inviteId}`} value={shortName} onChange={(event) => setShortName(event.target.value)} placeholder="PF" maxLength={24} required disabled={disabled || isSaving} />
        </div>
      </div>
      <div className="crest-upload">
        <span className="crest-upload__preview"><TeamCrest name={name || "Jamoa"} shortName={shortName || "?"} crestUrl={crestPreviewUrl ?? crestUrl} /></span>
        <div className="crest-upload__controls">
          <input className="sr-only" id={`captain-team-crest-${inviteId}`} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleCrestChange} disabled={disabled || isSaving} />
          <label className="button button--secondary button--small" htmlFor={`captain-team-crest-${inviteId}`}><ImagePlus size={15} aria-hidden="true" /> {localize(crestFile ? crestFile.name : crestUrl ? "Logotipni almashtirish" : "Logotip yuklash")}</label>
          <p className="form-hint">{t("PNG, JPG yoki WebP — 2 MB gacha. Yuklanmasa qisqartma ko‘rsatiladi.")}</p>
        </div>
      </div>
      {error && <div className="manager-form__error" role="alert">{localize(error)}</div>}
      <button className="button button--primary" type="submit" disabled={disabled || isSaving}><Save size={16} aria-hidden="true" /> {localize(isSaving ? "Saqlanmoqda..." : teamId ? "Jamoani saqlash" : "Jamoani yaratish")}</button>
    </form>
  );
}
