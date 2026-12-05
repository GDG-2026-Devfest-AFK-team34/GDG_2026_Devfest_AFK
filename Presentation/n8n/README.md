# AgentSync n8n 워크플로우

| 파일 | 하는 일 |
|---|---|
| Presentation/n8n/agentsync_change_approval.json | 변경 접수 → 영향 분석 → 핵심 의도는 결정 폼, 일반 의도는 자동 → 결과 알림 (21노드) |
| Presentation/n8n/agentsync_progress_alerts.json | 1분마다 새 이벤트와 할 일을 팀 채널로 알림 (7노드) |
| Presentation/n8n/seed_demo_project.mjs | 시험용 프로젝트·에이전트·작업 생성 |
| Presentation/n8n/example_request_requirement.json | 핵심 의도(요구사항) 변경 예시 |
| Presentation/n8n/example_request_api_contract.json | 일반 의도(API 계약) 변경 예시 |

## 설정

1. AgentSync 서버를 실행합니다 (이 저장소).
2. `BASE_URL=http://<서버> node Presentation/n8n/seed_demo_project.mjs` 로 projectId, ownerToken, agentTokens 를 받습니다.
3. n8n 에 두 JSON 을 가져옵니다.
4. Header Auth 자격 증명 `AgentSync Owner Token` 을 만듭니다. Name `Authorization`, Value `Bearer <ownerToken>`. HTTP 노드에 연결합니다.
5. 각 워크플로우의 `설정` 노드에 baseUrl, projectId, notifyUrl(팀 채널 웹훅)을 넣습니다.
6. 게시(Publish)합니다.

## 실행

```
curl -X POST <n8n>/webhook/agentsync/change -H 'content-type: application/json' \
  --data-binary @Presentation/n8n/example_request_requirement.json
```

## 알아둘 점

- 접수 웹훅에는 인증이 없습니다. 외부에 열기 전에 Webhook 노드의 Authentication 을 설정합니다.
- 진행 방식(manual/auto)은 프로젝트 전체 값이라 변경이 동시에 들어오면 겹칠 수 있습니다.
- 같은 계약에 승인된 변경이 남아 있으면 409 `APPROVED_CHANGE_EXISTS` 로 멈춥니다. 오류 분기는 없습니다.
- 알림 커서는 게시된 워크플로우의 실행에서만 저장됩니다.
- 로컬 시험은 n8n 2.50.7 npm 설치에서 `N8N_EXPRESSION_ENGINE=legacy` 로 했습니다(isolated-vm 초기화 오류).
