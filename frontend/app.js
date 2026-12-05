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
      conflicts: [],       // 공유 결정과 충돌하는 항목 [{ decisionId, title, message }]
      impacts: {},         // agentId → impact (화면에 나타난 것만)
      status: {},          // agentId → "accepted" | "done"
      openInbox: {},       // agentId → Inbox 메시지 펼침 여부
      history: [],         // 화면용 변경 이력
      analysisDone: false,
      outcome: null,       // null | "approved" | "rejected"
      running: false,
      updatedContract: null,
      prevContract: null,
      prevFields: null
    };
  }

  // ---------- 유틸 ----------
  const arr = (v) => (Array.isArray(v) ? v : []);
  // "Frontend", "frontend", " Frontend Agent " → "frontend"
  const norm = (s) => String(s == null ? "" : s).toLowerCase().trim().replace(/[\s_-]*agent$/, "").replace(/\s+/g, "");
  function findAgent(key) {
    const k = norm(key);
    return state.ctx.agents.find((a) => norm(a.id) === k || norm(a.name) === k) || null;
  }
  const agentName = (key) => (findAgent(key) || {}).name || key;
  function contractFields(c) {
    if (Array.isArray(c.fields)) return c.fields;
    if (c.fields && typeof c.fields === "object") return Object.keys(c.fields);
    if (c.schema && typeof c.schema === "object") return Object.keys(c.schema);
    return [];
  }
  const highImpacts = () => arr(state.result && state.result.impacts).filter((i) => i.impact === "high");
  const isProposer = (a) => state.proposal && norm(a.id) === norm(state.proposal.agent);

  // 공유 결정과의 충돌을 규칙으로 검사 (프론트 자체 검사 – 백엔드 conflicts가 오면 그것을 우선 사용)
  function detectConflicts(change, result) {
    if (result && Array.isArray(result.conflicts)) return result.conflicts;
    const out = [];
    const field = String(change.field_to || "").split(".").pop();
    arr(state.ctx.decisions).forEach((d) => {
      const title = String(d.title || d.text || "");
      if (/camelcase/i.test(title) && /[_-]/.test(field)) {
        out.push({ decisionId: d.id, title, message: `'${field}'는 snake_case입니다. 공유 결정 "${title}"과 충돌합니다.` });
      }
    });
    return out;
  }

  function inboxMessage(agent, imp) {
    if (imp.message) return imp.message;
    const p = state.proposal || {};
    return [
      `[CommonGround] 인터페이스 변경 알림`,
      `제안: ${agentName(p.agent)} · ${p.field_from} → ${p.field_to}`,
      `이유: ${p.reason || "-"}`,
      `영향받는 작업: ${imp.task || "-"}`,
      `영향 분석: ${imp.reason || "-"}`,
      `요청: ${p.field_from}을 참조하는 코드를 ${p.field_to} 기준으로 수정한 뒤 '완료 보고'로 알려 주세요.`
    ].join("\n");
  }

  function setStatus(text) { $("statusLine").textContent = text; }

  function setFlow(active) {
    const order = ["propose", "analyze", "inbox", "approve"];
    const idx = order.indexOf(active);
    const finished = active === "approve" && state.outcome;
    document.querySelectorAll("#flow li").forEach((li) => {
      const i = order.indexOf(li.dataset.step);
      li.classList.toggle("done", idx >= 0 && (i < idx || (finished && i === idx)));
      li.classList.toggle("active", i === idx && !finished);
    });
  }

  function renderBadge() {
    const fellBack = api.isMock() && cfg.USE_MOCK === false;
    $("demoBadge").hidden = !fellBack;
    $("reconnectBtn").hidden = !fellBack;
  }

  // ---------- 렌더링 ----------
  function renderMemory() {
    const conflictIds = state.conflicts.map((c) => c.decisionId);
    const d = arr(state.ctx.decisions);
    $("decisionList").innerHTML = d.length
      ? d.map((x) => {
        const bad = conflictIds.includes(x.id);
        return `<li class="${bad ? "conflict" : ""}">${esc(x.title || x.text || x.name || x)}${bad ? ` <span class="badge red">충돌</span>` : ""}${x.by ? `<div class="meta">by ${esc(x.by)}</div>` : ""}</li>`;
      }).join("")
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
      ? items.map((h) => `<li class="${h.isNew ? "new" : ""} ${h.bad ? "bad" : ""}">${esc(h.text)}${h.meta ? `<div class="meta">${esc(h.meta)}</div>` : ""}</li>`).join("")
      : `<li class="empty-item">아직 변경 이력이 없습니다</li>`;
  }

  function renderAgents() {
    $("agentGrid").innerHTML = arr(state.ctx.agents).map((a) => {
      const id = a.id;
      const imp = state.impacts[id];
      const st = state.status[id];
      const inbox = Number(a.inbox) || 0;
      const cls = ["agent-card"];
      const badges = [];
      if (isProposer(a)) { cls.push("proposer"); badges.push(`<span class="badge blue">변경 제안함</span>`); }
      const high = imp && imp.impact === "high";
      if (high) {
        if (st === "done") { cls.push("done"); badges.push(`<span class="badge green">수정 완료</span>`); }
        else if (st === "accepted") { cls.push("accepted"); badges.push(`<span class="badge yellow">수정 중</span>`); }
        else { cls.push("impact-high"); badges.push(`<span class="badge red">수정 필요</span>`); }
      } else if (imp && imp.impact === "none") {
        cls.push("impact-none");
        badges.push(`<span class="badge green">${imp.scanned ? "영향 없음 (스캔 완료)" : "영향 없음"}</span>`);
      }
      const locked = state.running || state.outcome === "rejected";
      const canAct = high && !locked;
      const open = !!state.openInbox[id];
      return `
        <article class="${cls.join(" ")}" data-agent="${esc(id)}">
          <div class="head">
            <span class="name">${esc(a.name || id)}</span>
            <button class="inbox ${inbox > 0 ? "has" : ""}" data-act="inbox" ${high ? "" : "disabled"} title="${high ? "Inbox 메시지 보기" : ""}">Inbox <b>${inbox}</b></button>
          </div>
          <ul class="tasks">${arr(a.tasks).map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
          <div class="badges">${badges.join("")}</div>
          ${imp ? `<div class="impact-reason">${esc(imp.task ? imp.task + " · " : "")}${esc(imp.reason || "")}</div>` : ""}
          ${high ? `<button class="link-btn" data-act="inbox">${open ? "▾ Inbox 메시지 닫기" : "▸ 에이전트에게 전달된 메시지 보기"}</button>` : ""}
          ${high && open ? `<pre class="inbox-msg">${esc(inboxMessage(a, imp))}</pre>` : ""}
          ${high ? `<div class="sim-label">에이전트 응답 (시뮬레이션)</div>` : ""}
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
    box.className = "proposal" + (state.conflicts.length ? " has-conflict" : "");
    box.innerHTML = `<b>${esc(agentName(p.agent))}</b>의 변경 제안: <code>${esc(p.field_from)}</code> → <code>${esc(p.field_to)}</code>
      <div class="reason">이유: ${esc(p.reason)}</div>
      ${diffHtml(p)}
      ${state.conflicts.map((c) => `<div class="conflict-msg">⚠ 공유 결정 위반: ${esc(c.message)}</div>`).join("")}`;
    if (state.result) {
      const m = state.result.analysis_mode === "ai" ? "ai" : "rule";
      mode.hidden = false;
      mode.className = "mode-tag " + m;
      mode.textContent = m === "ai" ? "AI 분석" : "규칙 기반 분석";
    } else {
      mode.hidden = true;
    }
  }

  // 계약 변경 전후 비교: v1 { id, name } → v2 { id, fullName }
  function diffHtml(p) {
    const c = state.prevContract || arr(state.ctx.contracts)[0];
    if (!c) return "";
    const from = String(p.field_from || "").split(".").pop();
    const to = String(p.field_to || "").split(".").pop();
    const oldF = contractFields(c);
    if (!oldF.includes(from)) return "";
    const oldHtml = oldF.map((f) => f === from ? `<del>${esc(f)}</del>` : esc(f)).join(", ");
    const newHtml = oldF.map((f) => f === from ? `<ins>${esc(to)}</ins>` : esc(f)).join(", ");
    return `<div class="diff">
        <div class="diff-col"><span class="diff-label">변경 전 · ${esc(c.name || "API")} ${esc(c.version || "")}</span><code>{ ${oldHtml} }</code></div>
        <span class="diff-arrow">→</span>
        <div class="diff-col"><span class="diff-label">변경 제안 · ${esc(bumpVersion(c.version))}</span><code>{ ${newHtml} }</code></div>
      </div>`;
  }

  // 실측 지표 (추정치 카드 옆에 실제 이번 실행에서 측정한 값)
  function renderStats() {
    const el = $("liveStats");
    if (!state.proposal) { el.innerHTML = `<span class="muted">데모를 실행하면 이번 실행의 실측값이 표시됩니다.</span>`; return; }
    const targets = state.ctx.agents.filter((a) => !isProposer(a)).length;
    const scanned = Object.keys(state.impacts).length;
    const highs = highImpacts();
    const done = highs.filter((i) => state.status[(findAgent(i.agent) || {}).id] === "done").length;
    const secs = state.tDelivered ? ((state.tDelivered - state.t0) / 1000).toFixed(1) + "초" : "측정 중";
    el.innerHTML = [
      ["분석", `${scanned}/${targets}`],
      ["영향 감지", `${state.analysisDone ? highs.length : "…"}`],
      ["Inbox 전달까지", secs],
      ["완료 보고", `${done}/${highs.length}`]
    ].map(([k, v]) => `<span class="stat"><b>${esc(v)}</b> ${esc(k)}</span>`).join("");
  }

  function bumpVersion(v) {
    const m = /^v(\d+)$/.exec(v || "");
    return m ? "v" + (Number(m[1]) + 1) : "v2";
  }

  function renderApproval() {
    const area = $("approvalArea");
    if (!state.result || !state.analysisDone) {
      area.innerHTML = `<div class="empty">${state.result || state.running ? "영향 분석 중…" : "승인 대기 중인 변경이 없습니다."}</div>`;
      return;
    }
    const highs = highImpacts();
    const doneCount = highs.filter((i) => state.status[(findAgent(i.agent) || {}).id] === "done").length;
    const allDone = doneCount === highs.length;
    const c = state.prevContract || arr(state.ctx.contracts)[0] || { name: "User API", version: "v1" };
    const nextVer = state.outcome === "approved" && state.updatedContract ? state.updatedContract.version : bumpVersion(c.version);
    const conflict = state.conflicts.length > 0;

    let title = "인터페이스 변경 승인 필요";
    if (state.outcome === "approved") title = "✔ 인터페이스 변경 승인됨";
    else if (state.outcome === "rejected") title = "✖ 변경 반려됨";
    else if (conflict) title = "⚠ 공유 결정과 충돌 – 검토 필요";

    let buttons;
    if (state.outcome) {
      buttons = `<button class="btn approve" disabled>${state.outcome === "approved" ? "승인 완료" : "반려 완료"}</button>`;
    } else if (conflict) {
      buttons = `<button id="rejectBtn" class="btn reject">반려 (결정 유지)</button>
        <button id="approveBtn" class="btn ghost small" disabled title="공유 결정과 충돌하는 변경은 승인할 수 없습니다">승인 불가 · 결정 위반</button>`;
    } else if (allDone) {
      buttons = `<button id="approveBtn" class="btn approve ready">승인 – 모든 에이전트 완료</button>`;
    } else {
      buttons = `<button id="approveBtn" class="btn approve waiting" disabled>승인</button>
        <div class="hint">영향받는 에이전트가 모두 완료 보고해야 승인할 수 있습니다.</div>`;
    }

    area.innerHTML = `
      <div class="approval-card ${state.outcome || ""} ${conflict && !state.outcome ? "conflict" : ""}">
        <div class="title">${title}</div>
        <div class="ver-change">${esc(c.name || "User API")} ${esc(c.version || "v1")} → ${esc(nextVer)}</div>
        <div class="affected">영향받는 에이전트: <b>${esc(highs.map((i) => agentName(i.agent)).join(", ") || "없음")}</b></div>
        ${conflict ? `<div class="affected">위반한 결정: <b>${esc(state.conflicts.map((x) => x.title).join(", "))}</b></div>` : ""}
        <ul class="checklist">
          ${highs.map((i) => {
            const a = findAgent(i.agent) || { id: i.agent };
            const s = state.status[a.id];
            return `<li class="${s === "done" ? "ok" : ""}">${s === "done" ? "✔" : s === "accepted" ? "…" : "○"} ${esc(agentName(i.agent))} <span class="meta">${s === "done" ? "완료 보고" : s === "accepted" ? "수정 중" : "응답 대기"}</span></li>`;
          }).join("")}
        </ul>
        <div class="progress">완료 보고 ${doneCount}/${highs.length}</div>
        ${buttons}
      </div>`;
  }

  function renderAll() {
    renderMemory();
    renderProposal();
    renderAgents();
    renderApproval();
    renderStats();
    renderBadge();
    const busy = state.running || (state.proposal && !state.outcome);
    $("runDemoBtn").disabled = !!busy;
    $("runConflictBtn").disabled = !!busy;
  }

  // ---------- 흐름 ----------
  async function init(opts) {
    if (opts && opts.retryApi) api.resetMode();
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

  async function runDemo(kind) {
    if (state.running) return;
    if (state.proposal) {
      if (!state.outcome) return;
      await init(); // 이전 시나리오가 끝났으면 깨끗한 상태에서 다시 시작
    }
    state.running = true;
    const my = state; // 실행 도중 초기화되면 이전 실행 결과는 버림
    const stale = () => state !== my;
    try {
      // 1. 제안
      const change = await api.getDemoChange(kind);
      if (stale()) return;
      state.proposal = change;
      state.t0 = Date.now();
      const histItem = { text: `${agentName(change.agent)}: ${change.field_from} → ${change.field_to}`, meta: "제안됨 · 분석 중", isNew: true };
      state.history.push(histItem);
      setFlow("propose");
      setStatus(`${agentName(change.agent)}가 ${change.field_from} → ${change.field_to} 변경을 제안했습니다.`);
      renderAll();
      await sleep(700);
      if (stale()) return;

      // 2. 분석
      setFlow("analyze");
      setStatus("공유 결정과 각 에이전트 작업에 미치는 영향을 분석하는 중…");
      renderAll();
      const result = await api.proposeChange(change);
      if (stale()) return;
      state.result = Object.assign({ impacts: [] }, result);
      state.result.impacts = arr(state.result.impacts);
      state.conflicts = detectConflicts(change, state.result);
      renderAll();
      for (const imp of state.result.impacts) {
        await sleep(STEP_MS);
        if (stale()) return;
        const a = findAgent(imp.agent);
        if (!a) { console.warn("[CommonGround] 알 수 없는 에이전트:", imp.agent); continue; }
        state.impacts[a.id] = imp;
        if (imp.impact === "high") a.inbox = (Number(a.inbox) || 0) + 1;
        renderAll();
      }
      // 분석 결과에 없는 에이전트도 "스캔 완료"로 명시
      const rest = state.ctx.agents.filter((a) => !state.impacts[a.id] && !isProposer(a));
      if (rest.length) {
        await sleep(STEP_MS);
        if (stale()) return;
        rest.forEach((a) => { state.impacts[a.id] = { agent: a.id, impact: "none", reason: "관련 작업 없음", scanned: true }; });
      }
      state.analysisDone = true;
      state.tDelivered = Date.now();

      // 3. Inbox
      const highs = highImpacts();
      const modeText = state.result.analysis_mode === "ai" ? "AI" : "규칙 기반";
      setFlow("inbox");
      if (state.conflicts.length) {
        histItem.meta = `분석 완료 (${modeText}) · 공유 결정 충돌`;
        histItem.bad = true;
        setStatus(`⚠ 이 변경은 공유 결정 "${state.conflicts[0].title}"과 충돌합니다. 사람이 검토하고 반려할 수 있습니다.`);
      } else {
        histItem.meta = `분석 완료 (${modeText}) · 승인 대기`;
        setStatus(highs.length
          ? `${highs.map((i) => agentName(i.agent)).join(", ")}의 Inbox로 전달되었습니다. 에이전트가 수락 → 완료 보고하면, 사람이 오른쪽에서 승인합니다.`
          : "영향받는 에이전트가 없습니다. 바로 승인할 수 있습니다.");
      }
    } catch (e) {
      console.error(e);
      setStatus("데모 실행 중 오류: " + e.message);
    } finally {
      my.running = false;
      if (!stale()) renderAll();
    }
  }

  async function respond(agentId, action) {
    const a = findAgent(agentId);
    if (!a || !state.result) return;
    if (action === "inbox") {
      state.openInbox[a.id] = !state.openInbox[a.id];
      renderAgents();
      return;
    }
    const my = state;
    try {
      await api.respond(state.result.id, a.id, action);
    } catch (e) {
      console.error(e);
    }
    if (state !== my) return;
    if (action === "accept") {
      state.status[a.id] = "accepted";
      a.inbox = Math.max(0, (Number(a.inbox) || 0) - 1);
      setStatus(`${a.name} 에이전트가 변경을 수락하고 수정을 시작했습니다.`);
    } else {
      state.status[a.id] = "done";
      const highs = highImpacts();
      const left = highs.filter((i) => state.status[(findAgent(i.agent) || {}).id] !== "done").length;
      setStatus(left ? `${a.name} 에이전트가 수정 완료를 보고했습니다. (남은 에이전트 ${left})`
        : "모든 에이전트가 완료를 보고했습니다. 오른쪽에서 승인하세요.");
    }
    renderAll();
  }

  function finishHistory(meta) {
    state.history.forEach((h) => (h.isNew = false));
    const last = state.history[state.history.length - 1];
    if (last) { last.meta = meta; last.isNew = true; }
  }

  async function approve() {
    if (!state.result || state.outcome || state.conflicts.length) return;
    const pending = highImpacts().some((i) => state.status[(findAgent(i.agent) || {}).id] !== "done");
    if (pending) return;
    const btn = $("approveBtn");
    if (btn) btn.disabled = true;
    try {
      const my = state;
      const res = await api.approve(state.result.id);
      if (state !== my) return;
      const contracts = arr(res && res.contracts);
      const old = arr(state.ctx.contracts)[0] || null;
      state.prevContract = old;
      state.prevFields = old ? contractFields(old) : [];
      if (contracts.length) {
        state.ctx.contracts = contracts;
        state.updatedContract = contracts.find((c) => !old || c.name === old.name) || contracts[0];
      }
      state.outcome = "approved";
      finishHistory("승인됨");
      state.history.forEach((h) => (h.isNew = false));
      const nc = state.updatedContract;
      state.history.push({
        text: `${(old && old.name) || "User API"} ${(old && old.version) || "v1"} → ${(nc && nc.version) || "v2"} 계약 갱신`,
        meta: "사람이 승인 · " + new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }),
        isNew: true
      });
      setFlow("approve");
      setStatus("승인 완료: 공유 기억의 API 계약이 갱신되었고, 모든 에이전트가 같은 계약을 보게 됩니다.");
    } catch (e) {
      console.error(e);
      setStatus("승인 중 오류: " + e.message);
    }
    renderAll();
  }

  function reject() {
    if (!state.result || state.outcome) return;
    state.outcome = "rejected";
    // 반려되면 에이전트 Inbox 알림도 회수
    highImpacts().forEach((i) => {
      const a = findAgent(i.agent);
      if (a && state.status[a.id] !== "accepted" && state.status[a.id] !== "done") a.inbox = Math.max(0, (Number(a.inbox) || 0) - 1);
    });
    finishHistory("반려됨 · 공유 결정 유지");
    setFlow("approve");
    setStatus("반려됨: 계약은 그대로 유지되고, 에이전트들에게 변경 취소가 전달됩니다.");
    renderAll();
  }

  // ---------- 이벤트 ----------
  $("runDemoBtn").addEventListener("click", () => runDemo("default"));
  $("runConflictBtn").addEventListener("click", () => runDemo("conflict"));
  $("resetBtn").addEventListener("click", () => init({ retryApi: true }));
  $("reconnectBtn").addEventListener("click", () => init({ retryApi: true }));
  $("agentGrid").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-act]");
    if (!btn || btn.disabled) return;
    respond(btn.closest(".agent-card").dataset.agent, btn.dataset.act);
  });
  $("approvalArea").addEventListener("click", (e) => {
    if (e.target.closest("#approveBtn")) approve();
    if (e.target.closest("#rejectBtn")) reject();
  });
  api.onFallback((err) => {
    $("demoBadge").title = "API 요청 실패: " + ((err && err.message) || "알 수 없음") + " – 이후 요청은 데모 데이터로 처리됩니다";
    renderBadge();
  });

  init();
})();
