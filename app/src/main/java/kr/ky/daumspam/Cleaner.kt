package kr.ky.daumspam

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * 정리 흐름 (PC 확장프로그램 content.js 와 같은 순서). 판정·학습은 JsEngine(core.js)이 합니다.
 * - 자동: 마지막으로 확인한 메일 이후 + 최근 2주 → 스팸은 스팸메일함, 확인 필요·보류는 대기 목록
 * - 수동: 2주 이전 메일을 지난번 위치부터 이어서 → 대기 목록에 올려 직접 확인
 * - 6시간마다 스팸메일함·폴더·보낸메일함으로 누적 학습, '스팸해제' 되돌림 감지
 */
class Cleaner(context: Context) {
    private val ctx = context.applicationContext
    private val store = Store(ctx)
    private val js by lazy { JsEngine.get(ctx) }

    companion object {
        const val AUTO_DAYS = 14
        private const val CTX_TTL = 6 * 3600 * 1000L
        private val LOCK = Any()
        private val FMT = SimpleDateFormat("yyyyMMddHHmmss", Locale.KOREA)
        fun cutoff(): String = FMT.format(Date(System.currentTimeMillis() - AUTO_DAYS * 86400000L))
        fun fmtT(t: String) = if (t.length >= 12) "${t.substring(0, 4)}.${t.substring(4, 6)}.${t.substring(6, 8)} ${t.substring(8, 10)}:${t.substring(10, 12)}" else ""
    }

    data class Result(val fresh: Int, val spam: Int, val ask: Int, val hold: Int, val scanned: Int = 0, val end: Boolean = false)

    private fun arr(l: List<Any>) = JSONArray(l)
    private fun account(): String = DaumApi.account().also { store.lastAccount = it }

    // ---------- 학습 ----------
    private fun undo(account: String, mails: List<JSONObject>) {
        val r = js.obj("undo", "saved" to store.saved(), "st" to store.acct(account), "mails" to arr(mails))
        if (r.optInt("n") > 0) { store.saveAcct(account, r.getJSONObject("st")); store.setSaved(r.getJSONObject("saved")) }
    }

    /** kept(폴더에 정리한 주소)·sentTo(보낸 주소). 6시간마다 새로 읽고 스팸메일함 누적 학습 */
    private fun context(account: String, force: Boolean): Pair<JSONArray, JSONArray> {
        val c = store.acct(account).optJSONObject("ctx")
        if (!force && c != null && System.currentTimeMillis() - c.optLong("t") < CTX_TTL)
            return Pair(c.optJSONArray("kept") ?: JSONArray(), c.optJSONArray("sentTo") ?: JSONArray())
        val spam = DaumApi.listFolder("SPAM", 2000)
        val all = DaumApi.listFolder("ALL", 3000)
        val kept = LinkedHashSet<String>()
        for (m in all) if (m.optString("folderId").startsWith("F_")) m.optJSONObject("from")?.optString("addr")?.lowercase()?.trim()?.takeIf { it.isNotEmpty() }?.let { kept += it }
        undo(account, all)
        val sent = LinkedHashSet<String>()
        for (m in DaumApi.listFolder("SENT", 2000)) when (val t = m.opt("to")) {
            is JSONObject -> t.optString("addr").lowercase().trim().takeIf { it.isNotEmpty() }?.let { sent += it }
            is JSONArray -> for (i in 0 until t.length()) t.optJSONObject(i)?.optString("addr")?.lowercase()?.trim()?.takeIf { it.isNotEmpty() }?.let { sent += it }
        }
        val st = js.obj("learn", "saved" to store.saved(), "st" to store.acct(account), "spamMails" to arr(spam))
        val k = JSONArray(kept.toList()); val s = JSONArray(sent.toList())
        st.put("ctx", JSONObject().put("t", System.currentTimeMillis()).put("kept", k).put("sentTo", s))
        store.saveAcct(account, st)
        return Pair(k, s)
    }

