import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, Ref } from "react";
import { Minus, Plus, Search, X } from "lucide-react";

export function Card({ children, className = "", onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  if (onClick) {
    return (
      <button className={`card card-button ${className}`} onClick={onClick}>
        {children}
      </button>
    );
  }
  return <div className={`card ${className}`}>{children}</div>;
}

export function Button({
  children,
  variant = "secondary",
  size = "md",
  icon,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "gold";
  size?: "sm" | "md" | "lg";
  icon?: ReactNode;
}) {
  return (
    <button className={`button ${variant} ${size} ${className}`} {...props}>
      {icon && <span className="button-icon">{icon}</span>}
      {children}
    </button>
  );
}

export function Badge({ children, tone = "neutral", className = "" }: { children: ReactNode; tone?: "neutral" | "gold" | "green" | "blue" | "red" | "purple"; className?: string }) {
  return <span className={`badge ${tone} ${className}`}>{children}</span>;
}

export function ProgressBar({ value, label, tone = "gold", className = "", showValue = false }: { value: number; label?: string; tone?: "gold" | "blue" | "green" | "purple"; className?: string; showValue?: boolean }) {
  const pct = Math.max(0, Math.min(100, Math.round(value * 100)));
  return (
    <div className={`progress-wrap ${className}`}>
      {(label || showValue) && (
        <div className="progress-label">
          <span>{label}</span>
          {showValue && <span>{pct}%</span>}
        </div>
      )}
      <div className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label}>
        <div className={`progress-fill ${tone}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function Ring({ value, size = 132, stroke = 10, children, tone = "gold" }: { value: number; size?: number; stroke?: number; children?: ReactNode; tone?: "gold" | "blue" | "green" | "purple" }) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - Math.max(0, Math.min(1, value)));
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle className="ring-bg" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} fill="none" />
        <circle
          className={`ring-fill ${tone}`}
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={stroke}
          fill="none"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="ring-content">{children}</div>
    </div>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "gold" | "blue" | "green" | "purple" | "red" }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <strong className={`stat-value${tone ? ` ${tone}` : ""}`}>{value}</strong>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (value: T) => void; options: { value: T; label: string; hint?: string }[]; label?: string }) {
  return (
    <div className="segmented-wrap">
      {label && <span className="field-label">{label}</span>}
      <div className="segmented" role="radiogroup" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            className={value === option.value ? "active" : ""}
            onClick={() => onChange(option.value)}
            title={option.hint}
          >
            <span>{option.label}</span>
            {option.hint && <small>{option.hint}</small>}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  options,
  label = "Sections",
  idPrefix = "tabs",
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string; icon?: ReactNode; count?: ReactNode }[];
  label?: string;
  idPrefix?: string;
}) {
  const safeValue = (tab: T) => String(tab).replace(/[^a-z0-9_-]/gi, "-");
  const select = (next: T) => {
    onChange(next);
    window.requestAnimationFrame(() => document.getElementById(`${idPrefix}-tab-${safeValue(next)}`)?.focus());
  };
  const move = (delta: number) => {
    const index = options.findIndex((option) => option.value === value);
    const next = options[(index + delta + options.length) % options.length];
    if (next) select(next.value);
  };
  return (
    <div
      className="tabs"
      role="tablist"
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") {
          event.preventDefault();
          move(1);
        } else if (event.key === "ArrowLeft") {
          event.preventDefault();
          move(-1);
        } else if (event.key === "Home" && options[0]) {
          event.preventDefault();
          select(options[0].value);
        } else if (event.key === "End" && options[options.length - 1]) {
          event.preventDefault();
          select(options[options.length - 1].value);
        }
      }}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            id={`${idPrefix}-tab-${safeValue(option.value)}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={`${idPrefix}-panel-${safeValue(option.value)}`}
            tabIndex={selected ? 0 : -1}
            className={`tab${selected ? " active" : ""}`}
            onClick={() => select(option.value)}
          >
            {option.icon && <span className="tab-icon">{option.icon}</span>}
            <span>{option.label}</span>
            {option.count != null && <span className="tab-count">{option.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint, id }: { checked: boolean; onChange: (checked: boolean) => void; label: string; hint?: string; id?: string }) {
  const fieldId = id ?? `toggle-${label.replace(/\s+/g, "-").toLowerCase()}`;
  return (
    <label className="toggle-row" htmlFor={fieldId}>
      <span>
        <span className="toggle-label">{label}</span>
        {hint && <span className="toggle-hint">{hint}</span>}
      </span>
      <button id={fieldId} type="button" role="switch" aria-checked={checked} className={`switch${checked ? " on" : ""}`} onClick={() => onChange(!checked)}>
        <span />
      </button>
    </label>
  );
}

export function Stepper({ value, onChange, min = 0, max = 100, step = 1, suffix }: { value: number; onChange: (value: number) => void; min?: number; max?: number; step?: number; suffix?: string }) {
  return (
    <div className="stepper">
      <button type="button" className="stepper-button" aria-label="Decrease" onClick={() => onChange(Math.max(min, value - step))} disabled={value <= min}>
        <Minus size={14} />
      </button>
      <span className="stepper-value">
        {value}
        {suffix && <small>{suffix}</small>}
      </span>
      <button type="button" className="stepper-button" aria-label="Increase" onClick={() => onChange(Math.min(max, value + step))} disabled={value >= max}>
        <Plus size={14} />
      </button>
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder?: string }) {
  return (
    <label className="search-input">
      <Search size={16} aria-hidden />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder ?? "Search"} />
      {value && (
        <button type="button" className="icon-button tiny" aria-label="Clear" onClick={() => onChange("")}>
          <X size={13} />
        </button>
      )}
    </label>
  );
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>
        {label}
        {hint && <span className="field-hint">{hint}</span>}
      </label>
      {children}
    </div>
  );
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`text-input ${props.className ?? ""}`} />;
}

export function Select({ value, onChange, children, id, disabled }: { value: string | number; onChange: (value: string) => void; children: ReactNode; id?: string; disabled?: boolean }) {
  return (
    <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
      {children}
    </select>
  );
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      {children && <p className="muted">{children}</p>}
      {action}
    </div>
  );
}

export function PageHeader({ eyebrow, title, subtitle, actions, headingRef }: {
  eyebrow?: string; title: string; subtitle?: ReactNode; actions?: ReactNode; headingRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <header className="page-header">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function SectionTitle({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="section-title">
      <div>
        <h2>{title}</h2>
        {hint && <p className="muted small">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

export function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-button" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="spinner-wrap">
      <span className="spinner" role="status" aria-label={label ?? "Loading"} />
      {label && <span className="muted small">{label}</span>}
    </span>
  );
}
