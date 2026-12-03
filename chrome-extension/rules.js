// 기본 규칙 (KY 스팸 캡처 + 스팸메일함 분석에서 추출)
// 실행 중에는 스팸메일함 주소를 자동으로 학습하고, 패널의 [규칙 관리]에서 추가·수정할 수 있습니다.
window.DSC_DEFAULT_RULES = {
  // 보류: 바로 지우지 않고 '보류' 목록에만 표시 (도메인 끝부분 일치)
  protectDomains: [
    "snubh.org",      // 분당서울대학교병원
    "snuh.org",       // 서울대학교병원
    "snu.ac.kr",      // 서울대학교 (하위 도메인 포함)
    "go.kr",          // 관공서
    "korea.kr",       // 정부 공무원 메일
    "mil.kr"
  ],
  // 보낸 사람 이름에 이 단어가 있으면 보류
  protectNameWords: ["서울대", "분당서울대", "서울대학교병원", "분당서울대학교병원"],

  // 스팸 도메인 (도메인 끝부분 일치 → 하위 도메인까지 포함)
  blockDomains: [
    "appstory.co.kr", "directvpublications.org", "clinicalcaserpt.com", "aphotosolution.com",
    "thatsmycandy.com", "jjghepend.com", "onlinescientificresearch.info", "wmjournals.com",
    "vapexcarbs.com", "americanjcasereports.info", "avicolaelreparo.com", "ralivingusa.com",
    "rebook.kr", "jclinmedimg.com", "ebook-cancerdrugs.org", "basopenac.net",
    "clinicalcasesdaily.com", "biomedres.co", "anncasesj.info", "intpubcases.info",
    "arxivia.ai", "casespubsite.net", "medicalcaserep.info", "genonlab.com",
    "rpcpublishers.com", "noodly.shop", "no-5.shop", "nichinansosai.shop",
    "journalrobotics.info", "globalhealthmeetings.com", "aisapacific-pub.com"
  ],
  // 스팸 주소 (정확히 일치). gmail 같은 공용 메일은 도메인이 아니라 주소로만 막습니다.
  blockAddresses: [
    "editor.megajournalofsurgery@gmail.com"
  ],
  // 정상으로 확정한 주소/도메인 (항상 통과)
  allowAddresses: [],
  allowDomains: [],

  // 제목 패턴 (정규식, 대소문자 무시)
  subjectPatterns: [
    "정품\\s*비아그라|비아그라|시알리스|씨알리스|정력|발기|비밀\\s*배송|당일\\s*(발송|출발|출고)|오늘\\s*(출발|발송)|모든\\s*제품\\s*1\\+1|최대\\s*성능|마감임박",
    "^\\s*\\(광고\\)|^\\s*\\[광고\\]",
    "Mega\\s*Journal|Case\\s*Reports?\\b.*(Submit|Invitation|Publication|Fee)|No\\s*(cost\\s*)?Publication\\s*(Fee|Charge)|Publication\\s*Charges?",
    "Submit\\s+Your\\s+(Manuscript|Research|Article)|Call\\s+for\\s+(Papers?|Book\\s+Chapters?)|Invitation\\s+to\\s+(Submit|Contribute)",
    "Eom\\s*K(eun)?[- ]?Y(ong)?\\s*[:|,]|Dear\\s+(Dr\\.?|Prof\\.?)\\s*(Eom|Keun)|Prof\\.?\\s*Keun-?Yong|Eom\\s*KY\\b",
    "비아\\s*씨알|정품\\s*(비아|씨알)|해외\\s*직구|직구\\s*베스트|자존심\\s*회복|활력이\\s*솟|확실한\\s*변화|인생템|건강\\s*증진|비공개\\s*상담|\\[필독\\]|\\(비밀\\)|사은품|할인점|연말\\s*특가|한정판",
    "Black\\s*Friday|Cyber\\s*(Monday|Month)|Oprah|\\d+%\\s*off|Insurance|Mortgage|Solar|\\$\\d[\\d,]*\\s*(loan|Off)"
  ],
  // 이 단어/기호가 들어간 보낸 사람 이름은 스팸 신호
  // 따옴표로 감싼 이름("-창고시리즈-", "X쉿!!~단독행사"), -로 감싼 이름, 별표·하트 등
  senderNamePattern: "^[\"'“].*[\"'”]$|^-.+-$|[★☆♥♡*~“”]|\\.\\.\\.|단독|특가|시리즈|정력|상담|확인-|\\*\\*",

  // 흔한 최상위 도메인. 여기 없는 이상한 TLD(.zpq, .pih 등)는 스팸 신호
  knownTlds: ["com","net","org","edu","gov","int","mil","biz","pro","app","dev","art","bio","med","one","new","fit","eco","kim","ltd","inc","llc","law","ngo","onl","mba","cpa","vip","asia","info","health","media","news","email","online","global","world","group","center","club"],
  // 무작위 하위 도메인이 잘 붙는 TLD
  suspiciousTlds: ["shop","xyz","top","click","buzz","rest","icu","sbs","cfd","lol","monster"],

  // 큰 출판사·기관: 스팸메일함에 있어도 도메인 전체가 아니라 그 주소만 막음 (투고·심사 메일 보호)
  addressOnlyDomains: ["wiley.com","elsevier.com","springer.com","springernature.com","nature.com","tandfonline.com","sagepub.com","oup.com","lww.com","wolterskluwer.com","bmj.com","thelancet.com","jamanetwork.com","nejm.org","astro.org","esmo.org","asco.org","ctimeetings.com","scholarone.com","editorialmanager.com","clarivate.com","google.com","microsoft.com","apple.com","amazon.com","coupang.com","kakao.com","naver.com"],

  // 공용 메일 도메인 (스팸메일함 학습 시 도메인 전체를 막지 않음)
  freeMailDomains: ["gmail.com","naver.com","daum.net","hanmail.net","kakao.com","yahoo.com","outlook.com","hotmail.com","nate.com","icloud.com","dooray.com","qq.com","163.com"]
};
