"use client";

import { Check } from "lucide-react";
import { useI18n } from "@/components/locale-provider";
import type { Tournament } from "@/lib/supabase/types";

export const tournamentStatusLabels: Record<Tournament["status"], string> = {
  draft: "Tayyorlov",
  active: "Faol",
  completed: "Yakunlangan"
};

const tournamentSteps: Tournament["status"][] = ["draft", "active", "completed"];

// Mirrors guard_tournament_lifecycle: draft -> active -> completed.
export function TournamentStatusSteps({ status }: { status: Tournament["status"] }) {
  const { t, localize } = useI18n();
  const currentIndex = tournamentSteps.indexOf(status);
  return <ol className="status-steps" aria-label={t("Turnir holati")}>{tournamentSteps.map((step, index) => <li key={step} className={`status-steps__item${index < currentIndex ? " is-done" : index === currentIndex ? " is-current" : ""}`} aria-current={index === currentIndex ? "step" : undefined}><span className="status-steps__dot" aria-hidden="true">{index < currentIndex ? <Check size={11} /> : index + 1}</span>{localize(tournamentStatusLabels[step])}</li>)}</ol>;
}
