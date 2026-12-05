import { Suspense } from "react";
import { LoadingBlock } from "@/components/cg/ui";
import { ChangeFromParams } from "@/features/commonground/project/RouteParams";

export default function Page() {
  return <Suspense fallback={<LoadingBlock label="변경을 불러오는 중" />}><ChangeFromParams /></Suspense>;
}
