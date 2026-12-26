package expo.modules.imaxgrabber

import android.app.Activity
import android.net.Uri
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.view.inspector.WindowInspector
import android.webkit.WebView
import com.facebook.react.modules.network.OkHttpClientProvider
import com.facebook.react.uimanager.util.ReactFindViewUtil
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.Call
import okhttp3.ConnectionPool
import okhttp3.Dispatcher
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.io.OutputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

fun interface NativeWebViewGrabberAttacher {
  fun attach(
    webView: WebView,
    sessionId: String,
    emit: (Map<String, Any?>) -> Unit
  ): Boolean
}

interface NativeDownloadNotificationController {
  fun update(title: String, detail: String, progress: Int, indeterminate: Boolean)
  fun stop()
}

private data class NativeBatchItem(
  val index: Int,
  val url: String,
  val destFile: File,
  val rangeHeader: String?,
  val expectedBytes: Long
)

private class HardHttpStatusException(val statusCode: Int, message: String) : IOException(message)
private class RateLimitHttpException(val statusCode: Int, val retryAfterMs: Long, message: String) :
  IOException(message)

private class NativeByteRateLimiter(private val bytesPerSec: Double) {
  private val lock = Any()
  private var nextAllowedNs = System.nanoTime()

  fun consume(bytes: Long, cancelled: AtomicBoolean) {
    if (bytesPerSec <= 0.0 || bytes <= 0L) return
    val waitNs: Long
    synchronized(lock) {
      val now = System.nanoTime()
      val minWindow = now - 400_000_000L
      if (nextAllowedNs < minWindow) {
        nextAllowedNs = minWindow
      }
      val sliceNs = ((bytes.toDouble() / bytesPerSec) * 1_000_000_000.0).toLong()
      nextAllowedNs += sliceNs
      waitNs = nextAllowedNs - now
    }
    if (waitNs > 1_000_000L) {
      var remainingMs = waitNs / 1_000_000L
      while (remainingMs > 0L && !cancelled.get()) {
        val step = minOf(remainingMs, 40L)
        try {
          Thread.sleep(step)
        } catch (_: InterruptedException) {
          break
        }
        remainingMs -= step
      }
    }
  }
}

private class ActiveNativeBatch(val initialThreads: Int) {
  val cancelled = AtomicBoolean(false)
  val inFlightCalls = ConcurrentHashMap<Call, Boolean>()
  val activePermitCap = AtomicInteger(initialThreads)
  val completedCount = AtomicInteger(0)
  val downloadedBytes = AtomicLong(0L)
  val sessionBytes = AtomicLong(0L)

  fun abortAllCalls() {
    cancelled.set(true)
    val calls = inFlightCalls.keys.toList()
    for (call in calls) {
      try {
        call.cancel()
      } catch (_: Throwable) {
        // Ignore already finished calls
      }
    }
    inFlightCalls.clear()
  }
}

class ImaxStreamGrabberModule : Module() {
  companion object {
    private const val DOWNLOAD_BUFFER_BYTES = 64 * 1024
    private const val COPY_BUFFER_BYTES = 256 * 1024
    private const val PROGRESS_INTERVAL_MS = 250L
    private const val MAX_ITEM_ATTEMPTS = 3

    @Volatile
    var webViewAttacher: NativeWebViewGrabberAttacher? = null

    @Volatile
    var notificationController: NativeDownloadNotificationController? = null

    private val sharedDispatcher: Dispatcher by lazy {
      Dispatcher().apply {
        maxRequests = 64
        maxRequestsPerHost = 16
      }
    }

    private val downloadClient: OkHttpClient by lazy {
      OkHttpClientProvider.createClientBuilder()
        .dispatcher(sharedDispatcher)
        .connectionPool(ConnectionPool(16, 5, TimeUnit.MINUTES))
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(35, TimeUnit.SECONDS)
        .writeTimeout(35, TimeUnit.SECONDS)
        .cache(null)
        .retryOnConnectionFailure(true)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()
    }
  }

  private val activeBatches = ConcurrentHashMap<String, ActiveNativeBatch>()
  private val activeCopies = ConcurrentHashMap<String, AtomicBoolean>()

