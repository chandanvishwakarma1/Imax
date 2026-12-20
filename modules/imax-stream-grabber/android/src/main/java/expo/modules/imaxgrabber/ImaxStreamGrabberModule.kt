package expo.modules.imaxgrabber

import android.app.Activity
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.view.inspector.WindowInspector
import android.webkit.WebView
import com.facebook.react.uimanager.util.ReactFindViewUtil
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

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

class ImaxStreamGrabberModule : Module() {
  companion object {
    @Volatile
    var webViewAttacher: NativeWebViewGrabberAttacher? = null

    @Volatile
    var notificationController: NativeDownloadNotificationController? = null
  }

  override fun definition() = ModuleDefinition {
    Name("ImaxStreamGrabber")

    Events("onNativeStreamIntercepted")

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
  }

  private fun tryAttachNow(nativeId: String, sessionId: String): Boolean {
    val attacher = webViewAttacher ?: return false
    val roots = getAllRootViews(appContext.currentActivity)
    for (root in roots) {
      val matchedView = ReactFindViewUtil.findView(root, nativeId) ?: continue
      val webView = findFirstWebView(matchedView) ?: continue
      val ok = attacher.attach(webView, sessionId) { payload ->
        try {
          sendEvent("onNativeStreamIntercepted", payload)
        } catch (_: Throwable) {
          // Ignore late events when JS context is tearing down
        }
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
