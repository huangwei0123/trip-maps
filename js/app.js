import {
  buildKmzBlob,
  parseKmzBuffer,
  resizeImageToBlob,
  resolveKmzFetchUrl
} from "./kmz.js?v=7";
import { createMapController } from "./map.js?v=8";
import { initAccountSystem } from "./auth.js?v=20";
import { el, safeUrl } from "./safe.js?v=1";
import { DEFAULT_PIN_STYLE, PIN_STYLE_PRESETS, getPinStylePreset } from "./pins.js?v=1";

const THUMB_URL_RULES = { allow: ["blob:", "https:"] };
const VIEWER_URL_RULES = { allow: ["blob:", "https:", "same-origin"], allowRelative: true };

const DEFAULT_DEMO_KMZ = "examples/sanitas-20261121.kmz";
const FEATURED_PHOTO_NAME = "IMG_8882.JPEG";

let geotaggedPhotos = [];
let previewWindow = null;
let previewReturnFocus = null;
const previewChannel = new BroadcastChannel("photoonmaps_preview_channel");

const pageTitle = document.getElementById("pageTitle");
const kmzUrlInput = document.getElementById("kmzUrlInput");
const loadUrlBtn = document.getElementById("loadUrlBtn");
const examplesMenu = document.getElementById("examplesMenu");
const resetViewBtn = document.getElementById("resetViewBtn");
const openSaveModalBtn = document.getElementById("openSaveModalBtn");
const dropzone = document.getElementById("dropzone");
const fileInput = document.getElementById("fileInput");
const photoList = document.getElementById("photoList");
const statsBar = document.getElementById("statsBar");
const statusText = document.getElementById("statusText");
const downloadKmzBtn = document.getElementById("downloadKmzBtn");
const downloadOriginalKmzBtn = document.getElementById("downloadOriginalKmzBtn");
const clearBtn = document.getElementById("clearBtn");
const removeNoGpsBtn = document.getElementById("removeNoGpsBtn");
const connectPathCheckbox = document.getElementById("connectPathCheckbox");
const terrain3dCheckbox = document.getElementById("terrain3dCheckbox");
const basemapMenu = document.getElementById("basemapMenu");
const basemapCurrentLabel = document.getElementById("basemapCurrentLabel");
const photoSidebar = document.getElementById("photoSidebar");
const toggleSidebarBtn = document.getElementById("toggleSidebarBtn");
const photoPreviewModal = document.getElementById("photoPreviewModal");
const photoPreviewFrame = document.getElementById("photoPreviewFrame");
const downloadKmzMenu = document.getElementById("downloadKmzMenu");
let highlightKmzWhenReady = new URLSearchParams(window.location.search).get("highlight") === "kmz";

function getActivePhotos() {
  return geotaggedPhotos.filter((p) => p.enabled !== false);
}

