"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { AlertTriangle, Loader2, RotateCw } from "lucide-react";
import type { Tone } from "@/features/commonground/labels";

const toneClass: Record<Tone, string> = {
  neutral: "bg-slate-100 text-cg-muted border-cg-border",
  teal: "bg-cg-teal-soft text-cg-teal border-cg-teal/30",
  warning: "bg-cg-warning-soft text-cg-warning border-cg-warning/30",
  danger: "bg-cg-danger-soft text-cg-danger border-cg-danger/30",
  success: "bg-cg-success-soft text-cg-success border-cg-success/30",
  navy: "bg-cg-navy text-white border-cg-navy",
};

export function Badge({ tone = "neutral", children, className = "" }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${toneClass[tone]} ${className}`}>
      {children}
    </span>
  );
}

type Variant = "primary" | "secondary" | "danger" | "ghost";
const variantClass: Record<Variant, string> = {
  primary: "bg-cg-teal text-white border-cg-teal hover:bg-[#066a75]",
  secondary: "bg-white text-cg-navy border-cg-border hover:border-cg-teal",
  danger: "bg-white text-cg-danger border-cg-danger/50 hover:bg-cg-danger-soft",
  ghost: "bg-transparent text-cg-teal border-transparent hover:bg-cg-teal-soft",
};

export function Button({
  variant = "secondary",
  busy = false,
  className = "",
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || busy}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-4 text-sm font-semibold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-cg-teal disabled:cursor-not-allowed disabled:opacity-50 ${variantClass[variant]} ${className}`}
    >
      {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function Card({ title, actions, children, className = "", id }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`rounded-xl border border-cg-border bg-white p-4 sm:p-5 ${className}`}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-[17px] font-bold text-cg-navy">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function InlineError({ title, detail, onRetry, retryLabel = "다시 시도" }: { title: string; detail?: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <div role="alert" className="rounded-lg border border-cg-danger/40 bg-cg-danger-soft p-3 text-sm text-cg-danger">
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{title}</p>
          {detail && (
            <details className="mt-1 text-xs text-cg-danger/80">
              <summary className="cursor-pointer">오류 원문</summary>
              <p className="cg-mono cg-wrap mt-1">{detail}</p>
            </details>
          )}
        </div>
        {onRetry && (
          <Button variant="danger" className="min-h-9 px-3" onClick={onRetry}>
            <RotateCw className="h-4 w-4" aria-hidden />
            {retryLabel}
          </Button>
        )}
      </div>
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-cg-border bg-white/60 p-6 text-center text-sm text-cg-muted">
      <p className="font-semibold text-cg-text">{title}</p>
      {children && <div className="mt-2 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}

export function LoadingBlock({ label }: { label: string }) {
  return (
    <div role="status" className="flex items-center gap-2 rounded-xl border border-cg-border bg-white p-5 text-sm text-cg-muted">
      <Loader2 className="h-4 w-4 animate-spin text-cg-teal" aria-hidden />
      {label}
    </div>
  );
}

export function KeyValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-cg-muted">{label}</dt>
      <dd className="cg-wrap text-sm font-semibold text-cg-navy">{children}</dd>
    </div>
  );
}
