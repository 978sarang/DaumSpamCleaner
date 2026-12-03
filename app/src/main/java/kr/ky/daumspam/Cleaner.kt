package kr.ky.daumspam

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * 정리 로직 (PC 확장프로그램 v1.3과 같은 방식)
 * - 자동: 마지막으로 확인한 메일 이후에 온 새 메일만, 최근 2주 안의 것만 → 스팸은 바로 휴지통
 * - 수동: 2주 이전 메일을 지난번에 멈춘 곳부터 이어서 검사 → 목록으로 보여주고 직접 이동
 * - 한 번 검사한 메일은 ID로 기억해서 다시 보지 않음
 */
class Cleaner(context: Context) {
    private val store = Store(context)

    companion object {
        const val AUTO_DAYS = 14
        private const val CTX_TTL = 6 * 3600 * 1000L
        private val LOCK = Any()
        private val FMT = SimpleDateFormat("yyyyMMddHHmmss", Locale.KOREA)

        fun cutoff(): String = FMT.format(Date(System.currentTimeMillis() - AUTO_DAYS * 86400000L))
        fun fmtT(t: String) = if (t.length >= 12) "${t.substring(0, 4)}.${t.substring(4, 6)}.${t.substring(6, 8)} ${t.substring(8, 10)}:${t.substring(10, 12)}" else ""
    }

    data class Result(val fresh: Int, val spam: Int, val ask: Int, val hold: Int, val scanned: Int = 0, val end: Boolean = false)

    private class Ctx(val rules: Rules, val learned: Learned, val sentTo: Set<String>)

    private fun strList(a: JSONArray?) = if (a == null) emptyList() else (0 until a.length()).map { a.optString(it) }

    /** 스팸메일함·보낸메일함 학습 (6시간마다 갱신, 결과 저장) */
    private fun context(account: String, force: Boolean): Ctx {
        val rules = store.rules()
        val st = store.acct(account)
        val c = st.optJSONObject("ctx")
        if (!force && c != null && System.currentTimeMillis() - c.optLong("t") < CTX_TTL) {
            return Ctx(rules, Learned(strList(c.optJSONArray("addrs")), strList(c.optJSONArray("domains"))), strList(c.optJSONArray("sentTo")).toSet())
        }
        val learned = Classifier.learnFromSpam(DaumApi.listFolder("SPAM", 2000), rules)
        val sentTo = HashSet<String>()
        DaumApi.listFolder("SENT", 2000).forEach { m -> m.toAddrs.forEach { sentTo += Classifier.lc(it) } }
        val st2 = store.acct(account)
        st2.put("ctx", JSONObject().put("t", System.currentTimeMillis())
            .put("addrs", JSONArray(learned.addrs)).put("domains", JSONArray(learned.domains)).put("sentTo", JSONArray(sentTo.toList())))
        store.saveAcct(account, st2)
        return Ctx(rules, learned, sentTo)
    }

    fun relearn() { synchronized(LOCK) { context(DaumApi.account().also { store.lastAccount = it }, true) } }

    private data class Classified(val rows: List<Store.Item>, val fresh: Int)

    private fun classify(account: String, mails: List<Mail>): Classified {
        val c = context(account, false)
        val seen = strList(store.acct(account).optJSONArray("seen")).toHashSet()
        val cls = Classifier(c.rules, c.learned, c.sentTo)
        val rows = ArrayList<Store.Item>()
        var fresh = 0
        for (m in mails) {
            if (m.id in seen) continue
            fresh++
            if (m.folderId == "TRASH" || m.folderId == "SPAM") continue
            val v = cls.classify(m)
            if (v.cat != Cat.CLEAN) rows += Store.Item(v.cat, v.why, m)
        }
        return Classified(rows, fresh)
    }

    private fun markSeen(account: String, mails: List<Mail>, patch: (JSONObject) -> Unit = {}) {
        val st = store.acct(account)
        val seen = LinkedHashSet(strList(st.optJSONArray("seen")))
        mails.forEach { seen += it.id }
        st.put("seen", JSONArray(seen.toList().takeLast(30000)))
        val times = mails.map { it.recvTime }.filter { it.isNotEmpty() }.sorted()
        if (times.isNotEmpty()) {
            val newest = st.optString("newest"); val oldest = st.optString("oldest")
            if (newest.isEmpty() || times.last() > newest) st.put("newest", times.last())
            if (oldest.isEmpty() || times.first() < oldest) st.put("oldest", times.first())
        }
        patch(st)
        store.saveAcct(account, st)
    }

