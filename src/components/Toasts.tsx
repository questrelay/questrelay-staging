import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { useApp } from "../state";

export function Toasts() {
  const { toasts, dismissToast } = useApp();
  return (
    <div className="toasts" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.tone}`}>
          <span className="toast-icon">
            {toast.tone === "success" ? <CheckCircle2 size={18} /> : toast.tone === "error" ? <AlertCircle size={18} /> : <Info size={18} />}
          </span>
          <span>{toast.message}</span>
          <button className="icon-button tiny" aria-label="Dismiss" onClick={() => dismissToast(toast.id)}>
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
