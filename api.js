// 데이터 계층: 실제 API ↔ mock 데이터 전환
// USE_MOCK=false 에서 API 호출이 실패하면 그 시점부터 mock으로 전환하고 onFallback()을 호출한다.
(function () {
  const cfg = window.CG_CONFIG || { API_BASE: "http://localhost:3001", USE_MOCK: true };
  const TIMEOUT_MS = 10000;

  let mockData = null;
  let usingMock = !!cfg.USE_MOCK;
  const listeners = [];

  const clone = (v) => JSON.parse(JSON.stringify(v));

  async function loadMock() {
    if (mockData) return mockData;
    try {
      const res = await fetch("mock-data.json", { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      mockData = await res.json();
    } catch (e) {
      // file:// 로 열면 fetch가 막힐 수 있음 → 내장 사본 사용
      mockData = window.CG_MOCK_EMBEDDED;
    }
    if (!mockData) throw new Error("mock 데이터를 찾을 수 없습니다");
    return mockData;
  }

  function switchToMock(err) {
    if (!usingMock) {
      usingMock = true;
      console.warn("[CommonGround] API 실패 → 데모 데이터로 전환:", err && err.message);
      listeners.forEach((fn) => { try { fn(err); } catch (_) {} });
    }
  }

  async function request(method, path, body) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(cfg.API_BASE.replace(/\/$/, "") + path, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal
      });
      if (!res.ok) throw new Error(method + " " + path + " → HTTP " + res.status);
      const text = await res.text();
      return text ? JSON.parse(text) : {};
    } finally {
      clearTimeout(timer);
    }
  }

  // 실제 API를 먼저 시도하고, 실패하면 mock 결과를 돌려준다.
  async function withFallback(realFn, mockFn) {
    if (!usingMock) {
      try {
        return await realFn();
      } catch (err) {
        switchToMock(err);
      }
    }
    const data = await loadMock();
    return mockFn(data);
  }

  window.CG_API = {
    isMock: () => usingMock,
    onFallback: (fn) => listeners.push(fn),
    // 실제 API 다시 시도 (USE_MOCK=false 일 때만 의미 있음)
    resetMode: () => { usingMock = !!cfg.USE_MOCK; },

    getContext: () => withFallback(
      () => request("GET", "/api/context"),
      (m) => clone(m.context)
    ),

    getDemoChange: async (kind) => {
      const m = await loadMock();
      return clone(kind === "conflict" && m.demoConflict ? m.demoConflict : m.demoChange);
    },

    proposeChange: (change) => withFallback(
      () => request("POST", "/api/changes", change),
      (m) => clone(m.changeResult)
    ),

    respond: (changeId, agent, action) => withFallback(
      () => request("POST", "/api/changes/" + encodeURIComponent(changeId) + "/respond", { agent, action }),
      () => ({ ok: true, agent, action })
    ),

    approve: (changeId) => withFallback(
      () => request("POST", "/api/changes/" + encodeURIComponent(changeId) + "/approve"),
      (m) => clone(m.approveResult)
    )
  };
})();
