// 앱 ↔ core.js 연결 (휴대폰 앱 전용)
// 앱(Kotlin)은 Android.input() 으로 JSON 입력을 넘기고, DSC_APP(op) 의 반환 문자열(JSON)을 받습니다.
// 판정·학습 로직은 모두 chrome-extension/core.js 와 rules.js 를 그대로 씁니다.
(function (G) {
  const C = G.DSC_CORE;
  const lc = C.lc;
  const DAY = 86400000;

  function learnedFor(st, kept, sentTo) {
    return C.deriveLearned(st, new Set(kept || []), new Set(sentTo || []));
  }

  const ops = {
    // 규칙(기본값 + 사용자 변경) 전체
    rules: ({ saved }) => C.rulesFromSaved(saved),
    // 규칙 화면에서 고친 목록 → 저장 형식
    saveRules: ({ saved, lists }) => {
      const R = C.rulesFromSaved(saved);
      for (const k of Object.keys(lists || {})) if (C.LIST_KEYS.includes(k)) R[k] = lists[k];
      return C.savedFromRules(R);
    },

    // 스팸메일함 학습 (누적)
    learn: ({ saved, st, spamMails }) => { C.learnScored(st, spamMails || [], C.rulesFromSaved(saved)); return st; },

    // 되돌림(스팸해제) 감지
    undo: ({ saved, st, mails }) => {
      const R = C.rulesFromSaved(saved);
      const r = C.detectUndoPure(st, R, mails || []);
      return { st, saved: r.rulesChanged ? C.savedFromRules(R) : saved, n: r.n };
    },

    // 판정 → 스팸/확인 필요/보류 행 (메일은 slim 형태로)
    classify: ({ saved, st, kept, sentTo, mails }) => {
      const R = C.rulesFromSaved(saved);
      const L = learnedFor(st, kept, sentTo);
      const { rows, fresh, judged } = C.classifyRows(R, L, new Set(sentTo || []), st, mails || []);
      return { fresh, rows: rows.map((r) => ({ cat: r.cat, why: r.why, pre: !!r.pre, m: C.slim(r.m) })),
        judged: judged.map((j) => ({ cat: j.cat, why: j.why, m: C.slim(j.m) })) };
    },

    markSeen: ({ st, mails, patch }) => C.markSeenPure(st, mails || [], patch),
    moved: ({ st, ids }) => C.rememberMovedPure(st, ids || []),
    // 최근 판정에서 직접 고침 (v1.16.4) → 규칙·학습 둘 다 갱신
    correct: ({ saved, st, m, to }) => {
      const R = C.rulesFromSaved(saved);
      C.correctPure(st, R, m, to);
      return { st, saved: C.savedFromRules(R) };
    },
    bump: ({ st, rows, field, by }) => C.bumpScorePure(st, rows || [], field, by || 1),

    // '확인 필요'에서 고른 결과 → 스팸/정상 주소로 기억
    choice: ({ saved, addr, spam }) => {
      const R = C.rulesFromSaved(saved), a = lc(addr);
      R.blockAddresses = R.blockAddresses.filter((x) => lc(x) !== a);
      R.allowAddresses = R.allowAddresses.filter((x) => lc(x) !== a);
      (spam ? R.blockAddresses : R.allowAddresses).push(a);
      return C.savedFromRules(R);
    },

    // 규칙 화면용: 학습 목록(확실/불확실)과 점수
    learned: ({ st }) => {
      const L = learnedFor(st, [], []);
      return { addrs: L.addrs, addrsU: L.addrsU, domains: L.domains, domainsU: L.domainsU, score: st.score || {} };
    },
    // 규칙 화면에서 고친 학습 목록·점수 저장 (확장프로그램과 같은 규칙)
    saveLearned: ({ st, lists, score }) => {
      const acc = C.normAcc(st);
      const before = learnedFor(st, [], []);
      for (const k of ["addrs", "domains"]) {
        const listed = new Map();
        for (const f of [1, -1]) for (const x of (lists[k + ":" + f] || []).map(lc).filter(Boolean)) listed.set(x, f);
        const wasSure = new Set(k === "addrs" ? before.addrs : before.domains);
        for (const [x, f] of listed) {
          const o = (acc[k][x] = acc[k][x] || (k === "domains" ? { n: 0, sp: 0, a: [] } : { n: 0, sp: 0 }));
          if ((f === 1) !== wasSure.has(x)) o.f = f;
          st.forgot[k] = st.forgot[k].filter((y) => y !== x);
        }
        for (const x of Object.keys(acc[k])) if (!listed.has(x)) { delete acc[k][x]; st.forgot[k].push(x); }
        st.forgot[k] = [...new Set(st.forgot[k])].slice(-C.MAX_ACC);
      }
      if (score) st.score = score;
      return st;
    },

    // 백업 합치기 (확장프로그램 백업 파일과 같은 형식)
    mergeBackup: ({ cur, old }) => {
      const out = {};
      for (const k of Object.keys(old || {})) {
        if (k === "dsc_lock") continue;
        if (k.startsWith("dsc_acct_")) out[k] = C.mergeAcct(cur[k], old[k]);
        else if (k === "dsc_rules_v1") out[k] = C.mergeSaved(cur[k], old[k]);
        else if (k === "dsc_log" || k === "dsc_pending") out[k] = C.mergeItems(cur[k], old[k], k === "dsc_log" ? 500 : 0);
        else if (!(k in cur)) out[k] = old[k];
      }
      return out;
    },

    // 통계 (core.js 와 같은 방식)
    statsJudged: ({ st, judged }) => C.statsJudged(st, judged || []),
    statsBump: ({ st, field, n }) => C.statsBump(st, field, n || 0),
    statsSummary: ({ st, log, days }) => {
      if (!st.stats || !st.stats.backfilled) C.statsBackfillLog(st, log || []);   // 예전 처리 기록 한 번 반영
      return { st, summary: C.statsSummary(st, days || 30) };
    },

    ping: () => ({ ok: true, rules: Object.keys(C.DEF).length, day: DAY }),
  };

  G.DSC_APP = function (op) {
    try {
      const input = JSON.parse(G.Android.input());
      const fn = ops[op];
      if (!fn) throw new Error("unknown op " + op);
      return JSON.stringify({ ok: true, v: fn(input) });
    } catch (e) {
      return JSON.stringify({ ok: false, error: String(e && e.message || e) });
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
