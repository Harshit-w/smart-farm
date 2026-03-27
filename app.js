// ─── State ───────────────────────────────────
let dashChart, analyticsChart, irrigChart, healthChart;
let lastSensor = {};
let dataLog = [];
let currentCity = ""; // empty = default (Dehradun)
let currentTheme = localStorage.getItem("theme") || "light";

// ─── Theme Management ─────────────────────────
function initTheme() {
  const root = document.documentElement;
  const toggle = document.getElementById("theme-toggle");
  root.setAttribute("data-theme", currentTheme);
  updateThemeIcon();

  if (toggle) {
    toggle.addEventListener("click", toggleTheme);
  }
}

function toggleTheme() {
  currentTheme = currentTheme === "light" ? "dark" : "light";
  localStorage.setItem("theme", currentTheme);
  document.documentElement.setAttribute("data-theme", currentTheme);
  updateThemeIcon();

  // Destroy and nullify charts to force recreation with new theme colors
  if (dashChart) {
    dashChart.destroy();
    dashChart = null;
  }
  if (analyticsChart) {
    analyticsChart.destroy();
    analyticsChart = null;
  }
  if (irrigChart) {
    irrigChart.destroy();
    irrigChart = null;
  }
  if (healthChart) {
    healthChart.destroy();
    healthChart = null;
  }

  // Recreate dashboard chart with new theme colors
  initDashChart().then(() => {
    const activeTab = document.querySelector(".tab.active");
    if (activeTab.id === "tab-analytics") loadAnalytics();
    if (activeTab.id === "tab-irrigation") loadIrrigation();
  });
}

function updateThemeIcon() {
  const toggle = document.getElementById("theme-toggle");
  if (toggle) {
    toggle.querySelector(".theme-icon").textContent =
      currentTheme === "dark" ? "☀️" : "🌙";
    toggle.title =
      currentTheme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  }
}

function getChartColors() {
  const isDark = currentTheme === "dark";
  return {
    textColor: isDark ? "#cbd5e1" : "#6b7280",
    gridColor: isDark ? "#475569" : "#e5e7eb",
    tempColor: isDark ? "#60a5fa" : "#3b82f6",
    moistColor: isDark ? "#10b981" : "#10b981",
    humidColor: isDark ? "#fbbf24" : "#f59e0b",
  };
}

// ─── Location ─────────────────────────────────
let _manualCoords = null; // {lat, lon} if user typed coords

function cityParam() {
  if (_manualCoords)
    return `?lat=${_manualCoords.lat}&lon=${_manualCoords.lon}`;
  return currentCity ? `?city=${encodeURIComponent(currentCity)}` : "";
}

// Accepts: "29.5, 79.54" | "29.5 79.54" | "29.500667° N 79.542889° E" | city name
function parseCoords(val) {
  const cleaned = val
    .replace(/[°NnSsEeWw]/g, "")
    .replace(/,/g, " ")
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    const lat = parseFloat(parts[0]);
    const lon = parseFloat(parts[1]);
    if (
      !isNaN(lat) &&
      !isNaN(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180
    )
      return { lat, lon };
  }
  return null;
}

async function changeCity() {
  const val = document.getElementById("city-input").value.trim();
  if (!val) return;

  // Try parsing as coordinates first
  const coords = parseCoords(val);
  if (coords) {
    _manualCoords = coords;
    currentCity = "";
    document.getElementById("city-input").value = "";
    document.getElementById("location-badge").textContent =
      `📍 ${coords.lat.toFixed(4)}°N, ${coords.lon.toFixed(4)}°E`;
    await fetchSensors();
    await fetchAlerts();
    await refreshDashChart();
    return;
  }

  // Otherwise treat as city name
  _manualCoords = null;
  try {
    const res = await fetch(`/api/geocode?city=${encodeURIComponent(val)}`);
    const data = await res.json();
    if (!data.ok) {
      alert(
        `"${val}" not found.\nTry a city name (e.g. Mumbai) or coordinates (e.g. 29.5, 79.54)`,
      );
      return;
    }
    currentCity = val;
    document.getElementById("city-input").value = "";
    await fetchSensors();
    await fetchAlerts();
    await refreshDashChart();
  } catch (e) {
    alert("Could not reach server.");
  }
}

