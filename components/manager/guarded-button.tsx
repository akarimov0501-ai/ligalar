"use client";

import { useI18n } from "@/components/locale-provider";

// An action that is not available yet stays tappable and explains why instead of looking dead.
export function GuardedButton({ reason, onBlocked, onClick, className, disabled, children }: { reason?: string; onBlocked: (reason: string) => void; onClick: () => void; className: string; disabled?: boolean; children: React.ReactNode }) {
  const { localize } = useI18n();
  return <button className={`${className}${reason ? " is-blocked" : ""}`} type="button" onClick={() => reason ? onBlocked(reason) : onClick()} disabled={disabled} aria-disabled={reason ? true : undefined} title={reason ? localize(reason) : undefined}>{children}</button>;
}
