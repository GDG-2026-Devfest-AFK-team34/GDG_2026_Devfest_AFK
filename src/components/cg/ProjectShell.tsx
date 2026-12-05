"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Bot, FileJson, GitPullRequestArrow, LayoutDashboard } from "lucide-react";
import { DataSourceBanner } from "./DataSourceBanner";
import { Badge } from "./ui";

const NAV = [
  { href: "overview", label: "개요", icon: LayoutDashboard },
  { href: "contracts", label: "의도", icon: FileJson },
  { href: "changes", label: "변경", icon: GitPullRequestArrow },
  { href: "agents", label: "에이전트", icon: Bot },
] as const;

export function TopBar({ projectName, demo }: { projectName?: string; demo?: boolean }) {
  return (
    <header className="border-b border-cg-navy/80 bg-cg-bg/90 backdrop-blur">
      <div className="mx-auto flex max-w-[1120px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
        <Link href="/" className="flex items-center gap-2.5 rounded-md font-bold tracking-tight text-cg-navy">
          <span className="cg-mono grid h-8 w-8 place-items-center rounded-md border border-cg-navy bg-cg-navy text-[13px] font-semibold text-white shadow-[2px_2px_0_0_var(--color-cg-teal)]">CG</span>
          CommonGround
        </Link>
        {projectName && (
          <>
            <span className="text-cg-border-strong" aria-hidden>/</span>
            <span className="cg-wrap min-w-0 text-sm font-medium text-cg-text">{projectName}</span>
            {demo && <Badge tone="warning">예시</Badge>}
          </>
        )}
      </div>
    </header>
  );
}

/** 상단 프로젝트 바 + 왼쪽 4개 고정 내비게이션 (768px 미만은 상단 링크) — design.md 4·17장 */
export function ProjectShell({ projectId, projectName, demo, children }: { projectId: string; projectName?: string; demo?: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const base = `/projects/${projectId}`;
  const active = (seg: string) => pathname.startsWith(`${base}/${seg}`);
  return (
    <div className="cg-app min-h-screen">
      <TopBar projectName={projectName} demo={demo} />
      <DataSourceBanner />
      <nav aria-label="프로젝트" className="sticky top-0 z-20 flex gap-1 overflow-x-auto border-b border-cg-navy/80 bg-cg-bg/95 px-2 backdrop-blur md:hidden">
        {NAV.map((n) => (
          <Link key={n.href} href={`${base}/${n.href}`} aria-current={active(n.href) ? "page" : undefined}
            className={`flex min-h-11 items-center px-3 text-sm font-semibold ${active(n.href) ? "border-b-[3px] border-cg-navy text-cg-navy" : "text-cg-muted hover:text-cg-navy"}`}>
            {n.label}
          </Link>
        ))}
      </nav>
      <div className="mx-auto flex max-w-[1360px] gap-6 px-4 py-5">
        <nav aria-label="프로젝트" className="hidden w-44 shrink-0 md:block">
          <ul className="sticky top-4 space-y-1">
            {NAV.map((n) => (
              <li key={n.href}>
                <Link href={`${base}/${n.href}`} aria-current={active(n.href) ? "page" : undefined}
                  className={`flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold ${active(n.href) ? "border border-cg-navy bg-white text-cg-navy shadow-cg-offset-sm" : "border border-transparent text-cg-muted hover:bg-cg-sunken hover:text-cg-navy"}`}>
                  <n.icon className="h-4 w-4" aria-hidden />{n.label}
                </Link>
              </li>
            ))}
            <li className="pt-3">
              <Link href="/demo" className="flex min-h-11 items-center rounded-lg px-3 text-xs text-cg-muted hover:bg-cg-sunken">← 예시 체험으로</Link>
            </li>
          </ul>
        </nav>
        <main className="min-w-0 max-w-[1120px] flex-1">{children}</main>
      </div>
    </div>
  );
}
