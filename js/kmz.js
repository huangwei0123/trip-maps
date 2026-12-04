export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export const PIN_STYLE_PRESETS = [
  { id: "red-pin", label: "Red pin", color: "#ea4335", shape: "pin", cssClass: "pin-red" },
  { id: "blue-pin", label: "Blue pin", color: "#1a73e8", shape: "pin", cssClass: "pin-blue" },
  { id: "green-circle", label: "Green circle", color: "#188038", shape: "circle", cssClass: "pin-circle" },
  { id: "orange-star", label: "Orange star", color: "#f29900", shape: "star", cssClass: "pin-star" },
  { id: "purple-diamond", label: "Purple diamond", color: "#9334e6", shape: "diamond", cssClass: "pin-diamond" },
  { id: "teal-camera", label: "Teal camera", color: "#00897b", shape: "camera", cssClass: "pin-camera" },
];

export function getPinStylePreset(styleId) {
  return PIN_STYLE_PRESETS.find((style) => style.id === styleId) || PIN_STYLE_PRESETS[0];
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

  // A hosted KMZ embeds a compact preview but can link to the full-size source.
  // Prefer that source when re-saving the trip, rather than uploading the
  // embedded preview as though it were the original.
  if (photo.originalUrl) {
    const response = await fetch(photo.originalUrl, {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!response.ok) {
      throw new Error(`Could not load the full-size original (HTTP ${response.status}).`);
    }

    const originalBlob = await response.blob();
    if (
      !originalBlob.size
      || (originalBlob.type && !originalBlob.type.startsWith("image/")
        && originalBlob.type !== "application/octet-stream")
    ) {
      throw new Error("The linked full-size original is not a valid image.");
    }
    blob = originalBlob;
  }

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

function drawStar(ctx, centerX, centerY, outerRadius, innerRadius) {
  ctx.beginPath();
  for (let point = 0; point < 10; point++) {
    const radius = point % 2 === 0 ? outerRadius : innerRadius;
    const angle = -Math.PI / 2 + (point * Math.PI) / 5;
    const x = centerX + Math.cos(angle) * radius;
    const y = centerY + Math.sin(angle) * radius;
    if (point === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawRoundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function buildKmzPinIcon(style) {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      reject(new Error("Could not create the KMZ pin icon."));
      return;
    }

    ctx.fillStyle = style.color;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 4;

    if (style.shape === "pin") {
      ctx.beginPath();
      ctx.moveTo(32, 61);
      ctx.bezierCurveTo(26, 51, 7, 36, 7, 23);
      ctx.bezierCurveTo(7, 10, 18, 3, 32, 3);
      ctx.bezierCurveTo(46, 3, 57, 10, 57, 23);
      ctx.bezierCurveTo(57, 36, 38, 51, 32, 61);
      ctx.closePath();
    } else if (style.shape === "circle") {
      ctx.beginPath();
      ctx.arc(32, 32, 27, 0, Math.PI * 2);
    } else if (style.shape === "star") {
      drawStar(ctx, 32, 32, 30, 13);
    } else if (style.shape === "diamond") {
      ctx.beginPath();
      ctx.moveTo(32, 3);
      ctx.lineTo(61, 32);
      ctx.lineTo(32, 61);
      ctx.lineTo(3, 32);
      ctx.closePath();
    } else {
      drawRoundedRect(ctx, 5, 15, 54, 43, 9);
    }

    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ffffff";

    if (style.shape === "camera") {
      drawRoundedRect(ctx, 17, 8, 18, 10, 3);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(33, 36, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = style.color;
      ctx.beginPath();
      ctx.arc(33, 36, 6, 0, Math.PI * 2);
      ctx.fill();
    } else if (style.shape === "star") {
      drawStar(ctx, 32, 32, 11, 5);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(32, style.shape === "pin" ? 24 : 32, 8, 0, Math.PI * 2);
      ctx.fill();
    }

    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not encode the KMZ pin icon."));
    }, "image/png");
  });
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
    const alt = coordParts[2] ? parseFloat(coordParts[2]) : 0;
    if (isNaN(lat) || isNaN(lon)) continue;

    const nameNode = pm.querySelector("name");
    const name = nameNode ? nameNode.textContent.trim() : "Pinned Location";
    const styleUrl = pm.querySelector("styleUrl")?.textContent.trim() || "";
    const styleId = styleUrl.startsWith("#photoPin-")
      ? styleUrl.slice("#photoPin-".length)
      : "red-pin";
    const pinStyle = getPinStylePreset(styleId).id;

    const descNode = pm.querySelector("description");
    const descRaw = descNode ? descNode.textContent : "";

    const descDoc = parser.parseFromString(descRaw, "text/html");
    const imgEl = descDoc.querySelector("img");
    const originalLink = descDoc.querySelector('a[data-photoonmaps-original="true"]');
    let previewUrl = "";
    let matchedBlob = null;
    let originalUrl = null;

    if (imgEl) {
      const srcAttr = decodeURIComponent(imgEl.getAttribute("src") || "").replace(/^\.?\//, "");
      if (imageBlobMap[srcAttr]) {
        previewUrl = imageBlobMap[srcAttr];
        matchedBlob = rawImageBlobs[srcAttr];
      } else if (/^https?:\/\//i.test(srcAttr)) {
        previewUrl = srcAttr;
      }
    }
    if (originalLink) {
      const href = originalLink.getAttribute("href") || "";
      try {
        const resolvedUrl = new URL(href, window.location.href);
        if (resolvedUrl.origin === window.location.origin) {
          const originalPath = resolvedUrl.pathname.match(
            /^\/trip\/([a-z0-9_-]{1,64})\/([a-z0-9_-]{1,60})\/(original_[1-9][0-9]*(?:_[a-f0-9]{64})?\.(?:jpe?g|png|webp))$/i
          );
          if (originalPath) {
            const imageUrl = new URL("original_image.php", resolvedUrl.origin);
            imageUrl.searchParams.set("folder", originalPath[1]);
            imageUrl.searchParams.set("trip", originalPath[2]);
            imageUrl.searchParams.set("filename", originalPath[3]);
            originalUrl = imageUrl.href;
          } else {
            originalUrl = resolvedUrl.href;
          }
        }
      } catch {
        // Ignore invalid original-image links embedded in an external KMZ.
      }
    }

    let plainDesc = descDoc.body.textContent.replace(/\s+/g, " ").trim();
    plainDesc = plainDesc
      .replace(
        /\s*Coordinates:\s*[-+]?\d+(?:\.\d+)?\s*,\s*[-+]?\d+(?:\.\d+)?(?:\s*,\s*[-+]?\d+(?:\.\d+)?)?\s*$/i,
        ""
      )
      .replace(/^(?:(?:Details|Date Taken):\s*)+/i, "")
      .trim();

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
      originalName: imgEl ? (imgEl.getAttribute("src") || "").split(/[\\/]/).pop() : name,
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
  const pinStylesFolder = zip.folder("images/pins");
  const usedPinStyles = [...new Map(
    activePhotos.map((photo) => {
      const style = getPinStylePreset(photo.pinStyle);
      return [style.id, style];
    })
  ).values()];
  const pinStyleMarkup = [];

  for (const style of usedPinStyles) {
    pinStylesFolder.file(`${style.id}.png`, await buildKmzPinIcon(style));
    pinStyleMarkup.push(`    <Style id="photoPin-${style.id}">
      <IconStyle>
        <scale>1.2</scale>
        <Icon><href>images/pins/${style.id}.png</href></Icon>
      </IconStyle>
    </Style>`);
  }

  let kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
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
    const pinStyle = getPinStylePreset(photo.pinStyle);
    let imgHtml = "";
    const imageAsset = await getKmzImageAsset(photo, imageQuality);
    if (imageAsset) {
      const safeFilename = `photo_${idx + 1}.${imageAsset.extension}`;
      imgFolder.file(safeFilename, imageAsset.blob);
      const widthAttribute = imageQuality === "original" ? "" : ' width="420"';
      imgHtml = `<img src="images/${safeFilename}"${widthAttribute} /><br/>`;
    }

    const originalUrl = options.originalUrls && options.originalUrls[idx];
    const originalLinkHtml = originalUrl
      ? `<br/><a data-photoonmaps-original="true" href="${escapeHtml(originalUrl)}">View full-size original</a>`
      : "";
    const descHtml = `${imgHtml}${originalLinkHtml}<b>Details:</b> ${escapeHtml(photo.dateStr)}<br/><b>Coordinates:</b> ${photo.lat.toFixed(6)}, ${photo.lon.toFixed(6)}`;

    kml += `    <Placemark>
      <name>${escapeHtml(photo.name)}</name>
      <styleUrl>#photoPin-${pinStyle.id}</styleUrl>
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
