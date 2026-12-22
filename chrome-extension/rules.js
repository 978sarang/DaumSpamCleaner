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
  // ---------- 신뢰 발신처 (v1.4.2): 학회·학술대회·유명 암 학술지 → 어떤 규칙에도 걸리지 않음 ----------
  // 도메인 (하위 도메인 포함) — [규칙 관리]에서 추가 가능
  trustedDomains: [
    // 국내 학회·학술지
    "cancer.or.kr", "kcs.or.kr", "kosro.or.kr", "ksro.or.kr", "kshno.or.kr", "korl.or.kr", "kgog.org", "gyncancer.or.kr",
    "e-roj.org", "e-crt.org", "ejgo.org", "kams.or.kr", "koreamed.org",
    // 외국 학회
    "astro.org", "estro.org", "esgo.org", "ahns.info", "sgo.org", "asco.org", "ascopubs.org", "esmo.org", "aacr.org",
    "aacrjournals.org", "nccn.org", "iaslc.org", "mascc.org", "igcs.org", "uicc.org", "jastro.or.jp", "fefaro.org",
    // 유명 암 학술지
    "redjournal.org", "thegreenjournal.com", "practicalradonc.org", "advancesradonc.org", "annalsofoncology.org",
    "thelancet.com", "jamanetwork.com", "nejm.org", "nature.com", "cell.com", "acsjournals.onlinelibrary.wiley.com", "ijgc.bmj.com"
  ],
  // 보낸 사람 이름: 국내 학회 (한글)
  trustedNameKo: "학회|학술대회|연구회|심포지엄|심포지움|연수강좌",
  // 보낸 사람 이름: 외국 학회 약칭 (대소문자 구분, 단어 단위)
  trustedNameAcronym: "\\b(ASTRO|ESTRO|ESGO|AHNS|SGO|CITOS|ECHINO|ICHINO|ASCO|ESMO|AACR|NCCN|IASLC|MASCC|IGCS|UICC|JASTRO|KROG|KGOG|FARO|KSRO|KCS)\\b",
  // 보낸 사람 이름: 학회 정식 명칭·유명 암 학술지 (대소문자 무시)
  trustedNameFull: "American Society for Radiation Oncology|European Society for Radiotherapy|European Society of Gynaecological Oncology|American Head and Neck Society|Society of Gynecologic Oncology|American Society of Clinical Oncology|European Society for Medical Oncology|American Association for Cancer Research|Head and Neck Oncology|Journal of Clinical Oncology|\\bJCO\\b|Lancet Oncology|JAMA Oncology|Annals of Oncology|Red Journal|Green Journal|International Journal of Radiation Oncology|Radiotherapy (and|&) Oncology|Practical Radiation Oncology|Advances in Radiation Oncology|Radiation Oncology Journal|Cancer Research and Treatment|Journal of Gynecologic Oncology|International Journal of Gynecological Cancer|Gynecologic Oncology|Oral Oncology|Head (&|and) Neck|Clinical Cancer Research|Cancer Discovery|Cancer Cell|CA: A Cancer Journal|Nature Reviews Clinical Oncology|New England Journal|NEJM",

  // 정상으로 확정한 주소/도메인 (항상 통과)
  allowAddresses: [],
  allowDomains: [],

  // 제목 패턴 (정규식, 대소문자 무시)
  subjectPatterns: [
    "정품\\s*비아그라|비아그라|시알리스|씨알리스|정력|발기|비밀\\s*배송|당일\\s*(발송|출발|출고)|오늘\\s*(출발|발송)|모든\\s*제품\\s*1\\+1|최대\\s*성능|마감임박",
    "^\\s*\\(광고\\)|^\\s*\\[광고\\]",
    "\\bfree\\b.{0,60}\\bwith (any )?(orders?|purchases?)\\b|\\borders? of \\$[\\d,]+",
    "Mega\\s*Journal|Case\\s*Reports?\\b.*(Submit|Invitation|Publication|Fee)|No\\s*(cost\\s*)?Publication\\s*(Fee|Charge)|Publication\\s*Charges?",
    "Submit\\s+Your\\s+(Manuscript|Research|Article)|Call\\s+for\\s+(Papers?|Book\\s+Chapters?)|Invitation\\s+to\\s+(Submit|Contribute)",
    "Eom\\s*K(eun)?[- ]?Y(ong)?\\s*[:|,]|Dear\\s+(Dr\\.?|Prof\\.?)\\s*(Eom|Keun)|Prof\\.?\\s*Keun-?Yong|Eom\\s*KY\\b",
    "비아\\s*씨알|정품\\s*(비아|씨알)|해외\\s*직구|직구\\s*베스트|자존심\\s*회복|활력이\\s*솟|확실한\\s*변화|인생템|건강\\s*증진|비공개\\s*상담|\\[필독\\]|\\(비밀\\)|사은품|할인점|연말\\s*특가|한정판",
    "Black\\s*Friday|Cyber\\s*(Monday|Month)|Oprah|\\d+%\\s*off|Insurance|Mortgage|Solar|\\$\\d[\\d,]*\\s*(loan|Off)"
  ],
  // 이 단어/기호가 들어간 보낸 사람 이름은 스팸 신호
  // 따옴표로 감싼 이름("-창고시리즈-", "X쉿!!~단독행사"), -로 감싼 이름, 별표·하트 등
  senderNamePattern: "^[\"'“].*[\"'”]$|^-.+-$|[★☆♥♡*~“”]|\\.\\.\\.|단독|특가|시리즈|정력|상담|확인-|\\*\\*",

  // ---------- 학술지 투고 권유 스팸 (v1.4) ----------
  // 학술 메일처럼 보이는 신호를 점수로 합산: 3점 이상 → 스팸, 2점 → 확인 필요
  // 단, 정식 경로(투고 시스템·출판사·학회·대학/기관), 내가 메일을 보낸 주소, 내가 폴더에 정리해 둔 주소는 제외
  academic: {
    spamScore: 3,
    askScore: 2,
    // 보낸 사람 이름 (1점)
    name: "biotec|expo\\b|forum|journal|editorial|editor|publication|publishing|publisher|case reports?|scientific|annals|archives|bulletin|research|medicine|clinical|congress|conference|summit|symposium|webinar|global|international|academic|disease|therap|sciences|biology|zoology|cancer|oncology|reports|letters|open access|review|reviewer|peer",
    // 보낸 주소·도메인 (1점)
    addr: "expo|forum|wrc|journal|jour|case|clin|pub|research|scien|editor|annal|archiv|review|congress|conf|summit|symp|acad|medic|onco|surg|meeting|global|submit|manuscript|article|peer|scholar|author|contributor|paper|event|proceed|abstract|openaccess|clinres|nursing|practise|researchers|trialect|confhub|conferencehub|edition|qikan|proposal|nanoschool|oap\\b|oap\\.",
    // 제목 (단어 하나당 1점, 최대 2점)
    subject: "welcome you|cordially invit|you are invited to attend|attending|manuscript|submission|submit|call for [\\w ]{0,15}(papers|articles|chapters|abstracts|submissions)|special issue|editorial board|article processing|\\bAPC\\b|short communication|mini[- ]?review|case report|research article|review article|eminent|esteemed|distinguished|greetings|dear (dr|prof|professor|doctor)\\.?\\s|invit|oral talk|speaker|keynote|webinar|publish|journal|editor|indexed|scopus|impact factor|volume|contribution|follow[- ]?up|revisit|gentle|kind reminder|query|your (recent |valuable |interesting )?(article|paper|publication|work|research)|researchers|early bird|open access|\\d+% off|contribut|share your|findings|registration is (live|open)|peer[- ]?review|reviewer|invitation to review|review (request|invitation)|request to review|review (a|the|this) (manuscript|article|paper)|editorial (board|team|member|committee)|join (our|the) (editorial|board|team)|board member|(associate|guest|section|academic|honorary|chief|managing) editor|editor[- ]in[- ]chief|as an? (editor|reviewer)|speaking opportunit|\\babstracts?\\b|call for papers|(research|clinical) (work|insights)|waiver|would you (like to|be (interested|available|willing))|(speaking|presenting) (at|in)\\b|speaker opportunit|your availability|international (conference|congress|summit|symposium)|join us in|research fellowship|onsite (research|fellowship)|your valuable|research paper|next research|globali[sz]e your|conference|congress|summit",
    // 제목에 내 이름/주소 ("Eom KY: ...") — 영문 제목일 때만 (2점)
    me: "eom,?\\s*k(eun)?[-. ]*y(ong)?\\b|keun[- ]?yong|978sarang|dr\\.?\\s*eom|prof\\.?\\s*eom",
    // 덜 흔한 도메인, 숫자·하이픈 많은 도메인, OA 도메인 (1점)
    oddDomain: "\\.(info|co|us|io|biz|xyz|online|site|live)$|-\\d{2,}|\\d{3,}|-.*-|oa\\.[a-z]+$|openaccess",
    // 이름난 부실(약탈적) 출판사·학회 도메인: 점수와 상관없이 바로 스팸 (하위 도메인 포함)
    predatoryDomains: [
      "wrc-china.com", "academianexus.org",
      "omicsonline.org","omicsgroup.org","longdom.org","hilarispublisher.com","scitechnol.com","imedpub.com",
      "alliedacademies.org","pulsus.com","primescholars.com","walshmedicalmedia.com","conferenceseries.com",
      "gavinpublishers.com","austinpublishinggroup.com","juniperpublishers.com","lupinepublishers.com",
      "crimsonpublishers.com","biomedres.us","medtextpublications.com","remedypublications.com",
      "heraldopenaccess.us","annexpublishers.com","avensonline.org","graphyonline.com","openaccesspub.org",
      "sciencepublishinggroup.com","scirp.org","oatext.com","meddocsonline.org","jacobspublishers.com",
      "ommegaonline.org","peertechzpublications.com","jscimedcentral.com","symbiosisonlinepublishing.com",
      "ecronicon.com","sryahwapublications.com","opastpublishers.com","auctoresonline.org","clinmedjournals.org",
      "medcraveonline.com","fortunejournals.com","scholarsresearchlibrary.com","scientificfederation.com"
    ],
    // 정식 경로: 여기서 온 메일은 투고 권유 점수를 매기지 않음
    legitDomains: [
      "editorialmanager.com","manuscriptcentral.com","scholarone.com","elsevier.com","elsevier.net","sciencedirect.com",
      "springer.com","springernature.com","nature.com","biomedcentral.com","wiley.com","tandfonline.com","taylorandfrancis.com",
      "informa.com","sagepub.com","oup.com","lww.com","wolterskluwer.com","bmj.com","thelancet.com","jamanetwork.com","nejm.org",
      "astro.org","redjournal.org","esmo.org","asco.org","aacr.org","estro.org","ctimeetings.com","ctimeetingtech.com","cureus.com",
      "nih.gov","orcid.org","clarivate.com","researchgate.net","ac.kr","or.kr","go.kr","re.kr","edu","ac.uk","gov","snubh.org","snuh.org"
    ]
  },

  // 흔한 최상위 도메인. 여기 없는 이상한 TLD(.zpq, .pih 등)는 스팸 신호
  knownTlds: ["com","net","org","edu","gov","int","mil","biz","pro","app","dev","art","bio","med","one","new","fit","eco","kim","ltd","inc","llc","law","ngo","onl","mba","cpa","vip","asia","info","health","media","news","email","online","global","world","group","center","club"],
  // ---------- 제목+주소 결합 판정 (v1.7.0) ----------
  // 주소 점수(한글·기호가 든 주소, 처음 보는 긴 도메인 끝, 무작위 문자열) + 제목 점수(이모지, 광고 단어, 스팸메일함 제목과 유사)
  // 주소 2점↑ & 제목 1점↑, 또는 주소 1점 & 제목 3점↑ → 스팸 / 주소 1점 & 제목 2점, 또는 스팸 제목과 거의 같음 → 확인 필요
  combo: {
    koAdWords: "기회|혜택|할인|반값|특가|솔루션|활력|지속력|재충전|최저가|무료|증정|사은|주문|구매|마지막|서두르|한정|단독|상담|결제|대출|보험|투자|수익|당첨|이벤트|쿠폰|적립|특별|비밀|필독|확인하세요|놓치지|인생|역전|자신감|남성|여성|건강|다이어트|부작용|정품",
    enAdWords: "\\b(deal|deals|save|saving|savings|offer|discount|free|limited|last chance|remodel(ing)?|insurance|coverage|quote|loan|debt|mortgage|solar|gift|gifts|shop|sale|bonus|exclusive|cash|earn|investors?|wealth|price|cheap|warranty|upgrade|heat|roof|window|bath(room)?|senior|seniors|lighter|gadget|kitchen|remodel|flooring|floors?|protection|security system|scientists? (reveal|discover)|doctors? (reveal|warn)|insulin|metformin|a1c|blood sugar|diabetes|vision loss|eyesight|memory|brain fog|bedtime|ritual|detox|neuropathy|belly fat|weight loss|joint pain|tinnitus|prostate|congratulations|you have won|winner|inheritance|beneficiary|looking forward to hearing)\\b",
    // 4글자 이상 도메인 끝 중 정상으로 보는 것 (여기 없으면 '처음 보는 도메인')
    longTlds: ["info","asia","name","mobi","coop","aero","jobs","travel","museum","school","academy","science","education","institute","events","today","agency","solutions","support","services","network","systems","digital","studio","design","report","reports","tech","store","life","live","team","link","page","site","space","website","cloud","software","company","foundation","university","cancer","care","clinic","doctor","hospital","healthcare","dental","surgery","training","health","media","news","email","online","global","world","group","center","club","shop","click","buzz","rest","monster"]
  },

  // 누구나 무료로 하위 주소를 만드는 동적 DNS (v1.16.0): 개인 서버용이라 정상 메일 발신에 거의 쓰이지 않음
  dynamicDns: ["serveftp.com","servepics.com","serveblog.net","servebeer.com","servehttp.com","servegame.com","servemp3.com","servequake.com","serveminecraft.net","servecounterstrike.com","servesarcasm.com","serveirc.com","serveexchange.com","servehalflife.com","servehumour.com","webhop.me","webhop.net","webhop.org","webhop.info","gotdns.ch","gotdns.org","gotdns.com","onthewifi.com","dvrcam.info","dynns.com","mysecuritycamera.org","mysecuritycamera.com","mysecuritycamera.net","hopto.me","hopto.org","nhlfan.net","zapto.org","sytes.net","ddns.net","ddns.me","myftp.org","myftp.biz","myvnc.com","no-ip.org","no-ip.biz","no-ip.info","redirectme.net","bounceme.net","freedynamicdns.net","freedynamicdns.org","dyndns.org","duckdns.org","viewdns.net","3utilities.com","blogsyte.com","ciscofreak.com","ditchyourip.com","geekgalaxy.com","point2this.com","quicksytes.com","stufftoread.com","unusualperson.com","workisboring.com","read-books.org","pgafan.net","nflfan.org","mlbfan.org","ufcfan.org","couchpotatofries.org","damnserver.com","dnsiskinky.com","dynu.net"],

  // 무작위 하위 도메인이 잘 붙는 TLD
  suspiciousTlds: ["shop","xyz","top","click","buzz","rest","icu","sbs","cfd","lol","monster"],

  // 큰 출판사·기관: 스팸메일함에 있어도 도메인 전체가 아니라 그 주소만 막음 (투고·심사 메일 보호)
  addressOnlyDomains: ["wiley.com","elsevier.com","springer.com","springernature.com","nature.com","tandfonline.com","sagepub.com","oup.com","lww.com","wolterskluwer.com","bmj.com","thelancet.com","jamanetwork.com","nejm.org","astro.org","esmo.org","asco.org","ctimeetings.com","scholarone.com","editorialmanager.com","clarivate.com","google.com","microsoft.com","apple.com","amazon.com","coupang.com","kakao.com","naver.com"],

  // 공용 메일 도메인 (스팸메일함 학습 시 도메인 전체를 막지 않음)
  freeMailDomains: ["gmail.com","naver.com","daum.net","hanmail.net","kakao.com","yahoo.com","outlook.com","hotmail.com","nate.com","icloud.com","dooray.com","qq.com","163.com"]
};
