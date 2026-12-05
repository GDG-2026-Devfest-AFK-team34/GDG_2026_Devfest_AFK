#!/usr/bin/env node
// 시연용 프로젝트 1개를 만들고 에이전트 작업을 등록한다.
// 실행: BASE_URL=https://<agentsync> node seed_demo_project.mjs
const BASE = (process.env.BASE_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");

async function post(path, body, token) {
  const res = await fetch(BASE + path, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(path + " " + res.status + " " + JSON.stringify(json.error));
  return json.data;
}

const ROLES = [
  ["agent-frontend", "Frontend"], ["agent-backend", "Backend"], ["agent-testing", "Testing"],
  ["agent-auth", "Auth"], ["agent-export", "Export"],
];

const project = await post("/api/v1/dev/bootstrap", {
  name: "AgentSync n8n 시연",
  agents: ROLES.map(([id, displayName]) => ({ id, displayName, scope: displayName })),
});
const tokens = Object.fromEntries(project.agentTokens.map((a) => [a.agentId, a.token]));

const user = { contractId: "contract-user-read", selectors: ["/responseSchema/properties/name"] };
const del = { contractId: "intent-post-delete", selectors: [] };
const TASKS = [
  ["agent-frontend", "프로필 표시", [{ ...user, role: "consumer" }], "src/ProfileCard.tsx", "const label = user.name;"],
  ["agent-backend", "사용자 응답 생성", [{ ...user, role: "producer" }], "src/users/read.ts", "return { id: user.id, name: user.name };"],
  ["agent-testing", "응답 검사", [{ ...user, role: "consumer" }], "tests/user-read.test.ts", "expect(body.name).toBeDefined();"],
  ["agent-auth", "세션 확인", [{ contractId: "auth.session", role: "consumer", selectors: [] }], "src/session.ts", "return session.userId;"],
  ["agent-export", "CSV 내보내기", [], null, null],
  ["agent-frontend", "게시글 삭제 버튼", [{ ...del, role: "consumer" }], "src/PostActions.tsx", "<DeleteButton onClick={() => deletePost(post.id)} />"],
  ["agent-backend", "게시글 삭제 API", [{ ...del, role: "producer" }], "src/posts/routes.ts", 'router.delete("/posts/:id", requireAuth, deletePost);'],
];

for (const [agentId, title, contractRefs, path, text] of TASKS) {
  await post("/api/v1/tasks", {
    title,
    referencesDeclared: contractRefs.length > 0,
    contractRefs,
    snippets: path ? [{ path, text }] : [],
  }, tokens[agentId]);
}

console.log(JSON.stringify({ projectId: project.projectId, ownerToken: project.ownerToken, agentTokens: tokens }, null, 2));
