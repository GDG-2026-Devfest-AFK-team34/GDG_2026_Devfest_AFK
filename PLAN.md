# CommonGround 대시보드 – 프론트엔드 계획

목표: mock 모드에서 "데모 시나리오 실행" → 분석 → Inbox → 승인까지 전체 흐름 동작.

1. **기반 설정** – git 브랜치 `frontend`, `.gitignore`(.env, node_modules), PLAN.md
2. **설정·데이터** – `config.js`(API_BASE, USE_MOCK), `mock-data.json`(에이전트 5, 결정 3, 계약 v1, 변경 결과)
3. **레이아웃** – `index.html` + `style.css`: 상단 헤더/지표 카드, 좌(공유 기억)·중(에이전트 카드)·우(승인) 3단, 어두운 카드형
4. **데이터 계층** – `api.js`: mock/실제 API 전환, 실패 시 mock 폴백 + "데모 데이터로 표시 중" 배지
5. **렌더링** – `app.js`: 결정/계약/이력, 에이전트 카드(작업, Inbox, 수정 필요 배지), 승인 카드
6. **데모 시나리오** – Backend의 name → fullName 제안, 영향 결과 0.5초 간격 표시, analysis_mode 라벨, 수락/완료 보고
7. **승인** – 계약 v1 → v2 { id, fullName }, 변경 이력 추가
8. **검증·정리** – node --check, JSON 검사, 정적 서버 + curl, 브라우저 확인, STATUS.md
