/**
 * 개발용 fixture — 자연어 요구사항 변경 데모 (Product Direction Update §9).
 * "인증된 모든 사용자는 게시글을 삭제할 수 있다" → "게시글은 작성자와 관리자만 삭제할 수 있다".
 * 모든 코드 조각과 에이전트 응답은 합성 예시다.
 */
import type { DecisionBrief, HandshakeStatus, RequirementDocument, TaskSnapshot } from "../types";

export const POST_INTENT_ID = "intent-post-delete";

export const postDeleteV1: RequirementDocument = {
  kind: "requirement",
  contractKey: "policy.post.delete",
  statement: "인증된 모든 사용자는 게시글을 삭제할 수 있다.",
  terms: ["delete", "삭제", "isLoggedIn", "requireAuth"],
};

export const postDeleteV2: RequirementDocument = { ...postDeleteV1, statement: "게시글은 작성자와 관리자만 삭제할 수 있다." };

const cap = "2026-12-05T05:00:00.000Z";
const snip = (id: string, path: string, text: string) => ({ id, path, text, sha256: "", capturedAt: cap });
const ref = (role: "producer" | "consumer") => [{ contractId: POST_INTENT_ID, role, selectors: ["delete-permission"] }];

export const POST_TASKS: TaskSnapshot[] = [
  {
    id: "task-post-delete-button", ownerAgentId: "agent-frontend", title: "게시글 삭제 버튼", revision: 1,
    description: "게시글 상세 화면의 삭제 버튼 표시와 삭제 요청", referencesDeclared: true, contractRefs: ref("consumer"),
    snippets: [snip("post-actions", "src/features/post/PostActions.tsx", "export function PostActions({ post, isLoggedIn }) {\n  return isLoggedIn ? (\n    <DeleteButton onClick={() => deletePost(post.id)} />\n  ) : null;\n}")],
  },
  {
    id: "task-post-delete-api", ownerAgentId: "agent-backend", title: "게시글 삭제 API", revision: 1,
    description: "DELETE /posts/:id 처리", referencesDeclared: true, contractRefs: ref("producer"),
    snippets: [snip("post-delete-route", "src/server/posts/routes.ts", "router.delete(\"/posts/:id\", requireAuth, async (req, res) => {\n  await posts.remove(req.params.id);\n  res.status(204).end();\n});")],
  },
  {
    id: "task-post-delete-test", ownerAgentId: "agent-testing", title: "게시글 삭제 테스트", revision: 1,
    description: "게시글 삭제 API 동작을 검사", referencesDeclared: true, contractRefs: ref("consumer"),
    snippets: [snip("post-delete-test", "tests/posts.delete.test.ts", "it(\"로그인한 사용자는 게시글을 삭제할 수 있다\", async () => {\n  const res = await api.as(user).delete(`/posts/${post.id}`);\n  expect(res.status).toBe(204);\n});")],
  },
];

/** fixture가 재현하는 작업별 다음 행동 (실제 AI 제안이 아님) */
export const POST_HINTS: Record<string, string[]> = {
  "task-post-delete-button": ["삭제 버튼을 작성자 또는 관리자에게만 표시", "백엔드의 권한 오류(403)를 화면에서 처리"],
  "task-post-delete-api": ["삭제 전에 작성자 여부와 관리자 권한을 검사", "권한이 없으면 403 반환"],
  "task-post-delete-test": ["작성자·관리자가 아닌 사용자의 삭제 거부(403) 테스트 추가", "관리자 삭제 허용 테스트 추가"],
};

export interface FixtureHandshake {
  status: HandshakeStatus;
  understood: string;
  planned: string[];
  concerns: string[];
}

/** 예시 응답 재현용 Semantic Handshake 원문 */
export const POST_HANDSHAKES: Record<string, FixtureHandshake> = {
  "task-post-delete-button": {
    status: "ACCEPTED",
    understood: "게시글 삭제가 이제 작성자와 관리자에게만 허용된다는 것을 이해했습니다.",
    planned: ["삭제 버튼 표시 조건을 작성자 또는 관리자로 변경", "백엔드가 반환하는 권한 오류를 안내 문구로 처리"],
    concerns: [],
  },
  "task-post-delete-api": {
    status: "ACCEPTED",
    understood: "삭제 요청마다 요청자가 작성자 본인인지, 또는 관리자인지 확인해야 합니다.",
    planned: ["posts.remove 호출 전에 작성자·관리자 권한 검사 추가", "권한이 없으면 403 반환"],
    concerns: [],
  },
  "task-post-delete-test": {
    status: "NEEDS_CLARIFICATION",
    understood: "이제 작성자만 게시글을 삭제할 수 있도록 바뀐 것으로 이해했습니다.",
    planned: ["작성자가 아닌 사용자의 삭제 거부 테스트 추가"],
    concerns: ["관리자 계정을 어떤 기준(role 필드 등)으로 판별하는지 확인이 필요합니다."],
  },
};

/** 결정 카드 예시: 사람이 핵심 의도 변경을 승인할 때 보는 요약 (fixture 예시, 실제 AI 요약 아님) */
export const POST_BRIEF: Omit<DecisionBrief, "engine"> = {
  headline: "게시글 삭제를 \"로그인한 모든 사용자\"에서 \"작성자와 관리자\"로 좁힙니다.",
  expectedOutcomes: [
    "작성자가 아닌 일반 사용자에게는 삭제 버튼이 보이지 않고, 삭제 요청은 403으로 거부됩니다.",
    "관리자는 다른 사람의 게시글도 삭제할 수 있습니다.",
    "Frontend·Backend·Testing 세 에이전트가 각자 작업을 바꾸고 결과를 보고합니다.",
  ],
  risks: [
    "관리자를 판별하는 기준(role 필드 등)이 아직 정해지지 않았습니다.",
    "기존 테스트(\"로그인한 사용자는 삭제할 수 있다\")는 바뀐 규칙과 충돌해 실패하게 됩니다.",
    "이미 화면에 노출된 삭제 버튼이 배포 시점에 따라 잠시 남아 있을 수 있습니다.",
  ],
  preview: {
    kind: "permission_matrix",
    action: "게시글 삭제",
    rows: [
      { role: "비로그인 사용자", before: false, after: false },
      { role: "로그인한 일반 사용자", before: true, after: false, note: "403 거부" },
      { role: "작성자 본인", before: true, after: true },
      { role: "관리자", before: true, after: true, note: "다른 사람 글도 가능" },
    ],
  },
};
