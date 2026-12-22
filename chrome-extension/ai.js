/* Daum Spam Cleaner AI v0.7.0
 * Local-only feature extraction and feedback learning. No network calls.
 * Body content is converted to compact features; raw body is never persisted.
 * Scores are similarity/risk indices, not calibrated probabilities.
 */
(function (G) {
  'use strict';
  const EXAMPLES = Array.isArray(G.DSC_AI_EXAMPLES) ? G.DSC_AI_EXAMPLES : [];
  let FEEDBACK = [];
  const norm = (s) => String(s == null ? '' : s).toLowerCase().normalize('NFKC')
    .replace(/[\u200b-\u200f\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  const splitEmail = (s) => { const v=norm(s), at=v.lastIndexOf('@'); return at>0&&at<v.length-1?{full:v,local:v.slice(0,at),domain:v.slice(at+1)}:{full:v,local:'',domain:''}; };
  function grams(value,n=3){const s=norm(value);if(!s)return new Map();const t=' '+s+' ',o=new Map();for(let i=0;i<=t.length-n;i++){const g=t.slice(i,i+n);o.set(g,(o.get(g)||0)+1);}return o;}
  function cosine(a,b){if(!a.size||!b.size)return 0;let dot=0,aa=0,bb=0;for(const v of a.values())aa+=v*v;for(const v of b.values())bb+=v*v;for(const [k,v] of a)dot+=v*(b.get(k)||0);return aa&&bb?dot/Math.sqrt(aa*bb):0;}
  const baseCache=EXAMPLES.map(e=>{const em=splitEmail(e.senderEmail);return{subject:grams(e.subject),name:grams(e.senderName),local:grams(em.local),email:em.full,domain:em.domain};});
  const SPAM_TERMS=['unsubscribe','opt out','limited time','special offer','exclusive offer','click here','claim now','act now','free gift','discount','promotion','dear dr','dear professor','submit your manuscript','call for papers','editorial board','special issue','invitation to publish','publish your','conference invitation','speaker invitation','manuscript submission','open access','article processing charge','wire transfer','password','verify your account','account suspended','立即','무료','특가','할인','한정','당첨','수신거부','투고','논문 제출','초청','편집위원','특별호','학술대회','비밀번호 확인','계정 확인','결제'];
  const PHISH_TERMS=['verify your account','password reset','account suspended','unusual activity','confirm your identity','payment failed','invoice overdue','security alert','login immediately','비밀번호 확인','계정 정지','본인 인증','결제 오류','보안 경고'];
  const ACADEMIC_TERMS=['submit your manuscript','call for papers','editorial board','special issue','invitation to publish','publish your research','guest editor','speaker invitation','conference invitation','논문 투고','원고 제출','편집위원','특별호','학술대회 초청','발표 초청'];
  const AD_TERMS=['special offer','limited time','discount','sale','free gift','buy now','shop now','promotion','unsubscribe','특가','할인','무료 증정','구매하기','이벤트','광고'];
  function extractBodyFeatures(body, html=''){
    const raw=String(body||'').slice(0,120000), text=norm(raw.replace(/https?:\/\/\S+/gi,' ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,' '));
    const tokens=(text.match(/[a-z0-9가-힣]{2,}/g)||[]).filter(x=>x.length<=40);
    const freq=new Map();for(const t of tokens)freq.set(t,(freq.get(t)||0)+1);
    const topTokens=[...freq].sort((a,b)=>b[1]-a[1]).slice(0,180).map(x=>x[0]);
    const urls=[...String(html||body||'').matchAll(/https?:\/\/[^\s"'<>]+/gi)].map(x=>x[0].replace(/[),.;]+$/,'')).slice(0,100);
    const domains=[...new Set(urls.map(u=>{try{return new URL(u).hostname.toLowerCase().replace(/^www\./,'')}catch{return''}}).filter(Boolean))].slice(0,60);
    const count=(arr)=>arr.reduce((n,k)=>n+(text.includes(k)?1:0),0);
    const linkCount=(String(html).match(/<a\b/gi)||[]).length;
    const imageCount=(String(html).match(/<img\b/gi)||[]).length;
    const hiddenCount=(String(html).match(/display\s*:\s*none|visibility\s*:\s*hidden/gi)||[]).length;
    const features={tokens:topTokens,domains,termHits:{spam:count(SPAM_TERMS),phish:count(PHISH_TERMS),academic:count(ACADEMIC_TERMS),advertising:count(AD_TERMS)},length:text.length,urlCount:urls.length,linkCount,imageCount,hiddenCount,hasUnsubscribe:/unsubscribe|수신거부/i.test(text),hasMoney:/\$\s?\d|\d+\s?(usd|won|원|eur)/i.test(text),language:/[가-힣]/.test(text)?'ko':'other'};
    return features;
  }
  const setSim=(a,b)=>{const A=new Set(a||[]),B=new Set(b||[]);if(!A.size||!B.size)return 0;let n=0;for(const x of A)if(B.has(x))n++;return n/(A.size+B.size-n);};
  function bodySimilarity(a,b){if(!a||!b)return 0;const tok=setSim(a.tokens,b.tokens),dom=setSim(a.domains,b.domains);const ta=a.termHits||{},tb=b.termHits||{};const terms=['spam','phish','academic','advertising'];let d=0;for(const k of terms)if((ta[k]>0)===(tb[k]>0))d+=1;return .72*tok+.18*dom+.10*(d/terms.length);}
  function classifyType(f){const h=f?.termHits||{};const types=[];if(h.phish>=1)types.push('phishing');if(h.academic>=1)types.push('academic_solicitation');if(h.advertising>=1||f?.hasUnsubscribe)types.push('advertising');if(!types.length&&h.spam>=2)types.push('general_spam');return types;}
  // ---------- 본문 학습 저장·비교 (v1.13.11) ----------
  const IMAP_CAP=1500, KEYS4=['spam','phish','academic','advertising'];
  const hasF=(e)=>!!(e&&e.features&&Array.isArray(e.features.tokens)&&e.features.termHits);
  // IMAP 학습분 정리: 같은 메일은 나중에 학습한 것만, 스팸·정상 자리를 반반으로 나누고(남는 자리는 서로 양보) 최신 메일부터 남김
  function balanceImap(rows,cap=IMAP_CAP){
    const by=new Map();
    for(const r of rows){const o=by.get(r.fp);if(!o||(r.at||0)>=(o.at||0))by.set(r.fp,r);}
    const newest=(l)=>[...by.values()].filter(r=>r.label===l).sort((a,b)=>(b.date||0)-(a.date||0)||(b.uid||0)-(a.uid||0));
    const S=newest('spam'),H=newest('ham'),half=Math.floor(cap/2);
    const nS=Math.min(S.length,Math.max(half,cap-H.length)),nH=Math.min(H.length,cap-nS);
    return [...S.slice(0,nS),...H.slice(0,nH)];
  }
  // 직접 고른 판정이 IMAP 학습보다 우선. 직접 판정에 본문 특징이 없으면 IMAP에서 얻은 특징만 빌려 씀
  function combineFeedback(manual,imap){
    const im=new Map((imap||[]).map(r=>[r.fp,r])),out=[];
    for(const r of manual||[]){
      const x=im.get(r.fp);
      if(x&&r.source==='auto')continue;
      if(x)im.delete(r.fp);
      out.push(!r.features&&x?{...r,features:x.features}:r);
    }
    return [...im.values(),...out];
  }
  // 단어 → 사례 색인: 사례가 많아도 빠르게, bodySimilarity와 같은 값을 계산
  function buildIndex(rows){
    const ex=rows.filter(hasF).map(e=>({e,t:new Set(e.features.tokens),d:new Set(e.features.domains||[])}));
    const post=(k)=>{const m=new Map();ex.forEach((x,i)=>{for(const v of x[k]){const a=m.get(v);if(a)a.push(i);else m.set(v,[i]);}});return m;};
    const T=post('t'),D=post('d');
    const hit=(m,set)=>{const c=new Uint16Array(ex.length);for(const v of set)for(const i of m.get(v)||[])c[i]++;return c;};
    return{nSpam:ex.filter(x=>x.e.label==='spam').length,nHam:ex.filter(x=>x.e.label==='ham').length,
      query(f,skip){
        const qt=new Set(f.tokens||[]),qd=new Set(f.domains||[]),ct=hit(T,qt),cd=hit(D,qd),h=f.termHits||{};
        let spam=0,ham=0;
        ex.forEach((x,i)=>{
          if(skip&&skip(x.e))return;
          const g=x.e.features.termHits;let d=0;for(const k of KEYS4)if((h[k]>0)===(g[k]>0))d++;
          const s=(.72*(ct[i]?ct[i]/(qt.size+x.t.size-ct[i]):0)+.18*(cd[i]?cd[i]/(qd.size+x.d.size-cd[i]):0)+.10*d/4)*(x.e.weight||1);
          if(x.e.label==='spam')spam=Math.max(spam,s);else if(x.e.label==='ham')ham=Math.max(ham,s);
        });
        return{spam,ham};
      }};
  }
  let INDEX=buildIndex([]);
  function setFeedback(rows){FEEDBACK=Array.isArray(rows)?rows:[];INDEX=buildIndex(FEEDBACK);}
  const ruleRiskOf=(f)=>Math.min(1,(f.termHits.spam*.08+f.termHits.phish*.22+f.termHits.academic*.15+f.termHits.advertising*.12+(f.urlCount>=5?.08:0)+(f.hiddenCount>=1?.08:0)));
  const blend=(sp,hm,risk)=>Math.max(risk*.45,Math.max(0,Math.min(1,.5+.5*(sp-hm)))*.75+risk*.25);
  // 기준점 자동 계산: 학습한 메일을 하나씩 빼고(같은 보낸 사람도 제외) 다시 맞혀 보고, 정상 메일의 99%가 걸리지 않는 점수로 정함
  const MIN_EACH=20;
  function calibrate(maxEach=300){
    const pick=(l)=>{const a=FEEDBACK.filter(e=>e.label===l&&hasF(e));if(a.length<=maxEach)return a;const st=a.length/maxEach;return Array.from({length:maxEach},(_,i)=>a[Math.floor(i*st)]);};
    const S=pick('spam'),H=pick('ham');
    if(S.length<MIN_EACH||H.length<MIN_EACH)return{ready:false,spam:INDEX.nSpam,ham:INDEX.nHam,need:MIN_EACH};
    const run=(e)=>{const q=INDEX.query(e.features,(x)=>x===e||x.fp===e.fp||(!!e.sender&&x.sender===e.sender));return{s:blend(q.spam,q.ham,ruleRiskOf(e.features)),up:q.spam>q.ham};};
    const rs=S.map(run),rh=H.map(run);
    const hs=rh.filter(x=>x.up).map(x=>x.s).sort((a,b)=>b-a),allow=Math.floor(H.length*.01);
    const threshold=Math.max(.45,hs.length>allow?hs[allow]+.0001:0);
    const rate=(a)=>a.filter(x=>x.up&&x.s>=threshold).length/a.length;
    return{ready:true,threshold,catchRate:rate(rs),falseRate:rate(rh),spam:INDEX.nSpam,ham:INDEX.nHam,tested:S.length+H.length};
  }
  function score(message){
    const from=message?.from||{},email=splitEmail(from.addr),q={subject:grams(message?.subject),name:grams(from.name),local:grams(email.local)};
    let best={score:0,subject:0,name:0,local:0,exactAddress:false,sameDomain:false,matchedExample:-1};
    for(let i=0;i<baseCache.length;i++){const x=baseCache[i],s=cosine(q.subject,x.subject),n=cosine(q.name,x.name),l=cosine(q.local,x.local),exact=!!email.full&&email.full===x.email,same=!!email.domain&&email.domain===x.domain;const total=Math.min(1,.55*s+.15*n+.10*l+(exact?.4:0)+(same&&!exact?.1:0));if(total>best.score)best={score:total,subject:s,name:n,local:l,exactAddress:exact,sameDomain:same,matchedExample:i};}
    const level=best.score>=.78?'high':best.score>=.58?'review':best.score>=.30?'weak':'none';
    return{version:'0.7.0',mode:'shadow',score:+best.score.toFixed(4),level,similarity:{subject:+best.subject.toFixed(3),senderName:+best.name.toFixed(3),senderLocalPart:+best.local.toFixed(3)},exactAddress:best.exactAddress,sameDomain:best.sameDomain,matchedExample:best.matchedExample};
  }
  function scoreBody(message, features){
    if(!features)return{available:false,score:0,types:[]};
    const q=INDEX.query(features),spamBest=q.spam,hamBest=q.ham,spamN=INDEX.nSpam,hamN=INDEX.nHam;
    const types=classifyType(features);const ruleRisk=ruleRiskOf(features);
    const raw=spamN&&hamN?blend(spamBest,hamBest,ruleRisk):ruleRisk;
    return{available:true,score:+raw.toFixed(4),spamSimilarity:+spamBest.toFixed(3),hamSimilarity:+hamBest.toFixed(3),spamExamples:spamN,hamExamples:hamN,types,ruleRisk:+ruleRisk.toFixed(3)};
  }
  G.DSC_AI={score,extractBodyFeatures,scoreBody,bodySimilarity,classifyType,setFeedback,balanceImap,combineFeedback,calibrate,get trainingCount(){return baseCache.length;},get feedbackCount(){return FEEDBACK.length;},mode:'shadow',version:'0.7.0'};
})(typeof window!=='undefined'?window:globalThis);
