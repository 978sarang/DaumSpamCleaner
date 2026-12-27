package kr.ky.daumspam

import android.app.Activity
import android.app.AlertDialog
import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** 확인할 메일(스팸 후보·확인 필요·보류)과 처리 기록 — PC 확장프로그램 패널과 같은 동작 */
class ListActivity : Activity() {
    private lateinit var store: Store
    private lateinit var list: LinearLayout
    private lateinit var tabs: LinearLayout
    private lateinit var bottom: LinearLayout
    private lateinit var selInfo: TextView
    private var mode = "pending"
    private var tab = "spam"
    private val selected = HashSet<String>()
    private val preselectDone = HashSet<String>()
    private var pad = 0

    private val CATS = listOf("spam" to "스팸 후보", "ask" to "확인 필요", "hold" to "보류")

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = Store(this)
        mode = intent.getStringExtra("mode") ?: "pending"
        pad = (12 * resources.displayMetrics.density).toInt()

        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        tabs = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(pad / 2, pad / 2, pad / 2, 0) }
        root.addView(tabs)
        list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(pad, 0, pad, pad) }
        root.addView(ScrollView(this).apply { addView(list) }, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        selInfo = TextView(this).apply { setPadding(pad, pad / 4, pad, 0); textSize = 13f }
        root.addView(selInfo)
        bottom = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(pad / 2, 0, pad / 2, pad / 2) }
        root.addView(bottom)
        setContentView(root)

        if (mode == "pending") {
            val p = items()
            tab = CATS.map { it.first }.firstOrNull { c -> p.any { it.optString("cat") == c } } ?: "ask"
        }
        render()
    }

    private fun items(): List<JSONObject> { val p = store.pending(); return (0 until p.length()).map { p.getJSONObject(it) } }
    private fun id(i: JSONObject) = i.getJSONObject("m").optString("id")

    private fun when_(t: String) = if (t.length >= 12) "${t.substring(4, 6)}/${t.substring(6, 8)} ${t.substring(8, 10)}:${t.substring(10, 12)}" else ""

    private fun mailView(i: JSONObject, extra: String = ""): TextView = TextView(this).apply {
        val m = i.getJSONObject("m"); val f = m.optJSONObject("from")
        val name = f?.optString("name").orEmpty(); val addr = f?.optString("addr").orEmpty()
        text = "${name.ifEmpty { addr }}  <$addr>\n${m.optString("subject")}\n${when_(m.optString("recvTime"))} · ${i.optString("why")}$extra"
        textSize = 13f
        setPadding(pad / 2, pad / 2, 0, pad / 2)
    }

    private fun btn(t: String, color: String? = null, onClick: () -> Unit) = Button(this).apply {
        text = t; isAllCaps = false; color?.let { setTextColor(Color.parseColor(it)) }; setOnClickListener { onClick() }
    }

    private fun updateSel(here: List<JSONObject>) {
        val n = here.count { id(it) in selected }
        selInfo.text = if (mode == "log") "" else "선택 ${n}건 / ${here.size}건"
    }

    private fun render() {
        tabs.removeAllViews(); list.removeAllViews(); bottom.removeAllViews()
        if (mode == "log") { renderLog(); return }
        if (mode == "recent") { renderRecent(); return }

        val all = items()
        for ((c, t) in CATS) tabs.addView(btn("$t ${all.count { it.optString("cat") == c }}", if (c == tab) "#028090" else null) {
            tab = c; selected.clear(); render()
        }, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))

        val here = all.filter { it.optString("cat") == tab }
        // 스팸 후보와 '이력 있는 보류'는 처음 볼 때 미리 체크
        for (i in here) if (id(i) !in preselectDone) { preselectDone += id(i); if (tab == "spam" || i.optBoolean("pre")) selected += id(i) }

        list.addView(TextView(this).apply {
            textSize = 12f; setPadding(0, pad / 2, 0, pad / 4)
            text = when (tab) {
                "spam" -> "이전 메일 검사에서 찾은 스팸 후보입니다. 체크한 메일을 스팸메일함으로 옮깁니다."
                "ask" -> "판정이 애매한 메일입니다. 한 통씩 [스팸]/[정상]을 누르거나, 체크한 뒤 아래 버튼으로 한꺼번에 처리하세요. 고른 결과는 기억합니다."
                else -> "서울대·분당서울대병원·관공서 메일입니다. 옮기면 그 주소 스팸 +1, 숨기면 정상 +1로 쌓여 다음 판정에 반영됩니다."
            }
        })
        if (here.isNotEmpty()) list.addView(LinearLayout(this).apply {
            addView(btn("전체 선택") { here.forEach { selected += id(it) }; render() })
            addView(btn("전체 해제") { here.forEach { selected -= id(it) }; render() })
        })
        if (here.isEmpty()) list.addView(TextView(this).apply { text = "없음"; setPadding(0, pad, 0, 0) })

        for (i in here) {
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
            col.addView(CheckBox(this).apply {
                isChecked = id(i) in selected
                setOnCheckedChangeListener { _, on -> if (on) selected += id(i) else selected -= id(i); updateSel(here) }
            })
            if (tab == "ask") {
                col.addView(btn("스팸") { confirmMove(listOf(i), here.size) })
                col.addView(btn("정상") { doOk(listOf(i)) })
            }
            row.addView(col)
            row.addView(mailView(i), LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
            list.addView(row)
            list.addView(View(this).apply { setBackgroundColor(Color.LTGRAY) }, LinearLayout.LayoutParams(MATCH_PARENT, 1))
        }

        if (here.isNotEmpty()) {
            if (tab == "ask") bottom.addView(btn("선택 정상 처리") {
                val sel = here.filter { id(it) in selected }
                if (sel.isEmpty()) return@btn
                AlertDialog.Builder(this).setMessage("${sel.size}건을 정상으로 처리합니다.\n이 보낸 사람들은 다음부터 묻지 않습니다.")
                    .setPositiveButton("정상 처리") { _, _ -> doOk(sel) }.setNegativeButton("취소", null).show()
            }, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
            else bottom.addView(btn("선택 안 한 것 숨기기") {
                val hid = here.filter { id(it) !in selected }
                bg({ Cleaner(this).hide(hid, tab) }) { render() }
            }, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
            bottom.addView(btn("선택 메일 스팸메일함으로", "#C0392B") {
                confirmMove(here.filter { id(it) in selected }, here.size)
            }, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
        }
        updateSel(here)
    }

    /** 옮기기 전 확인. 칸 전체(2통 이상)를 옮길 때는 한 번 더 묻습니다 */
    private fun confirmMove(sel: List<JSONObject>, tabTotal: Int) {
        if (sel.isEmpty()) return
        val tabName = CATS.first { it.first == tab }.second
        AlertDialog.Builder(this)
            .setMessage("${sel.size}건을 스팸메일함으로 옮깁니다.\n스팸메일함에서 '스팸해제'로 되돌릴 수 있습니다.")
            .setPositiveButton("옮기기") { _, _ ->
                if (sel.size >= 2 && sel.size == tabTotal) {
                    AlertDialog.Builder(this)
                        .setMessage("⚠️ '$tabName' 칸의 메일 ${sel.size}건 전체를 스팸으로 옮기려고 합니다.\n전체 선택이 실수가 아닌지 다시 확인해 주세요.\n\n정말 전부 옮길까요?")
                        .setPositiveButton("전부 옮기기") { _, _ -> doMove(sel) }
                        .setNegativeButton("취소") { _, _ -> Toast.makeText(this, "전체 이동을 취소했습니다", Toast.LENGTH_SHORT).show() }
                        .show()
                } else doMove(sel)
            }
            .setNegativeButton("취소", null).show()
    }

    private fun doMove(sel: List<JSONObject>) = bg({ Cleaner(this).moveSelected(sel) }) {
        Toast.makeText(this, "${sel.size}건을 스팸메일함으로 옮겼습니다", Toast.LENGTH_SHORT).show()
        sel.forEach { selected -= id(it) }; render()
    }

    private fun doOk(sel: List<JSONObject>) = bg({ Cleaner(this).markOk(sel) }) {
        Toast.makeText(this, "${sel.size}건을 정상으로 처리했습니다", Toast.LENGTH_SHORT).show()
        sel.forEach { selected -= id(it) }; render()
    }

    private fun bg(job: () -> Unit, done: () -> Unit) {
        Thread {
            val r = runCatching(job)
            runOnUiThread {
                r.onSuccess { done() }
                r.onFailure { Toast.makeText(this, "오류: ${it.message}", Toast.LENGTH_LONG).show(); render() }
            }
        }.start()
    }

    private fun renderRecent() {
        val rec = store.recent()
        val label = mapOf("spam" to "스팸", "ask" to "확인 필요", "hold" to "보류", "clean" to "정상")
        val cats = (0 until rec.length()).map { rec.getJSONObject(it).optString("cat") }
        list.addView(TextView(this).apply {
            textSize = 12f; setPadding(0, pad / 2, 0, pad / 2)
            text = "새 메일마다 어떻게 판정했는지 (정상 포함, 최근 300통). 빠진 메일이 없는지 확인할 때 보세요.\n" +
                "스팸 ${cats.count { it == "spam" }} · 확인 필요 ${cats.count { it == "ask" }} · 보류 ${cats.count { it == "hold" }} · 정상 ${cats.count { it == "clean" }}"
        })
        if (rec.length() == 0) list.addView(TextView(this).apply { text = "아직 없음 (v1.3.0부터 기록)" })
        val f = SimpleDateFormat("M/d HH:mm", Locale.KOREA)
        list.addView(TextView(this).apply {
            textSize = 12f; setPadding(0, 0, 0, pad / 2); setTextColor(Color.parseColor("#028090"))
            text = "판정이 틀렸으면 [스팸으로] / [정상으로]를 누르세요. 메일을 옮기고, 그 주소는 다음부터 바로 그렇게 판정합니다 (보통 학습보다 2배 무겁게 반영)."
        })
        for (k in 0 until rec.length()) {
            val i = rec.getJSONObject(k)
            val fix = i.optString("fix"); val now = fix.ifEmpty { i.optString("cat") }
            val fixTxt = if (fix.isEmpty()) "" else "  →  직접 고침: ${if (fix == "spam") "스팸" else "정상"}"
            list.addView(mailView(i, "\n판정: ${label[i.optString("cat")] ?: i.optString("cat")} · ${f.format(Date(i.optLong("t")))} ${i.optString("how")}$fixTxt"))
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(pad / 2, 0, 0, pad / 3) }
            if (now != "spam") row.addView(btn("스팸으로", "#c0392b") { confirmFix(i, "spam") })
            if (now == "spam" || now == "ask" || now == "hold") row.addView(btn("정상으로", "#028090") { confirmFix(i, "ham") })
            if (row.childCount > 0) list.addView(row)
            list.addView(View(this).apply { setBackgroundColor(Color.LTGRAY) }, LinearLayout.LayoutParams(MATCH_PARENT, 1))
        }
        selInfo.text = ""
    }

    private fun confirmFix(i: JSONObject, to: String) {
        val m = i.getJSONObject("m"); val addr = m.optJSONObject("from")?.optString("addr").orEmpty()
        val now = i.optString("fix").ifEmpty { i.optString("cat") }
        val msg = if (to == "spam") "스팸메일함으로 옮기고, $addr 에서 오는 메일은 앞으로 바로 스팸으로 보냅니다."
            else (if (now == "spam") "받은메일함으로 되돌리고, " else "") + "$addr 에서 오는 메일은 앞으로 정상으로 판정합니다."
        AlertDialog.Builder(this).setMessage(msg)
            .setPositiveButton(if (to == "spam") "스팸으로" else "정상으로") { _, _ ->
                bg({ Cleaner(this).correct(i, to) }) {
                    Toast.makeText(this, if (to == "spam") "스팸으로 고쳤습니다" else "정상으로 고쳤습니다", Toast.LENGTH_SHORT).show(); render()
                }
            }.setNegativeButton("취소", null).show()
    }

    private fun renderLog() {
        val log = store.log()
        list.addView(TextView(this).apply {
            textSize = 12f; setPadding(0, pad / 2, 0, pad / 2)
            text = "스팸메일함으로 옮긴 메일 (이 휴대폰에서 처리한 최근 500건). 잘못 옮겨진 메일은 다음 메일 스팸메일함에서 '스팸해제'로 되돌리세요."
        })
        if (log.length() == 0) list.addView(TextView(this).apply { text = "없음" })
        val f = SimpleDateFormat("M/d HH:mm", Locale.KOREA)
        for (k in 0 until log.length()) {
            val i = log.getJSONObject(k)
            list.addView(mailView(i, "\n처리: ${f.format(Date(i.optLong("t")))} ${i.optString("how")}"))
            list.addView(View(this).apply { setBackgroundColor(Color.LTGRAY) }, LinearLayout.LayoutParams(MATCH_PARENT, 1))
        }
        selInfo.text = ""
    }
}
