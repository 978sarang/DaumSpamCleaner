// Daum 메일 스팸 정리 — 공통 판정·학습 로직 (PC 확장프로그램과 휴대폰 앱이 같이 씀)
// 이 파일은 저장소·네트워크·화면을 건드리지 않는 순수 함수만 담습니다.
(function (G) {
  const DEF = G.DSC_DEFAULT_RULES;

  // ---------- 규칙: 기본값 + 사용자가 더하고 뺀 것 ----------
  const LIST_KEYS = ["protectDomains", "protectNameWords", "blockDomains", "blockAddresses",
    "allowAddresses", "allowDomains", "subjectPatterns", "trustedDomains"];
  function rulesFromSaved(saved) {
    saved = saved || {};
    const R = JSON.parse(JSON.stringify(DEF));
    for (const k of LIST_KEYS) {
      let add = [], rm = [];
      if (saved.add || saved.rm) { add = (saved.add && saved.add[k]) || []; rm = (saved.rm && saved.rm[k]) || []; }
      else if (Array.isArray(saved[k])) add = saved[k];          // 예전 저장 형식
      const rmSet = new Set(rm);
      R[k] = [...new Set([...DEF[k].filter((x) => !rmSet.has(x)), ...add])];
    }
    if (typeof saved.senderNamePattern === "string" && saved.add) R.senderNamePattern = saved.senderNamePattern;
    return R;
  }
  function savedFromRules(R) {
    const out = { add: {}, rm: {} };
    for (const k of LIST_KEYS) {
      const d = new Set(DEF[k]), r = new Set(R[k]);
      out.add[k] = R[k].filter((x) => !d.has(x));
      out.rm[k] = DEF[k].filter((x) => !r.has(x));
    }
    if (R.senderNamePattern !== DEF.senderNamePattern) out.senderNamePattern = R.senderNamePattern;
    return out;
  }

  // ---------- 판정 ----------
  const lc = (s) => (s || "").toLowerCase().trim();
  const domainOf = (a) => lc(a).split("@")[1] || "";
  const domMatch = (d, list) => list.some((x) => { x = lc(x); return x && (d === x || d.endsWith("." + x)); });
  const rootDomain = (d) => {
    const p = d.split(".");
    const two = ["co.kr", "or.kr", "ac.kr", "go.kr", "ne.kr", "re.kr", "co.uk", "ac.uk", "co.jp", "com.au", "com.cn"];
    const last2 = p.slice(-2).join(".");
    return two.includes(last2) ? p.slice(-3).join(".") : last2;
  };
  // 한글 사람 이름: "홍길동", "홍 길동", "남궁 민수" (2~5자, 공백 최대 1개)
  const isKoreanName = (n) => {
    const s = (n || "").replace(/["'“”]/g, "").trim();
    return /^[가-힣]{1,2}\s?[가-힣]{1,3}$/.test(s) && s.replace(/\s/g, "").length >= 2 && s.replace(/\s/g, "").length <= 5;
  };
  const EMOJI = /[\p{Extended_Pictographic}☀-➿■-◿]/u;

  // 학술지 투고 권유 점수 (rules.js의 academic 참고)
  function makeAcademic(A) {
    if (!A) return () => ({ s: 0, w: [] });
    const re = (p, f = "i") => { try { return new RegExp(p, f); } catch { return null; } };
    const N = re(A.name), AD = re(A.addr), S = re(A.subject, "gi"), ME = re(A.me), OD = re(A.oddDomain);
    return (m) => {
      const name = m.from?.name || "", addr = lc(m.from?.addr), subj = m.subject || "";
      const local = addr.split("@")[0], dom = addr.split("@")[1] || "";
      let s = 0; const w = [];
      if (N && N.test(name)) { s++; w.push("이름"); }
      if (AD && (AD.test(local) || AD.test(dom))) { s++; w.push("주소"); }
      const hits = S ? (subj.match(S) || []).length : 0;
      if (hits) { s += Math.min(2, hits); w.push("제목" + (hits > 1 ? "×2" : "")); }
      if (ME && ME.test(subj) && !/[가-힣]/.test(subj)) { s += 2; w.push("내 이름"); }
      if (OD && OD.test(dom)) { s++; w.push("도메인"); }
      return { s, w };
    };
  }

  // ---------- 제목+주소 결합 (v1.7.0) ----------
  const ME_RE = /eom|keun|yong|\bky\b|978sarang|엄근용|근용/gi;
  const EMO_G = /[\p{Extended_Pictographic}\u2600-\u27BF\u25A0-\u25FF\u2B00-\u2BFF]/gu;
  function normSubj(s) {
    return lc(s).replace(/^\s*((re|fw|fwd|회신|전달)\s*:\s*)+/i, "").replace(ME_RE, " ").replace(EMO_G, " ")
      .replace(/[0-9]+/g, " ").replace(/[^\p{L}\s]/gu, " ").replace(/\s+/g, " ").trim();
  }
  function bigrams(s) { const t = s.replace(/\s/g, ""); const o = new Set(); for (let i = 0; i < t.length - 1; i++) o.add(t.slice(i, i + 2)); return o; }
  function jaccard(A, B) { if (!A.size || !B.size) return 0; let n = 0; for (const x of A) if (B.has(x)) n++; return n / (A.size + B.size - n); }
  function makeCombo(R, subjList) {
    const C = R.combo; if (!C) return null;
    const KO = new RegExp(C.koAdWords, "g"), EN = new RegExp(C.enAdWords, "gi");
    const known = new Set([...(R.knownTlds || []), ...(R.suspiciousTlds || []), ...(C.longTlds || [])]);
    const db = (subjList || []).map((n) => bigrams(n)).filter((b) => b.size >= 5);
    const rnd = (x) => x.length >= 6 && (/[bcdfghjklmnpqrstvwxz]{5,}/.test(x) || (/\d/.test(x) && /[a-z]/.test(x) && x.replace(/[^\d]/g, "").length >= 2));
    return (m) => {
      const addr = lc(m.from?.addr), subj = m.subject || "";
      const [l = "", d = ""] = addr.split("@"); const lab = d.split("."); const tld = lab[lab.length - 1] || "";
      let a = 0, s = 0, sim = 0; const w = [];
      if (/[가-힣"'“”★☆♥]/.test(l) || /^-.+-$/.test(l.replace(/"/g, ""))) { a += 2; w.push("주소에 한글·기호"); }
      if (tld.length >= 4 && !known.has(tld)) { a += 2; w.push("처음 보는 도메인 ." + tld); }
      if (lab.length >= 3 && rnd(lab[0])) { a++; w.push("무작위 하위도메인"); }
      else if (lab.length === 2 && rnd(lab[0])) { a++; w.push("무작위 도메인"); }
      else if (rnd(l) && !/gmail|naver|daum|hanmail|outlook|hotmail|yahoo/.test(d)) { a++; w.push("무작위 주소"); }
      // 표시 이름과 주소가 따로 노는 경우 (예: 이름 'NerveAlive', 주소 marydmarkley@scenydomowe.com)
      const nm = (m.from?.name || "").replace(/["'“”]/g, "");
      if (nm && !/[가-힣]/.test(nm)) {
        const toks = nm.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
        const hay = (l + "." + d).replace(/[^a-z0-9]/g, "");
        const productish = /[a-z][A-Z]|_|\d/.test(nm) || nm.split(/\s+/).length === 1;   // NerveAlive, Eye_Detox, A1c 같은 상품형 이름
        if (toks.length && !toks.some((t) => hay.includes(t)) && productish) { a++; w.push("이름·주소 불일치"); }
      }
      if ((subj.match(EMO_G) || []).length) { s++; w.push("이모지"); }
      const ad = (subj.match(KO) || []).length + (subj.match(EN) || []).length;
      if (ad) { s += Math.min(2, ad); w.push("광고 단어"); }
      const n = normSubj(subj);
      if (db.length && n.replace(/\s/g, "").length >= 6) { const B = bigrams(n); for (const x of db) { const j = jaccard(B, x); if (j > sim) sim = j; } }
      if (sim >= 0.75) { s += 2; w.push("스팸 제목과 유사"); } else if (sim >= 0.55) { s += 1; w.push("스팸 제목과 비슷"); }
      let cat = "clean";
      if ((a >= 2 && s >= 1) || (a >= 1 && s >= 3)) cat = "spam";
      else if ((a >= 1 && s >= 2) || sim >= 0.75) cat = "ask";
      return { cat, why: `제목+주소 결합 (주소 ${a}·제목 ${s}: ${w.join("·")})` };
    };
  }

  // 이모지로 시작 + ★ ✔ ♨ !! 확인▶ 로 끝나는 한글 광고 (v1.16.0)
  const EMO_AD = /^\s*\p{Extended_Pictographic}.*(?:[★☆✔✅♨▶]|!!)\uFE0F?\s*$/u;
  function makeClassifier(R, learned, sentTo) {
    const acad = makeAcademic(R.academic);
    const score = learned.score || {};
    const keptAddr = new Set(learned.kept || []);
    const subjRes = R.subjectPatterns.filter(Boolean).map((p) => { try { return new RegExp(p, "i"); } catch { return null; } }).filter(Boolean);
    const nameRe = (() => { try { return new RegExp(R.senderNamePattern, "i"); } catch { return null; } })();
    const blockAddr = new Set([...R.blockAddresses, ...learned.addrs].map(lc));
    const allowAddr = new Set(R.allowAddresses.map(lc));
    const blockDom = [...R.blockDomains, ...learned.domains];
    const reOr = (p, f) => { try { return p ? new RegExp(p, f) : null; } catch { return null; } };
    const tKo = reOr(R.trustedNameKo, ""), tAc = reOr(R.trustedNameAcronym, ""), tFull = reOr(R.trustedNameFull, "i");
    const predatory = (R.academic && R.academic.predatoryDomains) || [];
    const explicitBlock = new Set(R.blockAddresses.map(lc));

    const adSubject = (s) => {
      if (subjRes.some((re) => re.test(s))) return "광고성 제목";
      if (EMOJI.test(s)) return "제목에 이모지/기호";
      return null;
    };

    const base = (m) => {
      const name = m.from?.name || "";
      const addr = lc(m.from?.addr);
      const dom = domainOf(addr);
      const subj = m.subject || "";
      const tld = dom.split(".").pop();

      if (allowAddr.has(addr) || domMatch(dom, R.allowDomains)) return { cat: "clean", sure: true };
      // 신뢰 발신처: 학회·학술대회·유명 암 학술지 (부실 출판사 도메인은 이름을 흉내 내도 제외)
      // (스팸메일함에서 학습한 주소보다 우선, [규칙 관리]에 직접 넣은 스팸 주소는 예외)
      if (!domMatch(dom, predatory) && !explicitBlock.has(addr) &&
          (domMatch(dom, R.trustedDomains || []) || (tKo && tKo.test(name)) || (tAc && tAc.test(name)) || (tFull && tFull.test(name))))
        return { cat: "clean", sure: true };
      if (domMatch(dom, R.protectDomains) || R.protectNameWords.some((w) => w && name.includes(w)))
      {
        // 보류 주소별 판단 점수 (보류 칸에서 옮김 = 스팸+1, 숨김 = 정상+1, 되돌림 = 정상+2)
        const sc = score[addr];
        // v1.16.3: 다음 메일에서 직접 스팸메일함으로 옮긴 횟수(protectSpam) + 패널에서 옮긴 횟수(sc.sp)
        //  정리 폴더에 둔 사람·메일을 보낸 적 있는 사람·정상으로 처리한 적 있는 주소는 제외
        const nUser = (learned.protectSpam || {})[addr] || 0, nAll = nUser + (sc?.sp || 0);
        if (nAll >= 2 && !(sc?.ok) && !keptAddr.has(addr) && !sentTo.has(addr))
          return { cat: "spam", why: `보류 기관이지만 직접 스팸으로 옮긴 주소 (${nAll}회)` };
        if (sc) {
          if (sc.sp >= 3 && !sc.ok) return { cat: "spam", why: `보류 주소 — 스팸 처리 ${sc.sp}회 · 정상 0회` };
          if (sc.ok >= 2 && !sc.sp) return { cat: "clean", sure: true };
          if (sc.sp > (sc.ok || 0)) return { cat: "hold", why: `보류 · 스팸 처리 ${sc.sp}회 · 정상 ${sc.ok || 0}회`, pre: true };
        }
        return { cat: "hold", why: "서울대·병원·관공서 → 보류" };
      }
      if (blockAddr.has(addr)) return { cat: "spam", why: "스팸 주소와 일치" };

      if (isKoreanName(name)) {
        if (sentTo.has(addr) || keptAddr.has(addr)) return { cat: "clean" }; // 내가 메일을 보냈거나 폴더에 정리해 둔 사람
        const ad = adSubject(subj);
        if (ad) return { cat: "spam", why: `한글 이름 + ${ad}` };
        const hint = domMatch(dom, blockDom) ? " (스팸 도메인)" : "";
        return { cat: "ask", why: "한글 이름, 광고 아님" + hint };
      }

      if (!keptAddr.has(addr) && !sentTo.has(addr)) {
        if (domMatch(dom, R.dynamicDns || [])) return { cat: "spam", why: "동적 DNS 주소 (" + rootDomain(dom) + ")" };
        if (EMO_AD.test(subj) && /[가-힣]/.test(subj)) return { cat: "spam", why: "이모지로 시작해 강조로 끝나는 광고 제목" };
        if (/^\s*[.·,]\s*$/.test(subj) && !domMatch(dom, R.freeMailDomains || [])) return { cat: "spam", why: "제목이 점 하나뿐인 메일" };
      }

      // 학습한 스팸 도메인 (단, 내가 정리했거나 연락한 주소는 도메인 규칙보다 우선)
      if (domMatch(dom, blockDom) && !keptAddr.has(addr) && !sentTo.has(addr)) return { cat: "spam", why: "스팸 도메인 (" + rootDomain(dom) + ")" };

      // 이름난 부실 출판사 도메인 → 바로 스팸
      if (R.academic && domMatch(dom, R.academic.predatoryDomains || []) && !sentTo.has(addr) && !keptAddr.has(addr))
        return { cat: "spam", why: "부실 출판사 도메인 (" + rootDomain(dom) + ")" };

      // 학술지 투고·심사·편집위원 권유: 정식 경로·내가 연락한 사람·폴더에 정리한 사람은 제외
      if (R.academic && !sentTo.has(addr) && !keptAddr.has(addr) && !domMatch(dom, R.academic.legitDomains)) {
        const a = acad(m);
        if (a.s >= R.academic.spamScore) return { cat: "spam", why: `학술 권유 스팸 ${a.s}점 (${a.w.join("·")})` };
        if (a.s >= R.academic.askScore) return { cat: "ask", why: `학술 메일? ${a.s}점 (${a.w.join("·")})` };
      }
      // 2글자 국가 도메인(.tw, .hk 등)은 정상으로 보고, 처음 보는 3글자 TLD(.zpq, .pih 등)만 스팸 신호
      if (tld && tld.length === 3 && !R.knownTlds.includes(tld) && !R.suspiciousTlds.includes(tld))
        return { cat: "spam", why: "이상한 도메인 (." + tld + ")" };
      if (R.suspiciousTlds.includes(tld)) return { cat: "spam", why: "의심 도메인 (." + tld + ")" };
      if (nameRe && nameRe.test(name)) return { cat: "spam", why: "보낸 사람 이름 패턴" };
      const ad = adSubject(subj);
      if (ad && ad !== "제목에 이모지/기호" && !sentTo.has(addr)) return { cat: "spam", why: ad };
      return { cat: "clean" };
    };
    // 학습 결과 중 '불확실'한 주소·도메인 → 다른 규칙으로 정상일 때만 '확인 필요'
    const unsureA = new Set((learned.addrsU || []).map(lc)), unsureD = learned.domainsU || [];
    const combo = makeCombo(R, learned.subj);
    return (m) => {
      const v = base(m);
      // v0.6 AI shadow scoring: never changes the existing rule-based category.
      if (G.DSC_AI && typeof G.DSC_AI.score === "function") {
        try { v.ai = G.DSC_AI.score(m); } catch (e) { v.ai = { mode: "shadow", error: String(e) }; }
      }
      const addr = lc(m.from?.addr), dom = domainOf(addr);
      const withAI = (x) => { if (x && !x.ai && v.ai) x.ai = v.ai; return x; };
      // 전에 스팸에서 정상으로 되돌린 주소: 스팸 규칙에 걸려도 바로 옮기지 않고 확인 필요
      const sc = score[addr];
      if (v.cat === "spam" && sc && sc.ok >= 1 && sc.ok >= (sc.sp || 0) && !/^보류 주소/.test(v.why || ""))
        return withAI({ cat: "ask", why: `전에 정상으로 되돌린 주소 (정상 ${sc.ok} · 스팸 ${sc.sp || 0}) — ${v.why}` });
      // 제목+주소 결합: 아직 정상·확인 필요인 메일만 (신뢰 발신처·보류·내가 연락하거나 정리한 사람은 제외)
      if (combo && !v.sure && (v.cat === "clean" || v.cat === "ask") && !sentTo.has(addr) && !keptAddr.has(addr) && !allowAddr.has(addr)) {
        const c = combo(m);
        if (c.cat === "spam") return withAI((sc && sc.ok >= 1) ? { cat: "ask", why: "전에 정상으로 되돌린 주소 — " + c.why } : c);
        if (c.cat === "ask" && v.cat === "clean") return withAI(c);
      }
      if (v.cat !== "clean" || v.sure) return v;
      if (sentTo.has(addr) || keptAddr.has(addr)) return v;
      if (unsureA.has(addr)) return withAI({ cat: "ask", why: "학습(불확실): 스팸메일함에 있던 주소" });
      if (domMatch(dom, unsureD)) return withAI({ cat: "ask", why: "학습(불확실): 스팸메일함 도메인 (" + rootDomain(dom) + ")" });
      return v;
    };
  }

  // 스팸메일함에서 주소/도메인 학습 (보호 도메인·공용메일은 도메인 학습 제외)
  function learnFromSpam(spamMails, R) {
    const addrs = new Set(), domains = new Set();
    for (const m of spamMails) {
      const a = lc(m.from?.addr), d = domainOf(a);
      if (!a || domMatch(d, R.protectDomains) || domMatch(d, R.allowDomains) || domMatch(d, R.trustedDomains || [])) continue;
      addrs.add(a);
      if (!domMatch(d, R.freeMailDomains) && !domMatch(d, R.addressOnlyDomains)) domains.add(rootDomain(d));
    }
    return { addrs: [...addrs], domains: [...domains] };
  }

  // ---------- 누적 학습 + 점수 (v1.4.4) ----------
  // st.acc = { addrs: {주소: {n, sp, f}}, domains: {도메인: {n, sp, a:[주소], f}} }
  //   n: 스팸메일함에서 본 메일 수, sp: 그중 다른 규칙만으로도 스팸인 메일 수, f: 1=확실로 고정, -1=불확실로 고정
  // st.accIds: 이미 센 스팸 메일 ID, st.forgot: 사용자가 지운 항목(다시 배우지 않음)
  const MAX_ACC = 20000;
  function normAcc(st) {
    let acc = st.acc || {};
    const conv = (x) => Array.isArray(x) ? Object.fromEntries(x.map((k) => [k, { n: 1, sp: 0 }])) : (x || {});
    acc = { addrs: conv(acc.addrs), domains: conv(acc.domains) };
    if (!st.acc && st.ctx?.learned) {   // v1.4.2 이전 학습 결과 이어받기
      for (const k of st.ctx.learned.addrs || []) acc.addrs[k] = acc.addrs[k] || { n: 1, sp: 0 };
      for (const k of st.ctx.learned.domains || []) acc.domains[k] = acc.domains[k] || { n: 1, sp: 0, a: [] };
    }
    st.acc = acc;
    st.forgot = st.forgot || { addrs: [], domains: [] };
    return acc;
  }

  function learnScored(st, spamMails, R) {
    const acc = normAcc(st);
    const fa = new Set(st.forgot.addrs), fd = new Set(st.forgot.domains);
    const ids = new Set(st.accIds || []);
    const moved = new Set(st.moved || []);
    const subj = st.subj || [];
    const baseCls = makeClassifier(R, { addrs: [], domains: [], kept: [] }, new Set());
    statsSpamFolder(st, spamMails);
    for (const m of spamMails) {
      const a = lc(m.from?.addr), d = domainOf(a);
      if (a && m.id && !moved.has(m.id) && domMatch(d, R.protectDomains) && m.whySpam !== "FILTER" && m.whySpam !== "CLEANER") {
        st.protect = st.protect || {};
        const L = (st.protect[a] = st.protect[a] || []);
        if (!L.includes(m.id)) { L.push(m.id); if (L.length > 20) L.shift(); }
      }
      if (!a || !m.id || ids.has(m.id)) continue;
      ids.add(m.id);
      if (moved.has(m.id)) continue;   // 확장프로그램이 옮긴 메일은 학습하지 않음 (KY님이 옮긴 것만)
      if (domMatch(d, R.protectDomains) || domMatch(d, R.allowDomains) || domMatch(d, R.trustedDomains || [])) continue;
      const sp = baseCls(m).cat === "spam" ? 1 : 0;
      if (!fa.has(a)) { const A = (acc.addrs[a] = acc.addrs[a] || { n: 0, sp: 0 }); A.n++; A.sp += sp; }
      const ns = normSubj(m.subject || "");
      if (ns.replace(/\s/g, "").length >= 6) subj.push(ns);
      if (!domMatch(d, R.freeMailDomains) && !domMatch(d, R.addressOnlyDomains)) {
        const r = rootDomain(d);
        if (!fd.has(r)) {
          const D = (acc.domains[r] = acc.domains[r] || { n: 0, sp: 0, a: [] });
          D.n++; D.sp += sp; D.a = D.a || [];
          if (!D.a.includes(a) && D.a.length < 5) D.a.push(a);
        }
      }
    }
    st.accIds = [...ids].slice(-MAX_ACC);
    st.subj = [...new Set(subj)].slice(-3000);          // 스팸 제목 (비교용, 최근 3000개)
    for (const k of ["addrs", "domains"]) {
      const keys = Object.keys(acc[k]);
      if (keys.length > MAX_ACC) for (const x of keys.slice(0, keys.length - MAX_ACC)) delete acc[k][x];
    }
  }

  const sureAddr = (o) => o.f === 1 || (o.f !== -1 && (o.sp >= 1 || o.n >= 2));
  const sureDom = (o) => o.f === 1 || (o.f !== -1 && (o.sp >= 2 || (o.n >= 3 && (o.a || []).length >= 2) || (o.sp >= 1 && o.n >= 2)));
  function deriveLearned(st, kept, sentTo) {
    const acc = normAcc(st);
    const addrs = [], addrsU = [], domains = [], domainsU = [];
    for (const [a, o] of Object.entries(acc.addrs)) {
      if (kept.has(a) || sentTo.has(a)) continue;     // 내가 정리했거나 연락한 주소는 학습에서 제외
      (sureAddr(o) ? addrs : addrsU).push(a);
    }
    // 내가 정리했거나 연락한 주소가 있는 도메인 = 광고와 정상이 섞인 곳 → '확실'로 막지 않고 '불확실'로
    const goodRoots = new Set([...kept, ...sentTo].map((a) => rootDomain(domainOf(a))).filter(Boolean));
    for (const [d, o] of Object.entries(acc.domains)) {
      const sure = o.f === 1 ? true : o.f === -1 ? false : sureDom(o) && !goodRoots.has(d);   // 사용자가 고정한 값이 우선
      (sure ? domains : domainsU).push(d);
    }
    const protectSpam = {};
    for (const [a, L] of Object.entries(st.protect || {})) if (!kept.has(a) && !sentTo.has(a)) protectSpam[a] = (L || []).length;
    return { addrs, addrsU, domains, domainsU, kept: [...kept], score: st.score || {}, subj: st.subj || [], protectSpam };
  }

  // ---------- 주소별 판단 점수 (v1.6.0) ----------
  // st.score = { 주소: { sp: 스팸으로 판단한 횟수, ok: 정상으로 판단한 점수 } }
  function bumpScorePure(st, rows, field, by = 1) {
    st.score = st.score || {};
    for (const r of rows) {
      const a = lc(r.m.from?.addr); if (!a) continue;
      const o = (st.score[a] = st.score[a] || { sp: 0, ok: 0 });
      o[field] = (o[field] || 0) + by;
    }
    return st;
  }

  // 프로그램이 스팸메일함으로 옮긴 메일을 사용자가 되돌렸는지 → 정상 +2, 학습·스팸 주소에서 내림
  // st, R 을 직접 고치고 { n: 되돌린 수, rulesChanged } 를 돌려줌
  function detectUndoPure(st, R, mails) {
    const moved = new Set(st.moved || []), undone = new Set(st.undone || []);
    const back = mails.filter((m) => moved.has(m.id) && !undone.has(m.id) && m.folderId !== "SPAM" && m.folderId !== "TRASH");
    if (!back.length) return { n: 0, rulesChanged: false };
    st.score = st.score || {};
    const acc = normAcc(st);
    let changed = false;
    for (const m of back) {
      const a = lc(m.from?.addr);
      undone.add(m.id);
      if (!a) continue;
      const o = (st.score[a] = st.score[a] || { sp: 0, ok: 0 });
      o.ok = (o.ok || 0) + 2;
      if (acc.addrs[a]) acc.addrs[a].f = -1;                      // 학습한 주소는 '불확실'로 내림
      const before = R.blockAddresses.length;
      R.blockAddresses = R.blockAddresses.filter((x) => lc(x) !== a);   // 직접 정한 스팸 주소도 해제
      if (R.blockAddresses.length !== before) changed = true;
    }
    st.undone = [...undone].slice(-30000);
    statsBump(st, "undo", back.length);
    return { n: back.length, rulesChanged: changed };
  }

  // 분류: 이미 검사한 메일(ID 기억)은 건너뜀
  function classifyRows(R, learned, sentTo, st, mails) {
    const seen = new Set(st.seen || []);
    const cls = makeClassifier(R, learned, sentTo);
    const rows = [], judged = [];
    let fresh = 0;
    for (const m of mails) {
      if (seen.has(m.id)) continue;
      fresh++;
      if (m.folderId === "TRASH" || m.folderId === "SPAM") continue;
      const k = cls(m);
      judged.push({ m, cat: k.cat, why: k.why || (k.sure ? "신뢰·정상 발신처" : "스팸 신호 없음") });   // 정상 포함 모든 판정 (최근 판정 기록용)
      if (k.cat !== "clean") rows.push({ m, cat: k.cat, why: k.why, sel: k.cat === "spam" || !!k.pre, pre: !!k.pre });
    }
    return { rows, fresh, judged };
  }

  // ---------- IMAP 본문 점수 → '확인 필요' (v1.13.11) ----------
  // 규칙이 '정상(근거 없음)'으로 본 메일만 확인 필요로 올림. 보류 기관·신뢰 발신처·연락했거나 정리해 둔 사람은 그대로
  // auto = { high, moved } 가 있으면 자동 이동 대상(move)도 고름 (v1.15.0): 규칙도 의심한 메일은 기준점, 규칙은 정상인 메일은 더 높은 기준점(high)을 넘을 때만
  const mailKey = (addr, subj) => {
    const s = String(subj || "").normalize("NFKC").toLowerCase().replace(/[\s\u200b-\u200f\ufeff]+/g, "");
    return addr && s ? lc(addr).trim() + "|" + s : "";
  };
  function planBodyScan(R, learned, sentTo, mails, scanRows, scoreFn, threshold, self, auto) {
    const cls = makeClassifier(R, learned, sentTo), kept = new Set(learned.kept || []);
    const scan = new Map();
    for (const r of scanRows) { const k = mailKey(r.sender, r.subject); if (k) scan.set(k, [...(scan.get(k) || []), r]); }
    const out = { add: [], move: [], notes: {}, ids: [], matched: 0, suspicious: 0 };
    for (const m of mails) {
      const f = String(m.folderId || ""), addr = lc(m.from?.addr);
      if (/^(SPAM|TRASH|SENT|DRAFT|F_)/i.test(f) || !addr || addr === self) continue;
      const hits = scan.get(mailKey(addr, m.subject));
      if (!hits) continue;
      out.matched++; out.ids.push(m.id);
      if (domMatch(domainOf(addr), (R.academic && R.academic.legitDomains) || [])) continue;   // 정식 출판사·투고 시스템·대학은 본문으로 의심하지 않음
      // 같은 사람·같은 제목이 여러 통이면 가장 낮은 점수 사용 (정상 쪽으로 판단)
      const b = hits.map((h) => scoreFn(h.features, h)).sort((x, y) => x.score - y.score)[0];
      const sus = b.score >= threshold && b.spamSimilarity > b.hamSimilarity;
      const pct = Math.round(b.score * 100);
      out.notes[m.id] = `본문 점수 ${pct}점${sus ? " (스팸 쪽)" : ""}`;
      if (!sus) continue;
      out.suspicious++;
      const v = cls(m);
      if (v.sure || sentTo.has(addr) || kept.has(addr) || (auto && auto.moved.has(m.id))) continue;   // 되돌려 놓은 메일은 다시 건드리지 않음
      const undone = ((learned.score || {})[addr] || {}).ok >= 1;
      if (auto && !undone && !isKoreanName(m.from?.name || "") && (v.cat === "ask" || (v.cat === "clean" && b.score >= auto.high))) {
        out.move.push({ m, cat: "spam", why: v.cat === "ask" ? `본문도 스팸과 비슷함 (${pct}점) + ${v.why}` : `본문이 스팸과 매우 비슷함 (${pct}점)` });
        continue;
      }
      if (v.cat !== "clean") continue;
      out.add.push({ m, cat: "ask", why: `본문이 스팸과 비슷함 (${pct}점, 기준 ${Math.round(threshold * 100)}점)` });
    }
    return out;
  }

  function markSeenPure(st, mails, patch) {
    const seen = st.seen || [];
    for (const m of mails) seen.push(m.id);
    st.seen = [...new Set(seen)].slice(-30000);
    const times = mails.map((m) => m.recvTime || "").filter(Boolean).sort();
    if (times.length) {
      if (!st.newest || times[times.length - 1] > st.newest) st.newest = times[times.length - 1];
      if (!st.oldest || times[0] < st.oldest) st.oldest = times[0];
    }
    Object.assign(st, patch || {});
    return st;
  }

  function rememberMovedPure(st, ids) {
    st.moved = [...new Set([...(st.moved || []), ...ids])].slice(-30000);
    return st;
  }

  const slim = (m) => ({ id: m.id, subject: m.subject, from: { name: m.from?.name, addr: m.from?.addr }, recvTime: m.recvTime });

  // ---------- 백업 합치기 ----------
  // 합치기: 목록은 합집합, 횟수·점수는 큰 값, 그 밖에는 백업에만 있는 값을 채움
  const uniq = (a, b) => [...new Set([...(a || []), ...(b || [])])];
  function mergeAcct(cur = {}, old = {}) {
    const o = { ...old, ...cur };
    for (const k of ["seen", "moved", "undone", "accIds", "subj"]) o[k] = uniq(old[k], cur[k]).slice(-30000);
    o.forgot = { addrs: uniq(old.forgot?.addrs, cur.forgot?.addrs), domains: uniq(old.forgot?.domains, cur.forgot?.domains) };
    const mx = (A = {}, B = {}) => {
      const r = { ...A };
      for (const [k, v] of Object.entries(B)) {
        const x = r[k];
        r[k] = !x ? v : { ...x, ...v, n: Math.max(x.n || 0, v.n || 0), sp: Math.max(x.sp || 0, v.sp || 0), ok: Math.max(x.ok || 0, v.ok || 0),
          ...(x.a || v.a ? { a: uniq(x.a, v.a).slice(0, 5) } : {}), ...(x.f || v.f ? { f: v.f || x.f } : {}) };
      }
      return r;
    };
    const accO = normAcc({ acc: old.acc, ctx: old.ctx }), accC = normAcc({ acc: cur.acc, ctx: cur.ctx });
    o.acc = { addrs: mx(accO.addrs, accC.addrs), domains: mx(accO.domains, accC.domains) };
    o.score = mx(old.score, cur.score);
    if (old.protect || cur.protect) {
      o.protect = { ...(old.protect || {}) };
      for (const [a, L] of Object.entries(cur.protect || {})) o.protect[a] = uniq(o.protect[a], L).slice(-20);
    }
    if (old.fixes || cur.fixes) { const seen = new Set(); o.fixes = [...(old.fixes || []), ...(cur.fixes || [])].filter((x) => { const k = x.id + x.to + x.t; if (seen.has(k)) return false; seen.add(k); return true; }).sort((x, y) => x.t - y.t).slice(-1000); }
    if (old.stats || cur.stats) {
      const days = {};
      for (const src of [old.stats?.days || {}, cur.stats?.days || {}])
        for (const [d, v] of Object.entries(src)) { const t = (days[d] = days[d] || {}); for (const [k, n] of Object.entries(v)) t[k] = Math.max(t[k] || 0, n); }
      o.stats = { days, ids: uniq(old.stats?.ids, cur.stats?.ids).slice(-30000), backfilled: !!(old.stats?.backfilled || cur.stats?.backfilled),
        start: Math.min(old.stats?.start || Infinity, cur.stats?.start || Infinity) === Infinity ? Date.now() : Math.min(old.stats?.start || Infinity, cur.stats?.start || Infinity) };
    }
    for (const [k, v] of Object.entries({ newest: "max", oldest: "min" })) {
      const xs = [old[k], cur[k]].filter(Boolean).sort();
      if (xs.length) o[k] = v === "max" ? xs[xs.length - 1] : xs[0];
    }
    return o;
  }
  function mergeSaved(a, b) {   // a: 지금 규칙(저장 형식), b: 백업
    a = a || {}; b = b || {};
    const r = { add: {}, rm: {} };
    for (const kk of LIST_KEYS) {
      const legacy = (x) => (Array.isArray(x?.[kk]) ? x[kk] : []);
      r.add[kk] = uniq(uniq(b.add?.[kk], legacy(b)), a.add?.[kk]);
      r.rm[kk] = uniq(b.rm?.[kk], a.rm?.[kk]).filter((x) => !r.add[kk].includes(x));
    }
    r.senderNamePattern = a.senderNamePattern || b.senderNamePattern;
    return r;
  }
  function mergeItems(cur, old, limit) {   // 처리 기록·대기 목록: 메일 ID로 중복 제거
    const seenIds = new Set();
    const out = [...(cur || []), ...(old || [])].filter((x) => x?.m?.id && !seenIds.has(x.m.id) && seenIds.add(x.m.id));
    return limit ? out.slice(0, limit) : out;
  }

  // ---------- 통계 (v1.10.0) ----------
  // st.stats = { days: { "YYYYMMDD": { 항목: 수 } }, ids: [다음 메일 스팸메일함에서 센 메일 ID] }
  //  judged·spam·ask·hold·clean : 프로그램이 새 메일을 판정한 결과
  //  autoMoved                  : 프로그램이 스팸메일함으로 옮긴 수
  //  userPanel                  : KY가 패널·앱에서 직접 스팸으로 옮긴 수
  //  userDaum                   : KY가 다음 메일에서 직접 스팸으로 옮기거나 신고한 수 (whySpam=USER, 프로그램이 옮긴 것 제외)
  //  userOk                     : KY가 '확인 필요'에서 정상으로 고른 수,  undo: 프로그램이 옮긴 메일을 되돌린 수
  //  daumFilter                 : 다음 메일 자체 필터·스팸클리너가 거른 수
  const STAT_KEYS = ["judged", "spam", "ask", "hold", "clean", "autoMoved", "userPanel", "userDaum", "userOk", "undo", "daumFilter"];
  const pad2 = (n) => String(n).padStart(2, "0");
  const dayOf = (d) => `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
  function statsBump(st, field, n, day) {
    if (!n) return st;
    st.stats = st.stats || { days: {}, ids: [], start: Date.now() };
    const k = day || dayOf(new Date());
    const d = (st.stats.days[k] = st.stats.days[k] || {});
    d[field] = (d[field] || 0) + n;
    return st;
  }
  function statsJudged(st, judged, day) {
    statsBump(st, "judged", judged.length, day);
    for (const c of ["spam", "ask", "hold", "clean"]) statsBump(st, c, judged.filter((j) => j.cat === c).length, day);
    return st;
  }
  // 스팸메일함: KY가 직접 넣은 것(USER)과 다음 필터가 거른 것을 받은 날짜 기준으로 셈 (한 번만)
  function statsSpamFolder(st, spamMails) {
    st.stats = st.stats || { days: {}, ids: [], start: Date.now() };
    const ids = new Set(st.stats.ids || []), moved = new Set(st.moved || []);
    for (const m of spamMails) {
      if (!m.id || ids.has(m.id) || moved.has(m.id)) continue;
      const w = m.whySpam;
      const field = w === "USER" ? "userDaum" : (w === "FILTER" || w === "CLEANER") ? "daumFilter" : null;
      if (!field) continue;
      ids.add(m.id);
      statsBump(st, field, 1, (m.recvTime || "").slice(0, 8) || undefined);
    }
    st.stats.ids = [...ids].slice(-30000);
    return st;
  }
  // 예전 처리 기록(dsc_log)에서 자동/직접 이동 수를 한 번 채워 넣음
  function statsBackfillLog(st, log) {
    st.stats = st.stats || { days: {}, ids: [], start: Date.now() };
    if (st.stats.backfilled) return st;
    const start = st.stats.start || Date.now();
    for (const x of log || []) {
      if (!x || !x.t || x.t >= start) continue;      // 통계를 세기 시작한 뒤의 기록은 이미 셌음
      const field = /자동/.test(x.how || "") ? "autoMoved" : /직접/.test(x.how || "") ? "userPanel" : null;
      if (field) statsBump(st, field, 1, dayOf(new Date(x.t)));
    }
    st.stats.backfilled = true;
    return st;
  }
  // 최근 days일과 전체 합계
  function statsSummary(st, days) {
    const all = {}, recent = {};
    for (const k of STAT_KEYS) { all[k] = 0; recent[k] = 0; }
    const from = dayOf(new Date(Date.now() - ((days || 30) - 1) * 86400000));
    let first = "";
    for (const [day, d] of Object.entries((st.stats && st.stats.days) || {})) {
      if (!first || day < first) first = day;
      for (const k of STAT_KEYS) { all[k] += d[k] || 0; if (day >= from) recent[k] += d[k] || 0; }
    }
    return { recent, all, from, first };
  }


  // ---------- 판정 직접 고치기 (v1.16.4) ----------
  // 최근 판정에서 KY님이 고친 판정은 보통 학습보다 무겁게 반영:
  //  · 주소: 스팸/정상 주소 목록에 직접 넣음 (학습보다 우선) + 주소 점수 ±2 (패널에서 옮기기·숨기기는 ±1)
  //  · 도메인: 스팸으로 고치면 도메인 학습에 스팸 2회분, 정상으로 고치면 그 도메인을 '확실'에서 '불확실'로 내림
  //  st·R 을 직접 고치고 { st, R } 를 돌려줌
  const FIX_W = 2;
  function correctPure(st, R, m, to) {
    const a = lc(m?.from?.addr), d = domainOf(a);
    if (!a || !["spam", "ham"].includes(to)) return { st, R };
    R.blockAddresses = R.blockAddresses.filter((x) => lc(x) !== a);
    R.allowAddresses = R.allowAddresses.filter((x) => lc(x) !== a);
    (to === "spam" ? R.blockAddresses : R.allowAddresses).push(a);
    st.score = st.score || {};
    const sc = (st.score[a] = st.score[a] || { sp: 0, ok: 0 });
    const acc = normAcc(st);
    st.forgot = st.forgot || { addrs: [], domains: [] };
    const root = rootDomain(d);
    const domOk = root && !domMatch(d, R.freeMailDomains || []) && !domMatch(d, R.addressOnlyDomains || []) &&
      !domMatch(d, R.protectDomains || []) && !domMatch(d, R.trustedDomains || []);
    if (to === "spam") {
      sc.sp = (sc.sp || 0) + FIX_W; sc.ok = 0;
      acc.addrs[a] = Object.assign(acc.addrs[a] || { n: 0, sp: 0 }, { f: 1 });
      acc.addrs[a].n += FIX_W; acc.addrs[a].sp += FIX_W;
      if (domOk) {
        const D = (acc.domains[root] = acc.domains[root] || { n: 0, sp: 0, a: [] });
        D.n += FIX_W; D.sp += FIX_W; D.a = D.a || []; if (!D.a.includes(a) && D.a.length < 5) D.a.push(a);
        st.forgot.domains = (st.forgot.domains || []).filter((x) => x !== root);
      }
      st.forgot.addrs = (st.forgot.addrs || []).filter((x) => x !== a);
    } else {
      sc.ok = (sc.ok || 0) + FIX_W; sc.sp = 0;
      if (acc.addrs[a]) acc.addrs[a].f = -1;
      if (root && acc.domains[root]) acc.domains[root].f = -1;   // 정상 메일이 섞인 도메인 → 바로 스팸 대신 확인 필요
      st.undone = uniq(st.undone, [m.id]).slice(-5000);
    }
    st.fixes = [...(st.fixes || []), { id: m.id, a, to, t: Date.now() }].slice(-1000);
    return { st, R };
  }

  G.DSC_CORE = {
    DEF, LIST_KEYS, rulesFromSaved, savedFromRules,
    lc, domainOf, domMatch, rootDomain, isKoreanName, normSubj, makeAcademic, makeCombo, makeClassifier, learnFromSpam,
    MAX_ACC, normAcc, learnScored, sureAddr, sureDom, deriveLearned, mailKey, planBodyScan,
    bumpScorePure, detectUndoPure, classifyRows, markSeenPure, rememberMovedPure, slim,
    STAT_KEYS, statsBump, statsJudged, statsSpamFolder, statsBackfillLog, statsSummary,
    uniq, mergeAcct, mergeSaved, mergeItems, FIX_W, correctPure,
  };
})(typeof window !== "undefined" ? window : globalThis);