// ─── Tab Switching ────────────────────────────
function switchTab(name) {
  document
    .querySelectorAll(".tab")
    .forEach((t) => t.classList.remove("active"));
  document
    .querySelectorAll(".nav-item")
    .forEach((n) => n.classList.remove("active"));
  document.getElementById("tab-" + name).classList.add("active");
  document.querySelector(`[data-tab="${name}"]`).classList.add("active");
  const titles = {
    dashboard: ["Farm Dashboard", "Real-time overview of your farm"],
    sensors: ["Sensor Readings", "Live data from all field sensors"],
    crops: ["Crop Advisor", "AI-powered crop recommendations"],
    irrigation: ["Irrigation Control", "Manage watering zones & schedules"],
    analytics: ["Analytics", "24h trends & data log"],
  };
  document.getElementById("page-title").textContent = titles[name][0];
  document.getElementById("page-sub").textContent = titles[name][1];
  if (name === "irrigation") loadIrrigation();
  if (name === "analytics") loadAnalytics();
}

// ─── Clock ────────────────────────────────────
function updateClock() {
  document.getElementById("clock").textContent =
    new Date().toLocaleTimeString();
}
setInterval(updateClock, 1000);
updateClock();

// ─── Sensor Fetch ─────────────────────────────
async function fetchSensors() {
  try {
    const res = await fetch("/api/sensors" + cityParam());
    const d = await res.json();
    lastSensor = d;
    updateDashboard(d);
    updateSensorCards(d);
    logDataRow(d);
    // Update location & source badges
    const locEl = document.getElementById("location-badge");
    if (locEl && d.location) locEl.textContent = "📍 " + d.location;
    const srcEl = document.getElementById("source-badge");
    if (srcEl) {
      srcEl.textContent = d.source === "live" ? "● LIVE" : "● SIM";
      srcEl.className =
        "source-badge " +
        (d.source === "live" ? "source-live" : "source-simulated");
      srcEl.title =
        d.source === "live"
          ? "Real data from Open-Meteo API"
          : "Simulated data (API unavailable)";
    }
  } catch (e) {
    console.error("Sensor fetch error", e);
  }
}

function updateDashboard(d) {
  setText("d-temp", d.temperature + "°C");
  setText("d-moist", d.soil_moisture + "%");
  setText("d-hum", d.humidity + "%");
  setText("d-ph", d.ph_level);

  setBarWidth("d-temp-bar", (d.temperature / 50) * 100);
  setBarWidth("d-moist-bar", d.soil_moisture);
  setBarWidth("d-hum-bar", d.humidity);
  setBarWidth("d-ph-bar", (d.ph_level / 14) * 100);

  setBarWidth("npk-n", d.nitrogen);
  setText("npk-n-val", Math.round(d.nitrogen));
  setBarWidth("npk-p", d.phosphorus);
  setText("npk-p-val", Math.round(d.phosphorus));
  setBarWidth("npk-k", d.potassium);
  setText("npk-k-val", Math.round(d.potassium));
}

