import { buildRedirectBlockerBeforeLoadScript } from '@/constants/redirectBlocker';

const BLOCKED_IFRAME_SUBSTRINGS = [
  'doubleclick',
  'googlesyndication',
  'googleadservices',
  'google-analytics',
  'googletagmanager',
  'recaptcha',
  'hcaptcha',
  'turnstile',
  'challenges.cloudflare',
  'cloudflareinsights',
  'facebook.com',
  'connect.facebook',
  'platform.twitter',
  'disqus',
  'addthis',
  'popads',
  'exoclick',
  'adsterra',
  'propellerads',
];

export interface DetectedStreamCandidate {
  url: string;
  kind: 'hls' | 'mp4';
  via: string;
  pageOrigin?: string;
  capturedHeaders?: Record<string, string>;
  isNativeProbe?: boolean;
  isSubFrame?: boolean;
}

export interface DetectedIframeCandidate {
  url: string;
  host: string;
}

export function isIgnoredPlayerIframeUrl(rawUrl: string): boolean {
  const lower = rawUrl.trim().toLowerCase();
  if (!lower.startsWith('http://') && !lower.startsWith('https://')) {
    return true;
  }
  return BLOCKED_IFRAME_SUBSTRINGS.some((token) => lower.includes(token));
}

export const TRIGGER_GRABBER_RESCAN_SCRIPT = `(function () {
  try {
    if (typeof window.__imaxRescanMedia === 'function') {
      window.__imaxRescanMedia();
    }
  } catch (e) {}
})();
true;`;

/**
 * 1DM-inspired multi-hook passive stream & iframe grabber injected before page scripts run.
 * Captures `.m3u8` / `.mp4` streams via `fetch`, `XHR` (including redirected `responseURL`),
 * `HTMLMediaElement` / `HTMLSourceElement` assignments, `PerformanceObserver`, and DOM scans,
 * plus reports embedded video `<iframe src>` URLs for single-hop user-initiated scanning.
 */
