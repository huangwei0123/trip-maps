/**
 * Small, dependency-free helpers for putting untrusted data into the DOM.
 *
 * Rules (see docs/plans/2026-12-06-fix-kmz-xss.md):
 * - Untrusted strings reach the DOM only through textContent, DOM properties
 *   or setAttribute — never through HTML strings.
 * - Untrusted URLs reach src/href only after safeUrl() has accepted them.
 *
 * Everything except el() is DOM-free so Node can unit-test it.
 */

const MAX_URL_LENGTH = 2048;
const ALWAYS_BLOCKED = new Set(["javascript:", "vbscript:", "file:", "about:"]);
const SAFE_DATA_IMAGE = /^data:image\/(png|jpeg|gif|webp)[;,]/i;
const ABSOLUTE_URL = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Escape a value for use inside HTML text or a quoted attribute.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * Validate and normalize an untrusted URL for use as an element src/href.
 *
 * @param {unknown} value  The untrusted URL.
 * @param {object} [options]
 * @param {string[]} [options.allow]  Accepted kinds: "https:", "http:", "blob:"
 *   (same-origin blob only), "data:image/" (png/jpeg/gif/webp only, never svg),
 *   "same-origin" (any http(s) URL on the base origin).
 * @param {boolean} [options.allowRelative]  Accept relative input (resolved
 *   against base). Without it the input must carry its own scheme.
 * @param {string} [options.base]  Base URL; defaults to the current page.
 * @param {string|null} [options.sameOriginPathPrefix]  When set, "same-origin"
 *   URLs must have a pathname starting with this prefix.
 * @returns {string|null}  The normalized href, or null when rejected.
 */
export function safeUrl(value, {
  allow = ["https:", "blob:"],
  allowRelative = false,
  base = globalThis.location?.href,
  sameOriginPathPrefix = null,
} = {}) {
  if (typeof value !== "string" || value.length > MAX_URL_LENGTH) return null;

  // Mirror the URL parser's preprocessing so the "is it absolute?" test sees
  // what the browser sees: strip leading/trailing C0 controls and spaces, and
  // drop internal tab/newline characters ("java\tscript:" → "javascript:").
  const cleaned = value
    .replace(/^[\u0000- ]+|[\u0000- ]+$/g, "")
    .replace(/[\t\n\r]/g, "");
  if (!cleaned) return null;
  if (!allowRelative && !ABSOLUTE_URL.test(cleaned)) return null;

  let url;
  try {
    url = base ? new URL(value, base) : new URL(value);
  } catch {
    return null;
  }

  const protocol = url.protocol.toLowerCase();
  if (ALWAYS_BLOCKED.has(protocol)) return null;
  const baseOrigin = base ? originOf(base) : null;

  if (protocol === "data:") {
    return allow.includes("data:image/") && SAFE_DATA_IMAGE.test(url.href) ? url.href : null;
  }

  if (protocol === "blob:") {
    // blob: URLs carry their creator's origin; only accept our own.
    return allow.includes("blob:") && baseOrigin !== null && url.origin === baseOrigin
      ? url.href
      : null;
  }

  if (protocol !== "https:" && protocol !== "http:") return null;

  if (allow.includes(protocol)) return url.href;

  if (allow.includes("same-origin") && baseOrigin !== null && baseOrigin !== "null"
      && url.origin === baseOrigin) {
    if (sameOriginPathPrefix && !url.pathname.startsWith(sameOriginPathPrefix)) return null;
    return url.href;
  }

  return null;
}

/**
 * True when lat/lon are finite numbers within WGS84 range.
 * @param {unknown} lat
 * @param {unknown} lon
 * @returns {boolean}
 */
export function isFiniteLatLon(lat, lon) {
  return typeof lat === "number" && typeof lon === "number"
    && Number.isFinite(lat) && Number.isFinite(lon)
    && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

const EL_PROPS = new Set(["className", "textContent", "title", "alt", "type", "src", "href", "checked", "id"]);

/**
 * Create an element without ever touching innerHTML.
 * src/href values must already have passed safeUrl().
 *
 * @param {string} tag
 * @param {{className?: string, textContent?: string, title?: string, alt?: string,
 *   type?: string, src?: string, href?: string, checked?: boolean, id?: string,
 *   dataset?: Record<string,string>, style?: Record<string,string>}} [props]
 * @param {Array<Node|string|null|undefined|false>} [children]
 * @returns {HTMLElement}
 */
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(props)) {
    if (val === undefined || val === null) continue;
    if (key === "dataset") {
      Object.assign(node.dataset, val);
    } else if (key === "style") {
      Object.assign(node.style, val);
    } else if (EL_PROPS.has(key)) {
      node[key] = val;
    } else {
      throw new Error(`el(): unsupported property "${key}"`);
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}
