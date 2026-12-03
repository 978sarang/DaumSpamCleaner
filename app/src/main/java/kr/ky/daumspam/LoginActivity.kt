package kr.ky.daumspam

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast

/** 앱 안에서 다음 메일에 로그인 → 이 쿠키로 자동 정리 */
class LoginActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var info: TextView
    private var checking = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pad = (8 * resources.displayMetrics.density).toInt()
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        info = TextView(this).apply {
            text = "다음 메일에 로그인한 뒤 [로그인 완료]를 누르세요."
            setPadding(pad * 2, pad, pad * 2, 0); textSize = 14f
        }
        root.addView(info)
        root.addView(Button(this).apply {
            text = "로그인 완료"
            setOnClickListener { check(true) }
        }, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))

        web = WebView(this)
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
                val u = req.url
                if (u.scheme == "http" || u.scheme == "https") return false
                // 카카오톡으로 로그인 등 앱 연결
                return try {
                    val i = if (u.scheme == "intent") Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME) else Intent(Intent.ACTION_VIEW, u)
                    startActivity(i); true
                } catch (e: Exception) {
                    Toast.makeText(this@LoginActivity, "이 방식은 앱에서 열 수 없습니다. 아이디/비밀번호로 로그인해 주세요.", Toast.LENGTH_LONG).show(); true
                }
            }

            override fun onPageFinished(view: WebView, url: String) {
                CookieManager.getInstance().flush()
                val host = Uri.parse(url).host ?: ""
                if (host == "m.mail.daum.net" || host == "mail.daum.net") check(false)
            }
        }
        root.addView(web, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        setContentView(root)
        web.loadUrl("https://m.mail.daum.net/")
    }

    private fun check(userPressed: Boolean) {
        if (checking) return
        checking = true
        info.text = "로그인 확인 중…"
        Thread {
            val r = runCatching { DaumApi.account() }
            runOnUiThread {
                checking = false
                r.onSuccess { acct ->
                    Store(this).apply { lastAccount = acct; loginNotified = false }
                    Toast.makeText(this, "$acct 로그인 확인", Toast.LENGTH_SHORT).show()
                    setResult(RESULT_OK); finish()
                }.onFailure {
                    info.text = if (userPressed) "아직 로그인되지 않았습니다. 로그인을 마친 뒤 다시 눌러 주세요. (${it.message})"
                    else "다음 메일에 로그인한 뒤 [로그인 완료]를 누르세요."
                }
            }
        }.start()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (web.canGoBack()) web.goBack() else super.onBackPressed()
    }
}
