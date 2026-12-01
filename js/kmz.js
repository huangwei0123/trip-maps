export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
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
    const alt = coordParts[2] ? parseFloat(coordParts[2]) : 0;
    if (isNaN(lat) || isNaN(lon)) continue;

    const nameNode = pm.querySelector("name");
    const name = nameNode ? nameNode.textContent.trim() : "Pinned Location";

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
          originalUrl = resolvedUrl.href;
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
      enabled: true,
      marker: null,
    });
  }

  return { docTitle, photos };
}

export async function buildKmzBlob(activePhotos, docTitle, connectPath, imageQuality = "compact", options = {}) {
  const zip = new JSZip();
  const imgFolder = zip.folder("images");

  let kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${escapeHtml(docTitle)}</name>
    <Style id="photoPin">
      <IconStyle>
        <scale>1.2</scale>
        <Icon>
          <href>http://maps.google.com/mapfiles/kml/paddle/red-circle.png</href>
        </Icon>
      </IconStyle>
    </Style>
    <Style id="routeLine">
      <LineStyle>
        <color>ff0055ff</color>
        <width>3</width>
      </LineStyle>
    </Style>
`;

  for (let idx = 0; idx < activePhotos.length; idx++) {
    const photo = activePhotos[idx];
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
      <styleUrl>#photoPin</styleUrl>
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
