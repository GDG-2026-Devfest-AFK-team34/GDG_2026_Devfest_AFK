// CommonGround 대시보드 – 화면 렌더링과 데모 흐름
(function () {
  const cfg = window.CG_CONFIG || {};
  const STEP_MS = cfg.IMPACT_STEP_MS || 500;
  const api = window.CG_API;
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const esc = (v) => String(v == null ? "" : v)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

  let state;
  function freshState() {
    return {
      ctx: { decisions: [], contracts: [], agents: [], changes: [] },
      proposal: null,      // 보낸 변경 { agent, field_from, field_to, reason }
      result: null,        // POST /api/changes 응답
      impacts: {},         // agentId → impact (화면에 나타난 것만)
      status: {},          // agentId → "pending" | "accepted" | "done"
      history: [],         // 화면용 변경 이력
      approved: false,
      running: false,
      updatedContract: null,
      prevFields: null
    };
  }

  // ---------- 유틸 ----------
  const arr = (v) => (Array.isArray(v) ? v : []);
  function findAgent(key) {
    const k = String(key || "").toLowerCase();
    return state.ctx.agents.find((a) =>
      String(a.id).toLowerCase() === k || String(a.name).toLowerCase() === k) || null;
  }
  const agentName = (key) => (findAgent(key) || {}).name || key;
  function contractFields(c) {
    if (Array.isArray(c.fields)) return c.fields;
    if (c.fields && typeof c.fields === "object") return Object.keys(c.fields);
    if (c.schema && typeof c.schema === "object") return Object.keys(c.schema);
    return [];
  }
  const highImpacts = () => arr(state.result && state.result.impacts).filter((i) => i.impact === "high");

  function setStatus(text) { $("statusLine").textContent = text; }

  function setFlow(active) {
    const order = ["propose", "analyze", "inbox", "approve"];
    const idx = order.indexOf(active);
    document.querySelectorAll("#flow li").forEach((li) => {
      const i = order.indexOf(li.dataset.step);
      li.classList.toggle("done", idx >= 0 && (i < idx || (active === "approve" && state.approved && i === idx)));
      li.classList.toggle("active", i === idx && !(active === "approve" && state.approved));
    });
  }

  function showDemoBadge() { $("demoBadge").hidden = !(api.isMock() && cfg.USE_MOCK === false); }

  // ---------- 렌더링 ----------
  function renderMemory() {
    const d = arr(state.ctx.decisions);
    $("decisionList").innerHTML = d.length
      ? d.map((x) => `<li>${esc(x.title || x.text || x.name || x)}${x.by ? `<div class="meta">by ${esc(x.by)}</div>` : ""}</li>`).join("")
      : `<li class="empty-item">결정 없음</li>`;

    const cs = arr(state.ctx.contracts);
    $("contractList").innerHTML = cs.length ? cs.map((c) => {
      const isNew = state.updatedContract === c;
      const fields = contractFields(c).map((f) =>
        isNew && state.prevFields && !state.prevFields.includes(f) ? `<span class="changed">${esc(f)}</span>` : esc(f));
      return `<div class="contract ${isNew ? "updated" : ""}">${esc(c.name || "API")} <span class="ver">${esc(c.version || "")}</span> { ${fields.join(", ")} }</div>`;
    }).join("") : `<div class="empty">계약 없음</div>`;

    const serverChanges = arr(state.ctx.changes).map((c) => ({
      text: c.title || (c.field_from ? `${agentName(c.agent)}: ${c.field_from} → ${c.field_to}` : JSON.stringify(c)),
      meta: c.status || ""
    }));
    const items = serverChanges.concat(state.history).slice().reverse();
    $("changeList").innerHTML = items.length
      ? items.map((h) => `<li class="${h.isNew ? "new" : ""}">${esc(h.text)}${h.meta ? `<div class="meta">${esc(h.meta)}</div>` : ""}</li>`).join("")
      : `<li class="empty-item">아직 변경 이력이 없습니다</li>`;
  }

  function renderAgents() {
    const proposer = state.proposal && String(state.proposal.agent).toLowerCase();
    $("agentGrid").innerHTML = arr(state.ctx.agents).map((a) => {
      const id = a.id;
      const imp = state.impacts[id];
      const st = state.status[id];
      const inbox = Number(a.inbox) || 0;
      const cls = ["agent-card"];
      const badges = [];
      if (String(id).toLowerCase() === proposer) { cls.push("proposer"); badges.push(`<span class="badge blue">변경 제안함</span>`); }
      if (imp && imp.impact === "high") {
        if (st === "done") { cls.push("done"); badges.push(`<span class="badge green">수정 완료</span>`); }
        else if (st === "accepted") { cls.push("accepted"); badges.push(`<span class="badge yellow">수정 중</span>`); }
        else { cls.push("impact-high"); badges.push(`<span class="badge red">수정 필요</span>`); }
      } else if (imp && imp.impact === "none") {
        cls.push("impact-none"); badges.push(`<span class="badge green">영향 없음</span>`);
      }
      const canAct = imp && imp.impact === "high" && !state.running;
      return `
        <article class="${cls.join(" ")}" data-agent="${esc(id)}">
          <div class="head">
            <span class="name">${esc(a.name || id)}</span>
            <span class="inbox ${inbox > 0 ? "has" : ""}">Inbox <b>${inbox}</b></span>
          </div>
          <ul class="tasks">${arr(a.tasks).map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
          <div class="badges">${badges.join("")}</div>
          ${imp ? `<div class="impact-reason">${esc(imp.task ? imp.task + " · " : "")}${esc(imp.reason || "")}</div>` : ""}
          <div class="actions">
            <button class="btn small" data-act="accept" ${canAct && !st ? "" : "disabled"}>수락</button>
            <button class="btn small" data-act="done" ${canAct && st === "accepted" ? "" : "disabled"}>완료 보고</button>
          </div>
        </article>`;
    }).join("");
  }

  function renderProposal() {
    const box = $("proposalBox");
    const mode = $("analysisMode");
    if (!state.proposal) { box.hidden = true; mode.hidden = true; return; }
    const p = state.proposal;
    box.hidden = false;
    box.innerHTML = `<b>${esc(agentName(p.agent))}</b>의 변경 제안: <code>${esc(p.field_from)}</code> → <code>${esc(p.field_to)}</code>
      <div class="reason">이유: ${esc(p.reason)}</div>`;
    if (state.result) {
      const m = state.result.analysis_mode === "ai" ? "ai" : "rule";
      mode.hidden = false;
      mode.className = "mode-tag " + m;
      mode.textContent = m === "ai" ? "AI 분석" : "규칙 기반 분석";
    } else {
      mode.hidden = true;
    }
  }

  function renderApproval() {
    const area = $("approvalArea");
    const allShown = state.result && arr(state.result.impacts).every((i) => state.impacts[i.agent]);
    if (!state.result || !allShown) {
      area.innerHTML = `<div class="empty">${state.result ? "영향 분석 중…" : "승인 대기 중인 변경이 없습니다."}</div>`;
      return;
    }
    const highs = highImpacts();
    const doneCount = highs.filter((i) => state.status[i.agent] === "done").length;
    const c = state.prevContract || arr(state.ctx.contracts)[0] || { name: "User API", version: "v1" };
    const nextVer = state.approved && state.updatedContract ? state.updatedContract.version : bumpVersion(c.version);
    area.innerHTML = `
      <div class="approval-card ${state.approved ? "approved" : ""}">
        <div class="title">${state.approved ? "✔ 인터페이스 변경 승인됨" : "인터페이스 변경 승인 필요"}</div>
        <div class="ver-change">${esc(c.name || "User API")} ${esc(c.version || "v1")} → ${esc(nextVer)}</div>
        <div class="affected">영향받는 에이전트: <b>${esc(highs.map((i) => agentName(i.agent)).join(", ") || "없음")}</b></div>
        <div class="progress">완료 보고 ${doneCount}/${highs.length}</div>
        <button id="approveBtn" class="btn approve" ${state.approved ? "disabled" : ""}>${state.approved ? "승인 완료" : "승인"}</button>
      </div>`;
  }

  function bumpVersion(v) {
    const m = /^v(\d+)$/.exec(v || "");
    return m ? "v" + (Number(m[1]) + 1) : "v2";
  }

  function renderAll() {
    renderMemory();
    renderProposal();
    renderAgents();
    renderApproval();
    showDemoBadge();
    $("runDemoBtn").disabled = state.running || !!state.proposal;
  }

  // ---------- 흐름 ----------
  async function init() {
    state = freshState();
    setFlow(null);
    setStatus("데이터를 불러오는 중…");
    renderAll();
    try {
      const ctx = await api.getContext();
      state.ctx = {
        decisions: arr(ctx.decisions), contracts: arr(ctx.contracts),
        agents: arr(ctx.agents), changes: arr(ctx.changes)
      };
      setStatus('"데모 시나리오 실행"을 누르면 Backend가 변경을 제안합니다.');
    } catch (e) {
      console.error(e);
      setStatus("데이터를 불러오지 못했습니다: " + e.message);
    }
    renderAll();
  }

  async function runDemo() {
    if (state.running || state.proposal) return;
    state.running = true;
    try {
      // 1. 제안
      const change = await api.getDemoChange();
      state.proposal = change;
      state.history.forEach((h) => (h.isNew = false));
      const histItem = { text: `${agentName(change.agent)}: ${change.field_from} → ${change.field_to}`, meta: "제안됨 · 분석 중", isNew: true };
      state.history.push(histItem);
      setFlow("propose");
      setStatus(`${agentName(change.agent)}가 ${change.field_from} → ${change.field_to} 변경을 제안했습니다.`);
      renderAll();
      await sleep(700);

      // 2. 분석
      setFlow("analyze");
      setStatus("변경 영향을 분석하는 중…");
      const result = await api.proposeChange(change);
      state.result = Object.assign({ impacts: [] }, result);
      renderAll();
      for (const imp of arr(state.result.impacts)) {
        await sleep(STEP_MS);
        state.impacts[imp.agent] = imp;
        const a = findAgent(imp.agent);
        if (imp.impact === "high" && a) a.inbox = (Number(a.inbox) || 0) + 1;
        if (a && a.id !== imp.agent) state.impacts[a.id] = imp; // 이름으로 온 경우 대비
        renderAll();
      }

      // 3. Inbox
      const highs = highImpacts();
      histItem.meta = `분석 완료 (${state.result.analysis_mode === "ai" ? "AI" : "규칙 기반"}) · 승인 대기`;
      setFlow("inbox");
      setStatus(`${highs.map((i) => agentName(i.agent)).join(", ")}의 Inbox로 전달되었습니다. 각 에이전트는 수락 → 완료 보고, 사람은 오른쪽에서 승인합니다.`);
    } catch (e) {
      console.error(e);
      setStatus("데모 실행 중 오류: " + e.message);
    } finally {
      state.running = false;
      renderAll();
    }
  }

  async function respond(agentId, action) {
    const a = findAgent(agentId);
    if (!a || !state.result) return;
    try {
      await api.respond(state.result.id, a.id, action);
    } catch (e) {
      console.error(e);
    }
    if (action === "accept") {
      state.status[a.id] = "accepted";
      a.inbox = Math.max(0, (Number(a.inbox) || 0) - 1);
      setStatus(`${a.name}가 변경을 수락하고 수정을 시작했습니다.`);
    } else {
      state.status[a.id] = "done";
      setStatus(`${a.name}가 수정 완료를 보고했습니다.`);
    }
    renderAll();
  }

  async function approve() {
    if (!state.result || state.approved) return;
    const btn = $("approveBtn");
    if (btn) btn.disabled = true;
    try {
      const res = await api.approve(state.result.id);
      const contracts = arr(res && res.contracts);
      const old = arr(state.ctx.contracts)[0] || null;
      state.prevContract = old;
      state.prevFields = old ? contractFields(old) : [];
      if (contracts.length) {
        state.ctx.contracts = contracts;
        state.updatedContract = contracts.find((c) => !old || c.name === old.name) || contracts[0];
      }
      state.approved = true;
      state.history.forEach((h) => (h.isNew = false));
      const last = state.history[state.history.length - 1];
      if (last) last.meta = "승인됨";
      const nc = state.updatedContract;
      state.history.push({
        text: `${(old && old.name) || "User API"} ${(old && old.version) || "v1"} → ${(nc && nc.version) || "v2"} 계약 갱신`,
        meta: "사람이 승인 · " + new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }),
        isNew: true
      });
      setFlow("approve");
      setStatus("승인 완료: 공유 기억의 API 계약이 갱신되었습니다.");
    } catch (e) {
      console.error(e);
      setStatus("승인 중 오류: " + e.message);
    }
    renderAll();
  }

  // ---------- 이벤트 ----------
  $("runDemoBtn").addEventListener("click", runDemo);
  $("resetBtn").addEventListener("click", init);
  $("agentGrid").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-act]");
    if (!btn || btn.disabled) return;
    respond(btn.closest(".agent-card").dataset.agent, btn.dataset.act);
  });
  $("approvalArea").addEventListener("click", (e) => {
    if (e.target.closest("#approveBtn")) approve();
  });
  api.onFallback(() => { showDemoBadge(); });

  init();
})();