function updateSensorCards(d) {
  const sensors = [
    {
      key: "temperature",
      icon: "🌡️",
      label: "Temperature",
      val: d.temperature,
      unit: "°C",
      warn: (v) => v > 35,
      danger: (v) => v > 40,
    },
    {
      key: "soil_moisture",
      icon: "💧",
      label: "Soil Moisture",
      val: d.soil_moisture,
      unit: "%",
      warn: (v) => v < 35,
      danger: (v) => v < 20,
    },
    {
      key: "humidity",
      icon: "🌬️",
      label: "Humidity",
      val: d.humidity,
      unit: "%",
      warn: (v) => v > 80,
      danger: (v) => v > 90,
    },
    {
      key: "ph_level",
      icon: "⚗️",
      label: "Soil pH",
      val: d.ph_level,
      unit: "pH",
      warn: (v) => v < 5.8 || v > 7.5,
      danger: (v) => v < 5 || v > 8.5,
    },
    {
      key: "light_intensity",
      icon: "☀️",
      label: "Light Intensity",
      val: d.light_intensity,
      unit: "lux",
      warn: (v) => v < 300,
      danger: (v) => false,
    },
    {
      key: "nitrogen",
      icon: "🟢",
      label: "Nitrogen",
      val: d.nitrogen,
      unit: "mg/L",
      warn: (v) => v < 20,
      danger: (v) => v < 10,
    },
    {
      key: "phosphorus",
      icon: "🔵",
      label: "Phosphorus",
      val: d.phosphorus,
      unit: "mg/L",
      warn: (v) => v < 15,
      danger: (v) => v < 8,
    },
    {
      key: "potassium",
      icon: "🟡",
      label: "Potassium",
      val: d.potassium,
      unit: "mg/L",
      warn: (v) => v < 20,
      danger: (v) => v < 10,
    },
  ];
  const grid = document.getElementById("sensor-grid");
  grid.innerHTML = sensors
    .map((s) => {
      const statusClass = s.danger(s.val)
        ? "status-danger"
        : s.warn(s.val)
          ? "status-warn"
          : "status-ok";
      const statusText = s.danger(s.val)
        ? "⚠ Critical"
        : s.warn(s.val)
          ? "⚡ Warning"
          : "✓ Normal";
      return `
      <div class="sensor-card">
        <div class="sensor-emoji">${s.icon}</div>
        <div class="sensor-name">${s.label}</div>
        <div class="sensor-reading">${s.val}</div>
        <div class="sensor-unit">${s.unit}</div>
        <div class="sensor-status ${statusClass}">${statusText}</div>
      </div>`;
    })
    .join("");
}

function logDataRow(d) {
  dataLog.unshift(d);
  if (dataLog.length > 50) dataLog.pop();
  const tbody = document.getElementById("data-log");
  if (!tbody) return;
  tbody.innerHTML = dataLog
    .slice(0, 20)
    .map(
      (r) => `
    <tr>
      <td>${r.timestamp}</td>
      <td>${r.temperature}</td>
      <td>${r.soil_moisture}</td>
      <td>${r.humidity}</td>
      <td>${r.ph_level}</td>
      <td>${r.light_intensity}</td>
    </tr>`,
    )
    .join("");
}

// ─── Alerts ──────────────────────────────────
async function fetchAlerts() {
  const res = await fetch("/api/alerts" + cityParam());
  const alerts = await res.json();
  document.getElementById("alert-count").textContent = alerts.filter(
    (a) => a.type !== "success",
  ).length;
  document.getElementById("alerts-list").innerHTML = alerts
    .map((a) => `<div class="alert-item ${a.type}">${a.icon} ${a.msg}</div>`)
    .join("");
}

// ─── Dashboard Chart ─────────────────────────
async function refreshDashChart() {
  const res = await fetch("/api/history" + cityParam());
  const hist = await res.json();
  if (dashChart) {
    dashChart.data.labels = hist.map((h) => h.time);
    dashChart.data.datasets[0].data = hist.map((h) => h.temperature);
    dashChart.data.datasets[1].data = hist.map((h) => h.soil_moisture);
    dashChart.update();
  }
}

