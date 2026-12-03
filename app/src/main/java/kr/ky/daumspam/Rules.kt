package kr.ky.daumspam

/** 분류 규칙. PC 확장프로그램(rules.js)과 같은 기본값을 씁니다. */
data class Rules(
    val protectDomains: List<String>,
    val protectNameWords: List<String>,
    val blockDomains: List<String>,
    val blockAddresses: List<String>,
    val allowAddresses: List<String>,
    val allowDomains: List<String>,
    val subjectPatterns: List<String>,
    val senderNamePattern: String = Defaults.SENDER_NAME_PATTERN,
    val knownTlds: List<String> = Defaults.KNOWN_TLDS,
    val suspiciousTlds: List<String> = Defaults.SUSPICIOUS_TLDS,
    val addressOnlyDomains: List<String> = Defaults.ADDRESS_ONLY_DOMAINS,
    val freeMailDomains: List<String> = Defaults.FREE_MAIL_DOMAINS,
) {
    companion object {
        val DEFAULT = Rules(
            protectDomains = Defaults.PROTECT_DOMAINS,
            protectNameWords = Defaults.PROTECT_NAME_WORDS,
            blockDomains = Defaults.BLOCK_DOMAINS,
            blockAddresses = Defaults.BLOCK_ADDRESSES,
            allowAddresses = emptyList(),
            allowDomains = emptyList(),
            subjectPatterns = Defaults.SUBJECT_PATTERNS,
        )
    }
}

object Defaults {
    // 보류: 바로 지우지 않고 '보류' 목록에만 표시
    val PROTECT_DOMAINS = listOf("snubh.org", "snuh.org", "snu.ac.kr", "go.kr", "korea.kr", "mil.kr")
    val PROTECT_NAME_WORDS = listOf("서울대", "분당서울대", "서울대학교병원", "분당서울대학교병원")

    val BLOCK_DOMAINS = listOf(
        "appstory.co.kr", "directvpublications.org", "clinicalcaserpt.com", "aphotosolution.com",
        "thatsmycandy.com", "jjghepend.com", "onlinescientificresearch.info", "wmjournals.com",
        "vapexcarbs.com", "americanjcasereports.info", "avicolaelreparo.com", "ralivingusa.com",
        "rebook.kr", "jclinmedimg.com", "ebook-cancerdrugs.org", "basopenac.net",
        "clinicalcasesdaily.com", "biomedres.co", "anncasesj.info", "intpubcases.info",
        "arxivia.ai", "casespubsite.net", "medicalcaserep.info", "genonlab.com",
        "rpcpublishers.com", "noodly.shop", "no-5.shop", "nichinansosai.shop",
        "journalrobotics.info", "globalhealthmeetings.com", "aisapacific-pub.com",
    )
    val BLOCK_ADDRESSES = listOf("editor.megajournalofsurgery@gmail.com")

    val SUBJECT_PATTERNS = listOf(
        """정품\s*비아그라|비아그라|시알리스|씨알리스|정력|발기|비밀\s*배송|당일\s*(발송|출발|출고)|오늘\s*(출발|발송)|모든\s*제품\s*1\+1|최대\s*성능|마감임박""",
        """^\s*\(광고\)|^\s*\[광고\]""",
        """Mega\s*Journal|Case\s*Reports?\b.*(Submit|Invitation|Publication|Fee)|No\s*(cost\s*)?Publication\s*(Fee|Charge)|Publication\s*Charges?""",
        """Submit\s+Your\s+(Manuscript|Research|Article)|Call\s+for\s+(Papers?|Book\s+Chapters?)|Invitation\s+to\s+(Submit|Contribute)""",
        """Eom\s*K(eun)?[- ]?Y(ong)?\s*[:|,]|Dear\s+(Dr\.?|Prof\.?)\s*(Eom|Keun)|Prof\.?\s*Keun-?Yong|Eom\s*KY\b""",
        """비아\s*씨알|정품\s*(비아|씨알)|해외\s*직구|직구\s*베스트|자존심\s*회복|활력이\s*솟|확실한\s*변화|인생템|건강\s*증진|비공개\s*상담|\[필독\]|\(비밀\)|사은품|할인점|연말\s*특가|한정판""",
        """Black\s*Friday|Cyber\s*(Monday|Month)|Oprah|\d+%\s*off|Insurance|Mortgage|Solar|\$\d[\d,]*\s*(loan|Off)""",
    )
    // 따옴표로 감싼 이름("-창고시리즈-"), -로 감싼 이름, 별표·하트 등
    const val SENDER_NAME_PATTERN =
        """^["'“].*["'”]$|^-.+-$|[★☆♥♡*~“”]|\.\.\.|단독|특가|시리즈|정력|상담|확인-|\*\*"""

    val KNOWN_TLDS = listOf(
        "com", "net", "org", "edu", "gov", "int", "mil", "biz", "pro", "app", "dev", "art", "bio", "med",
        "one", "new", "fit", "eco", "kim", "ltd", "inc", "llc", "law", "ngo", "onl", "mba", "cpa", "vip",
        "asia", "info", "health", "media", "news", "email", "online", "global", "world", "group", "center", "club",
    )
    val SUSPICIOUS_TLDS = listOf("shop", "xyz", "top", "click", "buzz", "rest", "icu", "sbs", "cfd", "lol", "monster")
    val ADDRESS_ONLY_DOMAINS = listOf(
        "wiley.com", "elsevier.com", "springer.com", "springernature.com", "nature.com", "tandfonline.com",
        "sagepub.com", "oup.com", "lww.com", "wolterskluwer.com", "bmj.com", "thelancet.com", "jamanetwork.com",
        "nejm.org", "astro.org", "esmo.org", "asco.org", "ctimeetings.com", "scholarone.com", "editorialmanager.com",
        "clarivate.com", "google.com", "microsoft.com", "apple.com", "amazon.com", "coupang.com", "kakao.com", "naver.com",
    )
    val FREE_MAIL_DOMAINS = listOf(
        "gmail.com", "naver.com", "daum.net", "hanmail.net", "kakao.com", "yahoo.com", "outlook.com",
        "hotmail.com", "nate.com", "icloud.com", "dooray.com", "qq.com", "163.com",
    )
}
