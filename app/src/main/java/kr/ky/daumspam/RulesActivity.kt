package kr.ky.daumspam

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.os.Bundle
import android.text.InputType
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** 규칙 관리 — PC 확장프로그램의 [규칙 관리]와 같은 항목 + 백업 저장/불러오기 */
class RulesActivity : Activity() {
    private lateinit var root: LinearLayout
    private lateinit var info: TextView
    private val ruleEdits = LinkedHashMap<String, EditText>()
    private val accEdits = LinkedHashMap<String, EditText>()
    private var scoreEdit: EditText? = null
    private var pad = 0

    private val RULE_FIELDS = listOf(
        "blockAddresses" to "스팸 주소 (한 줄에 하나)",
        "blockDomains" to "스팸 도메인 (하위 도메인 포함)",
        "allowAddresses" to "정상 주소 (항상 통과)",
        "allowDomains" to "정상 도메인",
        "protectDomains" to "보류 도메인 (서울대·병원·관공서)",
        "trustedDomains" to "신뢰 학회·학술지 도메인 (항상 통과)",
        "subjectPatterns" to "광고성 제목 패턴 (정규식, 한 줄에 하나)",
    )
    private val ACC_FIELDS = listOf(
        "addrs:1" to "학습한 주소 — 확실 (바로 스팸)", "addrs:-1" to "학습한 주소 — 불확실 (확인 필요)",
        "domains:1" to "학습한 도메인 — 확실 (바로 스팸)", "domains:-1" to "학습한 도메인 — 불확실 (확인 필요)",
    )

