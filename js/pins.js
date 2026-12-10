// Map pin styles a user can pick per photo. Shared by the sidebar (app.js),
// the 3D map markers (map.js) and the KMZ writer/reader (kmz.js).

export const DEFAULT_PIN_STYLE = "red-pin";

export const PIN_STYLE_PRESETS = [
  { id: "red-pin", label: "Red pin", color: "#ea4335", shape: "pin", cssClass: "pin-red" },
  { id: "blue-pin", label: "Blue pin", color: "#1a73e8", shape: "pin", cssClass: "pin-blue" },
  { id: "green-circle", label: "Green circle", color: "#188038", shape: "circle", cssClass: "pin-circle" },
  { id: "orange-star", label: "Orange star", color: "#f29900", shape: "star", cssClass: "pin-star" },
  { id: "purple-diamond", label: "Purple diamond", color: "#9334e6", shape: "diamond", cssClass: "pin-diamond" },
  { id: "teal-camera", label: "Teal camera", color: "#00897b", shape: "camera", cssClass: "pin-camera" },
];

/** Unknown or missing ids fall back to the default red pin. */
export function getPinStylePreset(styleId) {
  return PIN_STYLE_PRESETS.find((style) => style.id === styleId) || PIN_STYLE_PRESETS[0];
}

function drawStar(ctx, cx, cy, outerRadius, innerRadius) {
  ctx.beginPath();
  for (let point = 0; point < 10; point++) {
    const radius = point % 2 === 0 ? outerRadius : innerRadius;
    const angle = -Math.PI / 2 + (point * Math.PI) / 5;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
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

/** Draws a 64x64 PNG icon for a pin style, embedded in the KMZ for Google Earth. */
export function buildPinIconBlob(styleId) {
  const style = getPinStylePreset(styleId);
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
