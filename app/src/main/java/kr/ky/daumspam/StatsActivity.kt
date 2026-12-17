package kr.ky.daumspam

import android.app.Activity
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONObject

/** 통계 — 최근 30일과 전체, 파이차트 (PC 확장프로그램 [통계] 칸과 같은 내용) */
class StatsActivity : Activity() {
    private lateinit var root: LinearLayout
    private var dp = 1f

    private val JUDGE = listOf(Triple("spam", "스팸 (자동 이동)", "#c0392b"), Triple("ask", "확인 필요", "#e67e22"),
        Triple("hold", "보류", "#95a5a6"), Triple("clean", "정상", "#02C39A"))
    private val WHO = listOf(Triple("autoMoved", "프로그램 (자동)", "#1E2761"), Triple("userPanel", "KY — 패널·앱에서", "#028090"),
        Triple("userDaum", "KY — 다음 메일에서 직접", "#02C39A"), Triple("daumFilter", "다음 메일 자체 필터", "#bdc3c7"))

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        dp = resources.displayMetrics.density
        val pad = (16 * dp).toInt()
        root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(pad, pad, pad, pad) }
        root.addView(TextView(this).apply { text = "통계 불러오는 중…"; textSize = 14f })
        setContentView(ScrollView(this).apply { addView(root) })
        Thread {
            val r = runCatching { Cleaner(this).stats() }
            runOnUiThread {
                root.removeAllViews()
                r.onSuccess { build(it) }.onFailure { root.addView(TextView(this).apply { text = "⚠️ ${it.message}" }) }
            }
        }.start()
    }

    private fun fmt(d: String) = if (d.length >= 8) "${d.substring(0, 4)}.${d.substring(4, 6)}.${d.substring(6, 8)}" else ""

    private fun build(s: JSONObject) {
        root.addView(TextView(this).apply { text = "통계"; textSize = 20f; setTypeface(null, Typeface.BOLD) })
        period("최근 30일 (${fmt(s.optString("from"))}~)", s.getJSONObject("recent"))
        period("전체 (${fmt(s.optString("first")).ifEmpty { "기록 시작" }}~)", s.getJSONObject("all"))
        root.addView(TextView(this).apply {
            textSize = 11f; setTextColor(Color.GRAY); setPadding(0, (12 * dp).toInt(), 0, 0)
            text = "· 새 메일 판정 결과는 이 버전부터 셉니다. 자동·직접 이동 수는 이전 처리 기록에서, '다음 메일에서 직접'과 자체 필터 수는 스팸메일함에 남아 있는 메일에서 가져왔습니다(받은 날짜 기준).\n" +
                "· 휴대폰 앱의 통계입니다. PC 통계와 합치려면 [규칙 관리]에서 백업을 주고받으세요."
        })
    }

    private fun period(title: String, sum: JSONObject) {
        root.addView(TextView(this).apply {
            text = title; textSize = 16f; setTypeface(null, Typeface.BOLD); setTextColor(Color.parseColor("#1E2761"))
            setPadding(0, (16 * dp).toInt(), 0, (4 * dp).toInt())
        })
        pieBlock("새 메일 판정 결과", JUDGE, sum)
        pieBlock("스팸을 누가 판정했나", WHO, sum)
        root.addView(TextView(this).apply {
            textSize = 12f
            text = "KY님이 정상으로 판정: 확인 필요에서 [정상] ${sum.optInt("userOk")} · 스팸해제로 되돌림 ${sum.optInt("undo")}"
        })
    }

    private fun pieBlock(title: String, defs: List<Triple<String, String, String>>, sum: JSONObject) {
        val parts = defs.map { (k, label, color) -> Triple(label, Color.parseColor(color), sum.optInt(k)) }
        val total = parts.sumOf { it.third }
        root.addView(TextView(this).apply {
            text = title; textSize = 13f; setTextColor(Color.parseColor("#028090")); setTypeface(null, Typeface.BOLD)
            setPadding(0, (8 * dp).toInt(), 0, (2 * dp).toInt())
        })
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        val size = (130 * dp).toInt()
        row.addView(PieView(this, parts.map { it.second to it.third }, total), LinearLayout.LayoutParams(size, size))
        val leg = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding((12 * dp).toInt(), 0, 0, 0) }
        for ((label, color, v) in parts) {
            val pct = if (total > 0) Math.round(v * 100.0 / total) else 0
            leg.addView(LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(0, (3 * dp).toInt(), 0, (3 * dp).toInt())
                addView(View(context).apply { setBackgroundColor(color) }, LinearLayout.LayoutParams((10 * dp).toInt(), (10 * dp).toInt()))
                addView(TextView(context).apply { text = "  $label  $v  ($pct%)"; textSize = 12f })
            })
        }
        row.addView(leg, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
        root.addView(row, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
    }

    /** 도넛 모양 파이차트, 가운데에 합계 */
    class PieView(ctx: Context, private val parts: List<Pair<Int, Int>>, private val total: Int) : View(ctx) {
        private val p = Paint(Paint.ANTI_ALIAS_FLAG)
        private val txt = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#1E2761"); textAlign = Paint.Align.CENTER; typeface = Typeface.DEFAULT_BOLD
        }
        override fun onDraw(c: Canvas) {
            val w = width.toFloat(); val h = height.toFloat(); val r = minOf(w, h) / 2 - 4f
            val box = RectF(w / 2 - r, h / 2 - r, w / 2 + r, h / 2 + r)
            if (total <= 0) { p.color = Color.parseColor("#eef1f5"); c.drawOval(box, p) }
            else {
                var a = -90f
                for ((color, v) in parts) {
                    if (v <= 0) continue
                    val sweep = 360f * v / total
                    p.color = color; c.drawArc(box, a, sweep, true, p)
                    a += sweep
                }
            }
            p.color = Color.WHITE; c.drawCircle(w / 2, h / 2, r * 0.52f, p)
            txt.textSize = r * 0.32f
            c.drawText(if (total > 0) "%,d".format(total) else "없음", w / 2, h / 2 + txt.textSize / 3, txt)
        }
    }
}