function highlightSidebarItem(photoId) {
  document.querySelectorAll(".photo-item.active").forEach((el) => {
    el.classList.remove("active");
  });

  if (!photoId) return;

  const target = photoList.querySelector(`.photo-item[data-photo-id="${CSS.escape(photoId)}"]`);
  if (target) {
    target.classList.add("active");
    target.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

function viewerUrlFor(photo) {
  return safeUrl(photo.originalUrl || photo.previewUrl, VIEWER_URL_RULES)
    || safeUrl(photo.previewUrl, VIEWER_URL_RULES);
}

function buildPreviewPayload(selectedItem) {
  const visibleItems = getActivePhotos().filter((p) => p.previewUrl && viewerUrlFor(p));
  const items = visibleItems.map((p) => ({
    id: p.id,
    url: viewerUrlFor(p),
    name: p.name,
    meta: `Coordinates: ${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}${p.dateStr ? ` • ${p.dateStr}` : ""}`,
  }));

  let idx = visibleItems.findIndex((p) => p.id === selectedItem.id);
  if (idx === -1) {
    const selectedUrl = viewerUrlFor(selectedItem);
    if (selectedUrl) {
      items.unshift({
        id: selectedItem.id,
        url: selectedUrl,
        name: selectedItem.name,
        meta: selectedItem.dateStr || "No GPS Metadata",
      });
    }
    idx = 0;
  }

  return { items, index: idx };
}

function openInlinePreview(viewerUrl, returnFocus = null) {
  previewReturnFocus = returnFocus || document.activeElement;
  photoPreviewFrame.src = viewerUrl;
  photoPreviewModal.classList.add("open");
  photoPreviewModal.setAttribute("aria-hidden", "false");
  document.body.classList.add("photo-preview-open");
}

function closeInlinePreview() {
  if (!photoPreviewModal.classList.contains("open")) return;
  photoPreviewModal.classList.remove("open");
  photoPreviewModal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("photo-preview-open");
  photoPreviewFrame.src = "about:blank";

  if (previewReturnFocus && previewReturnFocus.isConnected && previewReturnFocus.focus) {
    previewReturnFocus.focus({ preventScroll: true });
  }
  previewReturnFocus = null;
}

window.addEventListener("message", (event) => {
  if (event.source !== photoPreviewFrame.contentWindow) return;
  if (event.data && event.data.type === "photoonmaps_close_preview") {
    closeInlinePreview();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && photoPreviewModal.classList.contains("open")) {
    closeInlinePreview();
  }
});

function openInSinglePreviewTab(item, returnFocus = null) {
  if (!item.previewUrl) return;
  const payload = buildPreviewPayload(item);
  if (!payload.items.length) return;
  const viewerUrl = `viewer.html#${encodeURIComponent(JSON.stringify(payload))}`;

  // iOS browsers and in-app webviews may open window.open() outside the
  // current page. Use an in-page viewer on touch-sized screens so closing
  // the photo returns to this exact map and scroll position.
  const useInlineViewer = window.matchMedia("(max-width: 768px), (pointer: coarse)").matches;
  if (useInlineViewer) {
    openInlinePreview(viewerUrl, returnFocus);
    return;
  }

  if (previewWindow && !previewWindow.closed) {
    previewChannel.postMessage(payload);
    previewWindow.focus();
    return;
  }

  previewWindow = window.open(
    viewerUrl,
    "photoonmaps_view",
    "width=1100,height=820,resizable=yes,scrollbars=yes"
  );
  if (previewWindow) {
    previewWindow.focus();
  } else {
    openInlinePreview(viewerUrl, returnFocus);
  }
}

const mapCtrl = createMapController({
  onPhotoPreview: openInSinglePreviewTab,
  onPinSelect: (photo) => {
    highlightSidebarItem(photo ? photo.id : null);
  }
});

toggleSidebarBtn.addEventListener("click", () => {
  const collapsed = photoSidebar.classList.toggle("is-collapsed");
  const action = collapsed ? "Show" : "Hide";
  const panelName = "photo panel";

  toggleSidebarBtn.setAttribute("aria-expanded", String(!collapsed));
  toggleSidebarBtn.setAttribute("aria-label", `${action} ${panelName}`);
  toggleSidebarBtn.title = `${action} ${panelName}`;
  toggleSidebarBtn.querySelector(".sidebar-toggle-icon").textContent = collapsed ? "›" : "‹";
  toggleSidebarBtn.querySelector(".sidebar-toggle-text").textContent = collapsed ? "Show panel" : "Hide panel";

  window.requestAnimationFrame(() => mapCtrl.resize());
});

mapCtrl.onLoad(() => {
  if (geotaggedPhotos.length > 0) {
    mapCtrl.renderOverlays(getActivePhotos(), {
      connectPath: connectPathCheckbox.checked,
      use3d: terrain3dCheckbox.checked,
      autoOpenPhotoName: FEATURED_PHOTO_NAME,
      autoOpenFirst: true
    });
  }
});

previewChannel.onmessage = (event) => {
  if (!event.data || event.data.type !== "sync_map_pin") return;
  const targetPhoto = geotaggedPhotos.find((p) => p.id === event.data.id);
  if (targetPhoto) {
    highlightSidebarItem(targetPhoto.id);
    mapCtrl.flyToPhoto(targetPhoto, terrain3dCheckbox.checked, 1200);
  }
};

function updateNoGpsButton() {
  const noGpsCount = document.querySelectorAll(".photo-item.no-gps").length;
  removeNoGpsBtn.style.display = noGpsCount > 0 ? "inline-block" : "none";
}

function updateUI() {
  const count = getActivePhotos().length;
  statsBar.firstElementChild.textContent = `${count} geotagged pin${count === 1 ? "" : "s"}`;
  downloadKmzBtn.disabled = count === 0;
  downloadOriginalKmzBtn.disabled = count === 0;
  openSaveModalBtn.disabled = count === 0;
  resetViewBtn.disabled = count === 0;
  clearBtn.disabled = photoList.children.length === 0;

  if (highlightKmzWhenReady && count > 0) {
    highlightKmzWhenReady = false;
    downloadKmzMenu?.classList.add("guide-highlight");
    window.setTimeout(() => downloadKmzMenu?.classList.remove("guide-highlight"), 7000);
  }
}

// autoOpenFirst: after a fresh load, open the first photo's label + thumbnail
// popup (or autoOpenPhotoName's, when that photo is present).
function refreshOverlays({ autoOpenPhotoName = null, autoOpenFirst = false } = {}) {
  highlightSidebarItem(null);
  mapCtrl.renderOverlays(getActivePhotos(), {
    connectPath: connectPathCheckbox.checked,
    use3d: terrain3dCheckbox.checked,
    autoOpenPhotoName,
    autoOpenFirst
  });
}

function resetWorkspace(clearQueryParam = false) {
  geotaggedPhotos.forEach((p) => {
    if (p.previewUrl && p.previewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(p.previewUrl);
    }
  });
  geotaggedPhotos = [];
  photoList.replaceChildren();
  mapCtrl.clearMarkers();

  pageTitle.textContent = "PhotoOnMaps.com";
  updateNoGpsButton();

  if (clearQueryParam && window.location.protocol.startsWith("http")) {
    window.history.replaceState({}, "", window.location.pathname);
  }
  updateUI();
}

function appendSidebarItem(item, hasGps) {
  const div = document.createElement("div");
  div.className = `photo-item ${hasGps ? "" : "no-gps"}`;
  if (item.id) {
    div.dataset.photoId = item.id;
  }

  const name = String(item.name ?? "");
  const thumbUrl = item.previewUrl ? safeUrl(item.previewUrl, THUMB_URL_RULES) : null;
  const canOpen = Boolean(item.previewUrl && viewerUrlFor(item));

  // Element.append() would stringify null, so drop the absent pieces.
  div.append(...[
    hasGps
      ? el("input", { type: "checkbox", className: "pin-toggle", checked: true, title: "Include in map & KMZ" })
      : null,
    thumbUrl
      ? el("img", { src: thumbUrl, alt: name, className: "thumbnail-pic" })
      : el("div", { className: "thumbnail-placeholder", textContent: "📍" }),
    el("div", { className: "photo-meta" }, [
      el("div", { className: "photo-name", title: name, textContent: name }),
      el("div", {
        className: "photo-coords",
        textContent: hasGps ? `${item.lat.toFixed(5)}, ${item.lon.toFixed(5)}` : "No GPS metadata found",
      }),
    ]),
    el("div", { className: "photo-actions" }, [
      hasGps
        ? el("select", { className: "pin-style-select", title: "Choose map pin style" },
          PIN_STYLE_PRESETS.map((style) => {
            const option = el("option", { textContent: style.label });
            option.value = style.id;
            return option;
          }))
        : null,
      canOpen
        ? el("button", { className: "open-tab-btn", title: "Open full-size in preview window", textContent: "Open" })
        : null,
      el("button", { className: "remove-item-btn", title: "Remove from list", textContent: "×" }),
    ])
  ].filter(Boolean));

  const pinStyleSelect = div.querySelector(".pin-style-select");
  if (pinStyleSelect) {
    pinStyleSelect.setAttribute("aria-label", `Map pin style for ${name}`);
    pinStyleSelect.value = getPinStylePreset(item.pinStyle).id;
    pinStyleSelect.addEventListener("click", (e) => e.stopPropagation());
    pinStyleSelect.addEventListener("change", (e) => {
      e.stopPropagation();
      mapCtrl.setPhotoPinStyle(item, pinStyleSelect.value);
    });
  }

  const openBtn = div.querySelector(".open-tab-btn");
  if (openBtn) {
    openBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      openInSinglePreviewTab(item, openBtn);
    });
  }

  const imgThumb = div.querySelector(".thumbnail-pic");
  if (imgThumb && item.previewUrl) {
    imgThumb.addEventListener("click", (e) => {
      e.stopPropagation();
      openInSinglePreviewTab(item, imgThumb);
    });
    imgThumb.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openInSinglePreviewTab(item, imgThumb);
    });
  }

  div.querySelector(".remove-item-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    if (item.previewUrl && item.previewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(item.previewUrl);
    }
    if (hasGps) {
      geotaggedPhotos = geotaggedPhotos.filter((p) => p.id !== item.id);
      refreshOverlays();
    }
    div.remove();
    updateNoGpsButton();
    updateUI();
  });

  if (hasGps) {
    const checkbox = div.querySelector(".pin-toggle");
    checkbox.addEventListener("click", (e) => e.stopPropagation());
    checkbox.addEventListener("change", () => {
      item.enabled = checkbox.checked;
      div.style.opacity = item.enabled ? "1" : "0.5";
      refreshOverlays();
      updateUI();
    });

    div.addEventListener("click", () => {
      highlightSidebarItem(item.id);
      mapCtrl.flyToPhoto(item, terrain3dCheckbox.checked, 1400);
    });
  }

  photoList.appendChild(div);
  updateNoGpsButton();
}

