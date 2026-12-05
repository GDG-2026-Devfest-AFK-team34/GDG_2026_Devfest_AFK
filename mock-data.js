// 자동 생성 파일 – 직접 수정하지 말고 mock-data.json 수정 후 `node build-mock.js` 실행
window.CG_MOCK_EMBEDDED = {
  "context": {
    "decisions": [
      {
        "id": "d1",
        "title": "API 응답은 camelCase",
        "by": "Backend"
      },
      {
        "id": "d2",
        "title": "사용자 식별자는 UUID",
        "by": "Database"
      },
      {
        "id": "d3",
        "title": "비즈니스 로직은 services 계층",
        "by": "Backend"
      }
    ],
    "contracts": [
      {
        "name": "User API",
        "version": "v1",
        "fields": [
          "id",
          "name"
        ]
      }
    ],
    "agents": [
      {
        "id": "frontend",
        "name": "Frontend",
        "tasks": [
          "프로필 화면",
          "회원 목록"
        ],
        "inbox": 0
      },
      {
        "id": "backend",
        "name": "Backend",
        "tasks": [
          "User API 리팩터링"
        ],
        "inbox": 0
      },
      {
        "id": "database",
        "name": "Database",
        "tasks": [
          "users 테이블 마이그레이션"
        ],
        "inbox": 0
      },
      {
        "id": "auth",
        "name": "Auth",
        "tasks": [
          "로그인 토큰 발급",
          "세션 관리"
        ],
        "inbox": 0
      },
      {
        "id": "testing",
        "name": "Testing",
        "tasks": [
          "응답 검증"
        ],
        "inbox": 0
      }
    ],
    "changes": []
  },
  "demoChange": {
    "agent": "backend",
    "field_from": "user.name",
    "field_to": "user.fullName",
    "reason": "성과 이름을 함께 담기 위해 name을 fullName으로 변경"
  },
  "changeResult": {
    "id": "chg-001",
    "status": "pending_approval",
    "analysis_mode": "rule",
    "impacts": [
      {
        "agent": "frontend",
        "task": "프로필 화면",
        "impact": "high",
        "reason": "프로필 화면이 user.name을 직접 표시함"
      },
      {
        "agent": "testing",
        "task": "응답 검증",
        "impact": "high",
        "reason": "응답 스키마 테스트가 name 필드를 검사함"
      },
      {
        "agent": "auth",
        "task": "로그인 토큰 발급",
        "impact": "none",
        "reason": "토큰에는 id만 사용하고 name은 쓰지 않음"
      }
    ]
  },
  "approveResult": {
    "contracts": [
      {
        "name": "User API",
        "version": "v2",
        "fields": [
          "id",
          "fullName"
        ]
      }
    ]
  },
  "demoConflict": {
    "agent": "backend",
    "field_from": "user.name",
    "field_to": "user.full_name",
    "reason": "DB 컬럼명(full_name)과 맞추기 위해 snake_case로 변경"
  }
};
