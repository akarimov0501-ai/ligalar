type ClipboardEnvironment = {
  navigator?: { clipboard?: { writeText?: (text: string) => Promise<void> } };
  document?: Document;
};

// Copies text from a click handler. The Clipboard API is refused in some browsers and
// in-app webviews (NotAllowedError: write permission denied), so a selected hidden
// textarea and execCommand("copy") are tried next. Resolves false when both fail.
export async function copyText(text: string, environment: ClipboardEnvironment = globalThis as ClipboardEnvironment) {
  const writeText = environment.navigator?.clipboard?.writeText;
  if (writeText) {
    try {
      await writeText.call(environment.navigator?.clipboard, text);
      return true;
    } catch {
      // Fall through to the textarea copy.
    }
  }
  return copyWithTextarea(text, environment.document);
}

function copyWithTextarea(text: string, document: Document | undefined) {
  if (!document?.body) return false;
  const previousFocus = document.activeElement as HTMLElement | null;
  // Inside an open modal the textarea goes into the dialog, so its focus trap keeps the selection.
  const container = previousFocus?.closest?.("[role='dialog'], dialog") ?? document.body;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.setAttribute("aria-hidden", "true");
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "0";
  textarea.style.opacity = "0";
  container.appendChild(textarea);
  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
    previousFocus?.focus?.();
  }
}
