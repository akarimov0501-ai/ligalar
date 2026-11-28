"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, HelpCircle } from "lucide-react";
import { useI18n } from "@/components/locale-provider";

export type ConfirmOptions = {
  // Texts arrive already translated (t(...)) by the caller.
  message: string;
  title?: string;
  confirmLabel?: string;
  tone?: "default" | "danger";
  // The person types this text (e.g. the tournament name) before the action unlocks.
  requireText?: string;
};

export type PromptOptions = Omit<ConfirmOptions, "requireText"> & {
  inputLabel: string;
  placeholder?: string;
};

export type Confirm = (options: ConfirmOptions | string) => Promise<boolean>;
// Resolves with the typed text (possibly empty), or null when cancelled.
export type PromptText = (options: PromptOptions) => Promise<string | null>;

type DialogRequest = (ConfirmOptions & Partial<Pick<PromptOptions, "inputLabel" | "placeholder">>) & {
  id: number;
  mode: "confirm" | "prompt";
  resolve: (value: string | null) => void;
};

type DialogApi = { confirm: Confirm; promptText: PromptText };

const DialogContext = createContext<DialogApi | null>(null);

// Outside the provider (only app/global-error.tsx) the browser dialogs still work.
const browserDialogs: DialogApi = {
  confirm: async (options) => {
    const { message, requireText } = typeof options === "string" ? { message: options, requireText: undefined } : options;
    if (requireText === undefined) return window.confirm(message);
    return window.prompt(message)?.trim() === requireText.trim();
  },
  promptText: async (options) => window.prompt(`${options.message}\n${options.inputLabel}`)
};

// window.confirm/prompt are blocked or auto-dismissed in embedded browsers and look foreign
// to the app, so destructive and irreversible actions are confirmed in an in-page dialog.
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<DialogRequest | null>(null);
  const nextId = useRef(0);

  const open = useCallback((options: Omit<DialogRequest, "id" | "resolve">) => new Promise<string | null>((resolve) => {
    nextId.current += 1;
    const id = nextId.current;
    setRequest((current) => {
      current?.resolve(null);
      return { ...options, id, resolve };
    });
  }), []);

  const api = useMemo<DialogApi>(() => ({
    confirm: async (options) => (await open({ ...(typeof options === "string" ? { message: options } : options), mode: "confirm" })) !== null,
    promptText: (options) => open({ ...options, mode: "prompt" })
  }), [open]);

  const settle = useCallback((value: string | null) => {
    setRequest((current) => {
      current?.resolve(value);
      return null;
    });
  }, []);

  return <DialogContext.Provider value={api}>{children}{request && <ConfirmDialog key={request.id} request={request} onSettle={settle} />}</DialogContext.Provider>;
}

export function useConfirm(): Confirm {
  return (useContext(DialogContext) ?? browserDialogs).confirm;
}

export function usePromptText(): PromptText {
  return (useContext(DialogContext) ?? browserDialogs).promptText;
}

function ConfirmDialog({ request, onSettle }: { request: DialogRequest; onSettle: (value: string | null) => void }) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  const hasInput = request.mode === "prompt" || request.requireText !== undefined;
  const unlocked = request.requireText === undefined || typed.trim() === request.requireText.trim();
  const danger = request.tone === "danger";

  // The dialog can open on top of another modal: Esc and Tab are handled here first (window,
  // capture phase) and stopped, so the modal underneath neither closes nor steals focus.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (hasInput ? inputRef.current : confirmRef.current)?.focus({ preventScroll: true });

    function handleKeyDown(event: KeyboardEvent) {
      const dialog = dialogRef.current;
      if (!dialog) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onSettle(null);
        return;
      }
      if (event.key !== "Tab") return;
      event.stopPropagation();
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled])"));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    }

    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [hasInput, onSettle]);

  return (
    <div className="modal-backdrop confirm-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onSettle(null); }}>
      <section ref={dialogRef} className={`modal-card confirm-dialog${danger ? " confirm-dialog--danger" : ""}`} role="alertdialog" aria-modal="true" aria-labelledby="confirm-dialog-title" aria-describedby="confirm-dialog-message">
        <form onSubmit={(event) => { event.preventDefault(); if (unlocked) onSettle(typed); }}>
          <div className="confirm-dialog__header">
            <span className="confirm-dialog__icon" aria-hidden="true">{danger ? <AlertTriangle size={20} /> : <HelpCircle size={20} />}</span>
            <h2 id="confirm-dialog-title">{request.title ?? t("Tasdiqlang")}</h2>
          </div>
          <p className="confirm-dialog__message" id="confirm-dialog-message">{request.message}</p>
          {hasInput && <div className="form-field confirm-dialog__field">{request.inputLabel && <label className="form-label" htmlFor="confirm-dialog-input">{request.inputLabel}</label>}<input ref={inputRef} className="form-control" id="confirm-dialog-input" value={typed} onChange={(event) => setTyped(event.target.value)} aria-label={request.inputLabel ? undefined : t("Tasdiqlash uchun matn")} placeholder={request.placeholder ?? request.requireText} maxLength={500} autoComplete="off" spellCheck={false} /></div>}
          <div className="modal-actions">
            <button className="button button--secondary" type="button" onClick={() => onSettle(null)}>{t("Bekor qilish")}</button>
            <button ref={confirmRef} className={`button ${danger ? "button--danger" : "button--primary"}`} type="submit" disabled={!unlocked}>{request.confirmLabel ?? t("Davom etish")}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
