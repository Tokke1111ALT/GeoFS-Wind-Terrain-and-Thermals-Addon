// ==UserScript==
// @name         GeoFS Wind, Terrain and Thermals
// @namespace    http://tampermonkey.net/
// @version      v1
// @description  GeoFS debug panel with thermal volumes
// @author       Tokke_1111
// @match        https://www.geo-fs.com/geofs.php?v=3.9
// @icon         https://www.google.com/s2/favicons?sz=64&domain=geo-fs.com
// @license      MIT
// @grant        none
// ==/UserScript==

(function() {
  'use strict';

  function initDebugPanel() {
    // ── Verify GeoFS is fully loaded ──
    if (
      !window.geofs || !window.geofs.api || !window.geofs.api.viewer ||
      !window.weather || !window.Cesium ||
      !window.geofs.aircraft || !window.geofs.aircraft.instance ||
      !window.geofs.debug || !window.geofs.debug.drawAtmosphere
    ) {
      return false;
    }
    // Extra check: aircraft position must be available
    try {
      const p = window.geofs.aircraft.instance.llaLocation;
      if (!p || p.length < 3) return false;
    } catch { return false; }

    return true;
  }

  function run() {
    // =========================================================
    // DEFAULTS
    // =========================================================
    const DEFAULTS = {
      mode: "ALL",
      horizontalSize: 0.015,
      verticalSize: 1500,
      horizontalResolution: 0.002,
      verticalResolution: 100,
      updateDistance: 200,
      updateInterval: 500,
      thermalVolumes: true,
      volumeOnly: false,
      thermalThreshold: 0.15,
      volumeGrid: 7,
      volumeRings: 18,
      volumeHeightSteps: 12,
      volumeOpacity: 0.18,
      volumeUpdateDistance: 300
    };

    const settings = { ...DEFAULTS };

    // =========================================================
    // STATE
    // =========================================================
    let lastLat = null, lastLon = null, lastAlt = null;
    let lastVolumeLat = null, lastVolumeLon = null, lastVolumeAlt = null;
    let lastVolumeDraw = 0;
    let redrawCount = 0;
    let running = true;
    let timer = null;
    let volumeTimer = null;
    const docListeners = [];

    const viewer = geofs.api.viewer;

    // =========================================================
    // ATMOSPHERE PRIMITIVE TRACKING
    // =========================================================
    let atmospherePrimitives = [];

    function snapshotPrimitives() {
      const col = viewer.scene.primitives;
      const set = new Set();
      for (let i = 0; i < col.length; i++) set.add(col.get(i));
      return set;
    }

    function removeAtmosphereLines() {
      if (!atmospherePrimitives.length) return;
      const col = viewer.scene.primitives;
      for (const p of atmospherePrimitives) {
        try { col.remove(p); } catch {}
      }
      atmospherePrimitives = [];
    }

    function drawAtmosphereFresh(position) {
      removeAtmosphereLines();
      const before = snapshotPrimitives();
      try {
        geofs.debug.drawAtmosphere(position);
      } catch (e) {
        console.error("drawAtmosphere error:", e);
      }
      const col = viewer.scene.primitives;
      for (let i = 0; i < col.length; i++) {
        const p = col.get(i);
        if (!before.has(p)) atmospherePrimitives.push(p);
      }
      try { viewer.scene.requestRender(); } catch {}
    }

    // =========================================================
    // BOTTOM BAR
    // =========================================================
    const bottom = document.querySelector(".geofs-ui-bottom");
    if (!bottom) { console.error("GeoFS bottom UI not found."); return; }

    // =========================================================
    // DEBUG BUTTON — YELLOW
    // =========================================================
    const debugButton = document.createElement("button");
    debugButton.id = "geofs-custom-debug-button";
    debugButton.className = "mdl-button mdl-js-button geofs-f-standard-ui";
    debugButton.textContent = "DEBUG";
    debugButton.style.cssText = "color:#f0c040 !important;font-weight:600;";

    const aircraftButton = Array.from(bottom.querySelectorAll("button"))
      .find(b => b.textContent.trim() === "Aircraft");
    const locationButton = Array.from(bottom.querySelectorAll("button"))
      .find(b => b.textContent.trim() === "Location");
    if (aircraftButton) aircraftButton.after(debugButton);
    else if (locationButton) locationButton.before(debugButton);
    else bottom.prepend(debugButton);

    // =========================================================
    // PANEL
    // =========================================================
    const panel = document.createElement("div");
    panel.id = "geofs-custom-debug-panel";
    panel.style.cssText = `
      position:fixed;bottom:65px;right:20px;
      width:340px;max-height:85vh;overflow-y:auto;
      background:#1c1c28;border:1px solid #333;border-radius:10px;
      padding:16px;z-index:999999;color:#ddd;
      font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;
      font-size:13px;box-shadow:0 8px 24px rgba(0,0,0,0.5);display:none;
      user-select:none;
    `;

    // =========================================================
    // STYLES
    // =========================================================
    const styleEl = document.createElement("style");
    styleEl.id = "geofs-custom-debug-style";
    styleEl.textContent = `
      #geofs-custom-debug-panel .gd-section {
        background:#22222e;border-radius:8px;padding:12px;
        margin-bottom:10px;border:1px solid #333;
      }
      #geofs-custom-debug-panel .gd-section-title {
        color:#777;font-size:10px;font-weight:600;
        letter-spacing:1px;text-transform:uppercase;margin-bottom:10px;
      }
      #geofs-custom-debug-panel .gd-check-row {
        display:flex;align-items:center;gap:8px;
        padding:6px 8px;background:#2a2a38;border-radius:5px;
        cursor:pointer;font-size:12px;
      }
      #geofs-custom-debug-panel .gd-field {
        display:grid;grid-template-columns:95px 1fr;
        align-items:center;gap:8px;margin:5px 0;
      }
      #geofs-custom-debug-panel .gd-field-label {
        color:#888;font-size:11px;font-weight:500;
      }
      #geofs-custom-debug-panel .gd-drag-val {
        background:#2a2a38;color:#ddd;border:1px solid #444;
        border-radius:4px;padding:5px 8px;font-size:12px;
        cursor:ew-resize;text-align:right;
        font-variant-numeric:tabular-nums;transition:border-color 0.15s;
        overflow:hidden;white-space:nowrap;
      }
      #geofs-custom-debug-panel .gd-drag-val:hover { border-color:#5b9bd5; }
      #geofs-custom-debug-panel .gd-drag-val.active {
        border-color:#5b9bd5;background:#1c1c28;
      }
      #geofs-custom-debug-panel .gd-edit-input {
        background:#1c1c28;color:#fff;border:1px solid #5b9bd5;
        border-radius:4px;padding:5px 8px;font-size:12px;
        outline:none;width:100%;box-sizing:border-box;
        text-align:right;font-variant-numeric:tabular-nums;
      }
      #geofs-custom-debug-panel .gd-btn {
        background:#2a2a38;color:#ddd;border:1px solid #444;
        border-radius:5px;padding:8px;cursor:pointer;
        font-size:11px;font-weight:500;transition:background 0.15s;
      }
      #geofs-custom-debug-panel .gd-btn:hover { background:#353545; }
      #geofs-custom-debug-panel select {
        width:100%;box-sizing:border-box;background:#2a2a38;
        color:#ddd;border:1px solid #444;border-radius:6px;
        padding:8px 10px;font-size:13px;cursor:pointer;outline:none;
      }
      #geofs-custom-debug-panel select option { background:#2a2a38;color:#ddd; }
    `;
    document.head.appendChild(styleEl);

    // =========================================================
    // PANEL HTML
    // =========================================================
    panel.innerHTML = `
      <div style="margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid #333;">
        <div style="color:#fff;font-size:15px;font-weight:600;">Debug Panel</div>
      </div>

      <div class="gd-section">
        <div class="gd-section-title">Display Mode</div>
        <select id="gd-mode">
          <option value="ALL">ALL — Wind + Thermals</option>
          <option value="WIND">WIND ONLY</option>
          <option value="THERMALS">THERMALS ONLY</option>
        </select>
      </div>

      <div class="gd-section">
        <div class="gd-section-title">Thermal Volumes</div>
        <label class="gd-check-row">
          <input id="gd-thermalVolumes" type="checkbox" checked
            style="width:16px;height:16px;cursor:pointer;accent-color:#5b9bd5;">
          <span>Show thermal volumes</span>
        </label>
        <label id="volume-only-wrapper" class="gd-check-row"
          style="margin-top:6px;margin-left:18px;display:none;">
          <input id="gd-volumeOnly" type="checkbox"
            style="width:16px;height:16px;cursor:pointer;accent-color:#e8a838;">
          <span style="color:#e8a838;">Volume only (remove lines)</span>
        </label>
        <div id="gd-volume-settings" style="margin-top:8px;display:none;"></div>
      </div>

      <div class="gd-section">
        <div class="gd-section-title">Grid Settings</div>
        <div id="gd-grid-settings"></div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:10px;">
        <button id="gd-refresh" class="gd-btn">Refresh</button>
        <button id="gd-toggle" class="gd-btn">Stop</button>
        <button id="gd-reset" class="gd-btn">Reset</button>
      </div>

      <div id="gd-status" style="
        background:#14141e;border-radius:6px;padding:10px;
        border:1px solid #333;color:#666;font-size:11px;line-height:1.6;
      ">Ready</div>
    `;

    document.body.appendChild(panel);

    // =========================================================
    // DRAG INPUT FACTORY
    // =========================================================
    const numberFields = [
      { key: "thermalThreshold",    label: "Threshold",    min: 0.01,  max: 2,    step: 0.01,   group: "volume" },
      { key: "volumeGrid",          label: "Grid size",    min: 5,     max: 13,   step: 1,      group: "volume" },
      { key: "volumeRings",         label: "Rings",        min: 8,     max: 32,   step: 2,      group: "volume" },
      { key: "volumeHeightSteps",   label: "Height steps", min: 5,     max: 20,   step: 1,      group: "volume" },
      { key: "volumeOpacity",       label: "Opacity",      min: 0.03,  max: 0.5,  step: 0.01,   group: "volume" },
      { key: "volumeUpdateDistance", label:"Update dist",   min: 50,    max: 2000, step: 50,     group: "volume" },
      { key: "horizontalSize",      label: "H. size",      min: 0.001, max: 0.05, step: 0.001,  group: "grid" },
      { key: "verticalSize",        label: "V. size",      min: 100,   max: 5000, step: 50,     group: "grid" },
      { key: "horizontalResolution",label: "H. resolution", min: 0.0005,max: 0.01, step: 0.0005, group: "grid" },
      { key: "verticalResolution",  label: "V. resolution",min: 25,    max: 500,  step: 25,     group: "grid" },
      { key: "updateDistance",      label: "Update dist",  min: 25,    max: 2000, step: 25,     group: "grid" },
      { key: "updateInterval",      label: "Interval",     min: 100,   max: 5000, step: 100,    group: "grid" },
    ];

    function formatVal(value, step) {
      if (step >= 1) return Math.round(value).toString();
      const decimals = Math.max(0, -Math.floor(Math.log10(step)));
      return value.toFixed(decimals);
    }

    const fieldElements = {};
    const volumeSettingsDiv = document.getElementById("gd-volume-settings");
    const gridSettingsDiv = document.getElementById("gd-grid-settings");

    function createDragInput(field) {
      const container = document.createElement("div");
      container.className = "gd-field";
      const label = document.createElement("span");
      label.className = "gd-field-label";
      label.textContent = field.label;
      const wrapper = document.createElement("div");
      wrapper.style.position = "relative";
      const display = document.createElement("div");
      display.className = "gd-drag-val";
      display.textContent = formatVal(settings[field.key], field.step);
      const editInput = document.createElement("input");
      editInput.type = "text";
      editInput.className = "gd-edit-input";
      editInput.style.display = "none";
      wrapper.appendChild(display);
      wrapper.appendChild(editInput);
      container.appendChild(label);
      container.appendChild(wrapper);

      let isDragging = false, hasDragged = false, startX = 0;
      let startValue = settings[field.key], currentValue = settings[field.key];

      function onMouseDown(e) {
        e.preventDefault(); e.stopPropagation();
        isDragging = true; hasDragged = false;
        startX = e.clientX; startValue = currentValue;
        display.classList.add("active");
      }
      function onMouseMove(e) {
        if (!isDragging) return;
        const dx = e.clientX - startX;
        if (Math.abs(dx) > 3) hasDragged = true;
        if (!hasDragged) return;
        let newValue = startValue + Math.round(dx / 12) * field.step;
        newValue = Math.max(field.min, Math.min(field.max, newValue));
        newValue = Math.round(newValue / field.step) * field.step;
        currentValue = newValue;
        display.textContent = formatVal(newValue, field.step);
        settings[field.key] = newValue;
        scheduleSettingChange();
      }
      function onMouseUp() {
        if (!isDragging) return;
        isDragging = false;
        display.classList.remove("active");
        if (!hasDragged) {
          display.style.display = "none";
          editInput.style.display = "block";
          editInput.value = formatVal(currentValue, field.step);
          editInput.focus(); editInput.select();
        }
      }

      display.addEventListener("mousedown", onMouseDown);
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
      docListeners.push({ type: "mousemove", fn: onMouseMove });
      docListeners.push({ type: "mouseup", fn: onMouseUp });

      editInput.addEventListener("blur", () => {
        let v = parseFloat(editInput.value);
        if (isNaN(v)) v = currentValue;
        v = Math.max(field.min, Math.min(field.max, v));
        currentValue = v; settings[field.key] = v;
        display.textContent = formatVal(v, field.step);
        editInput.style.display = "none"; display.style.display = "block";
        scheduleSettingChange();
      });
      editInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") editInput.blur();
        if (e.key === "Escape") { editInput.value = formatVal(currentValue, field.step); editInput.blur(); }
        e.stopPropagation();
      });

      container.updateValue = (val) => { currentValue = val; display.textContent = formatVal(val, field.step); };
      return container;
    }

    for (const field of numberFields) {
      const el = createDragInput(field);
      fieldElements[field.key] = el;
      if (field.group === "volume") volumeSettingsDiv.appendChild(el);
      else gridSettingsDiv.appendChild(el);
    }

    // =========================================================
    // VOLUME SETTINGS VISIBILITY
    // =========================================================
    function updateVolumeVisibility() {
      const volBox = document.getElementById("gd-thermalVolumes");
      const onlyWrapper = document.getElementById("volume-only-wrapper");
      const onlyBox = document.getElementById("gd-volumeOnly");
      const volSettings = document.getElementById("gd-volume-settings");
      if (!volBox) return;
      const show = volBox.checked;
      if (onlyWrapper) onlyWrapper.style.display = show ? "flex" : "none";
      if (volSettings) volSettings.style.display = show ? "block" : "none";
      if (!show && onlyBox) { onlyBox.checked = false; settings.volumeOnly = false; }
    }

    // =========================================================
    // DEBOUNCED SETTING CHANGE
    // =========================================================
    let settingTimeout = null;
    function scheduleSettingChange() {
      if (settingTimeout) clearTimeout(settingTimeout);
      settingTimeout = setTimeout(() => { applySettings(); restartTimer(); redraw("setting changed"); }, 200);
    }

    // =========================================================
    // READ / APPLY SETTINGS
    // =========================================================
    function readSettings() {
      const mode = document.getElementById("gd-mode");
      if (mode) settings.mode = mode.value;
      const volBox = document.getElementById("gd-thermalVolumes");
      if (volBox) settings.thermalVolumes = volBox.checked;
      const onlyBox = document.getElementById("gd-volumeOnly");
      if (onlyBox) settings.volumeOnly = onlyBox.checked;
      updateVolumeVisibility();
    }

    function applySettings() {
      try {
        geofs.debug.atmosphereSize = [settings.horizontalSize, settings.horizontalSize, settings.verticalSize];
        geofs.debug.atmosphereResolution = [settings.horizontalResolution, settings.horizontalResolution, settings.verticalResolution];
      } catch {}
    }

    // =========================================================
    // UTILS
    // =========================================================
    function distanceMeters(lat1, lon1, lat2, lon2) {
      const dLat = (lat2 - lat1) * 111000;
      const dLon = (lon2 - lon1) * 111000 * Math.cos(lat2 * Math.PI / 180);
      return Math.sqrt(dLat * dLat + dLon * dLon);
    }
    function getPosition() {
      try { const p = geofs.aircraft.instance.llaLocation; if (!p || p.length < 3) return null; return p; }
      catch { return null; }
    }

    // =========================================================
    // WIND ZEROING HELPERS
    // =========================================================
    function zeroWind() {
      const layer = weather.windLayers?.[weather.activeWindLayer || 0];
      if (!layer) return null;
      const keep = { speed: layer.speed, speedMs: layer.speedMs, vector: layer.vector, vectorMs: layer.vectorMs };
      layer.speed = 0; layer.speedMs = 0; layer.vector = [0, 0, 0]; layer.vectorMs = [0, 0, 0];
      return { layer, keep };
    }
    function restoreWind(info) {
      if (!info) return;
      info.layer.speed = info.keep.speed;
      info.layer.speedMs = info.keep.speedMs;
      info.layer.vector = info.keep.vector;
      info.layer.vectorMs = info.keep.vectorMs;
    }

    function zeroThermal() {
      const orig = weather.getLocalThermal;
      weather.getLocalThermal = function () { return [0, 0, 0]; };
      return orig;
    }
    function restoreThermal(orig) {
      weather.getLocalThermal = orig;
    }

    // =========================================================
    // VOLUME PRIMITIVE
    // =========================================================
    function removeThermalVolumes() {
      const primitive = window.__THERMAL_DEBUG_VOLUME;
      if (!primitive) return;
      try { viewer.scene.primitives.remove(primitive); } catch {}
      window.__THERMAL_DEBUG_VOLUME = null;
    }

    function thermalValue(lat, lon, alt) {
      try { const t = weather.getLocalThermal([lat, lon, alt]); if (!t || !Number.isFinite(t[2])) return 0; return t[2]; }
      catch { return 0; }
    }

    function getGroundHeight(center) {
      let ground = Number(geofs.groundElevation);
      if (!Number.isFinite(ground)) ground = center[2] - 1000;
      ground = Math.min(ground, center[2]);
      return Math.max(0, ground);
    }

    function localToLLA(center, east, north, altitude) {
      const lat = center[0] + north / 111000;
      const lon = center[1] + east / (111000 * Math.cos(center[0] * Math.PI / 180));
      return [lat, lon, altitude];
    }

    function findThermalCenters(center) {
      const grid = Math.max(5, Math.min(13, Math.round(settings.volumeGrid)));
      const range = settings.horizontalSize * 111000;
      const step = (range * 2) / (grid - 1);
      const samples = [];
      const ground = getGroundHeight(center);
      const sampleHeight = Math.min(center[2], ground + settings.verticalSize * 0.35);
      for (let y = 0; y < grid; y++) {
        for (let x = 0; x < grid; x++) {
          const east = -range + x * step, north = -range + y * step;
          const p = localToLLA(center, east, north, sampleHeight);
          samples.push({ x, y, east, north, value: thermalValue(p[0], p[1], p[2]) });
        }
      }
      const centers = [];
      for (const s of samples) {
        if (s.value < settings.thermalThreshold) continue;
        let maximum = true;
        for (const n of samples) {
          if (Math.abs(n.x - s.x) <= 1 && Math.abs(n.y - s.y) <= 1 && n !== s) {
            if (n.value > s.value) { maximum = false; break; }
          }
        }
        if (maximum) centers.push(s);
      }
      if (!centers.length) {
        let strongest = null;
        for (const s of samples) {
          if (s.value >= settings.thermalThreshold && (!strongest || s.value > strongest.value)) strongest = s;
        }
        if (strongest) centers.push(strongest);
      }
      return centers;
    }

    function buildThermalVolume(center, thermalCenter) {
      const rings = Math.max(8, Math.min(32, Math.round(settings.volumeRings)));
      const heightSteps = Math.max(5, Math.min(20, Math.round(settings.volumeHeightSteps)));
      const ground = getGroundHeight(center);
      const top = ground + settings.verticalSize;
      const maxRadius = settings.horizontalSize * 111000 * 0.75;
      const positions = [], indices = [];
      for (let z = 0; z <= heightSteps; z++) {
        const fraction = z / heightSteps;
        const altitude = ground + fraction * (top - ground);
        for (let r = 0; r < rings; r++) {
          const angle = (r / rings) * Math.PI * 2;
          let boundary = maxRadius;
          for (let q = 1; q <= 10; q++) {
            const testRadius = maxRadius * (q / 10);
            const east = thermalCenter.east + Math.cos(angle) * testRadius;
            const north = thermalCenter.north + Math.sin(angle) * testRadius;
            const p = localToLLA(center, east, north, altitude);
            if (thermalValue(p[0], p[1], p[2]) < settings.thermalThreshold) { boundary = testRadius; break; }
          }
          const verticalShape = Math.sin(Math.PI * (0.08 + fraction * 0.84));
          const radius = Math.max(15, boundary * (0.72 + 0.28 * verticalShape));
          const east = thermalCenter.east + Math.cos(angle) * radius;
          const north = thermalCenter.north + Math.sin(angle) * radius;
          const p = localToLLA(center, east, north, altitude);
          positions.push(Cesium.Cartesian3.fromDegrees(p[1], p[0], p[2]));
        }
      }
      for (let z = 0; z < heightSteps; z++) {
        for (let r = 0; r < rings; r++) {
          const next = (r + 1) % rings;
          const a = z * rings + r, b = z * rings + next, c = (z + 1) * rings + next, d = (z + 1) * rings + r;
          indices.push(a, b, d, b, c, d);
        }
      }
      if (!positions.length) return null;
      return new Cesium.Geometry({
        attributes: { position: new Cesium.GeometryAttribute({ componentDatatype: Cesium.ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: new Float64Array(positions.flatMap(p => [p.x, p.y, p.z])) }) },
        indices: new Uint32Array(indices),
        primitiveType: Cesium.PrimitiveType.TRIANGLES,
        boundingSphere: Cesium.BoundingSphere.fromPoints(positions)
      });
    }

    function drawThermalVolumes(center) {
      removeThermalVolumes();
      if (!settings.thermalVolumes) return;
      const centers = findThermalCenters(center);
      if (!centers.length) return;
      const instances = [];
      for (const tc of centers) { const geometry = buildThermalVolume(center, tc); if (geometry) instances.push(new Cesium.GeometryInstance({ geometry })); }
      if (!instances.length) return;
      const white = new Cesium.Color(1, 1, 1, settings.volumeOpacity);
      for (const inst of instances) inst.attributes = { color: Cesium.ColorGeometryInstanceAttribute.fromColor(white) };
      const primitive = new Cesium.Primitive({
        geometryInstances: instances,
        appearance: new Cesium.PerInstanceColorAppearance({ flat: true, translucent: true, closed: false, faceForward: true, renderState: { depthTest: { enabled: true }, depthMask: false, blending: Cesium.BlendingState.ALPHA_BLEND } }),
        asynchronous: true, releaseGeometryInstances: false, compressVertices: true
      });
      viewer.scene.primitives.add(primitive);
      window.__THERMAL_DEBUG_VOLUME = primitive;
      lastVolumeDraw = Date.now();
    }

    // =========================================================
    // DRAW SELECTED MODE
    // =========================================================
    function drawSelectedMode(position) {
      readSettings();
      applySettings();

      const volumeOnly = settings.thermalVolumes && settings.volumeOnly;

      if (volumeOnly && settings.mode !== "WIND") {
        const origThermal = zeroThermal();
        const windInfo = zeroWind();
        try { drawAtmosphereFresh(position); }
        finally { restoreThermal(origThermal); restoreWind(windInfo); }
        drawThermalVolumes(position);
        return;
      }

      if (settings.mode === "WIND") {
        const origThermal = zeroThermal();
        try { drawAtmosphereFresh(position); }
        finally { restoreThermal(origThermal); }
        removeThermalVolumes();
        return;
      }

      if (settings.mode === "THERMALS") {
        const windInfo = zeroWind();
        try { drawAtmosphereFresh(position); }
        finally { restoreWind(windInfo); }
        if (settings.thermalVolumes) drawThermalVolumes(position);
        else removeThermalVolumes();
        return;
      }

      drawAtmosphereFresh(position);
      if (settings.thermalVolumes) drawThermalVolumes(position);
      else removeThermalVolumes();
    }

    // =========================================================
    // REDRAW
    // =========================================================
    function redraw(reason = "manual") {
      const p = getPosition();
      if (!p) return;
      try {
        drawSelectedMode(p);
        lastLat = p[0]; lastLon = p[1]; lastAlt = p[2];
        lastVolumeLat = p[0]; lastVolumeLon = p[1]; lastVolumeAlt = p[2];
        redrawCount++;
        updateStatus("Updated: " + reason);
      } catch (e) {
        console.error("DEBUG drawing error:", e);
        updateStatus("ERROR: " + e.message);
      }
    }

    // =========================================================
    // UPDATE LOOPS
    // =========================================================
    function update() {
      if (!running) return;
      const p = getPosition();
      if (!p) return;
      if (lastLat === null || lastLon === null) { redraw("initial"); return; }
      const distance = distanceMeters(lastLat, lastLon, p[0], p[1]);
      const altitudeChange = Math.abs(p[2] - lastAlt);
      if (distance >= settings.updateDistance || altitudeChange >= 300) {
        redraw(altitudeChange >= 300 ? "altitude" : "movement");
      }
    }

    function updateVolumes() {
      if (!running) return;
      if (!settings.thermalVolumes) return;
      if (settings.mode === "WIND") return;
      const p = getPosition();
      if (!p) return;
      const distance = (lastVolumeLat === null) ? 999999 : distanceMeters(lastVolumeLat, lastVolumeLon, p[0], p[1]);
      const altitudeChange = (lastVolumeAlt === null) ? 999999 : Math.abs(p[2] - lastVolumeAlt);
      const timeSince = Date.now() - lastVolumeDraw;
      if (distance >= settings.volumeUpdateDistance || altitudeChange >= 300 || timeSince > 5000) {
        redraw("volume periodic");
      }
    }

    // =========================================================
    // STATUS
    // =========================================================
    function updateStatus(message) {
      const status = document.getElementById("gd-status");
      if (!status) return;
      const p = getPosition();
      const statusColor = running ? "#4caf50" : "#f44336";
      const statusText = running ? "RUNNING" : "STOPPED";
      const volumeOnly = settings.thermalVolumes && settings.volumeOnly;
      status.innerHTML = `
        <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
          <span>Status:</span><span style="color:${statusColor};font-weight:600;">${statusText}</span></div>
        <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
          <span>Mode:</span><span style="color:#5b9bd5;font-weight:600;">${settings.mode}${volumeOnly ? " (vol only)" : ""}</span></div>
        <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
          <span>Volumes:</span><span>${settings.thermalVolumes ? "ON" : "OFF"}</span></div>
        <div style="color:#5b9bd5;margin-top:6px;padding-top:6px;border-top:1px solid #333;">${message}</div>
        <div style="margin-top:4px;display:flex;justify-content:space-between;">
          <span>Redraws:</span><span style="font-weight:600;">${redrawCount}</span></div>
        ${p ? `<div style="margin-top:2px;display:flex;justify-content:space-between;">
          <span>Altitude:</span><span style="font-weight:600;">${Math.round(p[2])} m</span></div>` : ""}
      `;
    }

    // =========================================================
    // TOGGLE PANEL
    // =========================================================
    debugButton.onclick = (e) => {
      e.stopPropagation();
      panel.style.display = panel.style.display === "block" ? "none" : "block";
    };

    function onPointerDown(e) {
      if (panel.style.display !== "block") return;
      if (panel.contains(e.target)) return;
      if (debugButton.contains(e.target)) return;
      panel.style.display = "none";
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    docListeners.push({ type: "pointerdown", fn: onPointerDown, capture: true });

    // =========================================================
    // EVENTS
    // =========================================================
    document.getElementById("gd-mode").addEventListener("change", () => {
      readSettings(); redraw("mode changed");
    });

    document.getElementById("gd-thermalVolumes").addEventListener("change", () => {
      readSettings(); redraw("volume changed");
    });

    document.getElementById("gd-volumeOnly").addEventListener("change", () => {
      readSettings(); redraw("volume only toggled");
    });

    document.getElementById("gd-refresh").onclick = () => redraw("manual");

    document.getElementById("gd-toggle").onclick = function () {
      running = !running;
      this.textContent = running ? "Stop" : "Start";
      if (running) { redraw("restart"); }
      else { removeThermalVolumes(); removeAtmosphereLines(); }
      updateStatus(running ? "Started" : "Stopped");
    };

    document.getElementById("gd-reset").onclick = () => {
      Object.assign(settings, DEFAULTS);
      for (const key of Object.keys(DEFAULTS)) {
        if (key === "mode" || key === "thermalVolumes" || key === "volumeOnly") continue;
        if (fieldElements[key]) fieldElements[key].updateValue(DEFAULTS[key]);
      }
      document.getElementById("gd-mode").value = "ALL";
      document.getElementById("gd-thermalVolumes").checked = DEFAULTS.thermalVolumes;
      document.getElementById("gd-volumeOnly").checked = DEFAULTS.volumeOnly;
      updateVolumeVisibility(); applySettings(); redraw("reset");
    };

    // =========================================================
    // TIMERS
    // =========================================================
    function restartTimer() {
      if (timer) clearInterval(timer);
      timer = setInterval(update, settings.updateInterval);
      window.__THERMAL_DEBUG_UPDATE = timer;
    }
    volumeTimer = setInterval(updateVolumes, 500);
    window.__THERMAL_DEBUG_VOLUME_TIMER = volumeTimer;

    // =========================================================
    // START
    // =========================================================
    applySettings(); updateVolumeVisibility(); redraw("initial"); restartTimer();

    // =========================================================
    // PUBLIC API
    // =========================================================
    window.__THERMAL_DEBUG = {
      refresh() { redraw("manual"); },
      clearLines() { removeAtmosphereLines(); },
      start() { running = true; readSettings(); applySettings(); restartTimer(); redraw("start"); },
      stop() {
        running = false;
        if (timer) { clearInterval(timer); timer = null; }
        if (volumeTimer) { clearInterval(volumeTimer); volumeTimer = null; }
        removeThermalVolumes(); removeAtmosphereLines();
        for (const { type, fn, capture } of docListeners) { try { document.removeEventListener(type, fn, !!capture); } catch {} }
        docListeners.length = 0;
      },
      status() {
        console.log("========== GEOFS DEBUG ==========", {
          settings: { ...settings }, running, position: getPosition(),
          ground: geofs.groundElevation, redraws: redrawCount,
          atmoPrims: atmospherePrimitives.length,
          thermalVolume: !!window.__THERMAL_DEBUG_VOLUME
        });
      }
    };
    console.log("Debug panel loaded");
  }

  // =========================================================
  // Waits for GeoFS to be fully ready
  // =========================================================
  let waitAttempts = 0;
  function waitForGeoFS() {
    waitAttempts++;
    if (initDebugPanel()) {
      console.log("GeoFS ready, starting debug panel...");
      run();
      return;
    }
    if (waitAttempts > 120) { // 2 minutes timeout (120 * 1000ms)
      console.warn("Debug panel: timed out waiting for GeoFS");
      return;
    }
    setTimeout(waitForGeoFS, 1000);
  }

  // Start polling after page loads
  if (document.readyState === "complete" || document.readyState === "interactive") {
    waitForGeoFS();
  } else {
    window.addEventListener("load", waitForGeoFS);
  }
})();
