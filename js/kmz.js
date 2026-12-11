import { escapeHtml, safeUrl, isFiniteLatLon } from "./safe.js?v=1";
import { buildPinIconBlob, getPinStylePreset } from "./pins.js?v=1";

// Re-exported so any importer that still expects it from kmz.js keeps working.
export { escapeHtml };

const MAX_NAME_LENGTH = 200;
const MAX_DESC_LENGTH = 1000;
const MAX_FILENAME_LENGTH = 120;
// Characters that never belong in a legitimate image URL but are the
// building blocks of an attribute/markup breakout.
const SUSPICIOUS_URL_CHARS = /["<>`]/; // ' allowed: images are set via DOM APIs, and names like O'Brien.jpg are legitimate

function safeFilename(value) {
  return String(value || "")
    .replace(/[^A-Za-z0-9._-]/g, "")
    .slice(0, MAX_FILENAME_LENGTH);
}

function decodeUriSafe(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    // A malformed %-sequence must not abort the whole KMZ.
    return value;
  }
}

/**
 * Accept a remote KMZ image only when both the raw attribute and its decoded
 * form are plain https: URLs without markup characters. Returns the
 * normalized raw URL (the browser decodes %-escapes itself) or "".
 */
function remoteImageUrl(rawSrc, decodedSrc) {
  if (SUSPICIOUS_URL_CHARS.test(rawSrc) || SUSPICIOUS_URL_CHARS.test(decodedSrc)) return "";
  const raw = safeUrl(rawSrc, { allow: ["https:"] });
  const decoded = safeUrl(decodedSrc, { allow: ["https:"] });
  return raw && decoded ? raw : "";
}

export function resolveKmzFetchUrl(inputUrl) {
  const githubBlobRegex = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/;
  const match = inputUrl.match(githubBlobRegex);
  if (match) {
    return `https://raw.githubusercontent.com/${match[1]}/${match[2]}/${match[3]}`;
  }
  return inputUrl;
}