async function loadKmzFromUrl(rawInput, updateBrowserUrl = false, autoOpenPhotoName = null) {
  resetWorkspace(false);
  statusText.textContent = "Loading trip...";
  loadUrlBtn.disabled = true;

  try {
    const fetchUrl = resolveKmzFetchUrl(rawInput);
    const response = await fetch(fetchUrl);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} (${response.statusText})`);
    }
    const arrayBuffer = await response.arrayBuffer();
    statusText.textContent = "Unpacking KMZ...";
    const { docTitle, photos } = await parseKmzBuffer(arrayBuffer);

    if (docTitle) {
      pageTitle.textContent = `PhotoOnMaps — ${docTitle}`;
    }

    geotaggedPhotos = photos;
    photos.forEach((p) => appendSidebarItem(p, true));

    refreshOverlays({ autoOpenPhotoName, autoOpenFirst: true });
    updateUI();
    statusText.textContent = "Loaded in 3D";

    if (updateBrowserUrl && window.location.protocol.startsWith("http")) {
      const newUrl = `${window.location.pathname}?kmz=${encodeURIComponent(rawInput)}`;
      window.history.replaceState({}, "", newUrl);
    }
  } catch (err) {
    console.error("Failed to load KMZ:", err);
    statusText.textContent = "Ready";
  } finally {
    loadUrlBtn.disabled = false;
  }
}

async function handleFiles(fileList) {
  const files = Array.from(fileList);
  if (!files.length) return;

  if (kmzUrlInput.value.trim() === DEFAULT_DEMO_KMZ && geotaggedPhotos.length > 0) {
    resetWorkspace(true);
    kmzUrlInput.value = "";
  }

  const kmzFile = files.find((f) => f.name.toLowerCase().endsWith(".kmz"));
  if (kmzFile) {
    resetWorkspace(true);
    statusText.textContent = "Unpacking KMZ...";
    const buf = await kmzFile.arrayBuffer();
    const { docTitle, photos } = await parseKmzBuffer(buf);
    if (docTitle) pageTitle.textContent = `PhotoOnMaps — ${docTitle}`;
    geotaggedPhotos = photos;
    photos.forEach((p) => appendSidebarItem(p, true));
    refreshOverlays({ autoOpenFirst: true });
    updateUI();
    statusText.textContent = "Loaded in 3D";
    return;
  }

  statusText.textContent = `Processing ${files.length} file(s)...`;

  for (const file of files) {
    try {
      const exifData = await exifr.parse(file, true);
      const previewUrl = URL.createObjectURL(file);

      if (exifData && typeof exifData.latitude === "number" && typeof exifData.longitude === "number") {
        const rawDate = exifData.DateTimeOriginal || exifData.CreateDate || new Date(file.lastModified);
        const dateObj = rawDate instanceof Date ? rawDate : new Date(rawDate);
        const resizedBlob = await resizeImageToBlob(file);

        const photoEntry = {
          id: crypto.randomUUID(),
          name: file.name,
          lat: exifData.latitude,
          lon: exifData.longitude,
          alt: typeof exifData.GPSAltitude === "number" ? exifData.GPSAltitude : 0,
          date: dateObj,
          dateStr: isNaN(dateObj) ? "Unknown date" : dateObj.toLocaleString(),
          previewUrl,
          resizedBlob,
          originalBlob: file,
          originalName: file.name,
          pinStyle: DEFAULT_PIN_STYLE,
          enabled: true,
          marker: null,
        };

        geotaggedPhotos.push(photoEntry);
        appendSidebarItem(photoEntry, true);
      } else {
        appendSidebarItem({ name: file.name, previewUrl }, false);
      }
    } catch (err) {
      console.error("Failed to read EXIF for", file.name, err);
      appendSidebarItem({ name: file.name, previewUrl: "" }, false);
    }
  }

  geotaggedPhotos.sort((a, b) => a.date - b.date);
  refreshOverlays({ autoOpenFirst: true });
  updateUI();
  statusText.textContent = "Ready";
}

// Event Listeners
dropzone.addEventListener("click", () => fileInput.click());
dropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropzone.classList.add("dragover");
});
dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropzone.classList.remove("dragover");
  handleFiles(e.dataTransfer.files);
});
fileInput.addEventListener("change", (e) => {
  handleFiles(e.target.files);
  fileInput.value = "";
});

connectPathCheckbox.addEventListener("change", () => {
  mapCtrl.updateRouteLine(getActivePhotos(), connectPathCheckbox.checked);
});

terrain3dCheckbox.addEventListener("change", () => {
  mapCtrl.setTerrain3D(terrain3dCheckbox.checked);
});

basemapMenu.querySelectorAll("[data-basemap]").forEach((option) => {
  option.addEventListener("click", () => {
    const selectedBasemap = option.dataset.basemap;
    mapCtrl.setBasemap(selectedBasemap);
    basemapCurrentLabel.textContent = option.dataset.basemapLabel || option.textContent.trim();
    basemapMenu.querySelectorAll("[data-basemap]").forEach((item) => {
      item.setAttribute("aria-pressed", String(item === option));
    });
    basemapMenu.open = false;
  });
});

resetViewBtn.addEventListener("click", () => {
  mapCtrl.fitToPins(getActivePhotos(), terrain3dCheckbox.checked, true);
});

examplesMenu.querySelectorAll("[data-example-kmz]").forEach((exampleButton) => {
  exampleButton.addEventListener("click", () => {
    const kmzPath = exampleButton.dataset.exampleKmz;
    const featuredPhoto = kmzPath === DEFAULT_DEMO_KMZ ? FEATURED_PHOTO_NAME : null;

    examplesMenu.open = false;
    kmzUrlInput.value = kmzPath;
    loadKmzFromUrl(kmzPath, true, featuredPhoto);
  });
});

loadUrlBtn.addEventListener("click", () => {
  const val = kmzUrlInput.value.trim();
  if (val) loadKmzFromUrl(val, true);
});

removeNoGpsBtn.addEventListener("click", () => {
  document.querySelectorAll(".photo-item.no-gps").forEach((el) => el.remove());
  updateNoGpsButton();
  updateUI();
});

clearBtn.addEventListener("click", () => resetWorkspace(true));

async function downloadKmz(imageQuality, button) {
  const active = getActivePhotos();
  if (!active.length) return;

  downloadKmzBtn.disabled = true;
  downloadOriginalKmzBtn.disabled = true;
  const originalLabel = button.textContent;
  button.textContent = "Building...";
  button.closest("details").open = false;

  try {
    const kmzBlob = await buildKmzBlob(
      active,
      pageTitle.textContent,
      connectPathCheckbox.checked,
      imageQuality
    );
    const downloadUrl = URL.createObjectURL(kmzBlob);
    const a = document.createElement("a");
    a.href = downloadUrl;
    a.download = imageQuality === "original"
      ? "photoonmaps_trip_original.kmz"
      : "photoonmaps_trip_compact.kmz";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(downloadUrl);
  } catch (err) {
    alert(`Could not build KMZ: ${err.message}`);
  } finally {
    button.textContent = originalLabel;
    updateUI();
  }
}

downloadKmzBtn.addEventListener("click", () => downloadKmz("compact", downloadKmzBtn));
downloadOriginalKmzBtn.addEventListener("click", () => {
  if (document.documentElement.dataset.userSignedIn !== "true") {
    document.getElementById("openAuthModalBtn").click();
    return;
  }
  downloadKmz("original", downloadOriginalKmzBtn);
});

const account = initAccountSystem({
  getActivePhotos,
  isConnectPathChecked: () => connectPathCheckbox.checked,
  onLoadSavedKmz: (kmzPath) => {
    kmzUrlInput.value = kmzPath;
    loadKmzFromUrl(kmzPath, true);
  }
});

window.addEventListener("DOMContentLoaded", () => {
  account.checkSessionStatus();
  const params = new URLSearchParams(window.location.search);
  if (params.get("mode") === "3d-trail") {
    terrain3dCheckbox.checked = true;
    connectPathCheckbox.checked = true;
  }
  const kmzParam = params.get("kmz");
  if (kmzParam) {
    kmzUrlInput.value = kmzParam;
    loadKmzFromUrl(kmzParam, false);
  } else {
    kmzUrlInput.value = DEFAULT_DEMO_KMZ;
    loadKmzFromUrl(DEFAULT_DEMO_KMZ, false, FEATURED_PHOTO_NAME);
  }
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch((err) => {
      console.warn("Service worker registration skipped:", err);
    });
  });
}
