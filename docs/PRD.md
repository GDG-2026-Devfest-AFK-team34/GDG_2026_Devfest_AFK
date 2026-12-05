# CommonGround — PRD & Architecture Notes (Team 34)

## 1. Agreed Core Data Structures (4종)
1. **Agent (`에이전트 등록`)**: `id`, `name`, `role` (`frontend` | `backend` | `database` | `auth` | `testing`), `owner`, `status`, `subscribedPaths`
2. **Task (`작업`)**: `id`, `title`, `agentId`, `module`, `dependencies`, `status`, `keywords`
3. **Contract (`계약`)**: `id`, `name`, `version`, `ownerAgentId`, `consumerAgentIds`, `schemaBefore`, `schemaAfter`, `fields`
4. **ChangeProposal (`변경 제안`)**: `id`, `title`, `authorAgentId`, `rationale`, `targetContractId`, `beforeSpec`, `afterSpec`, `impacts`, `inboxItems`, `approvalStatus`, `createdAt`

## 2. 7 MCP Tools Reference (Export & API Spec)
| Tool | Role |
| :--- | :--- |
| `register_agent` | 프로젝트에 에이전트 등록 |
| `get_context` | 최신 Shared Memory(프로젝트 결정) 조회 |
| `register_task` | 담당 작업과 의존성 등록 |
| `propose_change` | 기술적 변경 제안 등록 및 Impact Engine 트리거 |
| `get_inbox` | 관련 변경사항 및 작업 요청 조회 |
| `respond_to_change` | 변경 수락 또는 이의 제기 |
| `report_completion` | 수정 및 테스트 결과 보고 |

## 3. Incremental Build Slices (for Ralph / `/goal`)
- **Slice 1 (Foundation — Done in setup)**: Next.js + Tailwind + Core Types + Seed Data + Hybrid Impact Engine skeleton
- **Slice 2 (Impact Engine & Interactive Graph)**: `/api/analyze` + deterministic diff + dependency graph visualization + 3 presets + custom proposal modal/form
- **Slice 3 (Agent Inbox & Human Dashboard)**: Inbox accept/dispute/complete workflow + Human approval queue + live productivity metrics
- **Slice 4 (Shared Memory, Contract Registry & Export)**: Editable decisions, JSON diff viewer, `AGENTS.md` / MCP JSON copy/download
- **Slice 5 (Polish, Playwright QA & Vercel Deploy)**: Responsive UI audit, empty/error states, E2E verification, `vercel --prod`
