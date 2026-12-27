// 공통 판정·학습(core.js)과 앱 연결(glue.js) 시험 — CI에서 APK 빌드 전에 실행
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
global.window = globalThis;
for (const f of ["chrome-extension/rules.js", "chrome-extension/core.js", "app/src/main/assets/glue.js"])
  (0, eval)(fs.readFileSync(path.join(root, f), "utf8"));
const C = window.DSC_CORE;
let fail = 0;
const ok = (cond, msg) => { console.log((cond ? "OK  " : "FAIL") + " " + msg); if (!cond) fail++; };
const M = (id, n, a, s, f = "INBOX") => ({ id, folderId: f, recvTime: "20261210120000", from: { name: n, addr: a }, subject: s });

// 1) 판정
const R = C.rulesFromSaved({});
const st = {};
C.learnScored(st, [M("s1", "", "x@y.com", "Dosimetric parameter determination for cervical brachytherapy", "SPAM"),
  M("s2", "A", "a1@bulk.net", "hi", "SPAM"), M("s3", "B", "a2@bulk.net", "hi", "SPAM"), M("s4", "C", "a3@bulk.net", "hi", "SPAM"),
  M("s5", "Kim Lee", "twice@plain.com", "hello", "SPAM"), M("s6", "Kim Lee", "twice@plain.com", "hello again", "SPAM")], R);
const L = C.deriveLearned(st, new Set(["colleague@hospital.com", "no-reply@koreanair.com"]), new Set(["kim@naver.com"]));
L.score = { "promo@snubh.org": { sp: 3, ok: 0 }, "notice@snubh.org": { sp: 0, ok: 2 }, "deals@shop.com": { sp: 0, ok: 2 } };
const c = C.makeClassifier(R, L, new Set(["kim@naver.com"]));
const cases = [
  ["", '"-확실상담-"@nuyxbwb.gmvesm', "🏜🚗 현장공개 안전 결제 시스템, 기회를 잡으세요", "spam"],
  ["가 예돈", "x@abc.com", "◆◆정품비아그라 1+1 / 당일발송", "spam"],
  ["김철수", "kim2@naver.com", "다음주 회의 일정 문의", "ask"],
  ["김철수", "kim@naver.com", "회의", "clean"],
  ["우지연", "02998@snuh.org", "정례회의 안건", "hold"],
  ["홍보팀", "promo@snubh.org", "홍보", "spam"],
  ["교육팀", "notice@snubh.org", "공지", "clean"],
  ["대한암학회", "cancer@cancer.or.kr", "학술대회 초록접수", "clean"],
  ["Journal Editorial Office", "editor@journoa.com", "Invitation to join our Editorial Board - Eom KY", "spam"],
  ["ASCO Annual Meeting", "info@omicsonline.org", "Invitation to summit", "spam"],
  ["Therapeutic Advances", "onbehalfof@manuscriptcentral.com", "Invitation to peer review article", "clean"],
  ["Amelia", "cancer@scienresoap.com", "Dosimetric parameter determination for cervical brachytherapy", "ask"],
  ["Z", "b9@bulk.net", "yo", "spam"],
  ["Kim Lee", "twice@plain.com", "new", "spam"],
  ["Korean Air Sky", "no-reply@koreanair.com", "[대한항공] 마일리지 사용 내역 안내", "clean"],
  ["Promo", "deals@shop.com", "(광고) 특가", "ask"],
  ["Promo", "deals@ab3x9kqz.com", "🔥 Limited offer: save 50% today", "spam"],
  ["Newsletter", "news@company.com", "이번 주 소식", "clean"],
];
for (const [n, a, s, exp] of cases) { const v = c(M("t", n, a, s)); ok(v.cat === exp, `${a} → ${v.cat} (기대 ${exp}) ${v.why || ""}`); }

