/**
 * Project Seed Fixtures & Bootstrap Helpers (CG-03).
 *
 * Provides:
 * - `bootstrapDemoSession(scenarioKey?)` for `POST /api/v1/demo/session` with 3 isolated scenarios:
 *   1. `user-name` (default, alias `user-fullname`): Fixture A (`user.read` name -> fullName, 5 roles)
 *   2. `amount-unit` (alias `order-amount-unit`): Fixture B (`order.summary` amount 원 -> 천 원)
 *   3. `post-delete` (alias `post-delete-permission`): Fixture C (`REQUIREMENT` post delete policy)
 * - `bootstrapTeamProject(options?)`: creates a real non-demo project (`demo: false`)
 *   with 1 owner Bearer token + 3+ agent Bearer tokens for live multi-client MCP verification.
 *
 * Every demo session gets a unique `projectId` and isolated file store (INV-02).
 */

import { randomUUID } from "node:crypto";
import {
  canonicalHash,
  hashSnippetText,
  type AgentView,
  type ApprovalPolicy,
  type CanonicalScenarioKey,
  type ContextAck,
  type ContractDocument,
  type ContractView,
  type CredentialRecord,
  type DefaultProposalPreset,
  type DemoSessionBootstrap,
  type IntentBody,
  type IntentType,
  type IssuedAgentToken,
  type ProjectState,
  type RequirementDocument,
  type SourceSnippet,
  type TaskSnapshot,
  type TeamProjectBootstrap,
} from "@/domain";
import { generateOpaqueToken, hashToken } from "@/server/auth/context";
import { createProjectState, toProjectSnapshot } from "./store";

const DEMO_TTL_MS = 1000 * 60 * 60 * 24; // 24h isolated demo session TTL

function newShortId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

function makeSnippet(id: string, filePath: string, rawText: string, capturedAt: string): SourceSnippet {
  const { text, sha256 } = hashSnippetText(rawText);
  return { id, path: filePath, text, sha256, capturedAt };
}

