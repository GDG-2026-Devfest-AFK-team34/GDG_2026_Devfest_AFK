"use client";

import { formatTime, shortId } from "@/features/commonground/labels";
import type { EventDTO } from "@/features/commonground/types";
import { Badge } from "./ui";

/** 사실 기반의 순서 있는 기록 — 가짜 에이전트 대화를 만들지 않는다 (design.md 15장) */
export function EventList({ events }: { events: EventDTO[] }) {
  if (events.length === 0) return <p className="text-sm text-cg-muted">아직 기록된 이벤트가 없습니다.</p>;
  return (
    <ol className="max-h-72 space-y-1 overflow-auto rounded-lg border border-cg-border bg-cg-sunken p-3 text-[12.5px]">
      {events.map((e) => (
        <li key={e.seq} className="cg-mono cg-wrap flex flex-wrap items-center gap-x-1 text-cg-text">
          <span className="text-cg-muted">#{e.seq} {formatTime(e.at)}</span>·<span className="font-semibold">{e.actor}</span>·<span>{e.action}</span>·
          <span className="text-cg-muted">{shortId(e.target)}</span>·<span>{e.result}</span>
          {e.simulated && <Badge tone="warning" className="ml-1">simulated</Badge>}
        </li>
      ))}
    </ol>
  );
}
