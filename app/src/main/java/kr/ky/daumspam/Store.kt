package kr.ky.daumspam

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** 앱 안 저장소 (SharedPreferences + JSON) */
class Store(ctx: Context) {
    private val sp = ctx.getSharedPreferences("daumspam", Context.MODE_PRIVATE)

    var autoEnabled: Boolean
        get() = sp.getBoolean("auto", true)
        set(v) = sp.edit().putBoolean("auto", v).apply()

    var loginNotified: Boolean
        get() = sp.getBoolean("loginNotified", false)
        set(v) = sp.edit().putBoolean("loginNotified", v).apply()

    var lastAccount: String
        get() = sp.getString("lastAccount", "") ?: ""
        set(v) = sp.edit().putString("lastAccount", v).apply()

    // ---------- 규칙: 기본값에서 사용자가 더하고 뺀 것만 저장 ----------
    enum class RuleKey { BLOCK_ADDRESSES, BLOCK_DOMAINS, ALLOW_ADDRESSES, ALLOW_DOMAINS, PROTECT_DOMAINS, SUBJECT_PATTERNS }

    private fun defaults(k: RuleKey): List<String> = when (k) {
        RuleKey.BLOCK_ADDRESSES -> Rules.DEFAULT.blockAddresses
        RuleKey.BLOCK_DOMAINS -> Rules.DEFAULT.blockDomains
        RuleKey.ALLOW_ADDRESSES -> Rules.DEFAULT.allowAddresses
        RuleKey.ALLOW_DOMAINS -> Rules.DEFAULT.allowDomains
        RuleKey.PROTECT_DOMAINS -> Rules.DEFAULT.protectDomains
        RuleKey.SUBJECT_PATTERNS -> Rules.DEFAULT.subjectPatterns
    }

    private fun lines(key: String) = (sp.getString(key, "") ?: "").split('\n').map { it.trim() }.filter { it.isNotEmpty() }

    fun ruleList(k: RuleKey): List<String> {
        val rm = lines("rm_$k").toSet()
        return (defaults(k).filter { it !in rm } + lines("add_$k")).distinct()
    }

    fun setRuleList(k: RuleKey, list: List<String>) {
        val d = defaults(k).toSet()
        val now = list.map { it.trim() }.filter { it.isNotEmpty() }.distinct()
        sp.edit()
            .putString("add_$k", now.filter { it !in d }.joinToString("\n"))
            .putString("rm_$k", defaults(k).filter { it !in now }.joinToString("\n"))
            .apply()
    }

    fun rules(): Rules = Rules.DEFAULT.copy(
        blockAddresses = ruleList(RuleKey.BLOCK_ADDRESSES),
        blockDomains = ruleList(RuleKey.BLOCK_DOMAINS),
        allowAddresses = ruleList(RuleKey.ALLOW_ADDRESSES),
        allowDomains = ruleList(RuleKey.ALLOW_DOMAINS),
        protectDomains = ruleList(RuleKey.PROTECT_DOMAINS),
        subjectPatterns = ruleList(RuleKey.SUBJECT_PATTERNS),
    )

    /** '확인 필요'에서 고른 결과를 주소 규칙으로 저장 → 다음부터 다시 묻지 않음 */
    fun rememberChoice(addr: String, spam: Boolean) {
        val a = Classifier.lc(addr)
        val block = ruleList(RuleKey.BLOCK_ADDRESSES).filter { Classifier.lc(it) != a }.toMutableList()
        val allow = ruleList(RuleKey.ALLOW_ADDRESSES).filter { Classifier.lc(it) != a }.toMutableList()
        if (spam) block += a else allow += a
        setRuleList(RuleKey.BLOCK_ADDRESSES, block)
        setRuleList(RuleKey.ALLOW_ADDRESSES, allow)
    }

    // ---------- 계정별 진행 상태 ----------
    fun acct(account: String): JSONObject =
        sp.getString("acct_$account", null)?.let { runCatching { JSONObject(it) }.getOrNull() } ?: JSONObject()

    fun saveAcct(account: String, o: JSONObject) = sp.edit().putString("acct_$account", o.toString()).apply()

    // ---------- 대기 목록(확인 필요·보류·이전 메일 스팸) / 처리 기록 ----------
    data class Item(val cat: Cat, val why: String, val mail: Mail, val t: Long = 0, val how: String = "")

    private fun itemToJson(i: Item) = JSONObject()
        .put("cat", i.cat.name).put("why", i.why).put("t", i.t).put("how", i.how)
        .put("id", i.mail.id).put("subject", i.mail.subject).put("name", i.mail.name)
        .put("addr", i.mail.addr).put("recvTime", i.mail.recvTime)

    private fun itemFromJson(o: JSONObject) = Item(
        cat = runCatching { Cat.valueOf(o.optString("cat")) }.getOrDefault(Cat.ASK),
        why = o.optString("why"), t = o.optLong("t"), how = o.optString("how"),
        mail = Mail(o.optString("id"), "", o.optString("subject"), o.optString("name"), o.optString("addr"), o.optString("recvTime")),
    )

    private fun readItems(key: String): MutableList<Item> {
        val a = runCatching { JSONArray(sp.getString(key, "[]")) }.getOrDefault(JSONArray())
        return (0 until a.length()).map { itemFromJson(a.getJSONObject(it)) }.toMutableList()
    }

    private fun writeItems(key: String, list: List<Item>) {
        val a = JSONArray(); list.forEach { a.put(itemToJson(it)) }
        sp.edit().putString(key, a.toString()).apply()
    }

    fun pending(): List<Item> = readItems("pending")
    fun addPending(items: List<Item>) {
        val p = readItems("pending"); val have = p.map { it.mail.id }.toHashSet()
        items.filter { have.add(it.mail.id) }.forEach { p += it }
        writeItems("pending", p)
    }
    fun dropPending(ids: Collection<String>) {
        val s = ids.toHashSet(); writeItems("pending", readItems("pending").filter { it.mail.id !in s })
    }

    fun log(): List<Item> = readItems("log")
    fun addLog(items: List<Item>, how: String) {
        val now = System.currentTimeMillis()
        val l = items.map { it.copy(t = now, how = how) } + readItems("log")
        writeItems("log", l.take(500))
    }

    // ---------- 마지막 자동 정리 결과 ----------
    fun setLast(moved: Int, fresh: Int, error: String?) = sp.edit()
        .putLong("last_t", System.currentTimeMillis()).putInt("last_moved", moved)
        .putInt("last_fresh", fresh).putString("last_error", error).apply()

    val lastTime get() = sp.getLong("last_t", 0)
    val lastMoved get() = sp.getInt("last_moved", 0)
    val lastFresh get() = sp.getInt("last_fresh", 0)
    val lastError: String? get() = sp.getString("last_error", null)
}
