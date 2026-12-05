import type { KeyboardEvent } from "react";
import type { AgentImpact } from "@/types/commonground";
import { ROLE_LABEL, SEVERITY_STYLE } from "./shared";

interface DependencyGraphProps {
  impacts: AgentImpact[];
  authorAgentId: string;
  authorLabel: string;
  hubLabel: string;
  hubSubLabel: string;
  selectedAgentId: string | null;
  onSelect: (agentId: string | null) => void;
}

const SOURCE = { x: 56, y: 170 };
const HUB = { x: 196, y: 170 };
const HUB_R = 52;
const ROLE_X = 398;
const ROLE_W = 184;
const ROLE_H = 50;

function roleY(idx: number, total: number) {
  const span = 272;
  return total <= 1 ? 170 : 34 + (span / (total - 1)) * idx;
}

function curve(x1: number, y1: number, x2: number, y2: number) {
  const mx = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
}

function activate(e: KeyboardEvent, fn: () => void) {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    fn();
  }
}

function truncate(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Interactive SVG: Source Agent → Intent/Contract Hub → all role nodes. */
export default function DependencyGraph({
  impacts,
  authorAgentId,
  authorLabel,
  hubLabel,
  hubSubLabel,
  selectedAgentId,
  onSelect,
}: DependencyGraphProps) {
  const dimmed = (agentId: string) =>
    selectedAgentId !== null && selectedAgentId !== agentId;
  const toggle = (agentId: string) =>
    onSelect(selectedAgentId === agentId ? null : agentId);

  return (
    <svg
      viewBox="0 0 500 340"
      role="img"
      aria-label="변경 영향 의존성 그래프"
      data-testid="impact-graph"
      className="h-auto w-full select-none"
    >
      {/* Source → Hub */}
      <path
        d={curve(SOURCE.x + 50, SOURCE.y, HUB.x - HUB_R, HUB.y)}
        fill="none"
        stroke="#0f766e"
        strokeWidth={2.5}
        className="cg-edge-flow"
      />

      {/* Hub → Roles */}
      {impacts.map((imp, idx) => {
        const y = roleY(idx, impacts.length);
        const hot = imp.severity !== "safe";
        return (
          <path
            key={`edge-${imp.agentId}`}
            data-testid={`graph-edge-${imp.agentId}`}
            data-impacted={hot}
            d={curve(HUB.x + HUB_R, HUB.y, ROLE_X - ROLE_W / 2, y)}
            fill="none"
            stroke={SEVERITY_STYLE[imp.severity].stroke}
            strokeWidth={hot ? 2.5 : 1.5}
            strokeDasharray={hot ? undefined : "3 5"}
            opacity={dimmed(imp.agentId) ? 0.2 : hot ? 1 : 0.7}
            className={hot ? "cg-edge-flow" : undefined}
          />
        );
      })}

      {/* Source agent */}
      <g
        role="button"
        tabIndex={0}
        aria-label={`변경 제안 주체 ${authorLabel}`}
        data-testid="graph-node-source"
        className="cursor-pointer outline-none"
        onClick={() => toggle(authorAgentId)}
        onKeyDown={(e) => activate(e, () => toggle(authorAgentId))}
      >
        <rect
          x={SOURCE.x - 50}
          y={SOURCE.y - 32}
          width={100}
          height={64}
          rx={12}
          fill="#0f766e"
        />
        <text
          x={SOURCE.x}
          y={SOURCE.y - 6}
          textAnchor="middle"
          className="fill-teal-100 text-[9px]"
        >
          SOURCE AGENT
        </text>
        <text
          x={SOURCE.x}
          y={SOURCE.y + 12}
          textAnchor="middle"
          className="fill-white text-[13px] font-bold"
        >
          {truncate(authorLabel, 12)}
        </text>
      </g>

      {/* Intent / contract hub */}
      <g data-testid="graph-node-hub">
        <circle
          cx={HUB.x}
          cy={HUB.y}
          r={HUB_R}
          fill="#f0fdfa"
          stroke="#14b8a6"
          strokeWidth={2}
        />
        <circle
          cx={HUB.x}
          cy={HUB.y}
          r={HUB_R}
          fill="none"
          stroke="#14b8a6"
          className="cg-hub-ring"
        />
        <text
          x={HUB.x}
          y={HUB.y - 8}
          textAnchor="middle"
          className="fill-teal-800 text-[9px] font-semibold"
        >
          {truncate(hubSubLabel, 18)}
        </text>
        <text
          x={HUB.x}
          y={HUB.y + 10}
          textAnchor="middle"
          className="fill-slate-900 text-[12px] font-bold"
        >
          {truncate(hubLabel, 14)}
        </text>
      </g>

      {/* Role nodes */}
      {impacts.map((imp, idx) => {
        const y = roleY(idx, impacts.length);
        const style = SEVERITY_STYLE[imp.severity];
        const hot = imp.severity !== "safe";
        const selected = selectedAgentId === imp.agentId;
        const isAuthor = imp.agentId === authorAgentId;
        return (
          <g
            key={`node-${imp.agentId}`}
            role="button"
            tabIndex={0}
            aria-pressed={selected}
            aria-label={`${imp.agentName}: ${style.label}`}
            data-testid={`graph-node-${imp.agentId}`}
            data-severity={imp.severity}
            className="cursor-pointer outline-none"
            opacity={dimmed(imp.agentId) ? 0.35 : 1}
            onClick={() => toggle(imp.agentId)}
            onKeyDown={(e) => activate(e, () => toggle(imp.agentId))}
          >
            {hot && (
              <rect
                x={ROLE_X - ROLE_W / 2 - 4}
                y={y - ROLE_H / 2 - 4}
                width={ROLE_W + 8}
                height={ROLE_H + 8}
                rx={14}
                fill="none"
                stroke={style.stroke}
                className="cg-node-pulse"
              />
            )}
            <rect
              x={ROLE_X - ROLE_W / 2}
              y={y - ROLE_H / 2}
              width={ROLE_W}
              height={ROLE_H}
              rx={11}
              fill={style.fill}
              stroke={selected ? "#0f172a" : style.stroke}
              strokeWidth={selected ? 2.5 : 1.5}
            />
            <circle
              cx={ROLE_X - ROLE_W / 2 + 16}
              cy={y}
              r={5}
              fill={style.stroke}
            />
            <text
              x={ROLE_X - ROLE_W / 2 + 30}
              y={y - 4}
              className="fill-slate-900 text-[14px] font-bold"
            >
              {truncate(imp.agentName, 14)}
            </text>
            <text
              x={ROLE_X - ROLE_W / 2 + 30}
              y={y + 12}
              className="fill-slate-500 text-[11px]"
            >
              {ROLE_LABEL[imp.role]} · {isAuthor ? "제안자" : style.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
