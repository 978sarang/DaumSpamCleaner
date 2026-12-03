package kr.ky.daumspam

import android.app.Activity
import android.app.AlertDialog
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

class RulesActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val store = Store(this)
        val pad = (16 * resources.displayMetrics.density).toInt()
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(pad, pad, pad, pad) }
        fun button(t: String, onClick: () -> Unit) = Button(this).apply {
            text = t; isAllCaps = false; setOnClickListener { onClick() }
        }.also { root.addView(it, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT)) }

        val fields = listOf(
            Store.RuleKey.BLOCK_ADDRESSES to "스팸 주소 (한 줄에 하나)",
            Store.RuleKey.BLOCK_DOMAINS to "스팸 도메인 (하위 도메인 포함)",
            Store.RuleKey.ALLOW_ADDRESSES to "정상 주소 (항상 통과)",
            Store.RuleKey.ALLOW_DOMAINS to "정상 도메인",
            Store.RuleKey.PROTECT_DOMAINS to "보류 도메인 (서울대·병원·관공서)",
            Store.RuleKey.SUBJECT_PATTERNS to "광고성 제목 패턴 (정규식, 한 줄에 하나)",
        )
        val edits = fields.map { (k, t) ->
            root.addView(TextView(this).apply { text = t; textSize = 14f; setPadding(0, pad, 0, pad / 4) })
            EditText(this).apply {
                setText(store.ruleList(k).joinToString("\n"))
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
                minLines = 3; maxLines = 8; textSize = 12f
            }.also { root.addView(it, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT)) }
        }
        button("저장") {
            fields.zip(edits).forEach { (f, e) -> store.setRuleList(f.first, e.text.toString().split('\n')) }
            Toast.makeText(this, "저장했습니다. 다음 정리부터 적용됩니다.", Toast.LENGTH_SHORT).show()
        }
        button("스팸메일함 다시 학습") {
            Thread {
                val r = runCatching { Cleaner(this).relearn() }
                runOnUiThread { Toast.makeText(this, r.fold({ "스팸메일함·보낸메일함을 다시 학습했습니다" }, { "오류: ${it.message}" }), Toast.LENGTH_LONG).show() }
            }.start()
        }
        button("검사 기록 초기화") {
            AlertDialog.Builder(this)
                .setMessage("이 계정의 검사 기록을 지웁니다. 다음 자동 정리부터 최근 2주 메일을 처음부터 다시 검사합니다.")
                .setPositiveButton("초기화") { _, _ -> Cleaner(this).resetProgress(); Toast.makeText(this, "초기화했습니다", Toast.LENGTH_SHORT).show() }
                .setNegativeButton("취소", null).show()
        }
        setContentView(ScrollView(this).apply { addView(root) })
    }
}
