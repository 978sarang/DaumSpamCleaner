package kr.ky.daumspam

import org.junit.Assert.assertEquals
import org.junit.Test

class ClassifierTest {
    private val c = Classifier(Rules.DEFAULT, Learned(listOf("x@learned.com"), listOf("spamco.com")), setOf("friend@corp.com"))
    private fun cat(name: String, addr: String, subj: String) = c.classify(Mail("1", "INBOX", subj, name, addr, "20261203180000")).cat

    @Test fun phoneScreenshot() {
        assertEquals(Cat.SPAM, cat("New신상입고", "a@b.com", ".🥒🥒정력제*비아/시알/사이즈확대/ 쇼핑"))
        assertEquals(Cat.SPAM, cat("\"New신상입고\"", "a@b.com", "100% 정품"))
        assertEquals(Cat.SPAM, cat("authorservices", "authorservices@taylorandfrancis.com", "Eom KY: Please Don't Delay Your Submission"))
    }

    @Test fun koreanNames() {
        assertEquals(Cat.SPAM, cat("풍 보갑", "z@x.com", "❤️❤️정품 비아씨알 / 오늘 출발"))
        assertEquals(Cat.SPAM, cat("해피비스", "z@x.com", "(광고)월3천원으로 타이어 교체"))
        assertEquals(Cat.ASK, cat("김철수", "kim@naver.com", "다음주 회의 일정 문의"))
        assertEquals(Cat.CLEAN, cat("김철수", "friend@corp.com", "회의"))
    }

    @Test fun holdAndRules() {
        assertEquals(Cat.HOLD, cat("우지연", "02998@snuh.org", "정례회의 안건"))
        assertEquals(Cat.HOLD, cat("Lab", "a@med.snu.ac.kr", "(광고) 세미나"))
        assertEquals(Cat.HOLD, cat("민원", "a@mohw.go.kr", "공문"))
        assertEquals(Cat.SPAM, cat("x", "x@learned.com", "hi"))
        assertEquals(Cat.SPAM, cat("Promo", "p@mail.spamco.com", "hello"))
        assertEquals(Cat.SPAM, cat("abc", "q@zdvrdpo.zpq", "hi"))
        assertEquals(Cat.SPAM, cat("abc", "q@ggjk.noodly.shop", "hi"))
        assertEquals(Cat.SPAM, cat("-창고시리즈-", "a@b.com", "단숨에 비공개 상담 내역 [필독]"))
        assertEquals(Cat.CLEAN, cat("ESMO Asia", "no_reply@esmo.org", "Your registration confirmation"))
        assertEquals(Cat.CLEAN, cat("Colleague", "c@hospital.tw", "Re: manuscript"))
    }

    @Test fun learning() {
        val l = Classifier.learnFromSpam(listOf(
            Mail("1", "SPAM", "", "", "author@wiley.com", ""),
            Mail("2", "SPAM", "", "", "x@a.spamco.co.kr", ""),
            Mail("3", "SPAM", "", "", "y@gmail.com", ""),
            Mail("4", "SPAM", "", "", "z@snu.ac.kr", ""),
        ), Rules.DEFAULT)
        assertEquals(listOf("author@wiley.com", "x@a.spamco.co.kr", "y@gmail.com"), l.addrs)
        assertEquals(listOf("spamco.co.kr"), l.domains)
    }
}
