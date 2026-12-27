package kr.ky.daumspam

import android.webkit.CookieManager
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

class LoginRequiredException : Exception("다음 메일 로그인이 필요합니다")

/**
 * 다음 메일 웹이 쓰는 목록/이동 API를 앱에서 호출합니다.
 * 로그인은 앱 안의 웹 화면(LoginActivity)에서 하고, 그 쿠키를 그대로 씁니다.
 */
object DaumApi {
    private const val API = "https://cmail.daum.net"
    private const val UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"

    private fun cookies(): String {
        val cm = CookieManager.getInstance()
        val parts = listOfNotNull(
            cm.getCookie("https://cmail.daum.net"),
            cm.getCookie("https://mail.daum.net"),
        ).flatMap { it.split(';') }.map { it.trim() }.filter { it.isNotEmpty() }
        // 같은 이름은 첫 번째 것만
        val seen = HashSet<String>()
        return parts.filter { seen.add(it.substringBefore('=')) }.joinToString("; ")
    }

    fun hasCookies(): Boolean = cookies().isNotEmpty()

    private fun open(path: String, method: String): HttpURLConnection {
        val c = URL(API + path).openConnection() as HttpURLConnection
        c.requestMethod = method
        c.instanceFollowRedirects = false
        c.connectTimeout = 15000
        c.readTimeout = 30000
        c.setRequestProperty("Cookie", cookies())
        c.setRequestProperty("Origin", "https://mail.daum.net")
        c.setRequestProperty("Referer", "https://mail.daum.net/")
        c.setRequestProperty("Accept", "application/json, text/plain, */*")
        c.setRequestProperty("User-Agent", UA)
        return c
    }

    private fun read(c: HttpURLConnection): String {
        val code = c.responseCode
        if (code == 401 || code == 403 || code in 300..399) throw LoginRequiredException()
        if (code !in 200..299) throw Exception("다음 메일 서버 응답 오류 (HTTP $code)")
        return c.inputStream.bufferedReader().use { it.readText() }
    }

    private fun getJson(path: String): JSONObject {
        val body = read(open(path, "GET"))
        val t = body.trimStart()
        if (!t.startsWith("{") && !t.startsWith("[")) throw LoginRequiredException()
        return if (t.startsWith("[")) JSONObject().put("data", JSONArray(t)) else JSONObject(t)
    }

    /** 로그인된 계정 주소 (계정별로 검사 기록을 따로 저장하기 위해) */
    fun account(): String {
        val s = getJson("/v3/users/profile").toString()
        val m = Regex("""[\w.+-]+@(daum\.net|hanmail\.net|kakao\.com)""", RegexOption.IGNORE_CASE).find(s)
        return m?.value?.lowercase() ?: ("h" + s.hashCode())
    }

    /** 메일 목록 (다음 메일 웹이 받는 원본 JSON 그대로 — core.js 가 같은 형식을 씀) */
    fun list(folderId: String, offset: Int, limit: Int): List<JSONObject> {
        val j = getJson("/v2/mails?offset=$offset&limit=$limit&folderId=$folderId")
        val arr = j.optJSONArray("mails") ?: return emptyList()
        return (0 until arr.length()).map { arr.getJSONObject(it) }
    }

    fun listFolder(folderId: String, max: Int): List<JSONObject> {
        val out = ArrayList<JSONObject>()
        var off = 0
        while (off < max) {
            val lim = minOf(100, max - off)
            val ms = list(folderId, off, lim)
            out += ms
            if (ms.size < lim) break
            off += lim
        }
        return out
    }

    /** 스팸메일함으로 이동 (v1.2.0부터, 이전에는 휴지통). 웹과 같은 /v2/mails/modify 사용 */
    fun moveToSpam(ids: List<String>) = moveTo(ids, "SPAM")

    /** 메일을 다른 메일함으로 (SPAM, INBOX 등) — 같은 API, 메일 ID는 그대로 */
    fun moveTo(ids: List<String>, folder: String) {
        for (chunk in ids.chunked(50)) {
            val idsJson = JSONArray(chunk).toString()
            val form = "mailIds=" + URLEncoder.encode(idsJson, "UTF-8") + "&moveToFolderId=" + URLEncoder.encode(folder, "UTF-8")
            var c = open("/v2/mails/modify", "POST")
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8")
            c.outputStream.use { it.write(form.toByteArray()) }
            var code = c.responseCode
            if (code == 401 || code in 300..399) throw LoginRequiredException()
            if (code !in 200..299) {
                c = open("/v2/mails/modify", "POST")
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                val body = JSONObject().put("mailIds", idsJson).put("moveToFolderId", folder).toString()
                c.outputStream.use { it.write(body.toByteArray()) }
                code = c.responseCode
                if (code == 401 || code in 300..399) throw LoginRequiredException()
                if (code !in 200..299) throw Exception((if (folder == "SPAM") "스팸메일함" else "받은메일함") + " 이동 실패 (HTTP $code)")
            }
        }
    }
}
