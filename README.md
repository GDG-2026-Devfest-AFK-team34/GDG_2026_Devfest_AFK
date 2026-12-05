# CommonGround

> **Git synchronizes code. CommonGround synchronizes intent.**  
> 2026 DevFest: AFK - Away From Keyboard (Team 34)

AI 코딩 에이전트 및 1~2인 빌더가 함께 작업할 때 발생하는 **개발 의도 단절·계약 충돌·조율 병목**을 해결하는 **공유 기억 & 변경 영향 분석·승인 플랫폼**입니다.

## Core Flow
`변경 감지 (Propose Change)` → `영향 분석 (Impact Engine)` → `에이전트 전달 (Agent Inbox)` → `수정 및 검증 (Report Completion)` → `최종 승인 (Human Dashboard)`

## Durable MVP integration

See [the CG-01 integration checkpoint](docs/integration.md) for ownership, the `/api/v1` contract, and fixture instructions. The unversioned prototype is separate.

## Quick Start
```bash
npm install
npm run dev
```

## Verification
```bash
npm run typecheck
npm run build
```

## Deploy
```bash
vercel --prod
```
