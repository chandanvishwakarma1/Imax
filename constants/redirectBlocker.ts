/**
 * Multi-layer Redirect & Popup Blocker utilities for embedded video WebViews.
 *
 * Designed to stop ad popups, `window.open` / `target="_blank"` tab hijacks,
 * `intent://` / external app deep-links, JS `location` redirects, and invisible
 * clickjacking overlay anchors without interfering with video playback streams.
 */

const SAFE_DATA_PREFIXES = [
  'data:image/',
  'data:video/',
  'data:audio/',
  'data:font/',
  'data:text/vtt',
  'data:application/octet-stream',
];

const BLOCKED_SCHEMES = [
  'intent:',
  'market:',
  'itms-apps:',
  'itms-appss:',
  'tel:',
  'sms:',
  'mailto:',
  'tg:',
  'whatsapp:',
  'fb:',
  'instagram:',
  'javascript:',
];

const TWO_PART_CC_SLDS = new Set(['co', 'com', 'net', 'org', 'edu', 'gov', 'ac', 'in']);

export function extractHostname(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function getRegistrableHost(hostname: string): string {
  const clean = hostname.toLowerCase().replace(/^www\./, '').trim();
  if (!clean) return '';
  const parts = clean.split('.').filter(Boolean);
  if (parts.length <= 2) return clean;
  const last = parts[parts.length - 1];
  const secondLast = parts[parts.length - 2];
  if (last.length === 2 && TWO_PART_CC_SLDS.has(secondLast) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return parts.slice(-2).join('.');
}

export function isSameOrSubdomainHost(targetHost: string, baseHost: string): boolean {
  const target = targetHost.toLowerCase().trim();
  const base = getRegistrableHost(baseHost);
  if (!target || !base) return false;
  return target === base || target.endsWith(`.${base}`);
}

export function isAllowedNavigationUrl(rawUrl: string, currentPlayerUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;

  const lower = trimmed.toLowerCase();
  if (
    lower === 'about:blank' ||
    lower === 'about:srcdoc' ||
    lower.startsWith('blob:')
  ) {
    return true;
  }

  if (lower.startsWith('data:')) {
    return SAFE_DATA_PREFIXES.some((prefix) => lower.startsWith(prefix));
  }

  if (BLOCKED_SCHEMES.some((scheme) => lower.startsWith(scheme))) {
    return false;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    const baseHost = extractHostname(currentPlayerUrl);
    return isSameOrSubdomainHost(parsed.hostname, baseHost);
  } catch {
    return false;
  }
}

export function formatBlockedTargetLabel(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || trimmed === 'about:blank') return 'popup';
  const host = extractHostname(trimmed);
  if (host) return host.replace(/^www\./, '');
  const schemeMatch = /^([a-z0-9+.-]+):/i.exec(trimmed);
  if (schemeMatch) return `${schemeMatch[1]}://`;
  return 'external link';
}

/**
 * Injected BEFORE page content loads so `window.open`, `window.navigation`,
 * click listeners, synthetic anchor clicks, and full-player clickjack overlays
 * are neutralized from frame zero.
 */
export function buildRedirectBlockerBeforeLoadScript(allowedRootHost: string): string {
  const serializedRoot = JSON.stringify(getRegistrableHost(allowedRootHost));
  return `(function () {
  try {
    window.__IMAX_ALLOWED_ROOT__ = ${serializedRoot};
    if (typeof window.__IMAX_BLOCK_REDIRECTS__ !== 'boolean') {
      window.__IMAX_BLOCK_REDIRECTS__ = true;
    }
    if (window.__imaxRedirectBlockerInstalled) return;
    window.__imaxRedirectBlockerInstalled = true;

    var getRoot = function (host) {
      if (!host) return '';
      var clean = String(host).toLowerCase().replace(/^www\\./, '');
      var parts = clean.split('.').filter(Boolean);
      if (parts.length <= 2) return clean;
      var last = parts[parts.length - 1];
      var secondLast = parts[parts.length - 2];
      var slds = { co: 1, com: 1, net: 1, org: 1, edu: 1, gov: 1, ac: 1, in: 1 };
      if (last.length === 2 && slds[secondLast] && parts.length >= 3) {
        return parts.slice(-3).join('.');
      }
      return parts.slice(-2).join('.');
    };

    var isUrlAllowed = function (rawUrl, targetTop) {
      if (!window.__IMAX_BLOCK_REDIRECTS__) return true;
      if (!rawUrl) return true;
      var s = String(rawUrl).trim();
      var lower = s.toLowerCase();
      if (lower === '' || lower === 'about:blank' || lower === 'about:srcdoc' || lower.indexOf('blob:') === 0) {
        return true;
      }
      if (lower.indexOf('javascript:') === 0 || lower.indexOf('intent:') === 0 || lower.indexOf('market:') === 0 || lower.indexOf('data:text/html') === 0) {
        return false;
      }
      try {
        var resolved = new URL(s, window.location.href);
        if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
          return false;
        }
        var targetHost = resolved.hostname.toLowerCase();
        var frameRoot = getRoot(window.location.hostname);
        var topRoot = window.__IMAX_ALLOWED_ROOT__ || frameRoot;
        var rootToCheck = targetTop ? topRoot : (frameRoot || topRoot);
        if (!rootToCheck) return true;
        return targetHost === rootToCheck || targetHost.endsWith('.' + rootToCheck);
      } catch (e) {
        return false;
      }
    };

    var lastReportAt = 0;
    var lastReportUrl = '';
    var notifyBlocked = function (url, method) {
      try {
        var now = Date.now();
        var cleanUrl = String(url || 'popup');
        if (cleanUrl === lastReportUrl && now - lastReportAt < 350) return;
        lastReportUrl = cleanUrl;
        lastReportAt = now;
        if (window.ReactNativeWebView && typeof window.ReactNativeWebView.postMessage === 'function') {
          window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'redirect_blocked',
            url: cleanUrl,
            method: method || 'redirect'
          }));
        }
      } catch (e) {}
    };

    var makeDummyWindow = function () {
      var noop = function () {};
      return {
        closed: false,
        opener: null,
        close: noop,
        focus: noop,
        blur: noop,
        postMessage: noop,
        location: { href: '', assign: noop, replace: noop },
        document: { open: noop, write: noop, writeln: noop, close: noop }
      };
    };

    var originalOpen = window.open;
    try {
      Object.defineProperty(window, 'open', {
        configurable: true,
        writable: true,
        value: function (url, target, features) {
          if (window.__IMAX_BLOCK_REDIRECTS__) {
            notifyBlocked(url || 'popup', 'window.open');
            return makeDummyWindow();
          }
          return originalOpen ? originalOpen.call(window, url, target, features) : null;
        }
      });
    } catch (e) {
      window.open = function (url) {
        if (window.__IMAX_BLOCK_REDIRECTS__) {
          notifyBlocked(url || 'popup', 'window.open');
          return makeDummyWindow();
        }
        return originalOpen ? originalOpen.apply(window, arguments) : null;
      };
    }

    var isOverlayTrap = function (el) {
      try {
        if (!el || !el.getBoundingClientRect) return false;
        var rect = el.getBoundingClientRect();
        var vw = window.innerWidth || 1;
        var vh = window.innerHeight || 1;
        var areaRatio = (rect.width * rect.height) / (vw * vh);
        var style = window.getComputedStyle ? window.getComputedStyle(el) : null;
        var pos = style ? style.position : '';
        var opacity = style ? parseFloat(style.opacity || '1') : 1;
        var isLarge = areaRatio > 0.32 || (rect.width >= vw * 0.45 && rect.height >= vh * 0.45);
        var hasText = (el.innerText || '').trim().length > 2;
        return isLarge && ((pos === 'fixed' || pos === 'absolute') || opacity < 0.25 || !hasText);
      } catch (e) {
        return false;
      }
    };

    var disarmAnchor = function (anchor, method) {
      try {
        var href = anchor.getAttribute('href') || anchor.href || 'popup';
        notifyBlocked(href, method || 'clickjack');
        if (isOverlayTrap(anchor)) {
          anchor.style.setProperty('pointer-events', 'none', 'important');
        }
        anchor.removeAttribute('href');
        anchor.removeAttribute('target');
      } catch (e) {}
    };

    var originalAnchorClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (window.__IMAX_BLOCK_REDIRECTS__) {
        var href = this.getAttribute('href') || this.href || '';
        var targetAttr = (this.getAttribute('target') || '').toLowerCase();
        var hitsTop = targetAttr === '_top' || targetAttr === '_parent';
        if (targetAttr === '_blank' || !isUrlAllowed(href, hitsTop)) {
          notifyBlocked(href || 'popup', 'anchor.click');
          return;
        }
      }
      return originalAnchorClick.apply(this, arguments);
    };

    var originalFormSubmit = HTMLFormElement.prototype.submit;
    HTMLFormElement.prototype.submit = function () {
      if (window.__IMAX_BLOCK_REDIRECTS__) {
        var action = this.getAttribute('action') || '';
        var targetAttr = (this.getAttribute('target') || '').toLowerCase();
        if (targetAttr === '_blank' || (action && !isUrlAllowed(action, targetAttr === '_top'))) {
          notifyBlocked(action || 'form', 'form.submit');
          return;
        }
      }
      return originalFormSubmit.apply(this, arguments);
    };

    var isAnchorBlocked = function (anchor) {
      var href = anchor.getAttribute('href') || anchor.href || '';
      var targetAttr = (anchor.getAttribute('target') || '').toLowerCase();
      var hitsTop = targetAttr === '_top' || targetAttr === '_parent';
      if (targetAttr === '_blank') return true;
      if (href && !isUrlAllowed(href, hitsTop)) return true;
      return false;
    };

    var handleCapturedTap = function (e) {
      if (!window.__IMAX_BLOCK_REDIRECTS__) return;
      var target = e.target;
      if (!target || !target.closest) return;
      var anchor = target.closest('a');
      if (!anchor) return;
      if (!isAnchorBlocked(anchor)) return;

      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === 'function') {
        e.stopImmediatePropagation();
      }
      var wasOverlay = isOverlayTrap(anchor);
      disarmAnchor(anchor, 'tap');

      if (wasOverlay && e.type === 'click' && typeof e.clientX === 'number') {
        try {
          var under = document.elementFromPoint(e.clientX, e.clientY);
          if (under && under !== anchor && !under.closest('a') && typeof under.click === 'function') {
            under.click();
          }
        } catch (err) {}
      }
    };

    window.addEventListener('click', handleCapturedTap, true);
    window.addEventListener('auxclick', handleCapturedTap, true);

    if (window.navigation && typeof window.navigation.addEventListener === 'function') {
      window.navigation.addEventListener('navigate', function (e) {
        if (!window.__IMAX_BLOCK_REDIRECTS__) return;
        if (!e || !e.destination || !e.destination.url) return;
        if (e.destination.sameDocument) return;
        var destUrl = e.destination.url;
        if (!isUrlAllowed(destUrl, window.self === window.top)) {
          if (e.cancelable) {
            e.preventDefault();
            notifyBlocked(destUrl, 'navigation');
          }
        }
      });
    }

    var scanNode = function (node) {
      if (!window.__IMAX_BLOCK_REDIRECTS__ || !node || node.nodeType !== 1) return;
      try {
        if (node.tagName === 'META') {
          var equiv = (node.getAttribute('http-equiv') || '').toLowerCase();
          if (equiv === 'refresh') {
            var content = node.getAttribute('content') || '';
            notifyBlocked(content || 'meta-refresh', 'meta');
            node.parentNode && node.parentNode.removeChild(node);
            return;
          }
        }
        if (node.tagName === 'A' && isAnchorBlocked(node) && isOverlayTrap(node)) {
          disarmAnchor(node, 'overlay');
        }
        if (node.querySelectorAll) {
          var metas = node.querySelectorAll('meta[http-equiv]');
          for (var i = 0; i < metas.length; i++) {
            if ((metas[i].getAttribute('http-equiv') || '').toLowerCase() === 'refresh') {
              metas[i].parentNode && metas[i].parentNode.removeChild(metas[i]);
            }
          }
          var anchors = node.querySelectorAll('a[href], a[target="_blank"]');
          for (var j = 0; j < anchors.length; j++) {
            if (isAnchorBlocked(anchors[j]) && isOverlayTrap(anchors[j])) {
              disarmAnchor(anchors[j], 'overlay');
            }
          }
        }
      } catch (err) {}
    };

    var observer = new MutationObserver(function (mutations) {
      if (!window.__IMAX_BLOCK_REDIRECTS__) return;
      for (var i = 0; i < mutations.length; i++) {
        var added = mutations[i].addedNodes;
        for (var j = 0; j < added.length; j++) {
          scanNode(added[j]);
        }
      }
    });

    var startObserver = function () {
      if (document.documentElement) {
        observer.observe(document.documentElement, { childList: true, subtree: true });
      }
    };
    if (document.documentElement) {
      startObserver();
    } else {
      window.addEventListener('DOMContentLoaded', startObserver, { once: true });
    }
  } catch (e) {}
})();
true;`;
}

/**
 * Lightweight post-load sweep to catch static meta-refresh redirects or
 * initial invisible clickjack overlays present before MutationObserver attached.
 */
export const REDIRECT_BLOCKER_POST_LOAD_SCRIPT = `(function () {
  try {
    if (!window.__IMAX_BLOCK_REDIRECTS__) return;
    var metas = document.querySelectorAll('meta[http-equiv]');
    for (var i = 0; i < metas.length; i++) {
      if ((metas[i].getAttribute('http-equiv') || '').toLowerCase() === 'refresh') {
        metas[i].parentNode && metas[i].parentNode.removeChild(metas[i]);
      }
    }
  } catch (e) {}
})();
true;`;
