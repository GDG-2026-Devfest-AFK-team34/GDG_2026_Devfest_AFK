"use client";

import { useEffect, type ReactNode } from "react";
import { useParams, useRouter } from "next/navigation";
import ChangeDetailPage from "./ChangeDetailPage";
import { ProjectProvider } from "./ProjectContext";

/** 경로 파라미터는 클라이언트에서 읽는다. 상위에서 <Suspense>로 감싸야 한다 (Cache Components). */
export function ProjectFromParams({ children }: { children: ReactNode }) {
  const { id } = useParams<{ id: string }>();
  return <ProjectProvider projectId={id}>{children}</ProjectProvider>;
}

export function ChangeFromParams() {
  const { changeId } = useParams<{ changeId: string }>();
  return <ChangeDetailPage changeId={changeId} />;
}

export function RedirectToOverview() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  useEffect(() => router.replace(`/projects/${id}/overview`), [id, router]);
  return null;
}