export function resizeImageToBlob(file, maxWidth = 1000, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Could not decode image "${file.name || "image"}".`));
    };
    img.onload = () => {
      let width = img.width;
      let height = img.height;
      if (width > maxWidth) {
        height = Math.round((height * maxWidth) / width);
        width = maxWidth;
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("Could not create an image canvas."));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Could not encode image."));
      }, "image/jpeg", quality);
    };
    img.src = url;
  });
}

function filenameExtension(filename = "") {
  const leaf = String(filename).split(/[\\/]/).pop() || "";
  const dot = leaf.lastIndexOf(".");
  return dot >= 0 ? leaf.slice(dot + 1).toLowerCase() : "";
}

function extensionForMime(type = "") {
  if (type === "image/png") return "png";
  if (type === "image/webp") return "webp";
  return "jpg";
}

export async function prepareOriginalImageAsset(photo) {
  let blob = photo.originalBlob || photo.resizedBlob;
  if (!blob) return null;

  const filename = photo.originalName || photo.name || "";
  let extension = filenameExtension(filename) || extensionForMime(blob.type);
  if (!["jpg", "jpeg", "png", "webp"].includes(extension)) {
    // Keep source pixel dimensions while converting HEIC/HEIF and other
    // unsupported formats to a web-compatible full-resolution JPEG.
    blob = await resizeImageToBlob(blob, Number.POSITIVE_INFINITY, 0.96);
    extension = "jpg";
  }

  return { blob, extension };
}

async function getKmzImageAsset(photo, imageQuality) {
  let blob = imageQuality === "original"
    ? (photo.originalBlob || photo.resizedBlob)
    : (photo.resizedBlob || photo.originalBlob);
  if (!blob) return null;

  let filename = imageQuality === "original"
    ? (photo.originalName || photo.name)
    : (photo.originalBlob && blob === photo.resizedBlob && blob !== photo.originalBlob
      ? "photo.jpg"
      : (photo.originalName || photo.name));
  let extension = filenameExtension(filename) || extensionForMime(blob.type);

  if (imageQuality === "original") {
    const originalAsset = await prepareOriginalImageAsset(photo);
    if (!originalAsset) return null;
    blob = originalAsset.blob;
    extension = originalAsset.extension;
    // Google Earth support for WebP varies, so preserve full pixel dimensions
    // but package it as a high-quality JPEG for maximum compatibility.
    if (extension === "webp") {
      blob = await resizeImageToBlob(blob, Number.POSITIVE_INFINITY, 0.96);
      extension = "jpg";
    }
  } else if (photo.originalBlob && blob === photo.originalBlob) {
    // KMZ imports already contain embedded image blobs. Resize them too when
    // building a compact KMZ so this mode consistently saves storage.
    blob = await resizeImageToBlob(blob, 1000, 0.82);
    extension = "jpg";
  }

  if (!["jpg", "jpeg", "png", "webp"].includes(extension)) {
    blob = await resizeImageToBlob(blob, 1000, 0.82);
    extension = "jpg";
  }

  return { blob, extension };
}

export async function parseKmzBuffer(arrayBuffer) {
  const zip = await JSZip.loadAsync(arrayBuffer);

  const kmlFileEntry = Object.values(zip.files).find(
    (f) => !f.dir && f.name.toLowerCase().endsWith(".kml")
  );
  if (!kmlFileEntry) throw new Error("No .kml file found inside KMZ.");

  const imageBlobMap = {};
  const rawImageBlobs = {};
  for (const [path, entry] of Object.entries(zip.files)) {
    if (!entry.dir && /\.(jpe?g|png|gif|webp)$/i.test(path)) {
      const rawBlob = await entry.async("blob");
      const ext = path.split(".").pop().toLowerCase();
      const mimeType =
        ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
      const typedBlob = new Blob([rawBlob], { type: mimeType });
      const normalizedPath = path.replace(/^\.?\//, "");
      imageBlobMap[normalizedPath] = URL.createObjectURL(typedBlob);
      rawImageBlobs[normalizedPath] = typedBlob;
    }
  }

  const kmlText = await kmlFileEntry.async("text");
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(kmlText, "application/xml");

  const docNameNode = xmlDoc.querySelector("Document > name");
  const docTitle = docNameNode && docNameNode.textContent.trim()
    ? docNameNode.textContent.trim()
    : null;

  const placemarks = Array.from(xmlDoc.querySelectorAll("Placemark"));
  const photos = [];

  for (const pm of placemarks) {
    const pointNode = pm.querySelector("Point > coordinates");
    if (!pointNode) continue;

    const coordParts = pointNode.textContent.trim().split(",");
    if (coordParts.length < 2) continue;

    const lon = parseFloat(coordParts[0]);
    const lat = parseFloat(coordParts[1]);
    let alt = coordParts[2] ? parseFloat(coordParts[2]) : 0;
    if (!isFiniteLatLon(lat, lon)) continue;
    if (!Number.isFinite(alt)) alt = 0;

    const nameNode = pm.querySelector("name");
    const name = (nameNode ? nameNode.textContent.trim() : "").slice(0, MAX_NAME_LENGTH)
      || "Pinned Location";

    // Our KMZs use #photoPin-<style id>; older ones (and other sources) fall back to red.
    const styleUrl = (pm.querySelector("styleUrl")?.textContent || "").trim();
    const pinStyle = getPinStylePreset(
      styleUrl.startsWith("#photoPin-") ? styleUrl.slice("#photoPin-".length) : ""
    ).id;

    const descNode = pm.querySelector("description");
    const descRaw = descNode ? descNode.textContent : "";

    // Parsed into an inert document (no scripts run, nothing is fetched). Only
    // its text and two validated attributes are used.
    const descDoc = parser.parseFromString(descRaw, "text/html");
    const imgEl = descDoc.querySelector("img");
    const originalLink = descDoc.querySelector('a[data-photoonmaps-original="true"]');
    let previewUrl = "";
    let matchedBlob = null;
    let originalUrl = null;
    let rawSrc = "";

    if (imgEl) {
      rawSrc = (imgEl.getAttribute("src") || "").trim();
      const decodedSrc = decodeUriSafe(rawSrc);
      const decodedKey = decodedSrc.replace(/^\.?\//, "");
      const rawKey = rawSrc.replace(/^\.?\//, "");
      const hasKey = (key) => Object.prototype.hasOwnProperty.call(imageBlobMap, key);
      const blobKey = hasKey(decodedKey) ? decodedKey : (hasKey(rawKey) ? rawKey : null);
      if (blobKey !== null) {
        // Our own same-origin blob: URL; the zip entry name never reaches the DOM.
        previewUrl = imageBlobMap[blobKey];
        matchedBlob = rawImageBlobs[blobKey];
      } else {
        previewUrl = remoteImageUrl(rawSrc, decodedSrc);
      }
    }
    if (originalLink) {
      originalUrl = safeUrl(originalLink.getAttribute("href") || "", {
        allow: ["same-origin"],
        allowRelative: true,
        sameOriginPathPrefix: "/trip/",
      });
    }

    let plainDesc = descDoc.body.textContent.replace(/\s+/g, " ").trim();
    plainDesc = plainDesc
      .replace(
        /\s*Coordinates:\s*[-+]?\d+(?:\.\d+)?\s*,\s*[-+]?\d+(?:\.\d+)?(?:\s*,\s*[-+]?\d+(?:\.\d+)?)?\s*$/i,
        ""
      )
      .replace(/^(?:(?:Details|Date Taken):\s*)+/i, "")
      .trim()
      .slice(0, MAX_DESC_LENGTH);

    photos.push({
      id: crypto.randomUUID(),
      name,
      lat,
      lon,
      alt,
      date: new Date(0),
      dateStr: plainDesc || `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
      previewUrl,
      resizedBlob: matchedBlob,
      originalBlob: matchedBlob,
      originalName: (imgEl ? safeFilename(decodeUriSafe(rawSrc).split(/[\\/]/).pop()) : "")
        || safeFilename(name) || "photo",
      originalUrl,
      pinStyle,
      enabled: true,
      marker: null,
    });
  }

  return { docTitle, photos };
}

