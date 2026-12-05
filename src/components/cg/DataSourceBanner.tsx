"use client";

import { FlaskConical, Server } from "lucide-react";
import { getDataSource } from "@/features/commonground/client";

/** 예시·fixture·실제 환경을 화면에서 구별한다 (design.md 4·9·20장) */
export function DataSourceBanner() {
  const source = getDataSource();
  if (source === "api") {
    return (
      <div className="cg-stripe-teal flex items-start gap-2 border-b border-cg-teal/40 bg-cg-teal-soft px-4 py-2.5 text-[13px] text-cg-teal">
        <Server className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <p>
          <b>예시 프로젝트 · AI 분석은 실제 실행됩니다.</b> 소비자와 코드 자료는 준비된 예시입니다. 실제 외부 에이전트 접속과 구분됩니다.
        </p>
      </div>
    );
  }
  return (
    <div className="cg-stripe-warn flex items-start gap-2 border-b-2 border-cg-warning bg-cg-warning-soft px-4 py-2.5 text-[13px] text-cg-warning">
      <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <p>
        <b>개발용 fixture 모드</b> · 백엔드 연결 전 화면입니다. 분석은 브라우저의 규칙 기반 구조 비교이며 <b>실제 AI 분석이 아닙니다.</b> 데이터는 이 브라우저에만 저장됩니다.
      </p>
    </div>
  );
}