// 2) 앱 연결(glue.js): Android.input() 흉내
const call = (op, input) => { window.Android = { input: () => JSON.stringify(input) }; const r = JSON.parse(window.DSC_APP(op)); if (!r.ok) throw new Error(r.error); return r.v; };
let s2 = call("learn", { saved: {}, st: {}, spamMails: [M("q1", "", "spam@bad.info", "Call for Papers", "SPAM")] });
ok(s2.acc && s2.acc.addrs["spam@bad.info"], "glue learn: 주소 학습");
const cl = call("classify", { saved: {}, st: s2, kept: [], sentTo: [], mails: [M("n1", "Editorial", "editor@newjournal.info", "Submit your manuscript - special issue")] });
ok(cl.rows.length === 1 && cl.rows[0].cat === "spam" && cl.rows[0].m.from.addr, "glue classify: 스팸 판정, slim 메일");
const clAll = call("classify", { saved: {}, st: s2, kept: [], sentTo: [], mails: [M("j1", "Editorial", "editor@newjournal.info", "Submit your manuscript"), M("j2", "Newsletter", "news@company.com", "이번 주 소식")] });
ok(clAll.judged.length === 2 && clAll.judged.some((j) => j.cat === "clean" && j.why), "glue classify: 정상 포함 모든 판정 기록(judged)");
s2 = call("markSeen", { st: s2, mails: [M("n1", "", "", "")], patch: { oldestOff: 3 } });
ok(s2.seen.includes("n1") && s2.oldestOff === 3, "glue markSeen");
const cl2 = call("classify", { saved: {}, st: s2, kept: [], sentTo: [], mails: [M("n1", "Editorial", "editor@newjournal.info", "Submit your manuscript")] });
ok(cl2.rows.length === 0 && cl2.fresh === 0, "glue classify: 검사한 메일은 건너뜀");
s2 = call("moved", { st: s2, ids: ["n9"] });
const un = call("undo", { saved: { add: { blockAddresses: ["back@x.com"] }, rm: {} }, st: s2, mails: [M("n9", "", "back@x.com", "", "INBOX")] });
ok(un.n === 1 && un.st.score["back@x.com"].ok === 2 && !un.saved.add.blockAddresses.includes("back@x.com"), "glue undo: 되돌림 감지 → 정상 +2, 스팸 주소 해제");
const sv = call("choice", { saved: {}, addr: "P1@naver.com", spam: false });
ok(sv.add.allowAddresses.includes("p1@naver.com"), "glue choice: 정상 주소로 기억");
const mg = call("mergeBackup", { cur: { "dsc_acct_a@daum.net": { acc: { addrs: { "x@y.com": { n: 1, sp: 0 } }, domains: {} } } },
  old: { "dsc_acct_a@daum.net": { acc: { addrs: { "x@y.com": { n: 3, sp: 1 }, "old@z.com": { n: 1, sp: 0 } }, domains: {} } }, "dsc_rules_v1": { add: { blockAddresses: ["m@b.com"] }, rm: {} } } });
ok(mg["dsc_acct_a@daum.net"].acc.addrs["x@y.com"].n === 3 && mg["dsc_acct_a@daum.net"].acc.addrs["old@z.com"] && mg["dsc_rules_v1"].add.blockAddresses.includes("m@b.com"), "glue mergeBackup: PC 백업 합치기");
// 통계
let sx = call("statsJudged", { st: {}, judged: [{ cat: "spam" }, { cat: "clean" }, { cat: "clean" }] });
sx = call("statsBump", { st: sx, field: "autoMoved", n: 1 });
const todayLog = [{ t: Date.now() - 40 * 86400000, how: "자동", m: { id: "z" } }];
sx.stats.start = Date.now() - 1000;
const sm = call("statsSummary", { st: sx, log: todayLog, days: 30 }).summary;
ok(sm.recent.judged === 3 && sm.recent.clean === 2 && sm.recent.autoMoved === 1 && sm.all.autoMoved === 2, "glue stats: 판정·이동 집계, 예전 기록은 전체에만");
const sf = window.DSC_CORE.statsSpamFolder({ moved: ["p1"] }, [{ id: "p1", whySpam: "USER", recvTime: "20261210120000" }, { id: "p2", whySpam: "USER", recvTime: "20261210120000" }, { id: "p3", whySpam: "FILTER", recvTime: "20261210120000" }, { id: "p2", whySpam: "USER", recvTime: "20261210120000" }]);
ok(sf.stats.days["20261210"].userDaum === 1 && sf.stats.days["20261210"].daumFilter === 1, "stats: 다음 메일 직접(프로그램이 옮긴 것·중복 제외)·필터 구분");
const lr = call("learned", { st: s2 });
ok(Array.isArray(lr.addrs) && Array.isArray(lr.domainsU), "glue learned");


