"use client";

import { ArrowRight, Check } from "lucide-react";
import { useI18n } from "@/components/locale-provider";
import { organizerSteps } from "@/lib/next-step";

// What the card says and which form its button opens.
export type NextStepView = {
  title: string;
  description: string;
  action: string;
  onAction: () => void;
  secondary?: { label: string; onClick: () => void };
};

export function NextStepCard({ step, view, isSaving }: { step: number; view: NextStepView; isSaving: boolean }) {
  const { t } = useI18n();
  return (
    <section className="next-step-card" aria-labelledby="next-step-title">
      <ol className="next-step-card__steps" aria-label={t("Turnirni yuritish bosqichlari")}>
        {organizerSteps.map((label, index) => (
          <li key={label} className={index + 1 < step ? "is-done" : index + 1 === step ? "is-current" : undefined} aria-current={index + 1 === step ? "step" : undefined}>
            <span aria-hidden="true">{index + 1 < step ? <Check size={12} /> : index + 1}</span>
            {t(label)}
          </li>
        ))}
      </ol>
      <div className="next-step-card__main">
        <div className="next-step-card__body">
          <span className="page-eyebrow">{t("Keyingi qadam")}</span>
          <h2 id="next-step-title">{view.title}</h2>
          <p>{view.description}</p>
        </div>
        <div className="next-step-card__actions">
          {view.secondary && <button className="button button--secondary" type="button" onClick={view.secondary.onClick} disabled={isSaving}>{view.secondary.label}</button>}
          <button className="button button--primary" type="button" onClick={view.onAction} disabled={isSaving}>{view.action} <ArrowRight size={17} aria-hidden="true" /></button>
        </div>
      </div>
    </section>
  );
}
