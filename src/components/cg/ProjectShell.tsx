"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Bot, FileJson, GitPullRequestArrow, LayoutDashboard } from "lucide-react";
import { DataSourceBanner } from "./DataSourceBanner";
import { Badge } from "./ui";

const NAV = [
  { href: "overview", label: "개요", icon: LayoutDashboard },
  { href: "contracts", label: "계약", icon: FileJson },
  { href: "changes", label: "변경", icon: GitPullRequestArrow },
  { href: "agents", label: "에이전트", icon: Bot },
] as const;

export function TopBar({ projectName, demo }: { projectName?: string; demo?: boolean }) {
  return (
    <header className="flex flex-wrap items-center gap-3 bg-cg-navy px-4 py-3 text-white">
      <Link href="/" className="flex items-center gap-2 font-bold">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-cg-teal text-sm">CG</span>
        CommonGround
      </Link>
      {projectName && (
        <>
          <span className="text-white/40" aria-hidden>/</span>
          <span className="cg-wrap min-w-0 text-sm text-white/90">{projectName}</span>
          {demo && <Badge tone="warning">예시</Badge>}
        </>
      )}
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
      <nav aria-label="프로젝트" className="flex gap-1 overflow-x-auto border-b border-cg-border bg-white px-2 md:hidden">
        {NAV.map((n) => (
          <Link key={n.href} href={`${base}/${n.href}`} aria-current={active(n.href) ? "page" : undefined}
            className={`flex min-h-11 items-center px-3 text-sm font-semibold ${active(n.href) ? "border-b-2 border-cg-teal text-cg-teal" : "text-cg-muted"}`}>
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
                  className={`flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold ${active(n.href) ? "bg-cg-teal-soft text-cg-teal" : "text-cg-muted hover:bg-white"}`}>
                  <n.icon className="h-4 w-4" aria-hidden />{n.label}
                </Link>
              </li>
            ))}
            <li className="pt-3">
              <Link href="/demo" className="flex min-h-11 items-center rounded-lg px-3 text-xs text-cg-muted hover:bg-white">← 예시 체험으로</Link>
            </li>
          </ul>
        </nav>
        <main className="min-w-0 max-w-[1120px] flex-1">{children}</main>
      </div>
    </div>
  );
}
