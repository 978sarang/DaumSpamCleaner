package kr.ky.daumspam

/** 메일 한 통 (목록 API에서 필요한 값만) */
data class Mail(
    val id: String,
    val folderId: String,
    val subject: String,
    val name: String,
    val addr: String,
    val recvTime: String,      // "yyyyMMddHHmmss"
    val toAddrs: List<String> = emptyList(),
)

enum class Cat { CLEAN, SPAM, ASK, HOLD }

data class Verdict(val cat: Cat, val why: String = "")

data class Learned(val addrs: List<String>, val domains: List<String>)

/** PC 확장프로그램(content.js)의 makeClassifier를 그대로 옮긴 판정 로직 */
class Classifier(private val r: Rules, learned: Learned, private val sentTo: Set<String>) {

    private val subjRes = r.subjectPatterns.filter { it.isNotBlank() }.mapNotNull { compile(it) }
    private val nameRe = compile(r.senderNamePattern)
    private val blockAddr = (r.blockAddresses + learned.addrs).map { lc(it) }.toSet()
    private val allowAddr = r.allowAddresses.map { lc(it) }.toSet()
    private val blockDom = r.blockDomains + learned.domains

    private fun adSubject(s: String): String? = when {
        subjRes.any { it.containsMatchIn(s) } -> "광고성 제목"
        hasEmoji(s) -> "제목에 이모지/기호"
        else -> null
    }

    fun classify(m: Mail): Verdict {
        val name = m.name
        val addr = lc(m.addr)
        val dom = domainOf(addr)
        val subj = m.subject
        val tld = dom.substringAfterLast('.', "")

        if (addr in allowAddr || domMatch(dom, r.allowDomains)) return Verdict(Cat.CLEAN)
        if (domMatch(dom, r.protectDomains) || r.protectNameWords.any { it.isNotEmpty() && name.contains(it) })
            return Verdict(Cat.HOLD, "서울대·병원·관공서 → 보류")
        if (addr in blockAddr) return Verdict(Cat.SPAM, "스팸 주소와 일치")

        if (isKoreanName(name)) {
            if (addr in sentTo) return Verdict(Cat.CLEAN) // 내가 메일을 보낸 적 있는 사람
            val ad = adSubject(subj)
            if (ad != null) return Verdict(Cat.SPAM, "한글 이름 + $ad")
            val hint = if (domMatch(dom, blockDom)) " (스팸 도메인)" else ""
            return Verdict(Cat.ASK, "한글 이름, 광고 아님$hint")
        }

        if (domMatch(dom, blockDom)) return Verdict(Cat.SPAM, "스팸 도메인 (${rootDomain(dom)})")
        // 2글자 국가 도메인은 정상, 처음 보는 3글자 TLD(.zpq, .pih 등)만 스팸 신호
        if (tld.length == 3 && tld !in r.knownTlds && tld !in r.suspiciousTlds)
            return Verdict(Cat.SPAM, "이상한 도메인 (.$tld)")
        if (tld in r.suspiciousTlds) return Verdict(Cat.SPAM, "의심 도메인 (.$tld)")
        if (nameRe != null && nameRe.containsMatchIn(name)) return Verdict(Cat.SPAM, "보낸 사람 이름 패턴")
        val ad = adSubject(subj)
        if (ad != null && ad != "제목에 이모지/기호" && addr !in sentTo) return Verdict(Cat.SPAM, ad)
        return Verdict(Cat.CLEAN)
    }

    companion object {
        fun lc(s: String?) = (s ?: "").lowercase().trim()
        fun domainOf(a: String) = lc(a).substringAfter('@', "")
        fun domMatch(d: String, list: List<String>) =
            list.any { val x = lc(it); x.isNotEmpty() && (d == x || d.endsWith(".$x")) }

        private val TWO_LEVEL = setOf("co.kr", "or.kr", "ac.kr", "go.kr", "ne.kr", "re.kr", "co.uk", "ac.uk", "co.jp", "com.au", "com.cn")
        fun rootDomain(d: String): String {
            val p = d.split('.')
            val last2 = p.takeLast(2).joinToString(".")
            return if (last2 in TWO_LEVEL) p.takeLast(3).joinToString(".") else last2
        }

        private val KOREAN_NAME = Regex("""^[가-힣]{1,2}\s?[가-힣]{1,3}$""")
        /** 한글 사람 이름: "홍길동", "홍 길동", "남궁 민수" (2~5자, 공백 최대 1개) */
        fun isKoreanName(n: String): Boolean {
            val s = n.replace(Regex("""["'“”]"""), "").trim()
            val len = s.replace(Regex("""\s"""), "").length
            return KOREAN_NAME.matches(s) && len in 2..5
        }

        fun hasEmoji(s: String): Boolean {
            var i = 0
            while (i < s.length) {
                val cp = s.codePointAt(i)
                if (cp in 0x1F000..0x1FAFF || cp in 0x2600..0x27BF || cp in 0x25A0..0x25FF || cp in 0x2B00..0x2BFF) return true
                i += Character.charCount(cp)
            }
            return false
        }

        fun compile(p: String): Regex? = try {
            Regex(p, setOf(RegexOption.IGNORE_CASE))
        } catch (e: Exception) { null }

        /** 스팸메일함에서 주소/도메인 학습 (보호 도메인·공용메일·큰 출판사는 도메인 학습 제외) */
        fun learnFromSpam(spam: List<Mail>, r: Rules): Learned {
            val addrs = LinkedHashSet<String>()
            val domains = LinkedHashSet<String>()
            for (m in spam) {
                val a = lc(m.addr)
                val d = domainOf(a)
                if (a.isEmpty() || domMatch(d, r.protectDomains) || domMatch(d, r.allowDomains)) continue
                addrs += a
                if (!domMatch(d, r.freeMailDomains) && !domMatch(d, r.addressOnlyDomains)) domains += rootDomain(d)
            }
            return Learned(addrs.toList(), domains.toList())
        }
    }
}