async function initDashChart() {
  const res = await fetch("/api/history" + cityParam());
  const hist = await res.json();
  const colors = getChartColors();
  const ctx = document.getElementById("dashChart").getContext("2d");
  const chartDefaults = {
    borderWidth: 2.5,
    pointRadius: 0,
    tension: 0.4,
    fill: true,
  };
  dashChart = new Chart(ctx, {
    type: "line",
    data: {
      labels: hist.map((h) => h.time),
      datasets: [
        {
          label: "Temperature °C",
          data: hist.map((h) => h.temperature),
          borderColor: colors.tempColor,
          backgroundColor: colors.tempColor + "15",
          ...chartDefaults,
        },
        {
          label: "Soil Moisture %",
          data: hist.map((h) => h.soil_moisture),
          borderColor: colors.moistColor,
          backgroundColor: colors.moistColor + "15",
          ...chartDefaults,
        },
      ],
    },
    options: {
      responsive: true,
      plugins: {
        legend: {
          labels: {
            color: colors.textColor,
            font: { family: "DM Mono", size: 11 },
          },
        },
      },
      scales: {
        x: {
          ticks: { color: colors.textColor, maxTicksLimit: 8 },
          grid: { color: colors.gridColor },
        },
        y: {
          ticks: { color: colors.textColor },
          grid: { color: colors.gridColor },
        },
      },
    },
  });
}

// ─── Crop Advisor ────────────────────────────
async function getCropRecommendations() {
  const payload = {
    temperature: parseFloat(document.getElementById("cr-temp").value),
    ph: parseFloat(document.getElementById("cr-ph").value),
    moisture: parseFloat(document.getElementById("cr-moist").value),
  };
  document.getElementById("crop-results").innerHTML =
    '<div class="loading-spin"></div>';
  const res = await fetch("/api/recommend", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const crops = await res.json();
  document.getElementById("crop-results").innerHTML = crops
    .map(
      (c, i) => `
    <div class="crop-card">
      <div class="crop-emoji">${c.emoji}</div>
      <div style="flex:1">
        <div class="crop-name">${i === 0 ? "⭐ " : ""}${c.name}</div>
        <div class="crop-meta">Season: ${c.season} · pH ${c.min_ph}–${c.max_ph} · ${c.min_temp}–${c.max_temp}°C</div>
        <div class="crop-score-bar"><div class="crop-score-fill" style="width:${c.match}"></div></div>
      </div>
      <div class="crop-pct">${c.match}</div>
    </div>`,
    )
    .join("");
}

function autofillFromSensors() {
  if (!lastSensor.temperature) return;
  document.getElementById("cr-temp").value = lastSensor.temperature;
  document.getElementById("cr-ph").value = lastSensor.ph_level;
  document.getElementById("cr-moist").value = lastSensor.soil_moisture;
  getCropRecommendations();
}

// ─── Irrigation ──────────────────────────────
async function loadIrrigation() {
  const res = await fetch("/api/irrigation");
  const zones = await res.json();
  document.getElementById("zone-grid").innerHTML = Object.entries(zones)
    .map(
      ([id, z]) => `
    <div class="zone-card">
      <div class="zone-header">
        <span class="zone-name">💧 ${z.name}</span>
        <label class="toggle-switch">
          <input type="checkbox" ${z.active ? "checked" : ""} onchange="toggleZone('${id}', this.checked)"/>
          <div class="toggle-slider"></div>
        </label>
      </div>
      <div class="zone-info">📅 Schedule: ${z.schedule}</div>
      <div class="zone-duration">
        ⏱ Duration:
        <input type="number" value="${z.duration}" min="5" max="120"
               onchange="updateDuration('${id}', this.value)"/> min
      </div>
    </div>`,
    )
    .join("");
  renderIrrigChart(zones);
}

async function toggleZone(zone, active) {
  await fetch(`/api/irrigation/${zone}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ active }),
  });
}
async function updateDuration(zone, duration) {
  await fetch(`/api/irrigation/${zone}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ duration: parseInt(duration) }),
  });
}

