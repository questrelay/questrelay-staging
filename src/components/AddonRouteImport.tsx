import { useId, useRef, useState, type FormEvent } from "react";
import { ClipboardPaste } from "lucide-react";
import { useApp } from "../state";
import { Button } from "./ui";

export function AddonRouteImport() {
  const { importAddonRoute, navigate } = useApp();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const id = useId();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const text = input.current?.value.trim();
    if (!text) {
      setError("Paste the guide string from /qr export.");
      input.current?.focus();
      return;
    }
    setPending(true);
    setError("");
    try {
      const guide = await importAddonRoute(text);
      dialog.current?.close();
      navigate(`guide/${guide.id}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Copy the whole guide string from /qr export and try again.");
      input.current?.focus();
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button type="button" variant="secondary" icon={<ClipboardPaste size={16} />} aria-haspopup="dialog"
        onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          dialog.current?.showModal();
          input.current?.focus();
        }}>Import from addon</Button>
      <dialog className="modal addon-route-dialog" ref={dialog} aria-labelledby={`${id}-title`}
        onCancel={event => { if (pending) event.preventDefault(); }}
        onClose={() => { setError(""); if (input.current) input.current.value = ""; }}>
        <div className="modal-head"><h2 id={`${id}-title`}>Import from addon</h2></div>
        <form className="modal-body" onSubmit={submit} aria-busy={pending}>
          <p id={`${id}-help`}>In WoW, type <code>/qr export</code> and copy the whole guide string.</p>
          <div className="field">
            <label htmlFor={`${id}-text`}>Guide string</label>
            <textarea id={`${id}-text`} className="text-area" ref={input} rows={5} spellCheck={false}
              autoCapitalize="off" autoComplete="off" readOnly={pending} aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-help ${id}-error` : `${id}-help`}
              onChange={() => { if (error) setError(""); }} />
          </div>
          {error && <p className="panel-error" id={`${id}-error`} role="alert">{error}</p>}
          <div className="addon-route-actions">
            <Button type="button" variant="ghost" disabled={pending} onClick={() => dialog.current?.close()}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={pending}>{pending ? "Importing…" : "Import guide"}</Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