  override fun definition() = ModuleDefinition {
    Name("ImaxStreamGrabber")

    Events(
      "onNativeStreamIntercepted",
      "onNativeDownloadProgress",
      "onNativeCopyProgress"
    )

    OnDestroy {
      for (batch in activeBatches.values) {
        batch.abortAllCalls()
      }
      activeBatches.clear()
      for (flag in activeCopies.values) {
        flag.set(true)
      }
      activeCopies.clear()
    }

    Function("isNativeGrabberRegistered") {
      webViewAttacher != null
    }

    Function("updateDownloadNotification") { title: String, detail: String, progress: Int, indeterminate: Boolean ->
      notificationController?.update(title, detail, progress, indeterminate)
      notificationController != null
    }

    Function("stopDownloadNotification") {
      notificationController?.stop()
      notificationController != null
    }

    Function("cancelNativeDownloadBatch") { batchId: String ->
      val batch = activeBatches[batchId]
      if (batch != null) {
        batch.abortAllCalls()
        true
      } else {
        false
      }
    }

    Function("cancelNativeCopy") { copyId: String ->
      val flag = activeCopies[copyId]
      if (flag != null) {
        flag.set(true)
        true
      } else {
        false
      }
    }

    AsyncFunction("attach") Coroutine { nativeId: String, sessionId: String ->
      for (attempt in 0 until 25) {
        val attached = withContext(Dispatchers.Main) {
          tryAttachNow(nativeId, sessionId)
        }
        if (attached) {
          return@Coroutine true
        }
        delay(20L)
      }
      false
    }

    AsyncFunction("downloadBatchNative") Coroutine {
      batchId: String,
      itemsJson: String,
      headersJson: String?,
      threads: Int,
      maxBytesPerSec: Double,
      resumeIfExists: Boolean ->
      runNativeDownloadBatch(
        batchId = batchId,
        itemsJson = itemsJson,
        headersJson = headersJson,
        threads = threads,
        maxBytesPerSec = maxBytesPerSec,
        resumeIfExists = resumeIfExists
      )
    }

    AsyncFunction("copyUrisToDestinationNative") Coroutine {
      copyId: String,
      sourceUris: List<String>,
      destUri: String,
      append: Boolean ->
      runNativeCopyUris(
        copyId = copyId,
        sourceUris = sourceUris,
        destUri = destUri,
        append = append
      )
    }
  }

  private fun resolveLocalFile(pathOrUri: String): File {
    if (pathOrUri.startsWith("file://", ignoreCase = true)) {
      val parsed = Uri.parse(pathOrUri).path
      if (!parsed.isNullOrBlank()) return File(parsed)
    }
    return File(pathOrUri)
  }

  private fun parseHeaders(headersJson: String?): Map<String, String> {
    if (headersJson.isNullOrBlank()) return emptyMap()
    val result = LinkedHashMap<String, String>()
    try {
      val obj = JSONObject(headersJson)
      val keys = obj.keys()
      while (keys.hasNext()) {
        val k = keys.next()
        val v = obj.optString(k, "")
        if (v.isNotEmpty()) {
          result[k] = v
        }
      }
    } catch (_: Throwable) {
      // Ignore malformed headers JSON
    }
    return result
  }

  private fun parseBatchItems(itemsJson: String): List<NativeBatchItem> {
    val arr = JSONArray(itemsJson)
    val items = ArrayList<NativeBatchItem>(arr.length())
    for (i in 0 until arr.length()) {
      val obj = arr.getJSONObject(i)
      val url = obj.getString("url")
      val destPath = obj.getString("destPath")
      val rangeHeader = if (obj.isNull("rangeHeader")) null else obj.optString("rangeHeader", "").takeIf { it.isNotBlank() }
      val expectedBytes = obj.optLong("expectedBytes", 0L)
      items.add(
        NativeBatchItem(
          index = i,
          url = url,
          destFile = resolveLocalFile(destPath),
          rangeHeader = rangeHeader,
          expectedBytes = expectedBytes
        )
      )
    }
    return items
  }

