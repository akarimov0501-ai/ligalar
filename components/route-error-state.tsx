"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";
import { useI18n } from "@/components/locale-provider";
import { StateScreen } from "@/components/state-screen";

// The body of a route's error.tsx boundary: reset re-renders the segment.
export function RouteErrorState({ title, description, reset }: { title: string; description: string; reset: () => void }) {
  const { t } = useI18n();
  return (
    <StateScreen
      tone="error"
      icon={<AlertTriangle size={28} aria-hidden="true" />}
      title={t(title)}
      description={t(description)}
      actions={<button className="button button--primary" type="button" onClick={() => reset()}><RefreshCw size={17} aria-hidden="true" /> {t(" Qayta urinish")}</button>}
    />
  );
}
