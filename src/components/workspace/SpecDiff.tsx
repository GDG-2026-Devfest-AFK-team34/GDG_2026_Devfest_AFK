import { lineDiff } from "./shared";

interface SpecDiffProps {
  before: string;
  after: string;
  testId?: string;
}

/** Side-by-side Before/After spec view with changed lines highlighted. */
export default function SpecDiff({ before, after, testId }: SpecDiffProps) {
  const diff = lineDiff(before || "(없음)", after || "(없음)");
  return (
    <div data-testid={testId} className="grid gap-3 sm:grid-cols-2">
      <div className="min-w-0">
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Before
        </p>
        <pre className="max-h-64 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] leading-relaxed text-slate-300">
          {diff.before.map((line, idx) => (
            <div
              key={`b-${idx}`}
              className={line.changed ? "-mx-3 bg-rose-500/20 px-3 text-rose-200 line-through decoration-rose-400/60" : ""}
            >
              {line.changed ? "- " : "  "}
              {line.text}
            </div>
          ))}
        </pre>
      </div>
      <div className="min-w-0">
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-teal-700">
          After
        </p>
        <pre className="max-h-64 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] leading-relaxed text-slate-300">
          {diff.after.map((line, idx) => (
            <div
              key={`a-${idx}`}
              className={line.changed ? "-mx-3 bg-emerald-500/20 px-3 text-emerald-200" : ""}
            >
              {line.changed ? "+ " : "  "}
              {line.text}
            </div>
          ))}
        </pre>
      </div>
    </div>
  );
}