  private suspend fun runNativeDownloadBatch(
    batchId: String,
    itemsJson: String,
    headersJson: String?,
    threads: Int,
    maxBytesPerSec: Double,
    resumeIfExists: Boolean
  ): Map<String, Any> {
    val items = parseBatchItems(itemsJson)
    val totalCount = items.size
    if (totalCount == 0) {
      return mapOf(
        "downloadedBytes" to 0.0,
        "sessionBytes" to 0.0,
        "completedCount" to 0,
        "elapsedMs" to 0.0,
        "avgBytesPerSec" to 0.0
      )
    }

    val headers = parseHeaders(headersJson)
    val workerCount = threads.coerceIn(1, 16)
    val batch = ActiveNativeBatch(workerCount)
    activeBatches[batchId] = batch
    val rateLimiter = if (maxBytesPerSec > 0.0) NativeByteRateLimiter(maxBytesPerSec) else null

    val pendingQueue = ConcurrentLinkedQueue<NativeBatchItem>()
    for (item in items) {
      item.destFile.parentFile?.mkdirs()
      val existingLen = if (item.destFile.exists()) item.destFile.length() else 0L
      val alreadyComplete =
        resumeIfExists &&
          item.destFile.exists() &&
          if (item.expectedBytes > 0L) existingLen == item.expectedBytes else existingLen > 0L
      if (alreadyComplete) {
        batch.completedCount.incrementAndGet()
        batch.downloadedBytes.addAndGet(existingLen)
      } else {
        pendingQueue.add(item)
      }
    }

    val startedAtMs = System.currentTimeMillis()
    val pendingCount = pendingQueue.size
    if (pendingCount == 0) {
      activeBatches.remove(batchId)
      val doneBytes = batch.downloadedBytes.get()
      safeEmit(
        "onNativeDownloadProgress",
        mapOf(
          "batchId" to batchId,
          "completedCount" to totalCount,
          "totalCount" to totalCount,
          "downloadedBytes" to doneBytes.toDouble(),
          "sessionBytes" to 0.0,
          "speedBytesPerSec" to 0.0,
          "activeWorkers" to 0
        )
      )
      return mapOf(
        "downloadedBytes" to doneBytes.toDouble(),
        "sessionBytes" to 0.0,
        "completedCount" to totalCount,
        "elapsedMs" to 0.0,
        "avgBytesPerSec" to 0.0
      )
    }

    val activeThreads = minOf(workerCount, pendingCount)
    batch.activePermitCap.set(activeThreads)
    val liveWorkerCount = AtomicInteger(activeThreads)

    try {
      withContext(Dispatchers.IO) {
        coroutineScope {
          var windowStartMs = System.currentTimeMillis()
          var windowStartBytes = 0L
          var smoothedSpeedBps = 0.0

          val progressJob = launch(Dispatchers.Default) {
            while (isActive && !batch.cancelled.get()) {
              delay(PROGRESS_INTERVAL_MS)
              if (!isActive || batch.cancelled.get()) break
              val nowMs = System.currentTimeMillis()
              val sessionNow = batch.sessionBytes.get()
              val winSec = (nowMs - windowStartMs) / 1000.0
              if (winSec >= 1.0) {
                val instant = (sessionNow - windowStartBytes).coerceAtLeast(0L) / maxOf(0.15, winSec)
                smoothedSpeedBps =
                  if (smoothedSpeedBps > 0.0) instant * 0.65 + smoothedSpeedBps * 0.35 else instant
                if (winSec >= 2.2) {
                  windowStartMs = nowMs
                  windowStartBytes = sessionNow
                }
              }
              val elapsedSec = maxOf(0.2, (nowMs - startedAtMs) / 1000.0)
              val speed = if (smoothedSpeedBps > 0.0) smoothedSpeedBps else sessionNow / elapsedSec
              safeEmit(
                "onNativeDownloadProgress",
                mapOf(
                  "batchId" to batchId,
                  "completedCount" to batch.completedCount.get(),
                  "totalCount" to totalCount,
                  "downloadedBytes" to batch.downloadedBytes.get().toDouble(),
                  "sessionBytes" to sessionNow.toDouble(),
                  "speedBytesPerSec" to speed,
                  "activeWorkers" to liveWorkerCount.get().coerceAtLeast(1)
                )
              )
            }
          }

          val workers = (0 until activeThreads).map { workerIdx ->
            async(Dispatchers.IO) {
              try {
                while (true) {
                  if (batch.cancelled.get()) {
                    throw CancellationException("Download cancelled")
                  }
                  // Shrink workers gracefully if CDN returned 429/503 rate limits
                  if (workerIdx >= batch.activePermitCap.get()) {
                    break
                  }
                  val item = pendingQueue.poll() ?: break
                  downloadSingleItemWithRetry(item, headers, batch, rateLimiter)
                }
              } catch (err: Throwable) {
                if (err !is CancellationException) {
                  batch.abortAllCalls()
                }
                throw err
              } finally {
                liveWorkerCount.decrementAndGet()
              }
            }
          }

          try {
            workers.awaitAll()
          } finally {
            progressJob.cancel()
          }
        }
      }

      if (batch.cancelled.get()) {
        throw CancellationException("Download cancelled")
      }

      val elapsedMs = maxOf(1L, System.currentTimeMillis() - startedAtMs)
      val finalBytes = batch.downloadedBytes.get()
      val finalSessionBytes = batch.sessionBytes.get()
      val avgSpeed = finalSessionBytes / (elapsedMs / 1000.0)

      safeEmit(
        "onNativeDownloadProgress",
        mapOf(
          "batchId" to batchId,
          "completedCount" to batch.completedCount.get(),
          "totalCount" to totalCount,
          "downloadedBytes" to finalBytes.toDouble(),
          "sessionBytes" to finalSessionBytes.toDouble(),
          "speedBytesPerSec" to avgSpeed,
          "activeWorkers" to 0
        )
      )

      return mapOf(
        "downloadedBytes" to finalBytes.toDouble(),
        "sessionBytes" to finalSessionBytes.toDouble(),
        "completedCount" to batch.completedCount.get(),
        "elapsedMs" to elapsedMs.toDouble(),
        "avgBytesPerSec" to avgSpeed
      )
    } finally {
      activeBatches.remove(batchId)
    }
  }

