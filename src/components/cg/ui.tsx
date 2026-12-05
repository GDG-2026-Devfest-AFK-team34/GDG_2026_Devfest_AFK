"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { AlertTriangle, Check, Circle, CircleDashed, CircleDot, Diamond, Loader2, RotateCw, Square, Triangle, type LucideIcon } from "lucide-react";
import type { Tone } from "@/features/commonground/labels";

/* 상태는 색 + 모양 + 글자 세 가지로 구별한다. 모양은 aria-hidden 아이콘, 글자는 라벨. */
const toneClass: Record<Tone, string> = {
  neutral: "bg-cg-sunken text-cg-muted border-cg-border-strong",
  teal: "bg-cg-teal-soft text-cg-teal border-cg-teal/40",
  warning: "bg-cg-warning-soft text-cg-warning border-cg-warning/50",
  danger: "bg-cg-danger text-white border-cg-danger",
  success: "bg-cg-success-soft text-cg-success border-cg-success/45",
  navy: "bg-cg-navy text-white border-cg-navy",
  unknown: "bg-cg-unknown-soft text-cg-unknown border-cg-unknown/60 border-dashed",
};

const toneGlyph: Record<Tone, LucideIcon> = {
  neutral: Circle,
  teal: CircleDot,
  warning: Triangle,
  danger: Diamond,
  success: Check,
  navy: Square,
  unknown: CircleDashed,
};
const glyphFilled: Tone[] = ["danger", "warning", "navy"];

export function Badge({ tone = "neutral", children, className = "" }: { tone?: Tone; children: ReactNode; className?: string }) {
  const Glyph = toneGlyph[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold leading-5 ${toneClass[tone]} ${className}`}>
      <Glyph className="h-3 w-3 shrink-0" strokeWidth={2.5} fill={glyphFilled.includes(tone) ? "currentColor" : "none"} aria-hidden />
      {children}
    </span>
  );
}

type Variant = "primary" | "secondary" | "danger" | "ghost";
const variantClass: Record<Variant, string> = {
  primary: "cg-press bg-cg-teal text-white border-cg-navy shadow-cg-offset-sm hover:bg-cg-teal-strong hover:shadow-cg-offset active:shadow-[1px_1px_0_0_var(--color-cg-navy)]",
  secondary: "cg-press bg-white text-cg-navy border-cg-navy/70 hover:bg-cg-sunken hover:border-cg-navy hover:shadow-cg-offset-sm active:shadow-none",
  danger: "cg-press bg-white text-cg-danger border-cg-danger/60 hover:bg-cg-danger-soft hover:border-cg-danger active:shadow-none",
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
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-4 text-sm font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-cg-teal disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none ${variantClass[variant]} ${className}`}
    >
      {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

/** 작은 모노 라벨: 번호·분류·메타 정보. 한 화면에서 위계의 가장 낮은 층 */
export function Eyebrow({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`cg-eyebrow ${className}`}>{children}</p>;
}

export function Card({ title, actions, children, className = "", id }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`cg-rise rounded-xl border border-cg-border bg-cg-surface p-4 shadow-cg-card sm:p-6 ${className}`}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-cg-border pb-3">
          {title && <h2 className="text-lg font-bold tracking-tight text-cg-navy">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function InlineError({ title, detail, onRetry, retryLabel = "다시 시도" }: { title: string; detail?: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <div role="alert" className="rounded-lg border-2 border-cg-danger bg-cg-danger-soft p-3 text-sm text-cg-danger">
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
    <div className="rounded-xl border border-dashed border-cg-border-strong bg-cg-surface/70 p-8 text-center text-sm text-cg-muted">
      <p className="font-semibold text-cg-text">{title}</p>
      {children && <div className="mt-2 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}

export function LoadingBlock({ label }: { label: string }) {
  return (
    <div role="status" className="flex items-center gap-2 rounded-xl border border-cg-border bg-cg-surface p-5 text-sm text-cg-muted">
      <Loader2 className="h-4 w-4 animate-spin text-cg-teal" aria-hidden />
      {label}
    </div>
  );
}

export function KeyValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="cg-eyebrow">{label}</dt>
      <dd className="cg-wrap text-sm font-semibold text-cg-navy">{children}</dd>
    </div>
  );
}
