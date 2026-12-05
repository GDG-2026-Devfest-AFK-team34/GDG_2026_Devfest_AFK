# CommonGround 프론트엔드 – STATUS

## 실행 방법
- 정적 서버(권장): `npx http-server -p 5500 -c-1 .` (frontend 폴더에서) → http://localhost:5500
- 또는 `index.html`을 브라우저로 직접 열기 (file:// 에서는 `mock-data.json` fetch가 막힐 수 있어 내장 사본 `mock-data.js`로 자동 대체)
- `mock-data.json`을 고치면 `node build-mock.js`로 `mock-data.js`를 다시 만들어야 함

## 파일
| 파일 | 역할 |
|---|---|
| `config.js` | `API_BASE`(기본 http://localhost:3001), `USE_MOCK`(기본 true), `IMPACT_STEP_MS`(500) |
| `mock-data.json` / `mock-data.js` | 데모 데이터 (원본 / file:// 용 내장 사본) |
| `api.js` | 실제 API ↔ mock 전환, 실패 시 자동 폴백 (요청 타임아웃 10초) |
| `app.js` | 렌더링, 데모 시나리오, 수락/완료 보고, 승인 |
| `index.html`, `style.css` | 3단 다크 대시보드 |

## 완료되고 확인한 것 (http://localhost:5500, 브라우저에서 직접 확인)
- 상단: 문구 "Git은 코드를 동기화하고, CommonGround는 의도를 동기화합니다", "변경 전달: 사람이 직접 알림 약 20분 → CommonGround 약 1분 (추정치)" 카드, 제안→분석→Inbox→승인 단계 표시
- 왼쪽 공유 기억: 결정 3개, User API v1 { id, name }, 변경 이력
- 가운데 에이전트 카드 5개: 작업 목록, Inbox 개수, 수락/완료 보고 버튼
- "데모 시나리오 실행": Backend 제안(name → fullName) 표시 → 영향 결과가 0.5초 간격으로 카드에 나타남
  - Frontend·Testing: 빨간 테두리 + "수정 필요" 배지, Inbox +1
  - Auth: "영향 없음"
  - "규칙 기반 분석" 라벨 (analysis_mode가 ai면 "AI 분석")
- 수락 → 노란 테두리 "수정 중", Inbox −1 / 완료 보고 → 초록 "수정 완료", 승인 카드에 완료 보고 n/2 표시
- 오른쪽 승인 카드 "인터페이스 변경 승인 필요 · User API v1 → v2 / 영향받는 에이전트: Frontend, Testing" → 승인 시 왼쪽 계약이 v2 { id, fullName }으로 바뀌고(fullName 강조) 변경 이력에 "User API v1 → v2 계약 갱신" 추가
- USE_MOCK=false + 백엔드 없음(3001 응답 없음) 상태에서: 자동으로 mock 전환, 상단에 "데모 데이터로 표시 중" 배지, 전체 흐름 정상 진행 (콘솔 오류 없음)
- `node --check` 전 JS 통과, mock-data.json JSON 검사 통과, curl로 모든 파일 200

## 남은 문제 / 확인 못한 것
- **file:// 로 직접 여는 경우는 확인하지 못함** (검증용 브라우저 창이 file:// 페이지를 정적 스냅샷으로만 보여줌). 코드상으로는 `mock-data.js` 내장 사본으로 대체되도록 되어 있음 → 실제 Chrome에서 한 번 열어볼 것
- **git**: 상위 폴더가 git 저장소가 아니어서 `frontend/` 안에서 `git init` 후 `frontend` 브랜치에 커밋함. 원격(remote)이 없어 **push는 하지 않음**. 팀 저장소에 합칠 때 이 폴더를 옮기거나 remote를 추가해야 함
- 승인은 완료 보고를 모두 받기 전에도 누를 수 있음 (사람의 판단에 맡김 – 필요하면 막을 수 있음)
- 초기화 버튼은 프론트 상태만 되돌림 (실제 API 모드에서 서버 상태는 그대로)
- 데모 제안 내용(`demoChange`)은 실제 API 모드에서도 mock-data에서 가져옴
- 좁은 화면(1100px 미만)에서는 1단 세로 배치

## 실제 API 연결 시 확인할 것
1. 백엔드 CORS 허용 (`http://localhost:5500` 또는 `null` origin – file://)
2. `GET /api/context` → `{ decisions, contracts, agents, changes }`
   - decisions 항목: `title`(또는 `text`/`name`) 사용, `by` 있으면 표시
   - contracts 항목: `{ name, version, fields: [...] }` 기대 (`fields`가 객체이거나 `schema` 객체여도 키를 표시)
   - agents 항목: `{ id, name, tasks, inbox }` – impacts의 `agent`가 이 `id`(또는 name)와 일치해야 카드에 표시됨
   - changes 항목: `title` 또는 `{ agent, field_from, field_to, status }`
3. `POST /api/changes` 응답에 `id`, `impacts[].agent/task/impact/reason`, `analysis_mode` 포함 여부
4. `POST /api/changes/:id/respond` 보냄 `{ agent, action: "accept" | "done" }` – 응답 내용은 사용하지 않음(성공만 확인)
5. `POST /api/changes/:id/approve` 응답 `{ contracts }` – 갱신된 전체 계약 배열
6. 응답이 10초 넘게 걸리면 실패로 보고 mock으로 전환됨 (AI 분석이 느리면 `api.js`의 `TIMEOUT_MS` 늘릴 것)
7. 한 번 실패하면 그 뒤로는 계속 mock 사용 (새로고침하면 다시 실제 API 시도)