  private fun downloadSingleItemWithRetry(
    item: NativeBatchItem,
    headers: Map<String, String>,
    batch: ActiveNativeBatch,
    rateLimiter: NativeByteRateLimiter?
  ) {
    var lastError: Throwable? = null
    for (attempt in 0 until MAX_ITEM_ATTEMPTS) {
      if (batch.cancelled.get()) {
        throw CancellationException("Download cancelled")
      }

      val partFile = File(item.destFile.parentFile, "${item.destFile.name}.part")
      var attemptWritten = 0L

      try {
        if (partFile.exists()) {
          partFile.delete()
        }

        val reqBuilder = Request.Builder().url(item.url)
        for ((k, v) in headers) {
          reqBuilder.header(k, v)
        }
        if (!item.rangeHeader.isNullOrBlank()) {
          reqBuilder.header("Range", item.rangeHeader)
        }

        val call = downloadClient.newCall(reqBuilder.build())
        batch.inFlightCalls[call] = true
        if (batch.cancelled.get()) {
          batch.inFlightCalls.remove(call)
          call.cancel()
          throw CancellationException("Download cancelled")
        }

        try {
          call.execute().use { response ->
            val code = response.code
            if (!response.isSuccessful) {
              if (code == 401 || code == 403 || code == 404 || code == 410) {
                throw HardHttpStatusException(code, "Segment ${item.index} failed: HTTP $code")
              }
              if (code == 429 || code == 503) {
                val retryAfterSec = response.header("Retry-After")?.trim()?.toLongOrNull()
                val waitMs = if (retryAfterSec != null && retryAfterSec > 0L) {
                  minOf(4_000L, retryAfterSec * 1_000L)
                } else {
                  minOf(3_000L, 650L * (attempt + 1))
                }
                while (true) {
                  val currentCap = batch.activePermitCap.get()
                  if (currentCap <= 2) break
                  val reduced = maxOf(2, currentCap / 2)
                  if (batch.activePermitCap.compareAndSet(currentCap, reduced)) break
                }
                throw RateLimitHttpException(code, waitMs, "Segment ${item.index} rate limited: HTTP $code")
              }
              throw IOException("Segment ${item.index} HTTP $code")
            }

            val body = response.body ?: throw IOException("Segment ${item.index} empty response body")
            val contentLength = body.contentLength()
            if (
              item.rangeHeader != null &&
              item.expectedBytes > 0L &&
              code == 200 &&
              contentLength > (item.expectedBytes * 1.15).toLong()
            ) {
              throw HardHttpStatusException(
                200,
                "Server ignored Range header and returned HTTP 200 full payload"
              )
            }

            val maxRangeGuardBytes =
              if (item.rangeHeader != null && item.expectedBytes > 0L && code == 200) {
                (item.expectedBytes * 1.15).toLong() + 65_536L
              } else {
                Long.MAX_VALUE
              }

            body.byteStream().use { input ->
              BufferedOutputStream(FileOutputStream(partFile), DOWNLOAD_BUFFER_BYTES).use { out ->
                val buffer = ByteArray(DOWNLOAD_BUFFER_BYTES)
                while (true) {
                  if (batch.cancelled.get()) {
                    throw CancellationException("Download cancelled")
                  }
                  val n = input.read(buffer)
                  if (n == -1) break
                  if (attemptWritten + n > maxRangeGuardBytes) {
                    throw HardHttpStatusException(
                      200,
                      "Server ignored Range header on partial request"
                    )
                  }
                  rateLimiter?.consume(n.toLong(), batch.cancelled)
                  out.write(buffer, 0, n)
                  attemptWritten += n
                  batch.downloadedBytes.addAndGet(n.toLong())
                  batch.sessionBytes.addAndGet(n.toLong())
                }
                out.flush()
              }
            }
          }
        } finally {
          batch.inFlightCalls.remove(call)
        }

        if (attemptWritten <= 0L) {
          throw IOException("Segment ${item.index} downloaded 0 bytes")
        }

        if (item.destFile.exists()) {
          item.destFile.delete()
        }
        if (!partFile.renameTo(item.destFile)) {
          partFile.copyTo(item.destFile, overwrite = true)
          partFile.delete()
        }

        batch.completedCount.incrementAndGet()
        return
      } catch (err: Throwable) {
        if (attemptWritten > 0L) {
          batch.downloadedBytes.addAndGet(-attemptWritten)
          batch.sessionBytes.addAndGet(-attemptWritten)
        }
        if (partFile.exists()) {
          partFile.delete()
        }

        if (err is CancellationException || batch.cancelled.get()) {
          throw CancellationException("Download cancelled")
        }
        if (err is HardHttpStatusException) {
          throw err
        }

        lastError = err
        if (attempt + 1 < MAX_ITEM_ATTEMPTS) {
          val backoffMs = if (err is RateLimitHttpException) {
            err.retryAfterMs
          } else {
            400L * (attempt + 1)
          }
          var waited = 0L
          while (waited < backoffMs && !batch.cancelled.get()) {
            val step = minOf(50L, backoffMs - waited)
            try {
              Thread.sleep(step)
            } catch (_: InterruptedException) {
              break
            }
            waited += step
          }
        }
      }
    }

    throw (lastError ?: IOException("Segment ${item.index} failed after $MAX_ITEM_ATTEMPTS attempts"))
  }

