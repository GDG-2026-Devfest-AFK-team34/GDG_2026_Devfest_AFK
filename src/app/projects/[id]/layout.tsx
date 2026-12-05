import { Suspense, type ReactNode } from "react";
import { LoadingBlock } from "@/components/cg/ui";
import { ProjectFromParams } from "@/features/commonground/project/RouteParams";

export default function ProjectLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="cg-app min-h-screen p-6"><LoadingBlock label="프로젝트를 불러오는 중" /></div>}>
      <ProjectFromParams>{children}</ProjectFromParams>
    </Suspense>
  );
}