    private fun classify(account: String, mails: List<JSONObject>, how: String): Pair<List<JSONObject>, Int> {
        val (kept, sentTo) = context(account, false)
        val r = js.obj("classify", "saved" to store.saved(), "st" to store.acct(account), "kept" to kept, "sentTo" to sentTo, "mails" to arr(mails))
        val judged = r.optJSONArray("judged") ?: JSONArray()
        store.addRecent(judged, how)
        store.saveAcct(account, js.obj("statsJudged", "st" to store.acct(account), "judged" to judged))
        val rows = r.getJSONArray("rows")
        return Pair((0 until rows.length()).map { rows.getJSONObject(it) }, r.optInt("fresh"))
    }

    private fun markSeen(account: String, mails: List<JSONObject>, patch: JSONObject?) {
        val st = js.obj("markSeen", "st" to store.acct(account), "mails" to arr(mails), "patch" to patch)
        store.saveAcct(account, st)
    }

    private fun moveAndRecord(account: String, rows: List<JSONObject>, how: String) {
        val ids = rows.map { it.getJSONObject("m").optString("id") }
        DaumApi.moveToSpam(ids)
        store.saveAcct(account, js.obj("moved", "st" to store.acct(account), "ids" to JSONArray(ids)))
        store.addLog(rows, how)
        stat(account, if (how.startsWith("자동")) "autoMoved" else "userPanel", rows.size)
    }

    private fun stat(account: String, field: String, n: Int) {
        if (n > 0) store.saveAcct(account, js.obj("statsBump", "st" to store.acct(account), "field" to field, "n" to n))
    }

    /** 통계: 최근 30일과 전체 (예전 처리 기록은 처음 한 번 반영) */
    fun stats(): JSONObject = synchronized(LOCK) {
        val a = store.lastAccount.ifEmpty { account() }
        val r = js.obj("statsSummary", "st" to store.acct(a), "log" to store.log(), "days" to 30)
        store.saveAcct(a, r.getJSONObject("st"))
        r.getJSONObject("summary")
    }

    // ---------- 자동 정리 ----------
    fun runAuto(): Result = synchronized(LOCK) { runAutoImpl() }

    private fun runAutoImpl(): Result {
        val account = account()
        undo(account, DaumApi.listFolder("ALL", 200))           // 최근 메일에서 '스팸해제'로 되돌린 것 확인
        val st = store.acct(account)
        // v1.3.0: 최근 2주 메일을 매번 모두 훑고, 아직 판정하지 않은 메일(ID 기준)은 전부 판정
        //  (받은 시간으로 끊지 않음 → 보낸 날짜를 꾸민 스팸·늦게 배달된 메일도 빠지지 않음) + 안읽은메일함도 확인
        val cut = cutoff()
        val seen = HashSet<String>().apply { st.optJSONArray("seen")?.let { a -> for (i in 0 until a.length()) add(a.optString(i)) } }
        val found = LinkedHashMap<String, JSONObject>()
        var scanned = 0; var off = 0
        while (off < 5000) {
            val ms = DaumApi.list("ALL", off, 100)
            var anyRecent = false
            for (m in ms) { scanned++; if (m.optString("recvTime") >= cut) { anyRecent = true; val id = m.optString("id"); if (id !in seen) found[id] = m } }
            if (!anyRecent || ms.size < 100) break
            off += 100
        }
        runCatching {
            var u = 0
            while (u < 1000) {
                val ms = DaumApi.list("UNREAD", u, 100)
                for (m in ms) { val id = m.optString("id"); val f = m.optString("folderId")
                    if (m.optString("recvTime") >= cut && id !in seen && f != "SPAM" && f != "TRASH") found[id] = m }
                if (ms.size < 100) break
                u += 100
            }
        }
        val mails = found.values.toList()
        if (mails.isEmpty()) { store.setLast(0, 0, null); return Result(0, 0, 0, 0) }
        val (rows, fresh) = classify(account, mails, "자동(폰)")
        val spam = rows.filter { it.optString("cat") == "spam" }
        if (spam.isNotEmpty()) moveAndRecord(account, spam, "자동(폰)")
        val others = rows.filter { it.optString("cat") != "spam" }
        store.addPending(JSONArray(others))
        // 이동까지 끝난 뒤에만 '검사함'으로 기록 → 실패하면 다음 번에 다시 시도
        markSeen(account, mails, if (st.optString("oldest").isEmpty()) JSONObject().put("oldestOff", scanned) else null)
        store.setLast(spam.size, fresh, null)
        return Result(fresh, spam.size, others.count { it.optString("cat") == "ask" }, others.count { it.optString("cat") == "hold" })
    }