  private suspend fun runNativeCopyUris(
    copyId: String,
    sourceUris: List<String>,
    destUri: String,
    append: Boolean
  ): Double {
    val cancelled = AtomicBoolean(false)
    activeCopies[copyId] = cancelled

    try {
      return withContext(Dispatchers.IO) {
        val sources = sourceUris.map { resolveLocalFile(it) }
        val totalBytes = sources.sumOf { if (it.exists()) it.length() else 0L }
        val totalFiles = sources.size
        var writtenBytes = 0L
        var lastEmitMs = 0L

        val rawOut: OutputStream = if (destUri.startsWith("content://", ignoreCase = true)) {
          val resolver = appContext.reactContext?.contentResolver
            ?: throw IOException("ContentResolver unavailable")
          val parsedUri = Uri.parse(destUri)
          val mode = if (append) "wa" else "w"
          val opened = try {
            resolver.openOutputStream(parsedUri, mode)
          } catch (_: Throwable) {
            resolver.openOutputStream(parsedUri)
          }
          opened ?: throw IOException("Unable to open SAF output stream")
        } else {
          val destFile = resolveLocalFile(destUri)
          destFile.parentFile?.mkdirs()
          FileOutputStream(destFile, append)
        }

        val buffer = ByteArray(COPY_BUFFER_BYTES)
        BufferedOutputStream(rawOut, COPY_BUFFER_BYTES).use { out ->
          for (i in sources.indices) {
            if (cancelled.get()) {
              throw CancellationException("Copy cancelled")
            }
            val src = sources[i]
            if (src.exists()) {
              FileInputStream(src).use { input ->
                while (true) {
                  if (cancelled.get()) {
                    throw CancellationException("Copy cancelled")
                  }
                  val n = input.read(buffer)
                  if (n == -1) break
                  out.write(buffer, 0, n)
                  writtenBytes += n
                  val nowMs = System.currentTimeMillis()
                  if (nowMs - lastEmitMs >= PROGRESS_INTERVAL_MS) {
                    lastEmitMs = nowMs
                    val pct = if (totalBytes > 0L) {
                      ((writtenBytes * 100.0) / totalBytes).toInt().coerceIn(0, 100)
                    } else {
                      (((i + 1) * 100.0) / maxOf(1, totalFiles)).toInt().coerceIn(0, 100)
                    }
                    safeEmit(
                      "onNativeCopyProgress",
                      mapOf(
                        "copyId" to copyId,
                        "writtenBytes" to writtenBytes.toDouble(),
                        "totalBytes" to totalBytes.toDouble(),
                        "percent" to pct,
                        "completedFiles" to i,
                        "totalFiles" to totalFiles
                      )
                    )
                  }
                }
              }
            }
          }
          out.flush()
        }

        safeEmit(
          "onNativeCopyProgress",
          mapOf(
            "copyId" to copyId,
            "writtenBytes" to writtenBytes.toDouble(),
            "totalBytes" to totalBytes.toDouble(),
            "percent" to 100,
            "completedFiles" to totalFiles,
            "totalFiles" to totalFiles
          )
        )

        writtenBytes.toDouble()
      }
    } finally {
      activeCopies.remove(copyId)
    }
  }

