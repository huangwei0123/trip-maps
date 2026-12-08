import { safeUrl } from "./safe.js?v=1";

// The payload arrives from the URL hash (attacker-controllable link) or the
// BroadcastChannel, so every field is normalized before it reaches the DOM.
const VIEWER_URL_RULES = { allow: ["blob:", "https:", "same-origin"], allowRelative: true };
const MAX_ITEMS = 5000;

let playlist = [];
let currentIndex = 0;

const channel = new BroadcastChannel("photoonmaps_preview_channel");

const photoTitle = document.getElementById("photoTitle");
const photoCounter = document.getElementById("photoCounter");
const photoMeta = document.getElementById("photoMeta");
const fullImage = document.getElementById("fullImage");
const downloadLink = document.getElementById("downloadLink");
const prevBtn = document.getElementById("prevBtn");
const nextBtn = document.getElementById("nextBtn");
const sidePrevBtn = document.getElementById("sidePrevBtn");
const sideNextBtn = document.getElementById("sideNextBtn");
const closeViewerBtn = document.getElementById("closeViewerBtn");

closeViewerBtn.addEventListener("click", () => {
  if (window.parent !== window) {
    const targetOrigin = window.location.origin === "null" ? "*" : window.location.origin;
    window.parent.postMessage({ type: "photoonmaps_close_preview" }, targetOrigin);
  } else if (window.opener && !window.opener.closed) {
    window.close();
  } else if (window.history.length > 1) {
    window.history.back();
  }
});

function normalizeItem(item) {
  if (!item || typeof item !== "object") return null;
  const url = safeUrl(item.url, VIEWER_URL_RULES);
  if (!url) return null;
  return {
    id: item.id == null ? "" : String(item.id),
    name: item.name == null ? "" : String(item.name).slice(0, 200),
    meta: item.meta == null ? "" : String(item.meta).slice(0, 500),
    url,
  };
}

function showUnavailable() {
  playlist = [];
  currentIndex = 0;
  document.title = "Photo unavailable";
  photoTitle.textContent = "Photo unavailable";
  photoCounter.textContent = "0 / 0";
  photoMeta.textContent = "";
  fullImage.removeAttribute("src");
  fullImage.alt = "";
  downloadLink.removeAttribute("href");
  downloadLink.setAttribute("aria-disabled", "true");
  [prevBtn, sidePrevBtn, nextBtn, sideNextBtn].forEach((btn) => { btn.disabled = true; });
}

function renderCurrentPhoto(notifyMap = false) {
  if (!playlist.length) return;
  if (currentIndex < 0) currentIndex = 0;
  if (currentIndex >= playlist.length) currentIndex = playlist.length - 1;

  const item = playlist[currentIndex];
  document.title = `(${currentIndex + 1}/${playlist.length}) ${item.name || "Photo"}`;
  photoTitle.textContent = item.name || "Photo";
  photoCounter.textContent = `${currentIndex + 1} / ${playlist.length}`;
  photoMeta.textContent = item.meta || "";
  // item.url was accepted by safeUrl() in normalizeItem().
  fullImage.src = item.url;
  fullImage.alt = item.name || "Photo";

  downloadLink.href = item.url;
  downloadLink.removeAttribute("aria-disabled");
  downloadLink.download = item.name || "photo.jpg";

  const isFirst = currentIndex === 0;
  const isLast = currentIndex === playlist.length - 1;
  prevBtn.disabled = isFirst;
  sidePrevBtn.disabled = isFirst;
  nextBtn.disabled = isLast;
  sideNextBtn.disabled = isLast;

  // Tell the main 3D map tab to fly to this photo's pin
  if (notifyMap && item.id) {
    channel.postMessage({ type: "sync_map_pin", id: item.id });
  }
}

function stepPhoto(delta) {
  const nextIdx = currentIndex + delta;
  if (nextIdx >= 0 && nextIdx < playlist.length) {
    currentIndex = nextIdx;
    renderCurrentPhoto(true);
  }
}

prevBtn.addEventListener("click", () => stepPhoto(-1));
sidePrevBtn.addEventListener("click", () => stepPhoto(-1));
nextBtn.addEventListener("click", () => stepPhoto(1));
sideNextBtn.addEventListener("click", () => stepPhoto(1));

window.addEventListener("keydown", (e) => {
  if (e.key === "ArrowLeft") {
    e.preventDefault();
    stepPhoto(-1);
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    stepPhoto(1);
  } else if (e.key === "Escape") {
    closeViewerBtn.click();
  }
});

function applyPayload(data) {
  if (!data || typeof data !== "object") return;

  let rawItems = null;
  let requestedIndex = 0;
  if (Array.isArray(data.items) && data.items.length > 0) {
    rawItems = data.items.slice(0, MAX_ITEMS);
    requestedIndex = Number.isInteger(data.index) ? data.index : 0;
  } else if (data.url !== undefined) {
    rawItems = [data];
  } else {
    return;
  }

  const items = [];
  let index = 0;
  rawItems.forEach((raw, i) => {
    const item = normalizeItem(raw);
    if (!item) return;
    // Keep pointing at the requested photo even when earlier items were dropped.
    if (i <= requestedIndex) index = items.length;
    items.push(item);
  });

  if (!items.length) {
    showUnavailable();
    return;
  }
  playlist = items;
  currentIndex = Math.min(Math.max(index, 0), items.length - 1);
  renderCurrentPhoto(false);
}

if (window.location.hash.length > 1) {
  try {
    const initial = JSON.parse(decodeURIComponent(window.location.hash.slice(1)));
    applyPayload(initial);
  } catch (e) {
    console.error("Invalid initial viewer payload", e);
  }
}

channel.onmessage = (event) => {
  if (event.data && event.data.type === "sync_map_pin") return;
  applyPayload(event.data);
};