function makeContractView(
  id: string,
  type: IntentType,
  key: string,
  name: string,
  body: IntentBody,
  createdAt: string,
): ContractView {
  const versionId = `${id}-v1`;
  return {
    id,
    type,
    key,
    name,
    activeVersionId: versionId,
    revision: 1,
    lastActivatedAt: createdAt,
    versions: [
      {
        id: versionId,
        contractId: id,
        version: 1,
        body,
        bodyHash: canonicalHash(body),
        parentVersionId: null,
        authorId: "owner",
        createdAt,
        createdByChangeId: null,
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Base Contracts & Proposed Bodies (Fixtures A / B / C)
// ---------------------------------------------------------------------------

export const USER_READ_V1: ContractDocument = {
  contractKey: "user.read",
  method: "GET",
  path: "/api/users/{id}",
  description: "사용자 프로필 조회",
  responseSchema: {
    type: "object",
    properties: {
      id: { type: "string", format: "uuid" },
      name: { type: "string" },
    },
    required: ["id", "name"],
    additionalProperties: false,
  },
};

export const USER_READ_V2_PROPOSED: ContractDocument = {
  ...USER_READ_V1,
  responseSchema: {
    type: "object",
    properties: {
      id: { type: "string", format: "uuid" },
      fullName: { type: "string" },
    },
    required: ["id", "fullName"],
    additionalProperties: false,
  },
};

export const ORDER_SUMMARY_V1: ContractDocument = {
  contractKey: "order.summary",
  method: "GET",
  path: "/api/orders/{id}/summary",
  description: "amount는 원 단위",
  responseSchema: {
    type: "object",
    properties: {
      id: { type: "string", format: "uuid" },
      amount: { type: "number" },
    },
    required: ["id", "amount"],
    additionalProperties: false,
  },
};

export const ORDER_SUMMARY_V2_PROPOSED: ContractDocument = {
  ...ORDER_SUMMARY_V1,
  description: "amount는 천 원 단위",
};

export const POST_DELETE_V1: RequirementDocument = {
  kind: "requirement",
  contractKey: "policy.post.delete",
  statement: "All authenticated users can delete posts.",
  terms: ["delete", "삭제", "isLoggedIn", "requireAuth", "post", "author", "admin"],
};

export const POST_DELETE_V2_PROPOSED: RequirementDocument = {
  ...POST_DELETE_V1,
  statement: "Only the author and administrators can delete posts.",
};

// ---------------------------------------------------------------------------
// Scenario Normalization & Presets
// ---------------------------------------------------------------------------

export function normalizeScenarioKey(input?: string | null): CanonicalScenarioKey {
  const raw = (input ?? "").trim().toLowerCase();
  switch (raw) {
    case "amount-unit":
    case "order-amount-unit":
      return "amount-unit";
    case "post-delete":
    case "post-delete-permission":
      return "post-delete";
    case "user-name":
    case "user-fullname":
    default:
      return "user-name";
  }
}

export const DEMO_SCENARIO_PRESETS: Record<CanonicalScenarioKey, DefaultProposalPreset> = {
  "user-name": {
    scenarioKey: "user-name",
    contractId: "contract-user-read",
    baseVersionId: "contract-user-read-v1",
    title: "사용자 이름 필드 변경 (name → fullName)",
    proposedBody: USER_READ_V2_PROPOSED,
    reason: "user.read 응답의 name을 fullName으로 바꾸고 기존 name은 제거한다.",
  },
  "amount-unit": {
    scenarioKey: "amount-unit",
    contractId: "contract-order-read",
    baseVersionId: "contract-order-read-v1",
    title: "주문 금액 단위 변경 (원 → 천 원)",
    proposedBody: ORDER_SUMMARY_V2_PROPOSED,
    reason: "order.summary 응답 amount의 단위를 원에서 천 원으로 변경한다.",
  },
  "post-delete": {
    scenarioKey: "post-delete",
    contractId: "intent-post-delete",
    baseVersionId: "intent-post-delete-v1",
    title: "게시글 삭제 권한 제한 (작성자·관리자 전용)",
    proposedBody: POST_DELETE_V2_PROPOSED,
    reason: "권한 없는 게시글 삭제를 막기 위해 작성자와 관리자만 삭제 가능하도록 변경한다.",
  },
};

// ---------------------------------------------------------------------------
// Scenario Builders
// ---------------------------------------------------------------------------

interface ScenarioBlueprint {
  projectName: string;
  agents: AgentView[];
  tasks: TaskSnapshot[];
  contracts: ContractView[];
  acknowledgements: ContextAck[];
}

function buildScenarioBlueprint(
  scenarioKey: CanonicalScenarioKey,
  now: string,
): ScenarioBlueprint {
  const userContract = makeContractView(
    "contract-user-read",
    "API_CONTRACT",
    "user.read",
    "User 조회 API",
    USER_READ_V1,
    now,
  );
  const orderContract = makeContractView(
    "contract-order-read",
    "API_CONTRACT",
    "order.summary",
    "Order 요약 API",
    ORDER_SUMMARY_V1,
    now,
  );
  const postContract = makeContractView(
    "intent-post-delete",
    "REQUIREMENT",
    "policy.post.delete",
    "게시글 삭제 권한",
    POST_DELETE_V1,
    now,
  );

  const sharedAuthTask: TaskSnapshot = {
    id: "task-session",
    ownerAgentId: "agent-auth",
    title: "세션 확인",
    description: "auth.session과 session.userId만 사용",
    revision: 1,
    referencesDeclared: true,
    contractRefs: [
      { contractId: "auth.session", role: "consumer", selectors: ["/userId"] },
    ],
    snippets: [
      makeSnippet(
        "session-guard",
        "src/server/auth/guard.ts",
        "const uid = session.userId;\nif (!uid) throw new Unauthorized();",
        now,
      ),
    ],
  };

  const sharedExportTask: TaskSnapshot = {
    id: "task-export",
    ownerAgentId: "agent-export",
    title: "CSV 내보내기",
    description: "사용자·주문 목록을 CSV로 내보낸다 (규약 참조 및 코드 조각 미등록)",
    revision: 1,
    referencesDeclared: false,
    contractRefs: [],
    snippets: [],
  };

  if (scenarioKey === "amount-unit") {
    const agents: AgentView[] = [
      { id: "agent-frontend", displayName: "Frontend", scope: "주문 금액 표시 화면", program: "demo", demoRole: true, lastExplicitActivityAt: null },
      { id: "agent-backend", displayName: "Backend", scope: "주문 요약 API", program: "demo", demoRole: true, lastExplicitActivityAt: null },
      { id: "agent-testing", displayName: "Testing", scope: "주문 요약 API 검사", program: "demo", demoRole: true, lastExplicitActivityAt: null },
      { id: "agent-auth", displayName: "Auth", scope: "세션 확인", program: "demo", demoRole: true, lastExplicitActivityAt: null },
      { id: "agent-export", displayName: "Export", scope: "CSV 내보내기", program: "demo", demoRole: true, lastExplicitActivityAt: null },
    ];

    const tasks: TaskSnapshot[] = [
      {
        id: "task-order-display",
        ownerAgentId: "agent-frontend",
        title: "주문 금액 표시",
        description: "order.summary의 amount에 원을 붙여 화면에 표시한다",
        revision: 1,
        referencesDeclared: true,
        contractRefs: [
          {
            contractId: "contract-order-read",
            role: "consumer",
            selectors: ["/responseSchema/properties/amount"],
          },
        ],
        snippets: [
          makeSnippet(
            "order-amount",
            "src/features/order/OrderTotal.tsx",
            'const display = body.amount + "원";',
            now,
          ),
        ],
      },
      {
        id: "task-order-summary-api",
        ownerAgentId: "agent-backend",
        title: "주문 요약 응답 생성",
        description: "order.summary 응답의 amount 필드를 원 단위로 계산해 반환한다",
        revision: 1,
        referencesDeclared: true,
        contractRefs: [
          {
            contractId: "contract-order-read",
            role: "producer",
            selectors: ["/responseSchema/properties/amount"],
          },
        ],
        snippets: [
          makeSnippet(
            "order-summary-handler",
            "src/server/orders/summary.ts",
            "export function toOrderSummary(order) {\n  return { id: order.id, amount: order.totalWon };\n}",
            now,
          ),
        ],
      },
      {
        id: "task-order-summary-test",
        ownerAgentId: "agent-testing",
        title: "주문 요약 검사",
        description: "order.summary 응답의 amount 숫자 값을 검증한다",
        revision: 1,
        referencesDeclared: true,
        contractRefs: [
          {
            contractId: "contract-order-read",
            role: "consumer",
            selectors: ["/responseSchema/properties/amount"],
          },
        ],
        snippets: [
          makeSnippet(
            "order-summary-test",
            "tests/order-summary.test.ts",
            "const summary = await getOrderSummary(order.id);\nexpect(summary.amount).toBe(15000);",
            now,
          ),
        ],
      },
      sharedAuthTask,
      sharedExportTask,
    ];

    const acknowledgements: ContextAck[] = [
      { agentId: "agent-frontend", intentId: "contract-order-read", acknowledgedVersion: 1, acknowledgedAt: now, source: "seed" },
      { agentId: "agent-backend", intentId: "contract-order-read", acknowledgedVersion: 1, acknowledgedAt: now, source: "seed" },
    ];

    return {
      projectName: "예시 프로젝트 · 주문 금액 단위 (amount-unit)",
      agents,
      tasks,
      contracts: [orderContract, userContract, postContract],
      acknowledgements,
    };
  }

  if (scenarioKey === "post-delete") {
    const agents: AgentView[] = [
      { id: "agent-frontend", displayName: "Frontend", scope: "게시글 상세 및 삭제 버튼", program: "demo", demoRole: true, lastExplicitActivityAt: null },
      { id: "agent-backend", displayName: "Backend", scope: "게시글 삭제 API", program: "demo", demoRole: true, lastExplicitActivityAt: null },
      { id: "agent-testing", displayName: "Testing", scope: "게시글 삭제 권한 테스트", program: "demo", demoRole: true, lastExplicitActivityAt: null },
      { id: "agent-analytics", displayName: "Analytics", scope: "게시글 통계 및 지표 집계", program: "demo", demoRole: true, lastExplicitActivityAt: null },
    ];

    const tasks: TaskSnapshot[] = [
      {
        id: "task-post-delete-button",
        ownerAgentId: "agent-frontend",
        title: "게시글 삭제 버튼",
        description: "게시글 상세 화면의 삭제 버튼 표시와 삭제 요청",
        revision: 1,
        referencesDeclared: true,
        contractRefs: [
          { contractId: "intent-post-delete", role: "consumer", selectors: ["delete-permission"] },
        ],
        snippets: [
          makeSnippet(
            "post-actions",
            "src/features/post/PostActions.tsx",
            "export function PostActions({ post, isLoggedIn }) {\n  return isLoggedIn ? (\n    <DeleteButton onClick={() => deletePost(post.id)} />\n  ) : null;\n}",
            now,
          ),
        ],
      },
      {
        id: "task-post-delete-api",
        ownerAgentId: "agent-backend",
        title: "게시글 삭제 API",
        description: "DELETE /posts/:id 처리",
        revision: 1,
        referencesDeclared: true,
        contractRefs: [
          { contractId: "intent-post-delete", role: "producer", selectors: ["delete-permission"] },
        ],
        snippets: [
          makeSnippet(
            "post-delete-route",
            "src/server/posts/routes.ts",
            'router.delete("/posts/:id", requireAuth, async (req, res) => {\n  await posts.remove(req.params.id);\n  res.status(204).end();\n});',
            now,
          ),
        ],
      },
      {
        id: "task-post-delete-test",
        ownerAgentId: "agent-testing",
        title: "게시글 삭제 테스트",
        description: "게시글 삭제 API 동작을 검사",
        revision: 1,
        referencesDeclared: true,
        contractRefs: [
          { contractId: "intent-post-delete", role: "consumer", selectors: ["delete-permission"] },
        ],
        snippets: [
          makeSnippet(
            "post-delete-test",
            "tests/posts.delete.test.ts",
            'it("authenticated user can delete a post", async () => {\n  const res = await api.as(user).delete(`/posts/${post.id}`);\n  expect(res.status).toBe(204);\n});',
            now,
          ),
        ],
      },
      {
        id: "task-post-analytics",
        ownerAgentId: "agent-analytics",
        title: "게시글 지표 집계",
        description: "게시글 조회 및 삭제 이벤트 지표를 수집한다 (의존성 및 코드 조각 미등록)",
        revision: 1,
        referencesDeclared: false,
        contractRefs: [],
        snippets: [],
      },
    ];

    const acknowledgements: ContextAck[] = [
      { agentId: "agent-frontend", intentId: "intent-post-delete", acknowledgedVersion: 1, acknowledgedAt: now, source: "seed" },
      { agentId: "agent-backend", intentId: "intent-post-delete", acknowledgedVersion: 1, acknowledgedAt: now, source: "seed" },
    ];

    return {
      projectName: "예시 프로젝트 · 게시글 삭제 권한 (post-delete)",
      agents,
      tasks,
      contracts: [postContract, userContract, orderContract],
      acknowledgements,
    };
  }

  // Default: Fixture A (`user-name`)
  const agents: AgentView[] = [
    { id: "agent-frontend", displayName: "Frontend", scope: "프로필·주문·게시글 화면", program: "demo", demoRole: true, lastExplicitActivityAt: null },
    { id: "agent-backend", displayName: "Backend", scope: "사용자·게시글 API", program: "demo", demoRole: true, lastExplicitActivityAt: null },
    { id: "agent-testing", displayName: "Testing", scope: "API 동작 검사", program: "demo", demoRole: true, lastExplicitActivityAt: null },
    { id: "agent-auth", displayName: "Auth", scope: "세션 확인", program: "demo", demoRole: true, lastExplicitActivityAt: null },
    { id: "agent-export", displayName: "Export", scope: "CSV 내보내기", program: "demo", demoRole: true, lastExplicitActivityAt: null },
  ];

  const tasks: TaskSnapshot[] = [
    {
      id: "task-profile",
      ownerAgentId: "agent-frontend",
      title: "프로필 표시",
      description: "사용자 이름을 프로필 카드 제목으로 표시",
      revision: 1,
      referencesDeclared: true,
      contractRefs: [
        {
          contractId: "contract-user-read",
          role: "consumer",
          selectors: ["/responseSchema/properties/name"],
        },
      ],
      snippets: [
        makeSnippet(
          "profile-view",
          "src/features/profile/ProfileCard.tsx",
          "export function ProfileCard({ user }) {\n  const label = user.name;\n  return <h2>{label}</h2>;\n}",
          now,
        ),
      ],
    },
    {
      id: "task-user-response",
      ownerAgentId: "agent-backend",
      title: "사용자 응답 생성",
      description: "user.read 응답 본문을 만든다",
      revision: 1,
      referencesDeclared: true,
      contractRefs: [
        {
          contractId: "contract-user-read",
          role: "producer",
          selectors: ["/responseSchema"],
        },
      ],
      snippets: [
        makeSnippet(
          "user-read-handler",
          "src/server/users/read.ts",
          "export function toUserResponse(user) {\n  return { id: user.id, name: user.name };\n}",
          now,
        ),
      ],
    },
    {
      id: "task-response-test",
      ownerAgentId: "agent-testing",
      title: "응답 검사",
      description: "user.read 응답 필드를 검사하는 테스트",
      revision: 1,
      referencesDeclared: true,
      contractRefs: [
        {
          contractId: "contract-user-read",
          role: "consumer",
          selectors: ["/responseSchema/properties"],
        },
      ],
      snippets: [
        makeSnippet(
          "user-read-test",
          "tests/user-read.test.ts",
          "const body = await getUser(id);\nexpect(body.name).toBeDefined();",
          now,
        ),
      ],
    },
    sharedAuthTask,
    sharedExportTask,
  ];

  const acknowledgements: ContextAck[] = [
    { agentId: "agent-frontend", intentId: "contract-user-read", acknowledgedVersion: 1, acknowledgedAt: now, source: "seed" },
    { agentId: "agent-backend", intentId: "contract-user-read", acknowledgedVersion: 1, acknowledgedAt: now, source: "seed" },
    { agentId: "agent-testing", intentId: "contract-user-read", acknowledgedVersion: 1, acknowledgedAt: now, source: "seed" },
  ];

  return {
    projectName: "예시 프로젝트 · 사용자 서비스 (user-name)",
    agents,
    tasks,
    contracts: [userContract, orderContract, postContract],
    acknowledgements,
  };
}

// ---------------------------------------------------------------------------
// Credential Issuance Helper
// ---------------------------------------------------------------------------

function issueCredentialsForProject(
  projectId: string,
  agents: AgentView[],
  expiresAt: string | null,
  createdAt: string,
): {
  ownerToken: string;
  ownerCredentialId: string;
  agentTokens: IssuedAgentToken[];
  credentials: CredentialRecord[];
} {
  const ownerToken = generateOpaqueToken("cg_own");
  const ownerCredentialId = newShortId("cred");
  const credentials: CredentialRecord[] = [
    {
      id: ownerCredentialId,
      projectId,
      actorId: "owner",
      agentId: null,
      role: "owner",
      tokenHash: hashToken(ownerToken),
      expiresAt,
      revokedAt: null,
      createdAt,
    },
  ];

  const agentTokens: IssuedAgentToken[] = [];
  for (const agent of agents) {
    const rawToken = generateOpaqueToken("cg_agt");
    const credentialId = newShortId("cred");
    credentials.push({
      id: credentialId,
      projectId,
      actorId: agent.id,
      agentId: agent.id,
      role: "agent",
      tokenHash: hashToken(rawToken),
      expiresAt,
      revokedAt: null,
      createdAt,
    });
    agentTokens.push({
      agentId: agent.id,
      displayName: agent.displayName,
      scope: agent.scope,
      token: rawToken,
      credentialId,
    });
  }

  return { ownerToken, ownerCredentialId, agentTokens, credentials };
}

// ---------------------------------------------------------------------------
// Public Bootstrap Functions
// ---------------------------------------------------------------------------

/**
 * Seeds a brand-new isolated demo project for `POST /api/v1/demo/session`.
 * Returns owner token (for HttpOnly `cg_session` cookie) AND per-agent Bearer tokens
 * so external MCP verification can attach directly to the same isolated session.
 */
export async function bootstrapDemoSession(
  scenarioInput?: string | null,
  options: { approvalPolicy?: ApprovalPolicy } = {},
): Promise<DemoSessionBootstrap> {
  const scenarioKey = normalizeScenarioKey(scenarioInput);
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + DEMO_TTL_MS).toISOString();
  const projectId = newShortId("demo");

  const blueprint = buildScenarioBlueprint(scenarioKey, now);
  const issued = issueCredentialsForProject(projectId, blueprint.agents, expiresAt, now);

  const state: ProjectState = {
    project: {
      id: projectId,
      name: blueprint.projectName,
      approvalPolicy: options.approvalPolicy ?? "manual",
      contextRevision: 1,
      lastEventSeq: 0,
      demo: true,
      expiresAt,
      createdAt: now,
      updatedAt: now,
    },
    agents: blueprint.agents,
    tasks: blueprint.tasks,
    contracts: blueprint.contracts,
    changes: [],
    analyses: [],
    recipients: [],
    acknowledgements: blueprint.acknowledgements,
    credentials: issued.credentials,
    mutationKeys: [],
    auditEvents: [],
  };

  await createProjectState(state);

  return {
    projectId,
    scenarioKey,
    ownerToken: issued.ownerToken,
    ownerCredentialId: issued.ownerCredentialId,
    agentTokens: issued.agentTokens,
    defaultProposal: DEMO_SCENARIO_PRESETS[scenarioKey],
    snapshot: toProjectSnapshot(state),
  };
}

export interface BootstrapTeamProjectOptions {
  name?: string;
  approvalPolicy?: ApprovalPolicy;
  agents?: Array<{ id?: string; displayName: string; scope: string; program?: string | null }>;
  seedInitialContracts?: boolean;
}

/**
 * Creates a real non-demo project (`demo: false`) with 1 owner token + 3 agent tokens
 * (`Frontend`, `Backend`, `Testing` by default) for live 2-client MCP verification.
 */
export async function bootstrapTeamProject(
  options: BootstrapTeamProjectOptions = {},
): Promise<TeamProjectBootstrap> {
  const now = new Date().toISOString();
  const projectId = newShortId("proj");

  const agentSpecs =
    options.agents && options.agents.length > 0
      ? options.agents
      : [
          { id: "agent-frontend", displayName: "Frontend", scope: "Web UI & client state", program: "mcp" },
          { id: "agent-backend", displayName: "Backend", scope: "REST API & domain services", program: "mcp" },
          { id: "agent-testing", displayName: "Testing", scope: "Contract & E2E verification", program: "mcp" },
        ];

  const agents: AgentView[] = agentSpecs.map((spec, idx) => ({
    id: spec.id?.trim() || `agent-${idx + 1}`,
    displayName: spec.displayName,
    scope: spec.scope,
    program: spec.program ?? "mcp",
    demoRole: false,
    lastExplicitActivityAt: null,
  }));

  const contracts: ContractView[] =
    options.seedInitialContracts === false
      ? []
      : [
          makeContractView("contract-user-read", "API_CONTRACT", "user.read", "User 조회 API", USER_READ_V1, now),
          makeContractView("intent-post-delete", "REQUIREMENT", "policy.post.delete", "게시글 삭제 권한", POST_DELETE_V1, now),
        ];

  const issued = issueCredentialsForProject(projectId, agents, null, now);

  const state: ProjectState = {
    project: {
      id: projectId,
      name: options.name?.trim() || "CommonGround Team Project",
      approvalPolicy: options.approvalPolicy ?? "manual",
      contextRevision: 1,
      lastEventSeq: 0,
      demo: false,
      expiresAt: null,
      createdAt: now,
      updatedAt: now,
    },
    agents,
    tasks: [],
    contracts,
    changes: [],
    analyses: [],
    recipients: [],
    acknowledgements: [],
    credentials: issued.credentials,
    mutationKeys: [],
    auditEvents: [],
  };

  await createProjectState(state);

  return {
    projectId,
    ownerToken: issued.ownerToken,
    ownerCredentialId: issued.ownerCredentialId,
    agentTokens: issued.agentTokens,
    snapshot: toProjectSnapshot(state),
  };
}
