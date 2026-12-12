package kr.ky.daumspam

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject
import org.json.JSONTokener
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * PC 확장프로그램과 같은 판정·학습 코드(rules.js, core.js)를 화면 없는 WebView 안에서 실행합니다.
 * 앱 전용 연결 코드는 assets/glue.js.
 * 반드시 메인 스레드가 아닌 곳(작업 스레드, WorkManager)에서 call() 하세요.
 */
class JsEngine private constructor(ctx: Context) {
    private val app = ctx.applicationContext
    private val main = Handler(Looper.getMainLooper())
    private lateinit var web: WebView
    @Volatile private var input: String = "{}"

    inner class Bridge {
        @JavascriptInterface
        fun input(): String = this@JsEngine.input
    }

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    private fun start() {
        val ready = CountDownLatch(1)
        main.post {
            web = WebView(app)
            web.settings.javaScriptEnabled = true
            web.addJavascriptInterface(Bridge(), "Android")
            web.webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView, url: String) {
                    for (f in listOf("rules.js", "core.js", "glue.js")) {
                        val code = app.assets.open(f).bufferedReader().use { it.readText() }
                        view.evaluateJavascript(code, null)
                    }
                    ready.countDown()
                }
            }
            web.loadDataWithBaseURL("https://daumspam.local/", "<html><body></body></html>", "text/html", "utf-8", null)
        }
        if (!ready.await(20, TimeUnit.SECONDS)) throw IllegalStateException("판정 엔진을 시작하지 못했습니다")
        val ping = callRaw("ping", JSONObject())
        if (ping !is JSONObject || !ping.optBoolean("ok")) throw IllegalStateException("판정 엔진 확인 실패")
    }

    private fun callRaw(op: String, args: JSONObject): Any? {
        val done = CountDownLatch(1)
        var out: String? = null
        input = args.toString()
        main.post {
            web.evaluateJavascript("DSC_APP(${JSONObject.quote(op)})") { r -> out = r; done.countDown() }
        }
        if (!done.await(120, TimeUnit.SECONDS)) throw IllegalStateException("판정 엔진 응답 없음 ($op)")
        // evaluateJavascript 결과는 JSON으로 감싼 문자열
        val s = JSONTokener(out ?: "null").nextValue() as? String ?: throw IllegalStateException("판정 엔진 오류 ($op)")
        return JSONTokener(s).nextValue()
    }

    /** op 실행 → 결과 값(JSONObject/JSONArray/기본값). 실패하면 예외 */
    @Synchronized
    fun call(op: String, vararg args: Pair<String, Any?>): Any {
        val a = JSONObject()
        for ((k, v) in args) a.put(k, v ?: JSONObject.NULL)
        val r = callRaw(op, a) as? JSONObject ?: throw IllegalStateException("판정 엔진 오류 ($op)")
        if (!r.optBoolean("ok")) throw IllegalStateException("판정 엔진 오류 ($op): ${r.optString("error")}")
        return r.get("v")
    }

    fun obj(op: String, vararg args: Pair<String, Any?>): JSONObject = call(op, *args) as JSONObject

    companion object {
        @Volatile private var inst: JsEngine? = null
        fun get(ctx: Context): JsEngine {
            check(Looper.myLooper() != Looper.getMainLooper()) { "JsEngine은 메인 스레드에서 쓸 수 없습니다" }
            inst?.let { return it }
            synchronized(this) {
                inst?.let { return it }
                val e = JsEngine(ctx); e.start(); inst = e; return e
            }
        }
    }
}