function renderIrrigChart(zones) {
  const ctx = document.getElementById("irrigChart");
  if (!ctx) return;
  if (irrigChart) irrigChart.destroy();
  const colors = getChartColors();
  const entries = Object.values(zones);
  irrigChart = new Chart(ctx.getContext("2d"), {
    type: "bar",
    data: {
      labels: entries.map((z) => z.name),
      datasets: [
        {
          label: "Duration (min)",
          data: entries.map((z) => z.duration),
          backgroundColor: entries.map((z) =>
            z.active ? "#10b981" : colors.gridColor,
          ),
          borderRadius: 6,
        },
      ],
    },
    options: {
      responsive: true,
      plugins: { legend: { display: false } },
      scales: {
        x: {
          ticks: { color: colors.textColor },
          grid: { color: colors.gridColor },
        },
        y: {
          ticks: { color: colors.textColor },
          grid: { color: colors.gridColor },
        },
      },
    },
  });
}

// ─── Analytics ───────────────────────────────
async function loadAnalytics() {
  const res = await fetch("/api/history" + cityParam());
  const hist = await res.json();
  const colors = getChartColors();
  const ctx = document.getElementById("analyticsChart").getContext("2d");
  if (analyticsChart) analyticsChart.destroy();
  analyticsChart = new Chart(ctx, {
    type: "line",
    data: {
      labels: hist.map((h) => h.time),
      datasets: [
        {
          label: "Temp °C",
          data: hist.map((h) => h.temperature),
          borderColor: colors.tempColor,
          borderWidth: 2,
          pointRadius: 0,
          tension: 0.4,
          fill: false,
        },
        {
          label: "Moisture %",
          data: hist.map((h) => h.soil_moisture),
          borderColor: colors.moistColor,
          borderWidth: 2,
          pointRadius: 0,
          tension: 0.4,
          fill: false,
        },
        {
          label: "Humidity %",
          data: hist.map((h) => h.humidity),
          borderColor: colors.humidColor,
          borderWidth: 2,
          pointRadius: 0,
          tension: 0.4,
          fill: false,
        },
      ],
    },
    options: {
      responsive: true,
      plugins: {
        legend: {
          labels: {
            color: colors.textColor,
            font: { family: "DM Mono", size: 11 },
          },
        },
      },
      scales: {
        x: {
          ticks: { color: colors.textColor, maxTicksLimit: 6 },
          grid: { color: colors.gridColor },
        },
        y: {
          ticks: { color: colors.textColor },
          grid: { color: colors.gridColor },
        },
      },
    },
  });
  renderHealthChart(colors);
}

function renderHealthChart(colors) {
  const ctx = document.getElementById("healthChart").getContext("2d");
  if (healthChart) healthChart.destroy();
  const score = lastSensor.soil_moisture
    ? Math.min(
        100,
        Math.round(
          (lastSensor.soil_moisture / 100) * 30 +
            (lastSensor.humidity / 100) * 25 +
            ((42 - lastSensor.temperature) / 22) * 25 +
            ((lastSensor.ph_level - 5) / 3) * 20,
        ),
      )
    : 72;
  document.getElementById("health-score-label").textContent = score + "%";
  const scoreColor =
    score > 70 ? "#10b981" : score > 40 ? "#f59e0b" : "#ef4444";
  healthChart = new Chart(ctx, {
    type: "doughnut",
    data: {
      datasets: [
        {
          data: [score, 100 - score],
          backgroundColor: [scoreColor, colors.gridColor],
          borderWidth: 0,
          circumference: 270,
          rotation: 225,
        },
      ],
    },
    options: {
      responsive: true,
      plugins: { legend: { display: false }, tooltip: { enabled: false } },
      cutout: "75%",
    },
  });
}

// ─── Helpers ─────────────────────────────────
function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}
function setBarWidth(id, pct) {
  const el = document.getElementById(id);
  if (el) el.style.width = Math.min(pct, 100) + "%";
}

// ─── Init ─────────────────────────────────────
async function init() {
  initTheme();
  await fetchSensors();
  await fetchAlerts();
  await initDashChart();
}

init();
setInterval(fetchSensors, 5000);
setInterval(fetchAlerts, 10000);