  private fun safeEmit(eventName: String, payload: Map<String, Any?>) {
    try {
      sendEvent(eventName, payload)
    } catch (_: Throwable) {
      // Ignore late events if JS runtime is torn down
    }
  }

  private fun tryAttachNow(nativeId: String, sessionId: String): Boolean {
    val attacher = webViewAttacher ?: return false
    val roots = getAllRootViews(appContext.currentActivity)
    for (root in roots) {
      val matchedView = ReactFindViewUtil.findView(root, nativeId) ?: continue
      val webView = findFirstWebView(matchedView) ?: continue
      val ok = attacher.attach(webView, sessionId) { payload ->
        safeEmit("onNativeStreamIntercepted", payload)
      }
      if (ok) return true
    }
    return false
  }

  private fun getAllRootViews(activity: Activity?): List<View> {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      try {
        val views = WindowInspector.getGlobalWindowViews()
        if (views.isNotEmpty()) {
          return views.asReversed()
        }
      } catch (_: Throwable) {
        // Fall through to legacy lookup
      }
    }

    try {
      val wmgClass = Class.forName("android.view.WindowManagerGlobal")
      val getInstance = wmgClass.getMethod("getInstance")
      val wmg = getInstance.invoke(null)
      val getViewRootNames = wmgClass.getMethod("getViewRootNames")
      val getRootView = wmgClass.getMethod("getRootView", String::class.java)
      val names = getViewRootNames.invoke(wmg) as? Array<*>
      if (names != null) {
        val result = ArrayList<View>(names.size)
        for (i in names.indices.reversed()) {
          val name = names[i] as? String ?: continue
          val root = getRootView.invoke(wmg, name) as? View
          if (root != null) result.add(root)
        }
        if (result.isNotEmpty()) return result
      }
    } catch (_: Throwable) {
      // Fallback below
    }

    val decor = activity?.window?.decorView
    return if (decor != null) listOf(decor) else emptyList()
  }

  private fun findFirstWebView(view: View): WebView? {
    if (view is WebView) return view
    if (view is ViewGroup) {
      for (i in 0 until view.childCount) {
        val found = findFirstWebView(view.getChildAt(i))
        if (found != null) return found
      }
    }
    return null
  }
}
