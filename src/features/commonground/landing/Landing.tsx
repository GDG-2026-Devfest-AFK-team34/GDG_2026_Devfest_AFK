import Link from "next/link";
import { ClipboardCheck, GitCompareArrows, Inbox, ShieldCheck } from "lucide-react";
import { TopBar } from "@/components/cg/ProjectShell";

const FLOW = [
  { icon: GitCompareArrows, title: "계약 비교", body: "현재 적용 중인 계약과 변경안을 경로별로 비교합니다." },
  { icon: ClipboardCheck, title: "영향과 근거", body: "등록된 작업마다 영향 판정과 원문 근거를 보여줍니다. 자료가 부족하면 자료 부족으로 표시합니다." },
  { icon: Inbox, title: "변경 요청 등록", body: "사람이 검토한 대상에게만 확인 요청을 만듭니다. 승인해도 적용 중인 계약은 유지됩니다." },
  { icon: ShieldCheck, title: "보고 확인 후 활성화", body: "에이전트의 결과 보고를 담당자가 확인한 뒤에만 새 버전을 활성화합니다." },
];

export default function Landing() {
  return (
    <div className="cg-app min-h-screen">
      <TopBar />
      <main className="mx-auto max-w-[1120px] px-4 py-10 sm:py-16">
        <p className="text-sm font-semibold text-cg-teal">여러 개발자 · 여러 코딩 에이전트 · 하나의 공유 계약</p>
        <h1 className="mt-2 text-[28px] font-bold leading-tight text-cg-navy sm:text-4xl">
          Git은 코드를 동기화하고,<br />CommonGround는 의도를 동기화합니다
        </h1>
        <p className="mt-4 max-w-2xl text-cg-muted">
          각자 다른 AI로 개발할 때 공유 API 계약이 바뀌면, 누가 무엇을 확인해야 하는지 한곳에서 보여줍니다. 에이전트가 서로 대화하는 연출 대신, 영향받는 작업과 근거, 확인 요청, 보고 상태를 추적합니다.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/demo" data-testid="landing-start" className="inline-flex min-h-11 items-center rounded-lg bg-cg-teal px-5 text-sm font-semibold text-white hover:bg-[#066a75]">
            예시 프로젝트로 체험
          </Link>
        </div>
        <ol className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {FLOW.map((f, i) => (
            <li key={f.title} className="rounded-xl border border-cg-border bg-white p-4">
              <f.icon className="h-5 w-5 text-cg-teal" aria-hidden />
              <p className="mt-2 font-bold text-cg-navy">{i + 1}. {f.title}</p>
              <p className="mt-1 text-sm text-cg-muted">{f.body}</p>
            </li>
          ))}
        </ol>
        <p className="mt-8 text-xs text-cg-muted">심사 경로: 예시 프로젝트로 체험 → 변경 영향 분석 → 검토한 대상에게 변경 요청 등록. 로그인·업로드·새 탭이 필요 없습니다.</p>
      </main>
    </div>
  );
}
