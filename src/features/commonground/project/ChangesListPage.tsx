"use client";

import { Card } from "@/components/cg/ui";
import { ChangesTable } from "./OverviewPage";
import { useProject } from "./ProjectContext";

export default function ChangesListPage() {
  const { snapshot } = useProject();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-cg-navy">변경</h1>
      <Card><ChangesTable snapshot={snapshot} /></Card>
    </div>
  );
}
