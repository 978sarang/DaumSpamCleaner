// Daum 메일 스팸 정리 — content script (mail.daum.net)
(() => {
  if (window.__DSC_LOADED) return;
  window.__DSC_LOADED = true;

  const API = "https://cmail.daum.net";
  const DEF = window.DSC_DEFAULT_RULES;
  const STORE_KEY = "dsc_rules_v1";

  // ---------- 저장소 ----------
  const store = {
    get: (k) => new Promise((r) => chrome.storage.local.get(k, (v) => r(v[k]))),
    set: (k, v) => new Promise((r) => chrome.storage.local.set({ [k]: v }, r)),
  };
  // 사용자가 바꾼 부분(추가/삭제)만 저장 → 업데이트로 늘어난 기본 규칙도 계속 적용됨 (core.js)
  async function loadRules() { return window.DSC_CORE.rulesFromSaved(await store.get(STORE_KEY)); }
  async function saveRules(R) { await store.set(STORE_KEY, window.DSC_CORE.savedFromRules(R)); }

  // ---------- API ----------
  async function apiGet(path) {
    const r = await fetch(API + path, { credentials: "include" });
    if (!r.ok) throw new Error(`메일 목록을 불러오지 못했습니다 (${r.status})`);
    return r.json();
  }
  async function listFolder(folderId, max, onProgress) {
    const out = [];
    for (let off = 0; off < max; off += 100) {
      const lim = Math.min(100, max - off);
      const j = await apiGet(`/v2/mails?offset=${off}&limit=${lim}&folderId=${folderId}`);
      const ms = j.mails || [];
      out.push(...ms);
      onProgress && onProgress(out.length);
      if (ms.length < lim) break;
    }
    return out;
  }
  // 스팸 판정 메일은 스팸메일함으로 이동 (v1.5.0, 이전에는 휴지통)
  const DEST = "SPAM";
  async function moveToSpam(ids) {
    for (let i = 0; i < ids.length; i += 50) {
      const chunk = ids.slice(i, i + 50);
      const payload = { mailIds: JSON.stringify(chunk), moveToFolderId: DEST };
      let r = await fetch(API + "/v2/mails/modify", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(payload),
      });
      if (!r.ok) {
        r = await fetch(API + "/v2/mails/modify", {
          method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      }
      if (!r.ok) throw new Error(`스팸메일함 이동 실패 (HTTP ${r.status})`);
    }
  }

  // ---------- 판정·학습: core.js (PC·앱 공통) ----------
  const { LIST_KEYS, rulesFromSaved, savedFromRules, lc, domainOf, domMatch, rootDomain, normSubj, makeClassifier, learnFromSpam,
    MAX_ACC, normAcc, learnScored, deriveLearned, bumpScorePure, detectUndoPure, classifyRows, markSeenPure, rememberMovedPure,
    slim, uniq, mergeAcct, mergeSaved, mergeItems, statsBump, statsJudged, statsBackfillLog, statsSummary } = window.DSC_CORE;

  // ---------- 공통: 검사 ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  // 확장프로그램을 다시 로드/업데이트하면 열려 있던 탭의 이전 코드는 더 이상 작동할 수 없음
  const isDead = (e) => /context invalidated/i.test(e?.message || "") || !chrome.runtime?.id;
  let timer = null;
  function showReload() {
    if (timer) { clearInterval(timer); timer = null; }
    try {
      fab.innerHTML = '🧹 스팸 정리 <span class="dsc-badge">새로고침 필요</span>';
      fab.title = "확장프로그램이 업데이트되었습니다. 이 탭을 새로고침(F5)해 주세요.";
      status("⚠️ 확장프로그램이 다시 로드되었습니다. 이 탭을 새로고침(F5)해 주세요.");
    } catch {}
  }
  const errMsg = (e) => isDead(e) ? (showReload(), "확장프로그램이 다시 로드되었습니다. 이 탭을 새로고침(F5)해 주세요.")
    : esc(e.message) + " — 다음 메일에 로그인돼 있는지 확인해 주세요.";
  const INTERVAL_MIN = 3;            // 자동 정리 간격(분)
  const AUTO_DAYS = 14;              // 자동 정리는 최근 2주 안에 받은 메일만
  const CTX_TTL = 6 * 3600 * 1000;   // 스팸메일함·보낸메일함 학습 갱신 주기(6시간)
  const TAB_ID = Math.random().toString(36).slice(2);
  let state = { rows: [], R: null, choice: {}, busy: false };

  // ---------- 계정별 진행 상태 (검사한 메일 기억) ----------
  let acct = null;
  async function getAccount() {
    if (acct) return acct;
    try {
      const j = await apiGet("/v3/users/profile");
      const s = JSON.stringify(j);
      const m = s.match(/[\w.+-]+@(daum\.net|hanmail\.net|kakao\.com)/i);
      acct = m ? m[0].toLowerCase() : "h" + [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 0);
    } catch { acct = "default"; }
    return acct;
  }
  const SKEY = async () => "dsc_acct_" + (await getAccount());
  async function getSt() { return (await store.get(await SKEY())) || {}; }
  async function setSt(st) { await store.set(await SKEY(), st); }
  const pad = (n) => String(n).padStart(2, "0");
  const toT = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const cutoffT = () => toT(new Date(Date.now() - AUTO_DAYS * 86400000));
  const fmtT = (t) => t ? `${t.slice(0, 4)}.${t.slice(4, 6)}.${t.slice(6, 8)} ${t.slice(8, 10)}:${t.slice(10, 12)}` : "";

  // 스팸메일함·보낸메일함 학습 결과도 저장해서 새로고침해도 다시 읽지 않음
  // ---------- 주소별 판단 점수 (v1.6.0) ----------
  // st.score = { 주소: { sp: 스팸으로 판단한 횟수, ok: 정상으로 판단한 점수 } }
  async function bumpScore(rows, field, by = 1) {
    if (!rows.length) return;
    const st = await getSt();
    bumpScorePure(st, rows, field, by);
    await setSt(st);
  }

  // 확장프로그램이 스팸메일함으로 옮긴 메일을 KY님이 되돌렸는지 확인 → 정상 +2, 학습·스팸 주소에서 내림
  async function detectUndo(mails) {
    const st = await getSt();
    const R = await loadRules();
    const r = detectUndoPure(st, R, mails);
    if (!r.n) return 0;
    await setSt(st);
    if (r.rulesChanged) await saveRules(R);
    return r.n;
  }

  async function getContext(force, say) {
    const R = await loadRules();
    const st = await getSt();
    if (!force && st.ctx && Date.now() - st.ctx.t < CTX_TTL) {
      const kept = new Set(st.ctx.kept || st.ctx.learned?.kept || []), sentTo = new Set(st.ctx.sentTo);
      return { R, learned: deriveLearned(st, kept, sentTo), sentTo };
    }
    say && say("스팸메일함에서 규칙 학습 중…");
    const spamMails = await listFolder("SPAM", 2000);
    say && say("직접 폴더에 정리해 둔 메일의 보낸 주소 확인 중…");
    const kept = new Set();
    const allMails = await listFolder("ALL", 3000);
    for (const m of allMails)
      if (String(m.folderId || "").startsWith("F_") && m.from?.addr) kept.add(lc(m.from.addr));
    await detectUndo(allMails);
    say && say("보낸메일함에서 내가 메일을 보낸 주소 확인 중…");
    const sentTo = new Set();
    for (const m of await listFolder("SENT", 2000))
      (Array.isArray(m.to) ? m.to : [m.to]).forEach((t) => t?.addr && sentTo.add(lc(t.addr)));
    const st2 = await getSt();
    learnScored(st2, spamMails, R);
    st2.ctx = { t: Date.now(), kept: [...kept], sentTo: [...sentTo] };
    await setSt(st2);
    return { R, learned: deriveLearned(st2, kept, sentTo), sentTo };
  }



  // 새로 온 메일 (v1.9.0): 최근 2주 안의 메일을 매번 모두 훑고, 아직 판정하지 않은 메일(ID 기준)은 전부 판정
  //  - 받은 시간 기준으로 끊지 않음: 보낸 날짜를 꾸민 스팸·늦게 배달된 메일·같은 초에 받은 메일도 빠지지 않게
  //  - '안읽은메일'함도 함께 훑어서 목록 깊숙이 있는 새 메일까지 확인
  async function fetchNew(st) {
    const cut = cutoffT();
    const seen = new Set(st.seen || []);
    const out = new Map();
    let scanned = 0;
    for (let off = 0; off < 5000; off += 100) {
      const ms = (await apiGet(`/v2/mails?offset=${off}&limit=100&folderId=ALL`)).mails || [];
      let anyRecent = false;
      for (const m of ms) {
        scanned++;
        if ((m.recvTime || "") >= cut) { anyRecent = true; if (!seen.has(m.id)) out.set(m.id, m); }
      }
      if (!anyRecent || ms.length < 100) break;      // 2주 이전 메일만 있는 페이지가 나오면 그만
    }
    try {
      for (let off = 0; off < 1000; off += 100) {
        const ms = (await apiGet(`/v2/mails?offset=${off}&limit=100&folderId=UNREAD`)).mails || [];
        for (const m of ms)
          if ((m.recvTime || "") >= cut && !seen.has(m.id) && m.folderId !== "SPAM" && m.folderId !== "TRASH") out.set(m.id, m);
        if (ms.length < 100) break;
      }
    } catch (e) { /* 안읽은메일함을 못 읽어도 전체메일 검사는 그대로 진행 */ }
    return { mails: [...out.values()], offEnd: scanned };
  }

  // 이전 메일: 지난번에 검사한 가장 오래된 메일 다음부터 n건
  async function fetchOlder(st, n, say) {
    const out = [];
    const oldest = st.oldest || "99999999999999";
    let off = Math.max(0, (st.oldestOff || 0) - 300);
    if (off > 0) {
      const first = ((await apiGet(`/v2/mails?offset=${off}&limit=1&folderId=ALL`)).mails || [])[0];
      if (!first || (first.recvTime || "") < oldest) off = 0;   // 위치가 바뀌었으면 처음부터 찾기
    }
    let lastIdx = off, end = false;
    while (out.length < n) {
      const ms = (await apiGet(`/v2/mails?offset=${off}&limit=100&folderId=ALL`)).mails || [];
      for (let i = 0; i < ms.length && out.length < n; i++) {
        if ((ms[i].recvTime || "") < oldest) { out.push(ms[i]); lastIdx = off + i + 1; }
      }
      say && say(`이전 메일 불러오는 중… ${out.length}/${n}건`);
      if (ms.length < 100) { end = out.length < n || ms.length === 0; break; }
      off += 100;
    }
    return { mails: out, lastIdx, end };
  }

  // 분류: 이미 검사한 메일(ID 기억)은 건너뜀
  async function classify(mails, say) {
    const c = await getContext(false, say);
    const st = await getSt();
    const { rows, fresh, judged } = classifyRows(c.R, c.learned, c.sentTo, st, mails);
    return { rows, fresh, judged, learned: c.learned };
  }

  async function markSeen(mails, patch) {
    const st = await getSt();
    markSeenPure(st, mails, patch);
    await setSt(st);
    return st;
  }

  async function addLog(rows, how) {
    const log = (await store.get("dsc_log")) || [];
    const t = Date.now();
    for (const r of rows) log.unshift({ t, how, why: r.why, m: slim(r.m) });
    await store.set("dsc_log", log.slice(0, 500));
  }
  // 통계 기록 (core.js 의 statsBump/statsJudged 를 계정 상태에 적용)
  async function stat(fn) { const st = await getSt(); fn(st); await setSt(st); }

  // 최근 판정 (정상 포함, 최근 300통) — 빠지는 메일이 없는지 확인용
  async function addRecent(judged, how) {
    if (!judged || !judged.length) return;
    const t = Date.now();
    const list = (await store.get("dsc_recent")) || [];
    for (const j of judged) list.unshift({ t, how, cat: j.cat, why: j.why, m: slim(j.m) });
    await store.set("dsc_recent", list.slice(0, 300));
  }

  async function addPending(rows) {
    const p = (await store.get("dsc_pending")) || [];
    const have = new Set(p.map((x) => x.m.id));
    for (const r of rows) if (!have.has(r.m.id)) p.push({ cat: r.cat, why: r.why, pre: !!r.pre, m: slim(r.m) });
    await store.set("dsc_pending", p);
  }

  // 확장프로그램이 직접 옮긴 메일 ID 기록 → 스팸메일함 학습에서 제외 (자기 판정으로 학습하지 않게)
  async function rememberMoved(ids) {
    const st = await getSt();
    rememberMovedPure(st, ids);
    await setSt(st);
  }

  // 스팸은 스팸메일함으로, 확인 필요·보류는 대기 목록으로
  async function process(mails, how, say) {
    const { rows, fresh, learned, judged } = await classify(mails, say);
    await addRecent(judged, how);
    await stat((st) => statsJudged(st, judged));
    const spam = rows.filter((r) => r.cat === "spam");
    if (spam.length) {
      say && say(`스팸메일함으로 옮기는 중… (${spam.length}건)`);
      await moveToSpam(spam.map((r) => r.m.id));
      await rememberMoved(spam.map((r) => r.m.id));
      await addLog(spam, how);
      await stat((st) => statsBump(st, "autoMoved", spam.length));
    }
    await addPending(rows.filter((r) => r.cat !== "spam"));
    return { fresh, spam: spam.length, ask: rows.filter((r) => r.cat === "ask").length, hold: rows.filter((r) => r.cat === "hold").length, learned };
  }

  // ---------- 자동 정리 (3분마다, 새 메일만) ----------
  async function autoEnabled() { const v = await store.get("dsc_auto"); return v !== false; }

  async function takeLock() {
    // 다음 메일 탭이 여러 개 열려 있어도 한 탭에서만 실행
    const l = await store.get("dsc_lock");
    if (l && l.id !== TAB_ID && Date.now() - l.t < (INTERVAL_MIN * 60 - 20) * 1000) return false;
    await store.set("dsc_lock", { id: TAB_ID, t: Date.now() });
    return true;
  }

  async function runAuto() {
    if (isDead()) return showReload();
    if (state.busy) return;
    state.busy = true;
    try {
      if (!(await autoEnabled())) return;
      if (!(await takeLock())) return;
      const st = await getSt();
      await detectUndo(await listFolder("ALL", 200));   // 최근 메일에서 '스팸해제'로 되돌린 것 확인
      const { mails, offEnd } = await fetchNew(st);
      const r = mails.length ? await process(mails, "자동") : { fresh: 0, spam: 0 };
      // 스팸메일함 이동이 끝난 뒤에만 '검사함'으로 기록 → 실패하면 다음 번에 다시 시도
      if (mails.length) await markSeen(mails, st.oldest ? null : { oldestOff: offEnd });
      await store.set("dsc_last", { t: Date.now(), moved: r.spam, fresh: r.fresh });
      refreshFab();
      if (panel.classList.contains("open")) loadPendingIntoPanel();
    } catch (e) {
      if (isDead(e)) return showReload();
      await store.set("dsc_last", { t: Date.now(), error: e.message });
      refreshFab();
    } finally { state.busy = false; }
  }

  // ---------- UI ----------
  const fab = document.createElement("button");
  fab.id = "dsc-fab";
  fab.textContent = "🧹 스팸 정리";
  document.body.appendChild(fab);

  async function refreshFab() { try { await refreshFabImpl(); } catch (e) { if (isDead(e)) showReload(); } }
  async function refreshFabImpl() {
    const p = (await store.get("dsc_pending")) || [];
    const ask = p.filter((x) => x.cat === "ask").length, hold = p.filter((x) => x.cat === "hold").length;
    const on = await autoEnabled();
    fab.innerHTML = `🧹 스팸 정리${on ? ' <span class="dsc-on">자동</span>' : ""}${ask + hold ? ` <span class="dsc-badge">${ask + hold}</span>` : ""}`;
    const last = await store.get("dsc_last");
    fab.title = last ? (last.error ? `마지막 자동 정리 오류: ${last.error}` :
      `마지막 자동 정리 ${new Date(last.t).toLocaleTimeString()} · 스팸메일함 ${last.moved}건 · 확인 필요 ${ask} · 보류 ${hold}`) : "";
  }

  const panel = document.createElement("div");
  panel.id = "dsc-panel";
  panel.innerHTML = `
    <div class="dsc-head">
      <b>다음 메일 스팸 정리</b> <small class="dsc-ver">v${esc(chrome.runtime?.getManifest?.().version || "")}</small>
      <label class="dsc-auto"><input type="checkbox" id="dsc-autochk"> ${INTERVAL_MIN}분마다 자동 정리</label>
      <span class="dsc-sp"></span>
      <label title="자동 정리가 하지 않는 2주 이전 메일을, 지난번에 멈춘 곳부터 이어서 검사합니다">이전 메일 <select id="dsc-max"><option>300</option><option selected>1000</option><option>3000</option><option>10000</option></select>건</label>
      <button id="dsc-scan" class="dsc-pri">이어서 검사</button>
      <button id="dsc-rules">규칙 관리</button>
      <button id="dsc-close">✕</button>
    </div>
    <div id="dsc-status"></div>
    <div class="dsc-tabs"></div>
    <div id="dsc-list"></div>
    <div class="dsc-foot">
      <span id="dsc-sel"></span>
      <span>
        <button id="dsc-hide" hidden>선택 안 한 메일 목록에서 숨기기</button>
        <button id="dsc-ok" hidden>선택 메일 정상 처리</button>
        <button id="dsc-trash" class="dsc-danger" disabled>선택한 메일 스팸메일함으로 이동</button>
      </span>
    </div>
    <div id="dsc-rulebox" hidden></div>`;
  document.body.appendChild(panel);
  const $ = (s) => panel.querySelector(s);
  const status = (t) => ($("#dsc-status").innerHTML = t);

  fab.onclick = async () => {
    if (isDead()) { showReload(); panel.classList.add("open"); return; }
    panel.classList.toggle("open");
    if (panel.classList.contains("open")) {
      $("#dsc-autochk").checked = await autoEnabled();
      loadPendingIntoPanel();
    }
  };
  $("#dsc-close").onclick = () => panel.classList.remove("open");
  $("#dsc-autochk").onchange = async (e) => { await store.set("dsc_auto", e.target.checked); refreshFab(); };

  async function loadPendingIntoPanel(msg) {
    const p = (await store.get("dsc_pending")) || [];
    const keepSel = new Map(state.rows.map((r) => [r.m.id, r.sel]));
    state.rows = p.map((x) => ({ m: x.m, cat: x.cat, why: x.why, sel: keepSel.has(x.m.id) ? keepSel.get(x.m.id) : (x.cat === "spam" || !!x.pre) }));
    const last = await store.get("dsc_last");
    const st = await getSt();
    const range = st.oldest ? `검사한 구간: ${fmtT(st.oldest)} ~ ${fmtT(st.newest)}` : "아직 검사한 메일 없음";
    const auto = last ? (last.error ? `⚠️ 마지막 자동 정리 오류: ${esc(last.error)}` :
      `마지막 자동 정리 ${new Date(last.t).toLocaleTimeString()} — 새 메일 ${last.fresh ?? 0}건 확인, 스팸메일함 ${last.moved}건`) :
      `${INTERVAL_MIN}분마다 최근 ${AUTO_DAYS}일 안에 온 새 메일만 정리합니다. 첫 실행을 기다리는 중…`;
    const lb = await store.get("dsc_lastBackup");
    const fresh = !st.acc && !st.seen && !(await store.get(STORE_KEY));
    const tip = fresh ? `<br>💡 새로 설치했나요? 예전에 저장한 백업이 있으면 [규칙 관리] → [백업 파일 불러오기]로 학습 내용을 이어갈 수 있습니다.`
      : (!lb || Date.now() - lb > 30 * 86400000) ? `<br><small>💾 학습 내용 백업을 권장합니다: [규칙 관리] → [백업 파일 저장] (${lb ? "마지막 " + new Date(lb).toLocaleDateString() : "아직 없음"})</small>` : "";
    status((msg ? msg + "<br>" : "") + auto + ` <small>· ${range}${st.end ? " (마지막 메일까지 완료)" : ""}</small>` + tip);
    if (!state.rows.some((r) => r.cat === curTab) && curTab !== "log")
      curTab = ["spam", "ask", "hold"].find((c) => state.rows.some((r) => r.cat === c)) || curTab;
    render();
  }

  // ---------- 파이차트 (SVG) ----------
  const PIE_JUDGE = [["spam", "스팸 (자동 이동)", "#c0392b"], ["ask", "확인 필요", "#e67e22"], ["hold", "보류", "#95a5a6"], ["clean", "정상", "#02C39A"]];
  const PIE_WHO = [["autoMoved", "프로그램 (자동)", "#1E2761"], ["userPanel", "KY — 패널·앱에서", "#028090"], ["userDaum", "KY — 다음 메일에서 직접", "#02C39A"], ["daumFilter", "다음 메일 자체 필터", "#bdc3c7"]];
  function pieSvg(parts, size = 150) {
    const total = parts.reduce((a, p) => a + p.v, 0);
    const r = size / 2 - 4, c = size / 2;
    if (!total) return `<svg width="${size}" height="${size}"><circle cx="${c}" cy="${c}" r="${r}" fill="#eef1f5"/><text x="${c}" y="${c + 4}" text-anchor="middle" font-size="12" fill="#889">없음</text></svg>`;
    let a0 = -Math.PI / 2, out = "";
    for (const p of parts) {
      if (!p.v) continue;
      const a1 = a0 + (p.v / total) * Math.PI * 2;
      if (p.v === total) out += `<circle cx="${c}" cy="${c}" r="${r}" fill="${p.color}"/>`;
      else {
        const large = a1 - a0 > Math.PI ? 1 : 0;
        out += `<path d="M${c},${c} L${(c + r * Math.cos(a0)).toFixed(2)},${(c + r * Math.sin(a0)).toFixed(2)} A${r},${r} 0 ${large} 1 ${(c + r * Math.cos(a1)).toFixed(2)},${(c + r * Math.sin(a1)).toFixed(2)} Z" fill="${p.color}" stroke="#fff" stroke-width="1.5"/>`;
      }
      a0 = a1;
    }
    return `<svg width="${size}" height="${size}">${out}<circle cx="${c}" cy="${c}" r="${r * 0.52}" fill="#fff"/><text x="${c}" y="${c + 5}" text-anchor="middle" font-size="15" font-weight="700" fill="#1E2761">${total.toLocaleString()}</text></svg>`;
  }
  function pieBlock(title, defs, sum) {
    const parts = defs.map(([k, label, color]) => ({ k, label, color, v: sum[k] || 0 }));
    const total = parts.reduce((a, p) => a + p.v, 0);
    return `<div class="dsc-pie"><div class="dsc-pie-t">${title}</div><div class="dsc-pie-b">${pieSvg(parts)}<div class="dsc-leg">` + parts.map((p) =>
      `<div><i style="background:${p.color}"></i>${p.label} <b>${p.v.toLocaleString()}</b> <small>${total ? Math.round((p.v / total) * 100) : 0}%</small></div>`).join("") + `</div></div></div>`;
  }
  function statsHtml(S) {
    const f = (d) => d ? `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6, 8)}` : "";
    const period = (label, sum) => `<div class="dsc-period"><h4>${label}</h4><div class="dsc-pies">` +
      pieBlock("새 메일 판정 결과", PIE_JUDGE, sum) + pieBlock("스팸을 누가 판정했나", PIE_WHO, sum) + `</div>` +
      `<div class="dsc-statline">KY님이 정상으로 판정: 확인 필요에서 [정상] ${sum.userOk.toLocaleString()} · 스팸해제로 되돌림 ${sum.undo.toLocaleString()}</div></div>`;
    return `<div class="dsc-statwrap">` + period(`최근 30일 (${f(S.from)}~)`, S.recent) + period(`전체 (${f(S.first) || "기록 시작"}~)`, S.all) +
      `<div class="dsc-note">· 새 메일 판정 결과는 v1.10.0부터 셉니다. 자동·직접 이동 수는 이전 처리 기록에서, 다음 메일에서 직접 옮긴 수와 자체 필터 수는 스팸메일함에 남아 있는 메일에서 가져왔습니다(받은 날짜 기준).<br>· '다음 메일에서 직접'은 스팸메일함 기록상 KY님이 옮기거나 신고한 메일이며, 프로그램이 옮긴 메일은 빼고 셉니다.</div></div>`;
  }

  const CATS = [
    ["spam", "스팸", "이전 메일 검사에서 찾은 스팸 — 체크된 메일만 스팸메일함으로 옮깁니다 (자동 정리로 찾은 스팸은 이미 스팸메일함에 있음)"],
    ["ask", "확인 필요", "판정이 애매한 메일 — 한 통씩 [스팸]/[정상]을 누르거나, 체크한 뒤 아래 버튼으로 한꺼번에 처리하세요. 고른 결과는 기억합니다"],
    ["hold", "보류", "서울대·분당서울대병원·관공서 — 기본은 지우지 않음"],
    ["log", "처리 기록", "스팸메일함으로 옮긴 메일 (최근 500건) — 잘못 옮겨진 메일은 스팸메일함에서 '스팸해제'로 되돌리세요"],
    ["stats", "통계", "최근 30일과 전체 — 프로그램 판정 결과, 그리고 스팸을 누가 판정했는지"],
    ["recent", "최근 판정", "새 메일마다 어떻게 판정했는지 (정상 포함, 최근 300통) — 빠진 메일이 없는지 확인할 때 보세요"],
  ];
  let curTab = "ask";

  async function render() {
    const cnt = (c) => state.rows.filter((r) => r.cat === c).length;
    $(".dsc-tabs").innerHTML = CATS.map(([k, t]) =>
      `<button data-tab="${k}" class="${k === curTab ? "on" : ""}">${t}${!["log", "recent", "stats"].includes(k) ? ` <i>${cnt(k)}</i>` : ""}</button>`).join("");
    $(".dsc-tabs").querySelectorAll("button").forEach((b) => (b.onclick = () => { curTab = b.dataset.tab; render(); }));
    $("#dsc-hide").hidden = ["log", "recent", "stats", "ask"].includes(curTab) || !cnt(curTab);
    $("#dsc-ok").hidden = curTab !== "ask" || !cnt("ask");

    const desc = CATS.find((c) => c[0] === curTab)[2];
    if (curTab === "stats") {
      const stB = await getSt();
      if (!stB.stats || !stB.stats.backfilled) { statsBackfillLog(stB, (await store.get("dsc_log")) || []); await setSt(stB); }   // 예전 처리 기록 한 번 반영
      const S = statsSummary(stB, 30);
      $("#dsc-list").innerHTML = `<div class="dsc-desc">${desc}</div>` + statsHtml(S);
      updateSel();
      return;
    }
    if (curTab === "recent") {
      const rec = (await store.get("dsc_recent")) || [];
      const label = { spam: "스팸", ask: "확인 필요", hold: "보류", clean: "정상" };
      const count = (c) => rec.filter((x) => x.cat === c).length;
      $("#dsc-list").innerHTML = `<div class="dsc-desc">${desc}<br>스팸 ${count("spam")} · 확인 필요 ${count("ask")} · 보류 ${count("hold")} · 정상 ${count("clean")}</div>` + (rec.length ? rec.map((x) =>
        `<div class="dsc-row"><span class="dsc-when">${new Date(x.t).toLocaleString()}<small>${esc(x.how)} · <b class="dsc-c-${esc(x.cat)}">${esc(label[x.cat] || x.cat)}</b></small></span>
         <span class="dsc-from">${esc(x.m.from?.name || x.m.from?.addr)}<small>${esc(x.m.from?.addr)}</small></span>
         <span class="dsc-subj">${esc(x.m.subject)}</span><span class="dsc-why">${esc(x.why)}</span></div>`).join("") : `<div class="dsc-empty">아직 없음 (v1.9.0부터 기록)</div>`);
      updateSel();
      return;
    }
    if (curTab === "log") {
      const log = (await store.get("dsc_log")) || [];
      $("#dsc-list").innerHTML = `<div class="dsc-desc">${desc}</div>` + (log.length ? log.map((x) =>
        `<div class="dsc-row"><span class="dsc-when">${new Date(x.t).toLocaleString()}<small>${esc(x.how)}</small></span>
         <span class="dsc-from">${esc(x.m.from?.name || x.m.from?.addr)}<small>${esc(x.m.from?.addr)}</small></span>
         <span class="dsc-subj">${esc(x.m.subject)}</span><span class="dsc-why">${esc(x.why)}</span></div>`).join("") : `<div class="dsc-empty">없음</div>`);
      updateSel();
      return;
    }

    const rows = state.rows.filter((r) => r.cat === curTab);
    $("#dsc-list").innerHTML = `<div class="dsc-desc">${desc}${rows.length ? ` · <a href="#" id="dsc-all">전체 선택</a> / <a href="#" id="dsc-none">전체 해제</a>` : ""}</div>` +
      (rows.length ? rows.map((r) => {
        const m = r.m;
        const cb = `<input type="checkbox" ${r.sel ? "checked" : ""}>`;
        const ctl = curTab === "ask"
          ? `<span class="dsc-ask">${cb}<button data-a="spam" class="${state.choice[m.id] === "spam" ? "on" : ""}">스팸</button><button data-a="ok" class="${state.choice[m.id] === "ok" ? "on" : ""}">정상</button></span>`
          : cb;
        return `<div class="dsc-row" data-id="${esc(m.id)}">${ctl}
          <span class="dsc-from" title="${esc(m.from?.addr)}">${esc(m.from?.name || m.from?.addr)}<small>${esc(m.from?.addr)}</small></span>
          <span class="dsc-subj">${esc(m.subject)}</span>
          <span class="dsc-why">${esc(r.why)}</span></div>`;
      }).join("") : `<div class="dsc-empty">없음</div>`);

    $("#dsc-list").querySelectorAll(".dsc-row").forEach((el) => {
      const r = state.rows.find((x) => x.m.id === el.dataset.id);
      const cb = el.querySelector("input");
      if (cb) cb.onchange = () => { r.sel = cb.checked; updateSel(); };
      el.querySelectorAll(".dsc-ask button").forEach((b) => (b.onclick = async () => {
        state.choice[r.m.id] = b.dataset.a; r.sel = b.dataset.a === "spam";
        await rememberChoice(r.m, b.dataset.a);
        if (b.dataset.a === "ok") { await bumpScore([r], "ok"); await stat((st) => statsBump(st, "userOk", 1)); }
        if (b.dataset.a === "ok") { state.rows = state.rows.filter((x) => x !== r); await dropPending([r.m.id]); }
        render();
      }));
    });
    const all = $("#dsc-all"), none = $("#dsc-none");
    if (all) all.onclick = (e) => { e.preventDefault(); rows.forEach((r) => (r.sel = true)); render(); };
    if (none) none.onclick = (e) => { e.preventDefault(); rows.forEach((r) => (r.sel = false)); render(); };
    updateSel();
  }

  // '확인 필요'에서 고른 결과를 바로 규칙에 저장 → 다음부터 다시 묻지 않음
  async function rememberChoice(m, a) {
    const R = await loadRules(), addr = lc(m.from?.addr);
    R.blockAddresses = R.blockAddresses.filter((x) => lc(x) !== addr);
    R.allowAddresses = R.allowAddresses.filter((x) => lc(x) !== addr);
    (a === "spam" ? R.blockAddresses : R.allowAddresses).push(addr);
    await saveRules(R);
  }
  async function dropPending(ids) {
    const s = new Set(ids);
    await store.set("dsc_pending", ((await store.get("dsc_pending")) || []).filter((x) => !s.has(x.m.id)));
    refreshFab();
  }
  // 선택은 지금 보고 있는 칸 안에서만 적용
  const selectedHere = () => state.rows.filter((r) => r.cat === curTab && r.sel);
  function updateSel() {
    const ro = ["log", "recent", "stats"].includes(curTab);
    $("#dsc-trash").hidden = ro;
    const n = ro ? 0 : selectedHere().length;
    $("#dsc-sel").textContent = ro ? "" : `선택 ${n}건`;
    $("#dsc-trash").disabled = n === 0;
    $("#dsc-ok").disabled = n === 0;
  }

  // 이전 메일(2주 이전 포함): 지난번에 멈춘 곳부터 이어서 검사 → 목록으로 보여주고 직접 확인 후 이동
  $("#dsc-scan").onclick = async () => {
    const btn = $("#dsc-scan");
    if (state.busy) { status("자동 정리가 실행 중입니다. 잠시 후 다시 눌러 주세요."); return; }
    btn.disabled = true; state.busy = true;
    try {
      const st = await getSt();
      if (st.end) { loadPendingIntoPanel("이미 가장 오래된 메일까지 검사를 마쳤습니다."); return; }
      const n = +$("#dsc-max").value;
      const { mails, lastIdx, end } = await fetchOlder(st, n, status);
      const { rows, fresh, judged } = await classify(mails, status);
      await addRecent(judged, "이전 메일");
      await stat((st) => statsJudged(st, judged));
      await addPending(rows);                      // 스팸도 바로 지우지 않고 목록에 올림
      await markSeen(mails, { oldestOff: lastIdx, end });
      const c = (k) => rows.filter((r) => r.cat === k).length;
      curTab = c("spam") ? "spam" : curTab;
      await loadPendingIntoPanel(`✅ 이전 메일 ${mails.length}건 검사 (새로 확인 ${fresh}건): 스팸 ${c("spam")}건, 확인 필요 ${c("ask")}건, 보류 ${c("hold")}건` +
        (end ? " — 가장 오래된 메일까지 끝났습니다." : " — 다시 누르면 그다음부터 이어서 검사합니다."));
    } catch (e) {
      status("⚠️ " + errMsg(e));
    } finally { btn.disabled = false; state.busy = false; }
  };

  $("#dsc-hide").onclick = async () => {
    const hidden = state.rows.filter((r) => r.cat === curTab && !r.sel);
    if (curTab === "hold") await bumpScore(hidden, "ok");          // 보류에서 넘긴 주소 → 정상 +1
    const ids = hidden.map((r) => r.m.id);
    state.rows = state.rows.filter((r) => !ids.includes(r.m.id));
    await dropPending(ids);
    render();
  };

  // 확인 필요: 선택 메일 정상 처리 → 보낸 사람을 정상으로 기억하고 목록에서 뺌
  $("#dsc-ok").onclick = async () => {
    const sel = selectedHere();
    if (!sel.length || curTab !== "ask") return;
    if (!confirm(`${sel.length}건을 정상으로 처리합니다.\n이 보낸 사람들은 다음부터 묻지 않습니다. 진행할까요?`)) return;
    for (const r of sel) { state.choice[r.m.id] = "ok"; await rememberChoice(r.m, "ok"); }
    await bumpScore(sel, "ok");
    await stat((st) => statsBump(st, "userOk", sel.length));
    const ids = sel.map((r) => r.m.id);
    state.rows = state.rows.filter((r) => !ids.includes(r.m.id));
    await dropPending(ids);
    status(`✅ ${sel.length}건을 정상으로 처리했습니다.`);
    render();
  };

  $("#dsc-trash").onclick = async () => {
    const sel = selectedHere();
    if (!sel.length) return;
    const held = sel.filter((r) => r.cat === "hold").length;
    if (!confirm(`${sel.length}건을 스팸메일함으로 옮깁니다.${held ? `\n(보류 메일 ${held}건 포함)` : ""}\n스팸메일함에서 되돌릴 수 있습니다. 진행할까요?`)) return;
    // 칸 전체를 한꺼번에 옮기는 경우 → 실수일 수 있으니 한 번 더 확인
    const tabTotal = state.rows.filter((r) => r.cat === curTab).length;
    const tabName = (CATS.find((c) => c[0] === curTab) || [])[1] || "";
    if (sel.length >= 2 && sel.length === tabTotal &&
        !confirm(`⚠️ '${tabName}' 칸의 메일 ${sel.length}건 전체를 스팸으로 옮기려고 합니다.\n전체 선택이 실수가 아닌지 다시 확인해 주세요.\n\n정말 전부 옮길까요?`)) {
      status("전체 이동을 취소했습니다.");
      return;
    }
    $("#dsc-trash").disabled = true;
    try {
      status(`스팸메일함으로 옮기는 중… (${sel.length}건)`);
      await moveToSpam(sel.map((r) => r.m.id));
      await rememberMoved(sel.map((r) => r.m.id));
      await addLog(sel, "직접");
      // 확인 필요에서 옮긴 메일의 보낸 사람은 다음부터 바로 스팸
      for (const r of sel) if (r.cat === "ask") await rememberChoice(r.m, "spam");
      await bumpScore(sel, "sp");                                    // 옮긴 주소 → 스팸 +1
      await stat((st) => statsBump(st, "userPanel", sel.length));
      const movedIds = new Set(sel.map((r) => r.m.id));
      state.rows = state.rows.filter((r) => !movedIds.has(r.m.id));
      await dropPending(sel.map((r) => r.m.id));
      status(`✅ ${sel.length}건을 스팸메일함으로 옮겼습니다. 메일 목록을 새로고침하면 반영됩니다.`);
      render();
    } catch (e) {
      status("⚠️ " + (isDead(e) ? errMsg(e) : esc(e.message) + " — 이 메시지를 알려주시면 고치겠습니다."));
      updateSel();
    }
  };

  // 탭을 닫거나 새로고침하면 실행 권한을 놓아줌 → 다른/새 탭이 바로 이어받음
  window.addEventListener("pagehide", () => {
    try { chrome.storage.local.get("dsc_lock", (v) => { if (v.dsc_lock?.id === TAB_ID) chrome.storage.local.remove("dsc_lock"); }); } catch {}
  });

  // 확장프로그램을 업데이트·다시 로드한 뒤 열려 있던 탭의 이전 코드가 내는 오류는 Chrome 오류 목록에 쌓지 않고 '새로고침 필요'로 표시 (v1.10.2)
  window.addEventListener("unhandledrejection", (ev) => {
    if (isDead(ev.reason)) { ev.preventDefault(); showReload(); return; }
    ev.preventDefault();
    try { status("⚠️ " + esc(ev.reason?.message || ev.reason) + " — 이 메시지를 알려주시면 고치겠습니다."); } catch {}
  });
  window.addEventListener("error", (ev) => { if (isDead(ev.error)) { ev.preventDefault(); showReload(); } });

  // 자동 정리 시작: 페이지 열고 20초 뒤 첫 실행, 이후 3분마다
  refreshFab();
  setTimeout(runAuto, 20 * 1000);
  timer = setInterval(runAuto, INTERVAL_MIN * 60 * 1000);

  // ---------- 백업·복원 (v1.7.0): 학습 내용을 파일로 저장 → 다시 설치해도 이어서 사용 ----------
  const SCHEMA = 2;
  const getAll = () => new Promise((r) => chrome.storage.local.get(null, r));
  async function exportBackup() {
    const data = await getAll();
    delete data.dsc_lock;
    const out = { app: "DaumSpamCleaner", schema: SCHEMA, version: chrome.runtime.getManifest().version, savedAt: new Date().toISOString(), data };
    const blob = new Blob([JSON.stringify(out)], { type: "application/json" });
    const a = document.createElement("a");
    const d = new Date(); const pad2 = (n) => String(n).padStart(2, "0");
    a.href = URL.createObjectURL(blob);
    a.download = `DaumSpamCleaner_backup_${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    await store.set("dsc_lastBackup", Date.now());
  }
  async function importBackup(file) {
    const j = JSON.parse(await file.text());
    if (j.app !== "DaumSpamCleaner" || !j.data) throw new Error("다음 스팸 정리 백업 파일이 아닙니다");
    const cur = await getAll(), old = j.data, out = {};
    for (const k of Object.keys(old)) {
      if (k === "dsc_lock") continue;
      if (k.startsWith("dsc_acct_")) out[k] = mergeAcct(cur[k], old[k]);
      else if (k === STORE_KEY) out[k] = mergeSaved(cur[k], old[k]);
      else if (k === "dsc_log" || k === "dsc_pending") {
        out[k] = mergeItems(cur[k], old[k], k === "dsc_log" ? 500 : 0);
      } else if (!(k in cur)) out[k] = old[k];
    }
    await new Promise((r) => chrome.storage.local.set(out, r));
    return { from: j.version, savedAt: j.savedAt };
  }

  // ---------- 규칙 관리 ----------
  const FIELDS = [
    ["blockAddresses", "스팸 주소 (한 줄에 하나)"],
    ["blockDomains", "스팸 도메인 (하위 도메인 포함)"],
    ["allowAddresses", "정상 주소 (항상 통과)"],
    ["allowDomains", "정상 도메인"],
    ["protectDomains", "보류 도메인 (서울대·병원·관공서)"],
    ["trustedDomains", "신뢰 학회·학술지 도메인 (항상 통과)"],
    ["subjectPatterns", "광고성 제목 패턴 (정규식, 한 줄에 하나)"],
  ];
  $("#dsc-rules").onclick = async () => {
    const box = $("#dsc-rulebox");
    if (!box.hidden) { box.hidden = true; return; }
    const R = (state.R = await loadRules());
    const stL = await getSt();
    const L = deriveLearned(stL, new Set(), new Set());
    const ta = (key, title, list) => `<label>${title} (${list.length}개)<textarea data-acc="${key}">${esc(list.join("\n"))}</textarea></label>`;
    box.innerHTML = FIELDS.map(([k, t]) => `<label>${t}<textarea data-k="${k}">${esc(R[k].join("\n"))}</textarea></label>`).join("") +
      ta("addrs:1", "학습한 주소 — 확실 (바로 스팸)", L.addrs) + ta("addrs:-1", "학습한 주소 — 불확실 (확인 필요)", L.addrsU) +
      ta("domains:1", "학습한 도메인 — 확실 (바로 스팸)", L.domains) + ta("domains:-1", "학습한 도메인 — 불확실 (확인 필요)", L.domainsU) +
      `<div class="dsc-note">줄을 다른 칸으로 옮기면 확실/불확실이 바뀌고, 지우면 다시 배우지 않습니다. (이 계정의 스팸메일함 학습 결과)</div>` +
      `<label style="grid-column:1/-1">주소별 판단 점수 (주소 스팸횟수 정상점수) — 보류 칸에서 옮기면 스팸+1, 숨기면 정상+1, 스팸해제로 되돌리면 정상+2. 줄을 지우면 초기화
        <textarea data-score="1">${esc(Object.entries(stL.score || {}).map(([a, o]) => `${a} ${o.sp || 0} ${o.ok || 0}`).join("\n"))}</textarea></label>` +
      `<div><button id="dsc-rsave" class="dsc-pri">저장</button> <button id="dsc-rreset">기본값으로</button>
      <span style="margin-left:24px"></span><button id="dsc-relearn">스팸메일함 다시 학습</button> <button id="dsc-seenreset">검사 기록 초기화</button>
      <span style="margin-left:24px"></span><button id="dsc-export">백업 파일 저장</button> <button id="dsc-import">백업 파일 불러오기</button>
      <input type="file" id="dsc-importfile" accept=".json,application/json" hidden>
      <small id="dsc-backupinfo"></small></div>`;
    box.hidden = false;
    box.querySelector("#dsc-rsave").onclick = async () => {
      box.querySelectorAll("textarea[data-k]").forEach((ta) => (R[ta.dataset.k] = ta.value.split("\n").map((s) => s.trim()).filter(Boolean)));
      await saveRules(R);
      // 학습 목록: 칸을 옮기면 확실/불확실 고정, 지우면 다시 배우지 않음
      const st = await getSt();
      const acc = normAcc(st);
      const before = deriveLearned(st, new Set(), new Set());
      for (const k of ["addrs", "domains"]) {
        const listed = new Map();
        for (const f of [1, -1]) {
          const t = box.querySelector(`textarea[data-acc="${k}:${f}"]`);
          if (!t) continue;
          t.value.split("\n").map((x) => lc(x)).filter(Boolean).forEach((x) => listed.set(x, f));
        }
        const wasSure = new Set(k === "addrs" ? before.addrs : before.domains);
        for (const [x, f] of listed) {
          const o = (acc[k][x] = acc[k][x] || (k === "domains" ? { n: 0, sp: 0, a: [] } : { n: 0, sp: 0 }));
          const nowSure = f === 1;
          if (nowSure !== wasSure.has(x)) o.f = f;   // 사용자가 칸을 옮긴 항목만 고정
          st.forgot[k] = st.forgot[k].filter((y) => y !== x);
        }
        for (const x of Object.keys(acc[k])) if (!listed.has(x)) { delete acc[k][x]; st.forgot[k].push(x); }
        st.forgot[k] = [...new Set(st.forgot[k])].slice(-MAX_ACC);
      }
      const sta = box.querySelector('textarea[data-score]');
      if (sta) {
        const sc = {};
        for (const line of sta.value.split("\n")) {
          const [a, sp, ok] = line.trim().split(/\s+/);
          if (a && a.includes("@")) sc[lc(a)] = { sp: Math.max(0, +sp || 0), ok: Math.max(0, +ok || 0) };
        }
        st.score = sc;
      }
      await setSt(st);
      box.hidden = true;
      status("규칙을 저장했습니다. [검사 시작]을 다시 눌러 주세요.");
    };
    const lb = await store.get("dsc_lastBackup");
    box.querySelector("#dsc-backupinfo").textContent = lb ? ` 마지막 백업: ${new Date(lb).toLocaleDateString()}` : " 아직 백업한 적 없음";
    box.querySelector("#dsc-export").onclick = async () => { await exportBackup(); status("백업 파일을 다운로드 폴더에 저장했습니다. 확장프로그램을 다시 설치할 때 [백업 파일 불러오기]로 이어서 쓸 수 있습니다."); box.hidden = true; };
    box.querySelector("#dsc-import").onclick = () => box.querySelector("#dsc-importfile").click();
    box.querySelector("#dsc-importfile").onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { const r = await importBackup(f); box.hidden = true; status(`✅ 백업(v${esc(r.from)}, ${esc(r.savedAt ? new Date(r.savedAt).toLocaleDateString() : "")})을 지금 학습 내용과 합쳤습니다.`); }
      catch (err) { status("⚠️ 불러오기 실패: " + esc(err.message)); }
    };
    box.querySelector("#dsc-relearn").onclick = async () => {
      try { const c = await getContext(true, status); const l = c.learned; status(`스팸메일함을 학습했습니다. 주소 확실 ${l.addrs.length} · 불확실 ${l.addrsU.length} / 도메인 확실 ${l.domains.length} · 불확실 ${l.domainsU.length}`); } catch (e) { status("⚠️ " + errMsg(e)); }
    };
    box.querySelector("#dsc-seenreset").onclick = async () => {
      if (!confirm("이 계정의 검사 기록을 지웁니다. 다음 자동 정리부터 최근 2주 메일을 처음부터 다시 검사합니다. 진행할까요?")) return;
      const st = await getSt();
      await setSt({ ctx: st.ctx, acc: st.acc, accIds: st.accIds, forgot: st.forgot, moved: st.moved, undone: st.undone, score: st.score });   // 학습 내용은 유지
      box.hidden = true;
      status("검사 기록을 초기화했습니다.");
    };
    box.querySelector("#dsc-rreset").onclick = async () => {
      if (!confirm("규칙을 기본값으로 되돌릴까요? (직접 추가한 주소도 지워집니다)")) return;
      await store.set(STORE_KEY, {});
      box.hidden = true;
      status("기본 규칙으로 되돌렸습니다.");
    };
  };
})();