// v1.16.3: 보류 기관이라도 직접 스팸으로 2번 이상 옮긴 주소는 바로 스팸 (정리 폴더·보낸 사람·정상 처리는 제외)
{
  const R = C.rulesFromSaved({});
  const st = {};
  const sm = (id, a, why = "USER") => ({ id, folderId: "SPAM", whySpam: why, from: { addr: a, name: "공지" }, subject: "[교육] 모집 안내 " + id, recvTime: "20261215000000" });
  C.learnScored(st, [sm("p1", "igsr2990@snu.ac.kr"), sm("p2", "igsr2990@snu.ac.kr"), sm("p3", "once@snu.ac.kr"),
                     sm("p4", "colleague@snubh.org"), sm("p5", "colleague@snubh.org"), sm("p6", "filter@snu.ac.kr", "FILTER"), sm("p7", "filter@snu.ac.kr", "FILTER")], R);
  C.learnScored(st, [sm("p1", "igsr2990@snu.ac.kr")], R);   // 같은 메일 다시 학습해도 두 번 세지 않음
  const kept = new Set(["colleague@snubh.org"]);
  const L = C.deriveLearned(st, kept, new Set());
  const cls = C.makeClassifier(R, L, new Set());
  const m = (a) => cls({ id: "x", subject: "[기타] 행사 안내", from: { addr: a, name: "공지" } });
  ok(m("igsr2990@snu.ac.kr").cat === "spam", "보류 기관: 직접 2번 옮긴 주소 → 스팸 (" + m("igsr2990@snu.ac.kr").why + ")");
  ok(m("once@snu.ac.kr").cat === "hold", "보류 기관: 1번만 옮긴 주소 → 보류");
  ok(m("colleague@snubh.org").cat === "hold", "보류 기관: 정리 폴더에 둔 사람은 옮긴 적 있어도 보류");
  ok(m("filter@snu.ac.kr").cat === "hold", "보류 기관: 다음 자체 필터가 옮긴 것은 세지 않음");
  st.score = { "igsr2990@snu.ac.kr": { sp: 0, ok: 1 } };
  const c2 = C.makeClassifier(R, C.deriveLearned(st, kept, new Set()), new Set());
  ok(c2({ id: "y", subject: "[기타]", from: { addr: "igsr2990@snu.ac.kr", name: "공지" } }).cat !== "spam", "보류 기관: 정상 처리(되돌림)한 적 있으면 스팸으로 보내지 않음");
  const mg = C.mergeAcct({ protect: { "a@snu.ac.kr": ["1"] } }, { protect: { "a@snu.ac.kr": ["2"], "b@snu.ac.kr": ["3"] } });
  ok(mg.protect["a@snu.ac.kr"].length === 2 && mg.protect["b@snu.ac.kr"].length === 1, "백업 합치기: 직접 옮긴 기록도 합침");
}

// v1.16.4: 최근 판정에서 직접 고침 → 주소 목록·점수·학습에 무겁게 반영
{
  const R = C.rulesFromSaved({});
  const st = {};
  const L0 = () => C.deriveLearned(st, new Set(), new Set());
  const cls = () => C.makeClassifier(R, L0(), new Set());
  const ad = { id: "f1", subject: "Quarterly update", from: { addr: "news@vendor-mail.com", name: "Vendor" } };
  ok(cls()(ad).cat !== "spam", "고치기 전: 업체 메일은 스팸 아님");
  C.correctPure(st, R, ad, "spam");
  ok(cls()(ad).cat === "spam" && R.blockAddresses.includes("news@vendor-mail.com"), "스팸으로 고침 → 그 주소는 바로 스팸");
  ok(st.score["news@vendor-mail.com"].sp === C.FIX_W, "스팸으로 고침 → 점수 +" + C.FIX_W + " (보통의 2배)");
  ok(L0().domains.includes("vendor-mail.com"), "스팸으로 고침 → 도메인도 '확실'로 학습");
  const other = { id: "f2", subject: "Hello", from: { addr: "sales@vendor-mail.com", name: "Vendor" } };
  ok(cls()(other).cat === "spam", "같은 도메인의 다른 주소도 스팸");
  C.correctPure(st, R, other, "ham");
  ok(cls()(other).cat === "clean" && !R.blockAddresses.includes("sales@vendor-mail.com"), "정상으로 고침 → 그 주소는 정상");
  ok(!L0().domains.includes("vendor-mail.com") && L0().domainsU.includes("vendor-mail.com"), "정상으로 고침 → 도메인은 '불확실'로 내려감");
  ok(cls()(ad).cat === "spam", "먼저 스팸으로 고친 주소는 그대로 스팸");
  const snu = { id: "f3", subject: "[기타] 안내", from: { addr: "notice@snu.ac.kr", name: "공지" } };
  C.correctPure(st, R, snu, "spam");
  ok(cls()(snu).cat === "spam" && !L0().domains.includes("snu.ac.kr"), "보류 기관 주소를 스팸으로 고침 → 그 주소만 스팸, 기관 도메인은 막지 않음");
  ok((st.fixes || []).length === 3, "고친 기록 3건");
  // 앱 glue
  const g = call("correct", { saved: {}, st: {}, m: ad, to: "spam" });
  ok(g.saved && g.st.score["news@vendor-mail.com"].sp === C.FIX_W, "glue correct");
}

// 버전: PC 확장프로그램과 휴대폰 앱은 같은 번호를 씀
const extVer = JSON.parse(fs.readFileSync(path.join(root, "chrome-extension/manifest.json"), "utf8")).version;
const appVer = (fs.readFileSync(path.join(root, "app/build.gradle.kts"), "utf8").match(/versionName = "([^"]+)"/) || [])[1];
ok(extVer === appVer, `버전 일치: PC ${extVer} · 앱 ${appVer}`);

console.log(fail ? `\n${fail}개 실패` : "\n모두 통과");
process.exit(fail ? 1 : 0);
