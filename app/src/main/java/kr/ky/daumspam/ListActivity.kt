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
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** 확인할 메일(스팸 후보·확인 필요·보류) 목록과 처리 기록 */
class ListActivity : Activity() {
    private lateinit var store: Store
    private lateinit var list: LinearLayout
    private lateinit var tabs: LinearLayout
    private lateinit var bottom: LinearLayout
    private var mode = "pending"
    private var tab = Cat.SPAM
    private val selected = HashSet<String>()
    private var pad = 0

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
        bottom = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(pad / 2, 0, pad / 2, pad / 2) }
        root.addView(bottom)
        setContentView(root)

        if (mode == "pending") {
            val p = store.pending()
            tab = listOf(Cat.SPAM, Cat.ASK, Cat.HOLD).firstOrNull { c -> p.any { it.cat == c } } ?: Cat.ASK
        }
        render()
    }

    private fun when_(t: String) = if (t.length >= 12) "${t.substring(4, 6)}/${t.substring(6, 8)} ${t.substring(8, 10)}:${t.substring(10, 12)}" else ""

    private fun mailView(i: Store.Item, extra: String = ""): TextView = TextView(this).apply {
        text = "${i.mail.name.ifEmpty { i.mail.addr }}  <${i.mail.addr}>\n${i.mail.subject}\n${when_(i.mail.recvTime)} · ${i.why}$extra"
        textSize = 13f
        setPadding(pad / 2, pad / 2, 0, pad / 2)
    }

    private fun render() {
        tabs.removeAllViews(); list.removeAllViews(); bottom.removeAllViews()
        if (mode == "log") { renderLog(); return }

        val p = store.pending()
        for ((c, t) in listOf(Cat.SPAM to "스팸 후보", Cat.ASK to "확인 필요", Cat.HOLD to "보류")) {
            tabs.addView(Button(this).apply {
                text = "$t ${p.count { it.cat == c }}"; isAllCaps = false
                if (c == tab) setTextColor(Color.parseColor("#028090"))
                setOnClickListener { tab = c; selected.clear(); render() }
            }, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
        }
        val items = p.filter { it.cat == tab }
        list.addView(TextView(this).apply {
            textSize = 12f; setPadding(0, pad / 2, 0, pad / 2)
            text = when (tab) {
                Cat.SPAM -> "이전 메일 검사에서 찾은 스팸 후보입니다. 체크한 메일을 휴지통으로 옮깁니다."
                Cat.ASK -> "한글 이름 발신자 중 광고가 아닌 메일입니다. [스팸]은 바로 휴지통으로, [정상]은 목록에서 빠집니다. 고른 결과는 기억해서 다음부터 묻지 않습니다."
                else -> "서울대·분당서울대병원·관공서 메일입니다. 필요하면 체크해서 옮기고, 나머지는 [숨기기]로 정리하세요."
            }
        })
        if (items.isEmpty()) list.addView(TextView(this).apply { text = "없음"; setPadding(0, pad, 0, 0) })

        if (tab == Cat.SPAM && selected.isEmpty() && items.isNotEmpty()) items.forEach { selected += it.mail.id }

        for (i in items) {
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            if (tab == Cat.ASK) {
                val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
                col.addView(Button(this).apply { text = "스팸"; setOnClickListener { decide(i, true) } })
                col.addView(Button(this).apply { text = "정상"; setOnClickListener { decide(i, false) } })
                row.addView(col)
            } else {
                row.addView(CheckBox(this).apply {
                    isChecked = i.mail.id in selected
                    setOnCheckedChangeListener { _, on -> if (on) selected += i.mail.id else selected -= i.mail.id }
                })
            }
            row.addView(mailView(i), LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
            list.addView(row)
            list.addView(View(this).apply { setBackgroundColor(Color.LTGRAY) }, LinearLayout.LayoutParams(MATCH_PARENT, 1))
        }

        if (tab != Cat.ASK && items.isNotEmpty()) {
            bottom.addView(Button(this).apply {
                text = "선택 안 한 것 숨기기"; isAllCaps = false
                setOnClickListener {
                    store.dropPending(items.filter { it.mail.id !in selected }.map { it.mail.id }); render()
                }
            }, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
            bottom.addView(Button(this).apply {
                text = "선택 메일 휴지통으로"; isAllCaps = false; setTextColor(Color.parseColor("#C0392B"))
                setOnClickListener {
                    val sel = items.filter { it.mail.id in selected }
                    if (sel.isEmpty()) return@setOnClickListener
                    AlertDialog.Builder(this@ListActivity)
                        .setMessage("${sel.size}건을 휴지통으로 옮깁니다. 휴지통에서 복구할 수 있습니다.")
                        .setPositiveButton("옮기기") { _, _ -> trash(sel) }
                        .setNegativeButton("취소", null).show()
                }
            }, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
        }
    }

    private fun decide(i: Store.Item, spam: Boolean) {
        store.rememberChoice(i.mail.addr, spam)
        if (spam) trash(listOf(i)) else { store.dropPending(listOf(i.mail.id)); render() }
    }

    private fun trash(items: List<Store.Item>) {
        Thread {
            val r = runCatching { Cleaner(this).trash(items) }
            runOnUiThread {
                r.onSuccess { Toast.makeText(this, "${items.size}건을 휴지통으로 옮겼습니다", Toast.LENGTH_SHORT).show(); selected.clear() }
                r.onFailure { Toast.makeText(this, "오류: ${it.message}", Toast.LENGTH_LONG).show() }
                render()
            }
        }.start()
    }

    private fun renderLog() {
        val log = store.log()
        list.addView(TextView(this).apply {
            textSize = 12f; setPadding(0, pad / 2, 0, pad / 2)
            text = "휴지통으로 옮긴 메일 (이 휴대폰에서 처리한 최근 500건). 잘못 옮겨진 메일은 다음 메일 휴지통에서 복구하세요."
        })
        if (log.isEmpty()) list.addView(TextView(this).apply { text = "없음" })
        val f = SimpleDateFormat("M/d HH:mm", Locale.KOREA)
        for (i in log) {
            list.addView(mailView(i, "\n처리: ${f.format(Date(i.t))} ${i.how}"))
            list.addView(View(this).apply { setBackgroundColor(Color.LTGRAY) }, LinearLayout.LayoutParams(MATCH_PARENT, 1))
        }
    }
}
