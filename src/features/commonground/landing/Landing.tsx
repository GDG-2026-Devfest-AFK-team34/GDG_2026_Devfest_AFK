import Link from "next/link";
import { ArrowRight, Check, CircleDashed, ClipboardCheck, Diamond, GitCompareArrows, Inbox, ShieldCheck, Triangle } from "lucide-react";
import { TopBar } from "@/components/cg/ProjectShell";

const FLOW = [
  { icon: GitCompareArrows, title: "계약 비교", body: "현재 적용 중인 계약과 변경안을 경로별로 비교합니다." },
  { icon: ClipboardCheck, title: "영향과 근거", body: "등록된 작업마다 영향 판정과 원문 근거를 보여줍니다. 자료가 부족하면 자료 부족으로 표시합니다." },
  { icon: Inbox, title: "변경 요청 등록", body: "사람이 검토한 대상에게만 확인 요청을 만듭니다. 승인해도 적용 중인 계약은 유지됩니다." },
  { icon: ShieldCheck, title: "보고 확인 후 활성화", body: "에이전트의 결과 보고를 담당자가 확인한 뒤에만 새 버전을 활성화합니다." },
];

/** 장식용 신호 표본: 판정마다 색·모양·선 종류가 다르다는 것을 글자 없이 보여 준다 */
const SPECIMEN = [
  { Icon: Diamond, bar: "border-l-cg-danger", tone: "text-cg-danger", fill: true, line: "w-4/5" },
  { Icon: Triangle, bar: "border-l-cg-warning", tone: "text-cg-warning", fill: true, line: "w-3/5" },
  { Icon: CircleDashed, bar: "border-l-cg-unknown [border-left-style:dashed]", tone: "text-cg-unknown", fill: false, line: "w-2/3" },
  { Icon: Check, bar: "border-l-cg-border-strong", tone: "text-cg-muted", fill: false, line: "w-1/2" },
];

export default function Landing() {
  return (
    <div className="cg-app min-h-screen">
      <TopBar />
      <section className="cg-ruled border-b border-cg-border">
        <div className="mx-auto grid max-w-[1120px] gap-10 px-4 pb-12 pt-10 sm:pb-20 sm:pt-16 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-14">
          <div>
            <p className="cg-eyebrow cg-rise">여러 개발자 · 여러 코딩 에이전트 · 하나의 공유 계약</p>
            <h1 className="cg-display cg-rise mt-4" style={{ ["--cg-delay" as string]: "60ms" }}>
              Git은 코드를 동기화하고,<br />CommonGround는 의도를 동기화합니다
            </h1>
            <p className="cg-rise mt-6 max-w-xl text-base leading-relaxed text-cg-muted" style={{ ["--cg-delay" as string]: "120ms" }}>
              각자 다른 AI로 개발할 때 공유 API 계약이 바뀌면, 누가 무엇을 확인해야 하는지 한곳에서 보여줍니다. 에이전트가 서로 대화하는 연출 대신, 영향받는 작업과 근거, 확인 요청, 보고 상태를 추적합니다.
            </p>
            <div className="cg-rise mt-8 flex flex-wrap gap-3" style={{ ["--cg-delay" as string]: "180ms" }}>
              <Link
                href="/demo"
                data-testid="landing-start"
                className="cg-press inline-flex min-h-12 items-center gap-2 rounded-lg border border-cg-navy bg-cg-teal px-6 text-[15px] font-semibold text-white shadow-cg-offset hover:bg-cg-teal-strong active:shadow-[1px_1px_0_0_var(--color-cg-navy)]"
              >
                예시 프로젝트로 체험
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
          </div>

          <div aria-hidden="true" className="cg-rise hidden self-center lg:block" style={{ ["--cg-delay" as string]: "240ms" }}>
            <div className="rounded-xl border border-cg-navy bg-cg-surface p-5 shadow-cg-offset">
              <div className="flex items-center justify-between border-b border-cg-border pb-3">
                <span className="cg-mono h-2 w-24 rounded-sm bg-cg-navy" />
                <span className="cg-mono h-2 w-10 rounded-sm bg-cg-border-strong" />
              </div>
              <ul className="mt-4 space-y-3">
                {SPECIMEN.map(({ Icon, bar, tone, fill, line }, i) => (
                  <li key={i} className={`flex items-center gap-3 rounded-lg border border-cg-border border-l-4 bg-cg-bg/60 p-3 ${bar}`}>
                    <Icon className={`h-4 w-4 shrink-0 ${tone}`} strokeWidth={2.5} fill={fill ? "currentColor" : "none"} />
                    <div className="flex-1 space-y-1.5">
                      <span className={`block h-2 rounded-sm bg-cg-navy/80 ${line}`} />
                      <span className="block h-1.5 w-full rounded-sm bg-cg-border" />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      <main className="mx-auto max-w-[1120px] px-4 py-10 sm:py-14">
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
          {FLOW.map((f, i) => (
            <li
              key={f.title}
              className={`cg-rise relative overflow-hidden rounded-xl border border-cg-border bg-cg-surface p-5 shadow-cg-card lg:col-span-3 ${i === 0 ? "border-cg-navy shadow-cg-offset-sm" : ""}`}
              style={{ ["--cg-delay" as string]: `${300 + i * 70}ms` }}
            >
              <span aria-hidden className="cg-num pointer-events-none absolute right-4 top-2 text-6xl font-semibold leading-none text-cg-border">
                {String(i + 1).padStart(2, "0")}
              </span>
              <f.icon className="relative h-5 w-5 text-cg-teal" aria-hidden />
              <p className="relative mt-3 text-lg font-bold tracking-tight text-cg-navy">{i + 1}. {f.title}</p>
              <p className="relative mt-1.5 max-w-md text-sm text-cg-muted">{f.body}</p>
            </li>
          ))}
        </ol>
        <p className="cg-eyebrow mt-8 max-w-2xl">심사 경로: 예시 프로젝트로 체험 → 변경 영향 분석 → 검토한 대상에게 변경 요청 등록. 로그인·업로드·새 탭이 필요 없습니다.</p>
      </main>
    </div>
  );
}
