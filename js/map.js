import { el as h, safeUrl } from "./safe.js?v=1";
import { getPinStylePreset } from "./pins.js?v=1";

export function createMapController({ onPhotoPreview, onPinSelect }) {
  let mapReady = false;
  let activeMarkers = [];
  let activeBasemap = "satellite";
  let renderCount = 0;
  // Popups are kept apart from their markers (no Marker.setPopup): MapLibre
  // closes a marker's popup, and ignores clicks on the marker, whenever it
  // judges the pin hidden behind 3D terrain. Managing them here keeps the
  // auto-opened thumbnail popup up and every pin clickable.
  const popupFor = new Map();

  const basemapLayers = {
    satellite: ["satellite-layer"],
    satellitePlaces: ["satellite-layer", "place-labels-layer"],
    satelliteRoads: ["satellite-layer", "reference-overlay-layer"],
    streets: ["streets-layer"],
    topographic: ["topographic-layer"],
    light: ["light-gray-layer"],
    dark: ["dark-gray-layer"]
  };

  const map = new maplibregl.Map({
    container: "map",
    center: [-105.31, 40.03],
    zoom: 12,
    pitch: 58,
    bearing: -20,
    maxPitch: 85,
    style: {
      version: 8,
      sources: {
        satellite: {
          type: "raster",
          tiles: [
            "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
          ],
          tileSize: 256,
          attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics"
        },
        streets: {
          type: "raster",
          tiles: [
            "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}"
          ],
          tileSize: 256,
          attribution: "Street map &copy; Esri and its contributors"
        },
        topographic: {
          type: "raster",
          tiles: [
            "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}"
          ],
          tileSize: 256,
          attribution: "Topographic map &copy; Esri and its contributors"
        },
        lightGray: {
          type: "raster",
          tiles: [
            "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}"
          ],
          tileSize: 256,
          attribution: "Light Gray Canvas &copy; Esri and its contributors"
        },
        darkGray: {
          type: "raster",
          tiles: [
            "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"
          ],
          tileSize: 256,
          attribution: "Dark Gray Canvas &copy; Esri and its contributors"
        },
        placeLabels: {
          type: "raster",
          tiles: [
            "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
          ],
          tileSize: 256,
          attribution: "Place labels and boundaries &copy; Esri, HERE, Garmin, OpenStreetMap contributors"
        },
        referenceOverlay: {
          type: "raster",
          tiles: [
            "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Reference_Overlay/MapServer/tile/{z}/{y}/{x}"
          ],
          tileSize: 256,
          attribution: "Reference labels &copy; Esri, Garmin, USGS, NPS"
        },
        terrainDem: {
          type: "raster-dem",
          tiles: [
            "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
          ],
          encoding: "terrarium",
          tileSize: 256,
          maxzoom: 15
        }
      },
      layers: [
        { id: "satellite-layer", type: "raster", source: "satellite" },
        { id: "streets-layer", type: "raster", source: "streets", layout: { visibility: "none" } },
        { id: "topographic-layer", type: "raster", source: "topographic", layout: { visibility: "none" } },
        { id: "light-gray-layer", type: "raster", source: "lightGray", layout: { visibility: "none" } },
        { id: "dark-gray-layer", type: "raster", source: "darkGray", layout: { visibility: "none" } },
        { id: "place-labels-layer", type: "raster", source: "placeLabels", layout: { visibility: "none" } },
        { id: "reference-overlay-layer", type: "raster", source: "referenceOverlay", layout: { visibility: "none" } }
      ],
      terrain: { source: "terrainDem", exaggeration: 1.25 },
      sky: {
        "sky-color": "#7ec0ee",
        "sky-horizon-blend": 0.5,
        "horizon-color": "#e8f1f8",
        "horizon-fog-blend": 0.8,
        "fog-color": "#dce6f0",
        "fog-ground-blend": 0.4
      }
    }
  });

  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
  map.addControl(new maplibregl.ScaleControl({ unit: "imperial" }), "bottom-right");

  function clearMarkers() {
    activeMarkers.forEach((m) => {
      const popup = popupFor.get(m);
      if (popup) popup.remove();
      m.remove();
    });
    activeMarkers = [];
    popupFor.clear();
    if (mapReady && map.getSource("route-source")) {
      map.getSource("route-source").setData({ type: "FeatureCollection", features: [] });
    }
  }

  function applyPinStyle(element, photo) {
    const style = getPinStylePreset(photo.pinStyle);
    if (element.dataset.pinStyleClass) element.classList.remove(element.dataset.pinStyleClass);
    element.classList.add(style.cssClass);
    element.dataset.pinStyleClass = style.cssClass;
    element.style.setProperty("--pin-color", style.color);
    element.title = String(photo.name ?? "");
    element.setAttribute("aria-label", `${style.label}: ${element.title}`);
  }

  function setPhotoPinStyle(photo, styleId) {
    if (!photo) return;
    photo.pinStyle = getPinStylePreset(styleId).id;
    if (photo.marker) applyPinStyle(photo.marker.getElement(), photo);
  }

  function isPopupOpen(marker) {
    const popup = marker && popupFor.get(marker);
    return Boolean(popup && popup.isOpen());
  }

  function openMarkerPopup(marker) {
    const popup = marker && popupFor.get(marker);
    if (!popup || popup.isOpen()) return;
    popup.setLngLat(marker.getLngLat()).addTo(map);
  }

  function toggleMarkerPopup(marker) {
    if (isPopupOpen(marker)) popupFor.get(marker).remove();
    else openMarkerPopup(marker);
  }

  function closeOtherPopups(keepMarker) {
    popupFor.forEach((popup, m) => {
      if (m !== keepMarker && popup.isOpen()) popup.remove();
    });
  }

  function updateRouteLine(activePhotos, connectPath) {
    if (!mapReady || !map.getSource("route-source")) return;

    if (connectPath && activePhotos.length > 1) {
      const lineCoords = activePhotos.map((p) => [p.lon, p.lat]);
      map.getSource("route-source").setData({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: { type: "LineString", coordinates: lineCoords }
          }
        ]
      });
    } else {
      map.getSource("route-source").setData({ type: "FeatureCollection", features: [] });
    }
  }

  function fitToPins(activePhotos, use3d, animate = true) {
    if (!activePhotos.length) return;
    const bounds = new maplibregl.LngLatBounds();
    activePhotos.forEach((p) => bounds.extend([p.lon, p.lat]));

    map.fitBounds(bounds, {
      padding: { top: 90, bottom: 80, left: 80, right: 80 },
      maxZoom: 15.2,
      pitch: use3d ? 58 : 0,
      bearing: use3d ? -20 : 0,
      duration: animate ? 1500 : 0
    });
  }

  function flyToPhoto(photo, use3d, duration = 1400) {
    if (!photo || photo.enabled === false) return;
    closeOtherPopups(photo.marker);

    map.flyTo({
      center: [photo.lon, photo.lat],
      zoom: 15.8,
      pitch: use3d ? 62 : 0,
      duration,
      essential: true
    });

    if (photo.marker && !isPopupOpen(photo.marker)) {
      openMarkerPopup(photo.marker);
    } else if (onPinSelect) {
      onPinSelect(photo);
    }
  }

  function renderOverlays(activePhotos, { connectPath, use3d, autoOpenPhotoName = null, autoOpenFirst = false }) {
    const renderId = ++renderCount;
    clearMarkers();
    if (!activePhotos.length) return;

    let featuredEntry = null;

    activePhotos.forEach((photo) => {
      const el = document.createElement("div");
      el.className = "photo-pin";

      const photoName = String(photo.name ?? "");
      const popupImgUrl = photo.previewUrl
        ? safeUrl(photo.previewUrl, { allow: ["blob:", "https:"] })
        : null;
      const popupImg = popupImgUrl
        ? h("img", {
          src: popupImgUrl,
          alt: photoName,
          title: "Click to open full-size in preview window",
          style: { cursor: "pointer" },
        })
        : null;
      const popupEl = h("div", { className: "popup-card" }, [
        popupImg,
        h("strong", { textContent: photoName }),
        h("small", { className: "popup-date", textContent: String(photo.dateStr || "Date not available") }),
        h("small", {
          className: "popup-coordinates",
          textContent: `Coordinates: ${photo.lat.toFixed(6)}, ${photo.lon.toFixed(6)}`,
        }),
      ]);

      if (popupImg && onPhotoPreview) {
        popupImg.addEventListener("click", (e) => {
          e.stopPropagation();
          onPhotoPreview(photo);
        });
        popupImg.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          e.stopPropagation();
          onPhotoPreview(photo);
        });
      }

      const popup = new maplibregl.Popup({ offset: 22, maxWidth: "275px" }).setDOMContent(popupEl);

      popup.on("open", () => {
        // One label + thumbnail popup at a time.
        closeOtherPopups(photo.marker);
        if (onPinSelect) onPinSelect(photo);
      });

      popup.on("close", () => {
        const anyStillOpen = activeMarkers.some((m) => isPopupOpen(m));
        if (!anyStillOpen && onPinSelect) {
          onPinSelect(null);
        }
      });

      const marker = new maplibregl.Marker({ element: el, anchor: "bottom" })
        .setLngLat([photo.lon, photo.lat])
        .addTo(map);
      popupFor.set(marker, popup);
      // After the Marker constructor, which sets its own aria-label.
      applyPinStyle(el, photo);

      // Click (or Enter/Space) toggles this pin's popup. stopPropagation keeps
      // the map's click-to-close from closing it straight away.
      el.tabIndex = 0;
      el.setAttribute("role", "button");
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleMarkerPopup(marker);
      });
      el.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        toggleMarkerPopup(marker);
      });

      photo.marker = marker;
      activeMarkers.push(marker);

      if (autoOpenPhotoName && photo.name.toLowerCase() === autoOpenPhotoName.toLowerCase()) {
        featuredEntry = photo;
      }
    });

    updateRouteLine(activePhotos, connectPath);
    fitToPins(activePhotos, use3d, true);

    // Open the requested photo's popup, or else the first photo's, once the
    // fit-to-pins animation has finished.
    const openEntry = featuredEntry || (autoOpenFirst ? activePhotos[0] : null);
    const openMarker = openEntry && openEntry.marker;
    if (openMarker) {
      setTimeout(() => {
        // Skip if the overlays were re-rendered (or cleared) in the meantime.
        if (renderId !== renderCount || !activeMarkers.includes(openMarker)) return;
        openMarkerPopup(openMarker);
      }, 1600);
    }
  }

  function setTerrain3D(enabled) {
    if (enabled) {
      map.setTerrain({ source: "terrainDem", exaggeration: 1.25 });
      map.easeTo({ pitch: 58, duration: 800 });
    } else {
      map.setTerrain(null);
      map.easeTo({ pitch: 0, bearing: 0, duration: 800 });
    }
  }

  function setBasemap(name) {
    if (!Object.prototype.hasOwnProperty.call(basemapLayers, name)) return;
    activeBasemap = name;
    if (!mapReady) return;

    const visibleLayers = new Set(basemapLayers[activeBasemap]);
    const allLayerIds = new Set(Object.values(basemapLayers).flat());
    allLayerIds.forEach((layerId) => {
      map.setLayoutProperty(layerId, "visibility", visibleLayers.has(layerId) ? "visible" : "none");
    });
  }

  function onLoad(callback) {
    map.on("load", () => {
      mapReady = true;
      map.addSource("route-source", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] }
      });
      map.addLayer({
        id: "route-line-casing",
        type: "line",
        source: "route-source",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": "#ffffff", "line-width": 5, "line-opacity": 0.75 }
      });
      map.addLayer({
        id: "route-line",
        type: "line",
        source: "route-source",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": "#ff3b30", "line-width": 3, "line-dasharray": [2, 1.5] }
      });
      setBasemap(activeBasemap);
      if (callback) callback();
    });
  }

  return {
    onLoad,
    resize: () => map.resize(),
    setBasemap,
    setPhotoPinStyle,
    clearMarkers,
    updateRouteLine,
    fitToPins,
    flyToPhoto,
    renderOverlays,
    setTerrain3D
  };
}