    /** 자동 정리: 새 메일(최근 2주) → 스팸은 휴지통, 확인 필요·보류는 대기 목록 */
    fun runAuto(): Result = synchronized(LOCK) { runAutoImpl() }

    private fun runAutoImpl(): Result {
        val account = DaumApi.account().also { store.lastAccount = it }
        val st = store.acct(account)
        val cut = cutoff()
        val newest = st.optString("newest")
        val floor = if (newest.isNotEmpty() && newest > cut) newest else cut

        val mails = ArrayList<Mail>()
        var scanned = 0
        var off = 0
        while (off < 5000) {
            val ms = DaumApi.list("ALL", off, 100)
            var reached = false
            for (m in ms) { scanned++; if (m.recvTime > floor) mails += m else reached = true }
            if (reached || ms.size < 100) break
            off += 100
        }
        if (mails.isEmpty()) { store.setLast(0, 0, null); return Result(0, 0, 0, 0) }

        val c = classify(account, mails)
        val spam = c.rows.filter { it.cat == Cat.SPAM }
        if (spam.isNotEmpty()) {
            DaumApi.moveToTrash(spam.map { it.mail.id })
            store.addLog(spam, "자동(폰)")
        }
        val others = c.rows.filter { it.cat != Cat.SPAM }
        store.addPending(others)
        // 휴지통 이동까지 끝난 뒤에만 '검사함'으로 기록 → 실패하면 다음 번에 다시 시도
        markSeen(account, mails) { if (!it.has("oldestOff")) it.put("oldestOff", scanned) }
        store.setLast(spam.size, c.fresh, null)
        return Result(c.fresh, spam.size, others.count { it.cat == Cat.ASK }, others.count { it.cat == Cat.HOLD })
    }

    /** 수동: 2주 이전 메일을 지난번 위치부터 n건 이어서 검사 → 대기 목록에 올림(바로 지우지 않음) */
    fun scanOlder(n: Int, progress: (String) -> Unit): Result = synchronized(LOCK) { scanOlderImpl(n, progress) }

    private fun scanOlderImpl(n: Int, progress: (String) -> Unit): Result {
        val account = DaumApi.account().also { store.lastAccount = it }
        val st = store.acct(account)
        if (st.optBoolean("end")) return Result(0, 0, 0, 0, 0, true)
        val oldest = st.optString("oldest").ifEmpty { "99999999999999" }
        var off = maxOf(0, st.optInt("oldestOff", 0) - 300)
        if (off > 0) {
            val first = DaumApi.list("ALL", off, 1).firstOrNull()
            if (first == null || first.recvTime < oldest) off = 0 // 위치가 바뀌었으면 처음부터 찾기
        }
        val out = ArrayList<Mail>()
        var lastIdx = off
        var end = false
        while (out.size < n) {
            val ms = DaumApi.list("ALL", off, 100)
            for ((i, m) in ms.withIndex()) {
                if (out.size >= n) break
                if (m.recvTime < oldest) { out += m; lastIdx = off + i + 1 }
            }
            progress("이전 메일 불러오는 중… ${out.size}/${n}건")
            if (ms.size < 100) { end = true; break }
            off += 100
        }
        val c = classify(account, out)
        store.addPending(c.rows)
        markSeen(account, out) { it.put("oldestOff", lastIdx); it.put("end", end) }
        return Result(c.fresh, c.rows.count { it.cat == Cat.SPAM }, c.rows.count { it.cat == Cat.ASK },
            c.rows.count { it.cat == Cat.HOLD }, out.size, end)
    }

    fun trash(items: List<Store.Item>) {
        synchronized(LOCK) {
            DaumApi.moveToTrash(items.map { it.mail.id })
            store.addLog(items, "직접(폰)")
            store.dropPending(items.map { it.mail.id })
        }
    }

    fun rangeText(): String {
        val a = store.lastAccount.ifEmpty { return "아직 검사한 메일 없음" }
        val st = store.acct(a)
        val o = st.optString("oldest"); val n = st.optString("newest")
        if (o.isEmpty()) return "아직 검사한 메일 없음"
        return "검사한 구간: ${fmtT(o)} ~ ${fmtT(n)}" + if (st.optBoolean("end")) " (마지막 메일까지 완료)" else ""
    }

    fun resetProgress() {
        val a = store.lastAccount.ifEmpty { return }
        val ctx = store.acct(a).optJSONObject("ctx")
        store.saveAcct(a, JSONObject().apply { if (ctx != null) put("ctx", ctx) })
    }
}
