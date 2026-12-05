// CommonGround 프론트엔드 설정
// USE_MOCK=true  : mock-data.json(내장 데이터)만 사용
// USE_MOCK=false : API_BASE의 백엔드 호출, 실패하면 자동으로 데모 데이터로 전환
window.CG_CONFIG = {
  API_BASE: "http://localhost:3001",
  USE_MOCK: true,
  IMPACT_STEP_MS: 500 // 영향 결과가 카드에 하나씩 나타나는 간격
};