export async function buildKmzBlob(activePhotos, docTitle, connectPath, imageQuality = "compact", options = {}) {
  const zip = new JSZip();
  const imgFolder = zip.folder("images");

  // One icon + style per pin style actually used. Every style shares a balloon
  // that shows the photo's label above its thumbnail when the pin is clicked.
  const usedStyleIds = [...new Set(activePhotos.map((p) => getPinStylePreset(p.pinStyle).id))];
  const pinStyleMarkup = [];
  for (const styleId of usedStyleIds) {
    imgFolder.file(`pins/${styleId}.png`, await buildPinIconBlob(styleId));
    // Teardrop pins point at the spot with their tip; other shapes are centred on it.
    const hotSpotY = getPinStylePreset(styleId).shape === "pin" ? "0" : "0.5";
    pinStyleMarkup.push(`    <Style id="photoPin-${styleId}">
      <IconStyle>
        <scale>1.2</scale>
        <hotSpot x="0.5" y="${hotSpotY}" xunits="fraction" yunits="fraction"/>
        <Icon><href>images/pins/${styleId}.png</href></Icon>
      </IconStyle>
      <BalloonStyle>
        <text><![CDATA[<h3 style="margin:0 0 6px">$[name]</h3>$[description]]]></text>
      </BalloonStyle>
    </Style>`);
  }

  let kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">
  <Document>
    <name>${escapeHtml(docTitle)}</name>
${pinStyleMarkup.join("\n")}
    <Style id="routeLine">
      <LineStyle>
        <color>ff0055ff</color>
        <width>3</width>
      </LineStyle>
    </Style>
`;

  for (let idx = 0; idx < activePhotos.length; idx++) {
    const photo = activePhotos[idx];
    const pinStyleId = getPinStylePreset(photo.pinStyle).id;
    let imgHtml = "";
    const imageAsset = await getKmzImageAsset(photo, imageQuality);
    if (imageAsset) {
      const safeFilename = `photo_${idx + 1}.${imageAsset.extension}`;
      imgFolder.file(safeFilename, imageAsset.blob);
      // Always a thumbnail-sized image in the balloon; "original" quality still
      // stores the full-resolution file inside the KMZ.
      imgHtml = `<img src="images/${safeFilename}" width="320" /><br/>`;
    }

    const originalUrl = options.originalUrls && options.originalUrls[idx];
    const originalLinkHtml = originalUrl
      ? `<br/><a data-photoonmaps-original="true" href="${escapeHtml(originalUrl)}">View full-size original</a>`
      : "";
    const descHtml = `${imgHtml}${originalLinkHtml}<b>Details:</b> ${escapeHtml(photo.dateStr)}<br/><b>Coordinates:</b> ${photo.lat.toFixed(6)}, ${photo.lon.toFixed(6)}`;

    // Google Earth opens the first photo's balloon when the file is opened.
    const balloonOpen = idx === 0 ? "\n      <gx:balloonVisibility>1</gx:balloonVisibility>" : "";
    kml += `    <Placemark>
      <name>${escapeHtml(photo.name)}</name>${balloonOpen}
      <styleUrl>#photoPin-${pinStyleId}</styleUrl>
      <description><![CDATA[${descHtml}]]></description>
      <Point>
        <coordinates>${photo.lon},${photo.lat},${photo.alt}</coordinates>
      </Point>
    </Placemark>\n`;
  }

  if (connectPath && activePhotos.length > 1) {
    const coordString = activePhotos.map((p) => `${p.lon},${p.lat},${p.alt}`).join(" ");
    kml += `    <Placemark>
      <name>Photo Route</name>
      <styleUrl>#routeLine</styleUrl>
      <LineString>
        <tessellate>1</tessellate>
        <coordinates>${coordString}</coordinates>
      </LineString>
    </Placemark>\n`;
  }

  kml += `  </Document>\n</kml>`;
  zip.file("doc.kml", kml);
  return await zip.generateAsync({ type: "blob" });
}