    // ---------- 2주 이전 메일 (수동) ----------
    fun scanOlder(n: Int, progress: (String) -> Unit): Result = synchronized(LOCK) { scanOlderImpl(n, progress) }

    private fun scanOlderImpl(n: Int, progress: (String) -> Unit): Result {
        val account = account()
        val st = store.acct(account)
        if (st.optBoolean("end")) return Result(0, 0, 0, 0, 0, true)
        val oldest = st.optString("oldest").ifEmpty { "99999999999999" }
        var off = maxOf(0, st.optInt("oldestOff", 0) - 300)
        if (off > 0) {
            val first = DaumApi.list("ALL", off, 1).firstOrNull()
            if (first == null || first.optString("recvTime") < oldest) off = 0   // 위치가 바뀌었으면 처음부터
        }
        val out = ArrayList<JSONObject>(); var lastIdx = off; var end = false
        while (out.size < n) {
            val ms = DaumApi.list("ALL", off, 100)
            for ((i, m) in ms.withIndex()) {
                if (out.size >= n) break
                if (m.optString("recvTime") < oldest) { out += m; lastIdx = off + i + 1 }
            }
            progress("이전 메일 불러오는 중… ${out.size}/${n}건")
            if (ms.size < 100) { end = out.size < n || ms.isEmpty(); break }
            off += 100
        }
        val (rows, _) = classify(account, out, "이전 메일")
        store.addPending(JSONArray(rows))                         // 스팸도 바로 옮기지 않고 목록에 올림
        markSeen(account, out, JSONObject().put("oldestOff", lastIdx).put("end", end))
        return Result(0, rows.count { it.optString("cat") == "spam" }, rows.count { it.optString("cat") == "ask" },
            rows.count { it.optString("cat") == "hold" }, out.size, end)
    }

    // ---------- 목록에서 고른 결과 ----------
    private fun bump(account: String, items: List<JSONObject>, field: String) {
        store.saveAcct(account, js.obj("bump", "st" to store.acct(account), "rows" to arr(items), "field" to field))
    }
    private fun choice(items: List<JSONObject>, spam: Boolean) {
        var saved = store.saved()
        for (r in items) saved = js.obj("choice", "saved" to saved, "addr" to r.getJSONObject("m").optJSONObject("from")?.optString("addr"), "spam" to spam)
        store.setSaved(saved)
    }

    /** 최근 판정에서 직접 고침 (v1.16.4): 메일을 옮기고, 보통 학습보다 무겁게(점수 ±2, 주소 목록 직접 등록) 반영 */
    fun correct(item: JSONObject, to: String) = synchronized(LOCK) {
        val account = account()
        val m = item.getJSONObject("m"); val id = m.optString("id")
        val now = item.optString("fix").ifEmpty { item.optString("cat") }
        if (to == "spam") {
            DaumApi.moveTo(listOf(id), "SPAM")
            store.addLog(listOf(JSONObject().put("why", "직접 고침: ${label(now)} → 스팸").put("m", m)), "고침(폰)")
            stat(account, "userPanel", 1)
        } else {
            if (now == "spam") DaumApi.moveTo(listOf(id), "INBOX")   // 프로그램이 스팸메일함으로 옮긴 메일 → 받은메일함으로 되돌림
            stat(account, "userOk", 1)
        }
        val r = js.obj("correct", "saved" to store.saved(), "st" to store.acct(account), "m" to m, "to" to to)
        store.saveAcct(account, r.getJSONObject("st")); store.setSaved(r.getJSONObject("saved"))
        store.dropPending(listOf(id))
        store.markRecentFix(id, to)
    }
    private fun label(c: String) = mapOf("spam" to "스팸", "ask" to "확인 필요", "hold" to "보류", "clean" to "정상", "ham" to "정상")[c] ?: c

