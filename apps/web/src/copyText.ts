export async function copyText(value: string) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(value);

  // Self-hosted HTTP instances may not expose the Clipboard API.
  const input = document.createElement("textarea");
  const focused = document.activeElement;
  input.value = value;
  input.readOnly = true;
  input.style.position = "fixed";
  input.style.opacity = "0";
  // The rest of the document may be inert while a modal is open.
  const dialog = focused?.closest('dialog[open], [role="dialog"], [role="alertdialog"]');
  (dialog ?? document.body).appendChild(input);
  try {
    input.focus({ preventScroll: true });
    input.select();
    if (!document.execCommand("copy")) throw new Error("Copy unavailable");
  } finally {
    input.remove();
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  }
}