export function buildStreamGrabberBeforeLoadScript(
  allowedRootHost: string,
  options: { includeRedirectBlocker?: boolean } = {}
): string {
  const { includeRedirectBlocker = true } = options;
  const blocker = includeRedirectBlocker
    ? buildRedirectBlockerBeforeLoadScript(allowedRootHost)
    : '';

  return `${blocker}
;(function () {
  try {
    if (window.__imaxStreamGrabberInstalled) return;
    window.__imaxStreamGrabberInstalled = true;

    var seenStreams = {};
    var seenIframes = {};
    var seenPerfCount = 0;

    var post = function (payload) {
      try {
        if (
          window.ReactNativeWebView &&
          typeof window.ReactNativeWebView.postMessage === 'function'
        ) {
          window.ReactNativeWebView.postMessage(JSON.stringify(payload));
        }
      } catch (e) {}
    };

    var ignoredHosts = ${JSON.stringify(BLOCKED_IFRAME_SUBSTRINGS)};

    var isLikelyAdOrChallenge = function (urlLower) {
      for (var i = 0; i < ignoredHosts.length; i++) {
        if (urlLower.indexOf(ignoredHosts[i]) !== -1) return true;
      }
      return false;
    };

    var classifyMedia = function (rawUrl, contentType) {
      if (!rawUrl || typeof rawUrl !== 'string') return null;
      var s = rawUrl.trim();
      if (s.indexOf('blob:') === 0 || s.indexOf('data:') === 0) return null;
      if (s.indexOf('//') === 0) {
        s = window.location.protocol + s;
      } else if (s.indexOf('http://') !== 0 && s.indexOf('https://') !== 0) {
        try {
          s = new URL(s, window.location.href).href;
        } catch (e) {
          return null;
        }
      }

      var lower = s.toLowerCase();
      if (lower.indexOf('http://') !== 0 && lower.indexOf('https://') !== 0) return null;
      if (isLikelyAdOrChallenge(lower)) return null;

      var pathOnly = lower.split('?')[0].split('#')[0];
      if (
        pathOnly.indexOf('.jpg') !== -1 ||
        pathOnly.indexOf('.jpeg') !== -1 ||
        pathOnly.indexOf('.png') !== -1 ||
        pathOnly.indexOf('.webp') !== -1 ||
        pathOnly.indexOf('.gif') !== -1 ||
        pathOnly.indexOf('.svg') !== -1 ||
        pathOnly.indexOf('.vtt') !== -1 ||
        pathOnly.indexOf('.srt') !== -1 ||
        pathOnly.indexOf('.css') !== -1 ||
        pathOnly.indexOf('.woff') !== -1
      ) {
        return null;
      }

      var ct = (contentType || '').toLowerCase();
      var isHls =
        pathOnly.indexOf('.m3u8') !== -1 ||
        lower.indexOf('.m3u8?') !== -1 ||
        lower.indexOf('format=m3u8') !== -1 ||
        ct.indexOf('mpegurl') !== -1;

      var isMp4 =
        pathOnly.indexOf('.mp4') !== -1 ||
        pathOnly.indexOf('.m4v') !== -1 ||
        pathOnly.indexOf('.webm') !== -1 ||
        lower.indexOf('.mp4?') !== -1 ||
        ct.indexOf('video/mp4') !== -1 ||
        ct.indexOf('video/webm') !== -1;

      if (!isHls && !isMp4) return null;
      return {
        url: s,
        kind: isHls ? 'hls' : 'mp4'
      };
    };

    var reportStream = function (rawUrl, sourceTag, contentType) {
      var info = classifyMedia(rawUrl, contentType);
      if (!info) return;
      if (seenStreams[info.url]) return;
      seenStreams[info.url] = true;
      post({
        type: 'stream_found',
        url: info.url,
        kind: info.kind,
        via: sourceTag || 'network',
        pageOrigin: window.location.origin
      });
    };

    var reportIframe = function (rawUrl) {
      if (!rawUrl || typeof rawUrl !== 'string') return;
      var s = rawUrl.trim();
      if (!s || s === 'about:blank' || s.indexOf('javascript:') === 0) return;
      try {
        var resolved = new URL(s, window.location.href);
        if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return;
        var lower = resolved.href.toLowerCase();
        if (isLikelyAdOrChallenge(lower)) return;
        if (resolved.hostname === window.location.hostname) return;
        if (seenIframes[resolved.href]) return;
        seenIframes[resolved.href] = true;
        post({
          type: 'iframe_detected',
          host: resolved.hostname,
          url: resolved.href
        });
      } catch (e) {}
    };

    if (typeof window.fetch === 'function') {
      var origFetch = window.fetch;
      window.fetch = function (input) {
        try {
          var reqUrl = typeof input === 'string' ? input : (input && input.url) || '';
          reportStream(reqUrl, 'fetch');
        } catch (e) {}
        return origFetch.apply(this, arguments).then(function (res) {
          try {
            var ct =
              res && res.headers && typeof res.headers.get === 'function'
                ? res.headers.get('content-type') || ''
                : '';
            if (res && res.url) {
              reportStream(res.url, 'fetch-res', ct);
            }
          } catch (err) {}
          return res;
        });
      };
    }

    if (window.XMLHttpRequest && XMLHttpRequest.prototype) {
      var origOpen = XMLHttpRequest.prototype.open;
      var origSend = XMLHttpRequest.prototype.send;

      XMLHttpRequest.prototype.open = function (method, url) {
        try {
          this.__imaxReqUrl = String(url || '');
          reportStream(this.__imaxReqUrl, 'xhr');
        } catch (e) {}
        return origOpen.apply(this, arguments);
      };

      XMLHttpRequest.prototype.send = function () {
        try {
          if (!this.__imaxHookedDone) {
            this.__imaxHookedDone = true;
            this.addEventListener('load', function () {
              try {
                var ct =
                  typeof this.getResponseHeader === 'function'
                    ? this.getResponseHeader('content-type') || ''
                    : '';
                if (this.responseURL) {
                  reportStream(this.responseURL, 'xhr-res', ct);
                } else if (this.__imaxReqUrl) {
                  reportStream(this.__imaxReqUrl, 'xhr-res', ct);
                }
              } catch (e) {}
            });
          }
        } catch (e) {}
        return origSend.apply(this, arguments);
      };
    }

    try {
      var mediaDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
      if (mediaDesc && mediaDesc.configurable && typeof mediaDesc.set === 'function') {
        Object.defineProperty(HTMLMediaElement.prototype, 'src', {
          configurable: true,
          enumerable: mediaDesc.enumerable,
          get: mediaDesc.get,
          set: function (val) {
            try {
              reportStream(String(val || ''), 'video-prop');
            } catch (e) {}
            return mediaDesc.set.call(this, val);
          }
        });
      }
    } catch (e) {}

    if (typeof PerformanceObserver === 'function') {
      try {
        var perfObs = new PerformanceObserver(function (list) {
          try {
            var entries = list.getEntries();
            for (var i = 0; i < entries.length; i++) {
              if (entries[i] && entries[i].name) {
                reportStream(entries[i].name, 'perf');
              }
            }
          } catch (e) {}
        });
        perfObs.observe({ entryTypes: ['resource'] });
      } catch (e) {}
    }

    var scanDomAndPerf = function () {
      try {
        var vids = document.querySelectorAll('video, source');
        for (var i = 0; i < vids.length; i++) {
          var el = vids[i];
          reportStream(el.currentSrc || el.src || el.getAttribute('src') || '', 'dom');
        }

        var frames = document.querySelectorAll('iframe[src]');
        for (var j = 0; j < frames.length; j++) {
          reportIframe(frames[j].getAttribute('src') || frames[j].src || '');
        }

        if (window.performance && typeof window.performance.getEntriesByType === 'function') {
          var entries = window.performance.getEntriesByType('resource');
          if (entries && entries.length > seenPerfCount) {
            for (var k = seenPerfCount; k < entries.length; k++) {
              if (entries[k] && entries[k].name) {
                reportStream(entries[k].name, 'perf-scan');
              }
            }
            seenPerfCount = entries.length;
          }
        }
      } catch (err) {}
    };

    window.__imaxRescanMedia = function () {
      seenPerfCount = 0;
      scanDomAndPerf();
    };

    setInterval(scanDomAndPerf, 850);
    window.addEventListener('DOMContentLoaded', scanDomAndPerf);
    window.addEventListener('load', scanDomAndPerf);
  } catch (e) {}
})();
true;`;
}