    /** 선택 메일 → 스팸메일함 (확인 필요에서 옮긴 주소는 스팸 주소로, 모든 주소 점수 스팸 +1) */
    fun moveSelected(items: List<JSONObject>) = synchronized(LOCK) {
        val account = account()
        moveAndRecord(account, items, "직접(폰)")
        choice(items.filter { it.optString("cat") == "ask" }, true)
        bump(account, items, "sp")
        store.dropPending(items.map { it.getJSONObject("m").optString("id") })
    }

    /** 확인 필요 → 정상 (주소를 정상으로 기억, 정상 +1) */
    fun markOk(items: List<JSONObject>) = synchronized(LOCK) {
        val account = account()
        choice(items, false)
        bump(account, items, "ok")
        stat(account, "userOk", items.size)
        store.dropPending(items.map { it.getJSONObject("m").optString("id") })
    }

    /** 목록에서 숨기기 (보류에서 숨기면 정상 +1) */
    fun hide(items: List<JSONObject>, cat: String) = synchronized(LOCK) {
        if (cat == "hold" && items.isNotEmpty()) bump(account(), items, "ok")
        store.dropPending(items.map { it.getJSONObject("m").optString("id") })
    }

    fun relearn(): JSONObject = synchronized(LOCK) {
        val a = account(); context(a, true)
        js.obj("learned", "st" to store.acct(a))
    }

    fun learned(): JSONObject {
        val a = store.lastAccount.ifEmpty { account() }
        return js.obj("learned", "st" to store.acct(a))
    }

    fun saveLearned(lists: JSONObject, score: JSONObject) = synchronized(LOCK) {
        val a = store.lastAccount.ifEmpty { account() }
        store.saveAcct(a, js.obj("saveLearned", "st" to store.acct(a), "lists" to lists, "score" to score))
    }

    fun rules(): JSONObject = js.obj("rules", "saved" to store.saved())
    fun saveRules(lists: JSONObject) = store.setSaved(js.obj("saveRules", "saved" to store.saved(), "lists" to lists))

    fun resetProgress() {
        val a = store.lastAccount.ifEmpty { return }
        val st = store.acct(a); val keep = JSONObject()
        for (k in listOf("ctx", "acc", "accIds", "forgot", "moved", "undone", "score", "subj")) if (st.has(k)) keep.put(k, st.get(k))
        store.saveAcct(a, keep)
    }

    fun rangeText(): String {
        val a = store.lastAccount.ifEmpty { return "아직 검사한 메일 없음" }
        val st = store.acct(a)
        val o = st.optString("oldest"); val n = st.optString("newest")
        if (o.isEmpty()) return "아직 검사한 메일 없음"
        return "검사한 구간: ${fmtT(o)} ~ ${fmtT(n)}" + if (st.optBoolean("end")) " (마지막 메일까지 완료)" else ""
    }

    // ---------- 백업 (PC 확장프로그램 백업 파일과 같은 형식) ----------
    fun exportBackup(version: String): String {
        store.lastBackup = System.currentTimeMillis()
        return JSONObject().put("app", "DaumSpamCleaner").put("schema", 2).put("version", "app-$version")
            .put("savedAt", java.time.Instant.now().toString()).put("data", store.backupData()).toString()
    }

    /** 백업 합치기: 지금 학습 내용과 합쳐짐 (덮어쓰지 않음) */
    fun importBackup(text: String): String = synchronized(LOCK) {
        val j = JSONObject(text)
        if (j.optString("app") != "DaumSpamCleaner" || !j.has("data")) throw IllegalArgumentException("다음 스팸 정리 백업 파일이 아닙니다")
        val merged = js.obj("mergeBackup", "cur" to store.backupData(), "old" to j.getJSONObject("data"))
        store.applyBackup(merged)
        "${j.optString("version")} (${j.optString("savedAt").take(10)})"
    }
}
