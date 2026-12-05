import { Suspense } from "react";
import { RedirectToOverview } from "@/features/commonground/project/RouteParams";

export default function ProjectIndex() {
  return <Suspense fallback={null}><RedirectToOverview /></Suspense>;
}
