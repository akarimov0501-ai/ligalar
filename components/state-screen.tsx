import type { ReactNode } from "react";
import { StandaloneLanguageSwitcher } from "@/components/language-switcher";

const toneClasses = {
  config: { section: "config-state", icon: "config-state__icon", title: "config-state__title", description: "config-state__description", actions: "config-state__actions" },
  error: { section: "error-state", icon: "error-state__icon", title: "error-state__title", description: "error-state__description", actions: "error-state__actions" }
} as const;

type StateScreenProps = {
  // "config" for setup and access screens, "error" when a page could not load.
  tone: keyof typeof toneClasses;
  icon: ReactNode;
  title: string;
  description?: string;
  // Shown as a code block, e.g. the environment variables to set.
  code?: string;
  actions: ReactNode;
};

// A full-page message for pages without a header. Texts arrive translated, so server pages and
// client error boundaries can both use it.
export function StateScreen({ tone, icon, title, description, code, actions }: StateScreenProps) {
  const classes = toneClasses[tone];
  return (
    <main className="config-page">
      <StandaloneLanguageSwitcher />
      <section className={classes.section} role="alert">
        <span className={classes.icon}>{icon}</span>
        <h1 className={classes.title}>{title}</h1>
        {description && <p className={classes.description}>{description}</p>}
        {code && <code className="config-state__code">{code}</code>}
        <div className={classes.actions}>{actions}</div>
      </section>
    </main>
  );
}