    companion object { private const val REQ_EXPORT = 1; private const val REQ_IMPORT = 2 }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        pad = (16 * resources.displayMetrics.density).toInt()
        root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(pad, pad, pad, pad) }
        info = TextView(this).apply { text = "불러오는 중…"; textSize = 13f }
        root.addView(info)
        setContentView(ScrollView(this).apply { addView(root) })
        load()
    }

    private fun button(t: String, onClick: () -> Unit) = Button(this).apply {
        text = t; isAllCaps = false; setOnClickListener { onClick() }
    }.also { root.addView(it, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT)) }

    private fun area(title: String, lines: List<String>): EditText {
        root.addView(TextView(this).apply { text = "$title (${lines.size}개)"; textSize = 14f; setPadding(0, pad, 0, pad / 4) })
        return EditText(this).apply {
            setText(lines.joinToString("\n"))
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
            minLines = 3; maxLines = 8; textSize = 12f
        }.also { root.addView(it, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT)) }
    }

    private fun strs(a: JSONArray?) = if (a == null) emptyList() else (0 until a.length()).map { a.optString(it) }
    private fun lines(e: EditText) = JSONArray(e.text.toString().split('\n').map { it.trim() }.filter { it.isNotEmpty() })

    private fun bg(msg: String, job: () -> String?, done: (() -> Unit)? = null) {
        info.text = msg
        Thread {
            val r = runCatching(job)
            runOnUiThread {
                r.onSuccess { m -> info.text = m ?: ""; m?.let { Toast.makeText(this, it, Toast.LENGTH_LONG).show() }; done?.invoke() }
                r.onFailure { info.text = "⚠️ ${it.message}"; Toast.makeText(this, "오류: ${it.message}", Toast.LENGTH_LONG).show() }
            }
        }.start()
    }

    private fun load() {
        Thread {
            val r = runCatching { val c = Cleaner(this); Pair(c.rules(), runCatching { c.learned() }.getOrNull()) }
            runOnUiThread { r.onSuccess { (rules, learned) -> build(rules, learned) }.onFailure { info.text = "⚠️ ${it.message}" } }
        }.start()
    }

    private fun build(rules: JSONObject, learned: JSONObject?) {
        root.removeAllViews(); ruleEdits.clear(); accEdits.clear()
        val store = Store(this)
        info = TextView(this).apply { textSize = 13f }
        root.addView(info)
        val lb = store.lastBackup
        root.addView(TextView(this).apply {
            textSize = 12f
            text = "PC 확장프로그램과 같은 규칙입니다. 백업 파일은 PC와 휴대폰이 같은 형식이라, PC에서 저장한 백업을 여기서 불러오면 학습 내용이 합쳐집니다.\n" +
                "마지막 백업: " + (if (lb > 0) SimpleDateFormat("yyyy.MM.dd", Locale.KOREA).format(Date(lb)) else "없음")
        })
        button("백업 파일 저장") {
            startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json")
                .putExtra(Intent.EXTRA_TITLE, "DaumSpamCleaner_backup_app_" + SimpleDateFormat("yyyyMMdd", Locale.KOREA).format(Date()) + ".json"), REQ_EXPORT)
        }
        button("백업 파일 불러오기 (PC 백업도 가능)") {
            startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), REQ_IMPORT)
        }

        for ((k, t) in RULE_FIELDS) ruleEdits[k] = area(t, strs(rules.optJSONArray(k)))
        if (learned != null) {
            for ((k, t) in ACC_FIELDS) {
                val key = when (k) { "addrs:1" -> "addrs"; "addrs:-1" -> "addrsU"; "domains:1" -> "domains"; else -> "domainsU" }
                accEdits[k] = area(t, strs(learned.optJSONArray(key)))
            }
            root.addView(TextView(this).apply { textSize = 12f; text = "줄을 다른 칸으로 옮기면 확실/불확실이 바뀌고, 지우면 다시 배우지 않습니다." })
            val sc = learned.optJSONObject("score") ?: JSONObject()
            scoreEdit = area("주소별 판단 점수 (주소 스팸횟수 정상점수)", sc.keys().asSequence().map { a ->
                val o = sc.getJSONObject(a); "$a ${o.optInt("sp")} ${o.optInt("ok")}" }.toList())
        }

        button("저장") {
            val lists = JSONObject(); for ((k, e) in ruleEdits) lists.put(k, lines(e))
            val acc = JSONObject(); for ((k, e) in accEdits) acc.put(k, lines(e))
            val score = JSONObject()
            scoreEdit?.text?.toString()?.split('\n')?.forEach { line ->
                val p = line.trim().split(Regex("\\s+"))
                if (p.isNotEmpty() && p[0].contains("@")) score.put(p[0].lowercase(), JSONObject().put("sp", p.getOrNull(1)?.toIntOrNull()?.coerceAtLeast(0) ?: 0).put("ok", p.getOrNull(2)?.toIntOrNull()?.coerceAtLeast(0) ?: 0))
            }
            bg("저장 중…", {
                val c = Cleaner(this); c.saveRules(lists)
                if (accEdits.isNotEmpty()) c.saveLearned(acc, score)
                "저장했습니다. 다음 정리부터 적용됩니다."
            }) { load() }
        }
        button("스팸메일함 다시 학습 (추가 학습)") {
            bg("스팸메일함을 학습하는 중…", {
                val l = Cleaner(this).relearn()
                "학습했습니다. 주소 확실 ${l.getJSONArray("addrs").length()} · 불확실 ${l.getJSONArray("addrsU").length()} / 도메인 확실 ${l.getJSONArray("domains").length()} · 불확실 ${l.getJSONArray("domainsU").length()}"
            }) { load() }
        }
        button("검사 기록 초기화 (학습 내용은 유지)") {
            AlertDialog.Builder(this)
                .setMessage("이 계정의 검사 기록을 지웁니다. 다음 자동 정리부터 최근 2주 메일을 처음부터 다시 검사합니다. 학습 내용은 그대로입니다.")
                .setPositiveButton("초기화") { _, _ -> Cleaner(this).resetProgress(); Toast.makeText(this, "초기화했습니다", Toast.LENGTH_SHORT).show() }
                .setNegativeButton("취소", null).show()
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        val uri = data?.data ?: return
        if (resultCode != RESULT_OK) return
        val ver = runCatching { packageManager.getPackageInfo(packageName, 0).versionName }.getOrNull() ?: ""
        when (requestCode) {
            REQ_EXPORT -> bg("백업 파일 저장 중…", {
                val text = Cleaner(this).exportBackup(ver)
                contentResolver.openOutputStream(uri, "wt")!!.use { it.write(text.toByteArray()) }
                "백업 파일을 저장했습니다."
            })
            REQ_IMPORT -> bg("백업 파일 불러오는 중…", {
                val text = contentResolver.openInputStream(uri)!!.bufferedReader().use { it.readText() }
                "✅ 백업(${Cleaner(this).importBackup(text)})을 지금 학습 내용과 합쳤습니다."
            }) { load() }
        }
    }
}
