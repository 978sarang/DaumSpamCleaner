package kr.ky.daumspam

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MainActivity : Activity() {
    private lateinit var store: Store
    private lateinit var status: TextView
    private lateinit var pendingBtn: Button
    private lateinit var batteryBtn: Button
    private var busy = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = Store(this)

        val pad = (16 * resources.displayMetrics.density).toInt()
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(pad, pad, pad, pad) }
        fun label(t: String, size: Float = 14f) = TextView(this).apply {
            text = t; textSize = size; setPadding(0, pad / 2, 0, pad / 4)
        }.also { root.addView(it) }
        fun button(t: String, onClick: () -> Unit) = Button(this).apply {
            text = t; isAllCaps = false; setOnClickListener { onClick() }
        }.also { root.addView(it, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT)) }

        label("다음 메일 스팸 정리 v${packageManager.getPackageInfo(packageName, 0).versionName}", 20f)
        status = label("", 15f)

        button("다음 메일 로그인") { startActivity(Intent(this, LoginActivity::class.java)) }

        Switch(this).apply {
            text = "자동 정리 (${SpamWorker.INTERVAL_MIN}분마다, 최근 ${Cleaner.AUTO_DAYS}일 새 메일)"
            textSize = 15f
            isChecked = store.autoEnabled
            setOnCheckedChangeListener { _, on ->
                store.autoEnabled = on
                if (on) { SpamWorker.schedule(this@MainActivity); SpamWorker.runNow(this@MainActivity) } else SpamWorker.cancel(this@MainActivity)
                refresh()
            }
        }.also { root.addView(it, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = pad / 2 }) }

        button("지금 정리 (새 메일)") { runInBg("정리 중…") { Cleaner(this).runAuto().let { "새 메일 ${it.fresh}건 확인 · 스팸 ${it.spam}건 스팸메일함 · 확인 필요 ${it.ask} · 보류 ${it.hold}" } } }
        pendingBtn = button("확인할 메일") { startActivity(Intent(this, ListActivity::class.java).putExtra("mode", "pending")) }
        button("처리 기록 (스팸메일함으로 옮긴 메일)") { startActivity(Intent(this, ListActivity::class.java).putExtra("mode", "log")) }
        button("통계 (최근 30일·전체, 파이차트)") { startActivity(Intent(this, StatsActivity::class.java)) }
        button("최근 판정 (정상 포함, 새 메일마다)") { startActivity(Intent(this, ListActivity::class.java).putExtra("mode", "recent")) }

        label("2주 이전 메일 (수동) — 지난번에 멈춘 곳부터 이어서 검사합니다. 바로 지우지 않고 '확인할 메일'에 올립니다.", 13f)
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        for (n in listOf(300, 1000, 3000)) row.addView(Button(this).apply {
            text = "${n}건"; setOnClickListener { scanOlder(n) }
        }, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
        root.addView(row)

        button("규칙 관리") { startActivity(Intent(this, RulesActivity::class.java)) }
        batteryBtn = button("배터리 최적화에서 제외 (자동 정리가 멈추지 않게)") {
            startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")))
        }

        label(
            "• 스팸은 스팸메일함으로 옮깁니다. 잘못 옮겨지면 다음 메일에서 '스팸해제'로 되돌리세요(프로그램이 기억합니다).\n" +
            "• 판정 규칙과 학습은 PC 확장프로그램과 같습니다. [규칙 관리]에서 PC 백업 파일을 불러와 학습 내용을 이어갈 수 있습니다.\n" +
            "• 서울대·분당서울대병원·관공서 메일은 '보류', 한글 이름 + 광고 아닌 제목은 '확인 필요'로 모읍니다.\n" +
            "• 안드로이드 제한으로 자동 정리는 15분 간격이며, 휴대폰 상태에 따라 조금 늦어질 수 있습니다.\n" +
            "• PC 확장프로그램과 함께 써도 됩니다(같은 메일을 두 번 옮기지 않습니다).", 12f
        )

        setContentView(ScrollView(this).apply { addView(root) })

        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED)
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        if (store.autoEnabled) SpamWorker.schedule(this)
    }

    override fun onResume() { super.onResume(); refresh() }

    private fun refresh() {
        val p = store.pending()
        val cats = (0 until p.length()).map { p.getJSONObject(it).optString("cat") }
        val ask = cats.count { it == "ask" }; val hold = cats.count { it == "hold" }; val spam = cats.count { it == "spam" }
        pendingBtn.text = "확인할 메일 — 스팸 후보 $spam · 확인 필요 $ask · 보류 $hold"
        val pm = getSystemService(PowerManager::class.java)
        batteryBtn.visibility = if (pm.isIgnoringBatteryOptimizations(packageName)) android.view.View.GONE else android.view.View.VISIBLE

        val acct = store.lastAccount.ifEmpty { "로그인 안 됨" }
        val last = if (store.lastTime == 0L) "아직 실행 전" else {
            val t = SimpleDateFormat("M/d HH:mm", Locale.KOREA).format(Date(store.lastTime))
            store.lastError?.let { "$t ⚠️ $it" } ?: "$t — 새 메일 ${store.lastFresh}건 확인, 스팸메일함 ${store.lastMoved}건"
        }
        status.text = "계정: $acct\n자동 정리: ${if (store.autoEnabled) "켜짐" else "꺼짐"}\n마지막 정리: $last\n${Cleaner(this).rangeText()}"
    }

    private fun scanOlder(n: Int) = runInBg("이전 메일 검사 중…") {
        val r = Cleaner(this).scanOlder(n) { msg -> runOnUiThread { status.text = msg } }
        if (r.end && r.scanned == 0) "이미 가장 오래된 메일까지 검사를 마쳤습니다."
        else "이전 메일 ${r.scanned}건 검사: 스팸 후보 ${r.spam} · 확인 필요 ${r.ask} · 보류 ${r.hold}\n→ '확인할 메일'에서 확인 후 스팸메일함으로 옮기세요." +
            if (r.end) "\n(가장 오래된 메일까지 완료)" else ""
    }

    private fun runInBg(msg: String, job: () -> String) {
        if (busy) return
        busy = true
        status.text = msg
        Thread {
            val r = runCatching(job)
            runOnUiThread {
                busy = false
                refresh()
                r.onSuccess { AlertDialog.Builder(this).setMessage(it).setPositiveButton("확인", null).show() }
                r.onFailure { e ->
                    if (e is LoginRequiredException) {
                        Toast.makeText(this, "다음 메일 로그인이 필요합니다", Toast.LENGTH_LONG).show()
                        startActivity(Intent(this, LoginActivity::class.java))
                    } else AlertDialog.Builder(this).setMessage("오류: ${e.message}").setPositiveButton("확인", null).show()
                }
            }
        }.start()
    }
}
