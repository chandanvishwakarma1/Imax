const {
  AndroidConfig,
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

function buildClientKotlinSource(packageName) {
  return `package ${packageName}

import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import com.reactnativecommunity.webview.RNCWebViewClient
import expo.modules.imaxgrabber.ImaxStreamGrabberModule
import expo.modules.imaxgrabber.NativeWebViewGrabberAttacher
import java.util.Collections
import java.util.WeakHashMap
import java.util.concurrent.ConcurrentHashMap

class ImaxGrabberWebViewClient(
  @Volatile private var sessionId: String,
  @Volatile private var emitter: (Map<String, Any?>) -> Unit
) : RNCWebViewClient() {

  private val seenKeys = Collections.newSetFromMap(ConcurrentHashMap<String, Boolean>())

  fun updateSession(newSessionId: String, newEmitter: (Map<String, Any?>) -> Unit) {
    sessionId = newSessionId
    emitter = newEmitter
    seenKeys.clear()
  }

  override fun shouldInterceptRequest(
    view: WebView?,
    request: WebResourceRequest?
  ): WebResourceResponse? {
    if (request != null) {
      inspectAndEmit(request)
    }
    return super.shouldInterceptRequest(view, request)
  }

  private fun inspectAndEmit(request: WebResourceRequest) {
    try {
      val method = request.method ?: "GET"
      if (!method.equals("GET", ignoreCase = true)) return

      val urlStr = request.url?.toString()?.trim() ?: return
      if (!urlStr.startsWith("http://", ignoreCase = true) && !urlStr.startsWith("https://", ignoreCase = true)) {
        return
      }

      val lower = urlStr.lowercase()
      for (token in IGNORED_HOST_SUBSTRINGS) {
        if (lower.contains(token)) return
      }

      val pathOnly = lower.substringBefore('?').substringBefore('#')
      for (ext in IGNORED_STATIC_EXTENSIONS) {
        if (pathOnly.endsWith(ext)) return
      }

      val headers = request.requestHeaders ?: emptyMap()
      var referer: String? = null
      var origin: String? = null
      var userAgent: String? = null
      var hasRange = false
      var hasVideoAccept = false
      var hasVideoDest = false

      for ((k, v) in headers) {
        when {
          k.equals("referer", ignoreCase = true) -> referer = v
          k.equals("origin", ignoreCase = true) -> origin = v
          k.equals("user-agent", ignoreCase = true) -> userAgent = v
          k.equals("range", ignoreCase = true) -> hasRange = true
          k.equals("sec-fetch-dest", ignoreCase = true) &&
            (v.equals("video", ignoreCase = true) || v.equals("audio", ignoreCase = true)) -> {
            hasVideoDest = true
          }
          k.equals("accept", ignoreCase = true) && v.contains("video/", ignoreCase = true) -> {
            hasVideoAccept = true
          }
        }
      }

      val isHls =
        pathOnly.endsWith(".m3u8") ||
          lower.contains(".m3u8?") ||
          lower.contains("format=m3u8") ||
          pathOnly.endsWith("master.txt") ||
          lower.contains("chunklist")
      val isMp4 =
        pathOnly.endsWith(".mp4") ||
          pathOnly.endsWith(".m4v") ||
          pathOnly.endsWith(".mov") ||
          pathOnly.endsWith(".webm") ||
          pathOnly.endsWith(".mkv") ||
          lower.contains(".mp4?") ||
          lower.contains("mime=video") ||
          lower.contains("videoplayback?")

      val kind = when {
        isHls -> "hls"
        isMp4 -> "mp4"
        hasRange || hasVideoAccept || hasVideoDest -> "probe"
        else -> return
      }

      val activeSession = sessionId
      val dedupeKey = "$activeSession|$urlStr"
      if (seenKeys.size > 300) {
        seenKeys.clear()
      }
      if (!seenKeys.add(dedupeKey)) {
        return
      }

      val cookie = try {
        CookieManager.getInstance().getCookie(urlStr)
      } catch (_: Throwable) {
        null
      }

      val payload = HashMap<String, Any?>(9)
      payload["sessionId"] = activeSession
      payload["url"] = urlStr
      payload["kind"] = kind
      payload["isMainFrame"] = request.isForMainFrame
      payload["hasRangeHeader"] = hasRange
      payload["referer"] = referer
      payload["origin"] = origin
      payload["userAgent"] = userAgent
      payload["cookie"] = cookie
      emitter(payload)
    } catch (_: Throwable) {
      // Never interfere with WebView networking
    }
  }

  companion object {
    private val IGNORED_HOST_SUBSTRINGS = listOf(
      "doubleclick",
      "googlesyndication",
      "googleadservices",
      "google-analytics",
      "googletagmanager",
      "recaptcha",
      "hcaptcha",
      "turnstile",
      "challenges.cloudflare",
      "cloudflareinsights",
      "facebook.com",
      "connect.facebook",
      "platform.twitter",
      "disqus",
      "addthis",
      "popads",
      "exoclick",
      "adsterra",
      "propellerads",
      "imasdk.googleapis"
    )

    private val IGNORED_STATIC_EXTENSIONS = listOf(
      ".jpg", ".jpeg", ".png", ".webp", ".gif", ".svg", ".ico",
      ".css", ".js", ".mjs", ".map",
      ".woff", ".woff2", ".ttf", ".otf", ".eot",
      ".vtt", ".srt", ".ass",
      ".ts", ".m4s", ".aac", ".key"
    )
  }
}

object ImaxWebViewClientRegistrar {
  private val attachedClients = WeakHashMap<WebView, ImaxGrabberWebViewClient>()

  fun register() {
    ImaxStreamGrabberModule.webViewAttacher =
      NativeWebViewGrabberAttacher { webView, sessionId, emit ->
        val existing = attachedClients[webView]
        if (existing != null) {
          existing.updateSession(sessionId, emit)
          true
        } else {
          val client = ImaxGrabberWebViewClient(sessionId, emit)
          attachedClients[webView] = client
          webView.setWebViewClient(client)
          true
        }
      }
  }
}
`;
}

function buildForegroundServiceKotlinSource(packageName) {
  return `package ${packageName}

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import expo.modules.imaxgrabber.ImaxStreamGrabberModule
import expo.modules.imaxgrabber.NativeDownloadNotificationController

class ImaxDownloadForegroundService : Service() {

  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    ensureNotificationChannel(this)
    try {
      val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
      wakeLock = pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "imax:DownloadWakeLock")
      wakeLock?.setReferenceCounted(false)
      wakeLock?.acquire(4 * 60 * 60 * 1000L)
    } catch (_: Throwable) {
      // Ignore WakeLock restrictions
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      stopForegroundCompat()
      stopSelf()
      return START_NOT_STICKY
    }

    val title = intent?.getStringExtra(EXTRA_TITLE) ?: "IMAX 1DM Downloader"
    val detail = intent?.getStringExtra(EXTRA_DETAIL) ?: "Downloading..."
    val progress = intent?.getIntExtra(EXTRA_PROGRESS, 0) ?: 0
    val indeterminate = intent?.getBooleanExtra(EXTRA_INDETERMINATE, false) ?: false

    val notification = buildNotification(this, title, detail, progress, indeterminate)
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(
          NOTIFICATION_ID,
          notification,
          ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
        )
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
    } catch (_: Throwable) {
      // Never crash if OS restricts background startForeground
    }
    return START_NOT_STICKY
  }

  private fun stopForegroundCompat() {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        stopForeground(STOP_FOREGROUND_REMOVE)
      } else {
        @Suppress("DEPRECATION")
        stopForeground(true)
      }
    } catch (_: Throwable) {
      // Ignore
    }
  }

  override fun onDestroy() {
    try {
      if (wakeLock?.isHeld == true) {
        wakeLock?.release()
      }
    } catch (_: Throwable) {
      // Ignore
    }
    wakeLock = null
    super.onDestroy()
  }

  companion object {
    const val CHANNEL_ID = "imax_idm_downloads"
    const val NOTIFICATION_ID = 41082
    const val ACTION_STOP = "${packageName}.ACTION_STOP_DOWNLOAD_SERVICE"
    const val EXTRA_TITLE = "title"
    const val EXTRA_DETAIL = "detail"
    const val EXTRA_PROGRESS = "progress"
    const val EXTRA_INDETERMINATE = "indeterminate"

    fun ensureNotificationChannel(context: Context) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
          ?: return
        if (manager.getNotificationChannel(CHANNEL_ID) == null) {
          val channel = NotificationChannel(
            CHANNEL_ID,
            "IMAX 1DM Downloads",
            NotificationManager.IMPORTANCE_LOW
          ).apply {
            description = "Live progress notifications for offline video downloads"
            setShowBadge(false)
          }
          manager.createNotificationChannel(channel)
        }
      }
    }

    fun buildNotification(
      context: Context,
      title: String,
      detail: String,
      progress: Int,
      indeterminate: Boolean
    ): Notification {
      ensureNotificationChannel(context)
      val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(context, CHANNEL_ID)
      } else {
        @Suppress("DEPRECATION")
        Notification.Builder(context)
      }

      val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
      val contentIntent = if (launchIntent != null) {
        val pendingFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        } else {
          PendingIntent.FLAG_UPDATE_CURRENT
        }
        PendingIntent.getActivity(context, 0, launchIntent, pendingFlags)
      } else {
        null
      }

      builder
        .setContentTitle(title)
        .setContentText(detail)
        .setSmallIcon(android.R.drawable.stat_sys_download)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setProgress(100, progress.coerceIn(0, 100), indeterminate)

      if (contentIntent != null) {
        builder.setContentIntent(contentIntent)
      }

      return builder.build()
    }
  }
}

object ImaxForegroundNotificationRegistrar {
  @Volatile
  private var isRunning = false

  fun register(context: Context) {
    val appCtx = context.applicationContext
    ImaxStreamGrabberModule.notificationController =
      object : NativeDownloadNotificationController {
        override fun update(
          title: String,
          detail: String,
          progress: Int,
          indeterminate: Boolean
        ) {
          try {
            if (!isRunning) {
              isRunning = true
              val intent = Intent(appCtx, ImaxDownloadForegroundService::class.java).apply {
                putExtra(ImaxDownloadForegroundService.EXTRA_TITLE, title)
                putExtra(ImaxDownloadForegroundService.EXTRA_DETAIL, detail)
                putExtra(ImaxDownloadForegroundService.EXTRA_PROGRESS, progress)
                putExtra(ImaxDownloadForegroundService.EXTRA_INDETERMINATE, indeterminate)
              }
              if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                appCtx.startForegroundService(intent)
              } else {
                appCtx.startService(intent)
              }
            } else {
              val manager =
                appCtx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                  ?: return
              val notif = ImaxDownloadForegroundService.buildNotification(
                appCtx,
                title,
                detail,
                progress,
                indeterminate
              )
              manager.notify(ImaxDownloadForegroundService.NOTIFICATION_ID, notif)
            }
          } catch (_: Throwable) {
            // Never crash on notification / FGS limits
          }
        }

        override fun stop() {
          isRunning = false
          try {
            val stopIntent = Intent(appCtx, ImaxDownloadForegroundService::class.java).apply {
              action = ImaxDownloadForegroundService.ACTION_STOP
            }
            appCtx.stopService(stopIntent)
            val manager =
              appCtx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            manager?.cancel(ImaxDownloadForegroundService.NOTIFICATION_ID)
          } catch (_: Throwable) {
            // Ignore cleanup issues
          }
        }
      }
  }
}
`;
}

module.exports = function withNativeStreamGrabber(config) {
  config = AndroidConfig.Permissions.withPermissions(config, [
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.WAKE_LOCK',
  ]);

  config = withAndroidManifest(config, (modConfig) => {
    const mainApp = AndroidConfig.Manifest.getMainApplicationOrThrow(modConfig.modResults);
    const services = Array.isArray(mainApp.service) ? mainApp.service : [];
    const alreadyAdded = services.some(
      (svc) => svc?.$?.['android:name'] === '.ImaxDownloadForegroundService'
    );
    if (!alreadyAdded) {
      services.push({
        $: {
          'android:name': '.ImaxDownloadForegroundService',
          'android:enabled': 'true',
          'android:exported': 'false',
          'android:foregroundServiceType': 'dataSync',
        },
      });
      mainApp.service = services;
    }
    return modConfig;
  });

  config = withMainApplication(config, (modConfig) => {
    let src = modConfig.modResults.contents;
    if (!src.includes('ImaxWebViewClientRegistrar.register()')) {
      const target = 'ApplicationLifecycleDispatcher.onApplicationCreate(this)';
      if (src.includes(target)) {
        src = src.replace(
          target,
          `${target}\n    ImaxWebViewClientRegistrar.register()\n    ImaxForegroundNotificationRegistrar.register(this)`
        );
      }
    } else if (!src.includes('ImaxForegroundNotificationRegistrar.register(this)')) {
      src = src.replace(
        'ImaxWebViewClientRegistrar.register()',
        'ImaxWebViewClientRegistrar.register()\n    ImaxForegroundNotificationRegistrar.register(this)'
      );
    }
    modConfig.modResults.contents = src;
    return modConfig;
  });

  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const packageName = modConfig.android?.package || 'com.chandan1v.imax';
      const packagePath = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'java',
        ...packageName.split('.')
      );
      fs.mkdirSync(packagePath, { recursive: true });
      fs.writeFileSync(
        path.join(packagePath, 'ImaxGrabberWebViewClient.kt'),
        buildClientKotlinSource(packageName),
        'utf8'
      );
      fs.writeFileSync(
        path.join(packagePath, 'ImaxDownloadForegroundService.kt'),
        buildForegroundServiceKotlinSource(packageName),
        'utf8'
      );

      const proguardPath = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'proguard-rules.pro'
      );
      if (fs.existsSync(proguardPath)) {
        let proguard = fs.readFileSync(proguardPath, 'utf8');
        const marker = '# Imax Native Stream Grabber';
        if (!proguard.includes(marker)) {
          proguard += `\n${marker}\n-keep class ${packageName}.ImaxGrabberWebViewClient { *; }\n-keep class ${packageName}.ImaxWebViewClientRegistrar { *; }\n-keep class ${packageName}.ImaxDownloadForegroundService { *; }\n-keep class ${packageName}.ImaxForegroundNotificationRegistrar { *; }\n-keep class expo.modules.imaxgrabber.** { *; }\n`;
          fs.writeFileSync(proguardPath, proguard, 'utf8');
        }
      }

      return modConfig;
    },
  ]);

  return config;
};
