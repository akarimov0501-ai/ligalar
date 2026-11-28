"use client";

import { useEffect, useRef, useState } from "react";
import { Save, X } from "lucide-react";
import { useI18n } from "@/components/locale-provider";

export function ManagerModal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  // Read while rendering: by the time effects run, a form field may already have taken focus.
  const [opener] = useState(() => typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Focus moves into the dialog (a form may then focus its own field) and stays there, so Enter,
  // Tab and Esc act on the dialog; on close it returns to the button that opened it.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true });

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]):not([type='hidden']), select:not([disabled]), textarea:not([disabled]), a[href]"));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [opener]);

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section ref={dialogRef} className="modal-card manager-modal" role="dialog" aria-modal="true" aria-labelledby="manager-modal-title" tabIndex={-1}><div className="modal-header"><h2 id="manager-modal-title">{title}</h2><button className="icon-button" type="button" onClick={onClose} aria-label={t("Yopish")} title={t("Yopish")}><X size={19} aria-hidden="true" /></button></div>{children}</section></div>;
}

export function ManagerActions({ isSaving, onClose, submitLabel }: { isSaving: boolean; onClose: () => void; submitLabel: string }) {
  const { t } = useI18n();
  return <div className="modal-actions manager-form__actions"><button className="button button--secondary" type="button" onClick={onClose} disabled={isSaving}>{t("Bekor qilish")}</button><button className="button button--primary" type="submit" disabled={isSaving}><Save size={16} aria-hidden="true" /> {isSaving ? t("Saqlanmoqda...") : submitLabel}</button></div>;
}
