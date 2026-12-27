package kr.ky.daumspam

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * 앱 저장소. 데이터 형식은 PC 확장프로그램(chrome.storage)과 같아서 백업 파일을 서로 주고받을 수 있습니다.
 *  - rules.json        = dsc_rules_v1 (기본 규칙에서 더하고 뺀 것)
 *  - acct_<계정>.json   = dsc_acct_<계정> (검사 기록·누적 학습·점수)
 *  - pending.json, log.json = dsc_pending, dsc_log
 */
class Store(ctx: Context) {
    private val sp = ctx.getSharedPreferences("daumspam", Context.MODE_PRIVATE)
    private val dir = ctx.filesDir

    var autoEnabled: Boolean
        get() = sp.getBoolean("auto", true)
        set(v) = sp.edit().putBoolean("auto", v).apply()
    var loginNotified: Boolean
        get() = sp.getBoolean("loginNotified", false)
        set(v) = sp.edit().putBoolean("loginNotified", v).apply()
    var lastAccount: String
        get() = sp.getString("lastAccount", "") ?: ""
        set(v) = sp.edit().putString("lastAccount", v).apply()
    var lastBackup: Long
        get() = sp.getLong("lastBackup", 0)
        set(v) = sp.edit().putLong("lastBackup", v).apply()

    fun setLast(moved: Int, fresh: Int, error: String?) = sp.edit()
        .putLong("last_t", System.currentTimeMillis()).putInt("last_moved", moved)
        .putInt("last_fresh", fresh).putString("last_error", error).apply()
    val lastTime get() = sp.getLong("last_t", 0)
    val lastMoved get() = sp.getInt("last_moved", 0)
    val lastFresh get() = sp.getInt("last_fresh", 0)
    val lastError: String? get() = sp.getString("last_error", null)

    // ---------- 파일 ----------
    @Synchronized private fun read(name: String): String? = File(dir, name).takeIf { it.exists() }?.readText()
    @Synchronized private fun write(name: String, s: String) {
        val tmp = File(dir, "$name.tmp"); tmp.writeText(s); tmp.renameTo(File(dir, name))
    }
    private fun obj(name: String) = read(name)?.let { runCatching { JSONObject(it) }.getOrNull() } ?: JSONObject()
    private fun arr(name: String) = read(name)?.let { runCatching { JSONArray(it) }.getOrNull() } ?: JSONArray()

    private fun acctFile(a: String) = "acct_" + a.replace(Regex("[^A-Za-z0-9@._-]"), "_") + ".json"

    fun saved(): JSONObject = obj("rules.json")
    fun setSaved(o: JSONObject) = write("rules.json", o.toString())
    fun acct(a: String): JSONObject = obj(acctFile(a))
    fun saveAcct(a: String, o: JSONObject) = write(acctFile(a), o.toString())
    fun accounts(): List<String> = dir.list()?.filter { it.startsWith("acct_") && it.endsWith(".json") }
        ?.map { it.removePrefix("acct_").removeSuffix(".json") } ?: emptyList()

    fun pending(): JSONArray = arr("pending.json")
    fun setPending(a: JSONArray) = write("pending.json", a.toString())
    fun log(): JSONArray = arr("log.json")
    fun setLog(a: JSONArray) = write("log.json", a.toString())

    @Synchronized fun addPending(rows: JSONArray) {
        val p = pending(); val have = HashSet<String>()
        for (i in 0 until p.length()) have += p.getJSONObject(i).getJSONObject("m").optString("id")
        for (i in 0 until rows.length()) { val r = rows.getJSONObject(i); if (have.add(r.getJSONObject("m").optString("id"))) p.put(r) }
        setPending(p)
    }
    @Synchronized fun dropPending(ids: Collection<String>) {
        val s = ids.toHashSet(); val p = pending(); val out = JSONArray()
        for (i in 0 until p.length()) { val r = p.getJSONObject(i); if (r.getJSONObject("m").optString("id") !in s) out.put(r) }
        setPending(out)
    }
    @Synchronized fun addLog(rows: List<JSONObject>, how: String) {
        val now = System.currentTimeMillis(); val out = JSONArray()
        for (r in rows) out.put(JSONObject().put("t", now).put("how", how).put("why", r.optString("why")).put("m", r.getJSONObject("m")))
        val old = log(); var i = 0
        while (i < old.length() && out.length() < 500) { out.put(old.get(i)); i++ }
        setLog(out)
    }

    /** 최근 판정 (정상 포함, 최근 300통) — 빠지는 메일이 없는지 확인용 */
    fun recent(): JSONArray = arr("recent.json")
    /** 최근 판정에서 직접 고친 결과 표시 (fix = spam/ham) */
    @Synchronized fun markRecentFix(id: String, fix: String) {
        val r = recent()
        for (i in 0 until r.length()) { val o = r.getJSONObject(i); if (o.optJSONObject("m")?.optString("id") == id) o.put("fix", fix).put("fixT", System.currentTimeMillis()) }
        write("recent.json", r.toString())
    }
    @Synchronized fun addRecent(judged: JSONArray, how: String) {
        if (judged.length() == 0) return
        val now = System.currentTimeMillis(); val out = JSONArray()
        for (i in 0 until judged.length()) out.put(judged.getJSONObject(i).put("t", now).put("how", how))
        val old = recent(); var i = 0
        while (i < old.length() && out.length() < 300) { out.put(old.get(i)); i++ }
        write("recent.json", out.toString())
    }

    // ---------- 백업 (확장프로그램 chrome.storage 와 같은 키 이름) ----------
    fun backupData(): JSONObject {
        val d = JSONObject()
        d.put("dsc_rules_v1", saved())
        for (a in accounts()) d.put("dsc_acct_$a", obj("acct_$a.json"))
        d.put("dsc_log", log()); d.put("dsc_pending", pending())
        return d
    }
    fun applyBackup(merged: JSONObject) {
        for (k in merged.keys()) {
            val v = merged.get(k)
            when {
                k == "dsc_rules_v1" && v is JSONObject -> setSaved(v)
                k.startsWith("dsc_acct_") && v is JSONObject -> saveAcct(k.removePrefix("dsc_acct_"), v)
                k == "dsc_log" && v is JSONArray -> setLog(v)
                k == "dsc_pending" && v is JSONArray -> setPending(v)
            }
        }
    }
}
