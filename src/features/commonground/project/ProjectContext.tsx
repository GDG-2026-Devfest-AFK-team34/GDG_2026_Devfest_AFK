"use client";

import Link from "next/link";
import { createContext, useContext, type ReactNode } from "react";
import { ProjectShell } from "@/components/cg/ProjectShell";
import { EmptyState, InlineError, LoadingBlock } from "@/components/cg/ui";
import { ApiError, errorMessage, getClient } from "../client";
import { useResource } from "../hooks";
import type { ProjectSnapshot } from "../types";

interface Ctx {
  snapshot: ProjectSnapshot;
  refresh: () => Promise<void>;
}

const ProjectCtx = createContext<Ctx | null>(null);

export function useProject(): Ctx {
  const v = useContext(ProjectCtx);
  if (!v) throw new Error("ProjectProvider 밖에서 사용할 수 없습니다.");
  return v;
}

/** 프로젝트 스냅샷을 한 번에 조회해 요약과 상세가 같은 조회 시점을 쓰게 한다 (design.md 10장) */
export function ProjectProvider({ projectId, children }: { projectId: string; children: ReactNode }) {
  const client = getClient();
  const { data, error, loading, refresh } = useResource(() => client.getSnapshot(projectId), [projectId], 3000);

  if (loading && !data) {
    return <ProjectShell projectId={projectId}><LoadingBlock label="프로젝트를 불러오는 중" /></ProjectShell>;
  }
  if (error && !data) {
    const notFound = error instanceof ApiError && error.status === 404;
    const e = errorMessage(error);
    return (
      <ProjectShell projectId={projectId}>
        {notFound ? (
          <EmptyState title="프로젝트를 찾을 수 없습니다 (404)">
            <Link href="/demo" className="inline-flex min-h-11 items-center rounded-lg bg-cg-teal px-4 text-sm font-semibold text-white">예시로 돌아가기</Link>
          </EmptyState>
        ) : (
          <InlineError title={e.title} detail={e.detail} onRetry={refresh} retryLabel="새로고침" />
        )}
      </ProjectShell>
    );
  }
  if (!data) return null;
  return (
    <ProjectCtx.Provider value={{ snapshot: data, refresh }}>
      <ProjectShell projectId={projectId} projectName={data.project.name} demo={data.project.demo}>
        {error ? <div className="mb-3"><InlineError title={`최신 상태를 불러오지 못했습니다: ${errorMessage(error).title}`} onRetry={refresh} retryLabel="새로고침" /></div> : null}
        {children}
      </ProjectShell>
    </ProjectCtx.Provider>
  );
}
