package kr.ky.daumspam

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/** 백그라운드 자동 정리 (안드로이드는 최소 15분 간격만 허용) */
class SpamWorker(ctx: Context, params: WorkerParameters) : Worker(ctx, params) {

    override fun doWork(): Result {
        val store = Store(applicationContext)
        if (!store.autoEnabled) return Result.success()
        return try {
            val r = Cleaner(applicationContext).runAuto()
            store.loginNotified = false
            if (r.ask + r.hold > 0) Notifier.notify(applicationContext, 1,
                "확인할 메일 ${r.ask + r.hold}건", "확인 필요 ${r.ask}건 · 보류 ${r.hold}건" + if (r.spam > 0) " · 스팸 ${r.spam}건 스팸메일함" else "")
            Result.success()
        } catch (e: LoginRequiredException) {
            store.setLast(0, 0, e.message)
            if (!store.loginNotified) {
                Notifier.notify(applicationContext, 2, "다음 메일 로그인이 필요합니다", "앱을 열어 다시 로그인해 주세요. 그 전까지 자동 정리가 멈춥니다.")
                store.loginNotified = true
            }
            Result.success()
        } catch (e: Exception) {
            store.setLast(0, 0, e.message ?: e.javaClass.simpleName)
            Result.retry()
        }
    }

    companion object {
        private const val PERIODIC = "daumspam-periodic"
        private const val NOW = "daumspam-now"
        const val INTERVAL_MIN = 15L

        private val net = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

        fun schedule(ctx: Context) {
            val req = PeriodicWorkRequestBuilder<SpamWorker>(INTERVAL_MIN, TimeUnit.MINUTES)
                .setConstraints(net).build()
            WorkManager.getInstance(ctx).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, req)
        }

        fun cancel(ctx: Context) = WorkManager.getInstance(ctx).cancelUniqueWork(PERIODIC)

        fun runNow(ctx: Context) {
            val req = OneTimeWorkRequestBuilder<SpamWorker>().setConstraints(net).build()
            WorkManager.getInstance(ctx).enqueueUniqueWork(NOW, ExistingWorkPolicy.REPLACE, req)
        }
    }
}

object Notifier {
    private const val CH = "daumspam"

    fun notify(ctx: Context, id: Int, title: String, text: String) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH, "스팸 정리 알림", NotificationManager.IMPORTANCE_DEFAULT))
        val open = PendingIntent.getActivity(ctx, id, Intent(ctx, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)
        val n = android.app.Notification.Builder(ctx, CH)
            .setSmallIcon(android.R.drawable.ic_menu_delete)
            .setContentTitle(title).setContentText(text)
            .setContentIntent(open).setAutoCancel(true).build()
        nm.notify(id, n)
    }
}
