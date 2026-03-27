from flask import Flask, render_template, jsonify, request
import requests
import random
from datetime import datetime, timedelta

app = Flask(__name__)

# ──────────────────────────────────────────────
# Caches
# ──────────────────────────────────────────────
_location_cache = {}   # city_name -> {lat, lon, name, country}
_sensor_cache   = {}   # "lat_lon" -> {data, fetched_at}
CACHE_TTL = 300        # seconds before re-fetching live data

DEFAULT_LAT, DEFAULT_LON = 30.3165, 78.0322   # Dehradun, India

# ──────────────────────────────────────────────
# Geocoding  (Open-Meteo — free, no API key)
# ──────────────────────────────────────────────
def geocode_city(city: str):
    if city in _location_cache:
        return _location_cache[city]
    try:
        url = f"https://geocoding-api.open-meteo.com/v1/search?name={city}&count=1&language=en&format=json"
        r   = requests.get(url, timeout=5).json().get("results", [])
        if not r:
            return None
        loc = {"lat": r[0]["latitude"], "lon": r[0]["longitude"],
               "name": r[0].get("name", city), "country": r[0].get("country", "")}
        _location_cache[city] = loc
        return loc
    except Exception:
        return None

# ──────────────────────────────────────────────
# Real sensor data  (Open-Meteo current weather)
# ──────────────────────────────────────────────
def fetch_real_sensor_data(lat: float, lon: float):
    key    = f"{round(lat,2)}_{round(lon,2)}"
    cached = _sensor_cache.get(key)
    if cached and (datetime.now() - cached["fetched_at"]).total_seconds() < CACHE_TTL:
        return cached["data"]

    url = (
        "https://api.open-meteo.com/v1/forecast"
        f"?latitude={lat}&longitude={lon}"
        "&current=temperature_2m,relative_humidity_2m,precipitation,"
        "wind_speed_10m,soil_temperature_0cm,soil_moisture_0_to_1cm,shortwave_radiation"
        "&timezone=auto&forecast_days=1"
    )
    try:
        raw = requests.get(url, timeout=6).json().get("current", {})

        temp      = raw.get("temperature_2m", 25.0)
        humidity  = raw.get("relative_humidity_2m", 60.0)
        sm_raw    = raw.get("soil_moisture_0_to_1cm", 0.3)   # m³/m³
        soil_temp = raw.get("soil_temperature_0cm", temp)
        radiation = raw.get("shortwave_radiation", 400.0)
        precip    = raw.get("precipitation", 0.0)

        soil_moisture_pct = round(min(sm_raw * 170, 100), 1)
        light_lux         = round(radiation * 120, 1)
        ph                = round(5.5 + (soil_moisture_pct / 100) * 2.3, 1)
        nitrogen          = round(max(10, min(100, soil_moisture_pct * 0.8 + temp * 0.4)), 1)
        phosphorus        = round(max(5,  min(60,  soil_moisture_pct * 0.4 + temp * 0.3)), 1)
        potassium         = round(max(10, min(80,  soil_moisture_pct * 0.6 + temp * 0.5)), 1)

        data = {
            "timestamp":      datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "temperature":    round(temp, 1),
            "humidity":       round(humidity, 1),
            "soil_moisture":  soil_moisture_pct,
            "ph_level":       ph,
            "light_intensity":light_lux,
            "nitrogen":       nitrogen,
            "phosphorus":     phosphorus,
            "potassium":      potassium,
            "precipitation":  precip,
            "soil_temp":      round(soil_temp, 1),
            "source":         "live"
        }
        _sensor_cache[key] = {"data": data, "fetched_at": datetime.now()}
        return data

    except Exception as e:
        return _fallback(str(e))

def _fallback(note=""):
    return {
        "timestamp":      datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "temperature":    round(random.uniform(20, 38), 1),
        "humidity":       round(random.uniform(40, 85), 1),
        "soil_moisture":  round(random.uniform(30, 70), 1),
        "ph_level":       round(random.uniform(5.8, 7.5), 1),
        "light_intensity":round(random.uniform(200, 900), 1),
        "nitrogen":       round(random.uniform(20, 90), 1),
        "phosphorus":     round(random.uniform(10, 55), 1),
        "potassium":      round(random.uniform(15, 75), 1),
        "precipitation":  0.0,
        "soil_temp":      round(random.uniform(18, 35), 1),
        "source":         "simulated",
        "note":           note
    }

# ──────────────────────────────────────────────
# Historical data  (Open-Meteo hourly, past 24 h)
# ──────────────────────────────────────────────
def fetch_historical_data(lat: float, lon: float):
    now   = datetime.now()
    start = (now - timedelta(hours=24)).strftime("%Y-%m-%d")
    end   =  now.strftime("%Y-%m-%d")
    url = (
        "https://api.open-meteo.com/v1/forecast"
        f"?latitude={lat}&longitude={lon}"
        "&hourly=temperature_2m,relative_humidity_2m,soil_moisture_0_to_1cm"
        f"&start_date={start}&end_date={end}&timezone=auto"
    )
    try:
        h   = requests.get(url, timeout=6).json().get("hourly", {})
        out = []
        for i in range(min(len(h.get("time", [])), 24)):
            sm = h.get("soil_moisture_0_to_1cm", [])[i] if i < len(h.get("soil_moisture_0_to_1cm", [])) else 0.3
            out.append({
                "time":         h["time"][i][11:16],
                "temperature":  round(h.get("temperature_2m", [25]*48)[i], 1),
                "humidity":     round(h.get("relative_humidity_2m", [60]*48)[i], 1),
                "soil_moisture":round(min(sm * 170, 100), 1),
            })
        return out[-24:]
    except Exception:
        return _fallback_history()

def _fallback_history():
    now = datetime.now()
    return [{"time": (now - timedelta(hours=24 - i)).strftime("%H:%M"),
             "temperature":  round(random.uniform(20, 38), 1),
             "humidity":     round(random.uniform(40, 85), 1),
             "soil_moisture":round(random.uniform(30, 70), 1)} for i in range(24)]

# ──────────────────────────────────────────────
# Crop Recommendation
# ──────────────────────────────────────────────
CROP_DB = [
    {"name": "Rice",      "emoji": "🌾", "min_temp": 20, "max_temp": 37, "min_ph": 5.5, "max_ph": 7.0, "min_moist": 60, "max_moist": 80, "season": "Kharif"},
    {"name": "Wheat",     "emoji": "🌿", "min_temp": 10, "max_temp": 25, "min_ph": 6.0, "max_ph": 7.5, "min_moist": 40, "max_moist": 65, "season": "Rabi"},
    {"name": "Maize",     "emoji": "🌽", "min_temp": 18, "max_temp": 35, "min_ph": 5.8, "max_ph": 7.0, "min_moist": 45, "max_moist": 70, "season": "Kharif"},
    {"name": "Tomato",    "emoji": "🍅", "min_temp": 18, "max_temp": 30, "min_ph": 6.0, "max_ph": 7.0, "min_moist": 50, "max_moist": 75, "season": "Rabi"},
    {"name": "Cotton",    "emoji": "🌱", "min_temp": 21, "max_temp": 40, "min_ph": 5.8, "max_ph": 8.0, "min_moist": 30, "max_moist": 60, "season": "Kharif"},
    {"name": "Sugarcane", "emoji": "🎋", "min_temp": 20, "max_temp": 38, "min_ph": 6.0, "max_ph": 7.5, "min_moist": 65, "max_moist": 85, "season": "Annual"},
    {"name": "Potato",    "emoji": "🥔", "min_temp": 10, "max_temp": 25, "min_ph": 5.0, "max_ph": 6.5, "min_moist": 55, "max_moist": 75, "season": "Rabi"},
    {"name": "Onion",     "emoji": "🧅", "min_temp": 13, "max_temp": 30, "min_ph": 6.0, "max_ph": 7.5, "min_moist": 40, "max_moist": 65, "season": "Rabi"},
]

def recommend_crops(temp, ph, moisture):
    scored = []
    for c in CROP_DB:
        s = 0
        if c["min_temp"] <= temp <= c["max_temp"]: s += 40
        elif abs(temp - (c["min_temp"]+c["max_temp"])/2) < 5: s += 20
        if c["min_ph"] <= ph <= c["max_ph"]: s += 35
        elif abs(ph - (c["min_ph"]+c["max_ph"])/2) < 0.5: s += 15
        if c["min_moist"] <= moisture <= c["max_moist"]: s += 25
        elif abs(moisture - (c["min_moist"]+c["max_moist"])/2) < 10: s += 10
        scored.append({**c, "score": s, "match": f"{min(s,100)}%"})
    return sorted(scored, key=lambda x: x["score"], reverse=True)[:5]

# ──────────────────────────────────────────────
# Irrigation
# ──────────────────────────────────────────────
irrigation_status = {
    "zone1": {"name": "North Field",  "active": False, "duration": 30, "schedule": "06:00"},
    "zone2": {"name": "South Field",  "active": True,  "duration": 20, "schedule": "07:00"},
    "zone3": {"name": "East Orchard", "active": False, "duration": 45, "schedule": "18:00"},
    "zone4": {"name": "West Garden",  "active": False, "duration": 15, "schedule": "19:00"},
}

# ──────────────────────────────────────────────
# Helpers
# ──────────────────────────────────────────────
def get_coords():
    city = request.args.get("city", "").strip()
    lat  = request.args.get("lat")
    lon  = request.args.get("lon")
    if lat and lon:
        return float(lat), float(lon), f"{lat},{lon}"
    if city:
        loc = geocode_city(city)
        if loc:
            return loc["lat"], loc["lon"], f"{loc['name']}, {loc['country']}"
    return DEFAULT_LAT, DEFAULT_LON, "Dehradun, India"

# ──────────────────────────────────────────────
# Routes
# ──────────────────────────────────────────────
@app.route("/")
def index():
    return render_template("index.html")

@app.route("/api/sensors")
def api_sensors():
    lat, lon, label = get_coords()
    data = fetch_real_sensor_data(lat, lon)
    data["location"] = label
    return jsonify(data)

@app.route("/api/history")
def api_history():
    lat, lon, _ = get_coords()
    return jsonify(fetch_historical_data(lat, lon))

@app.route("/api/geocode")
def api_geocode():
    city = request.args.get("city", "")
    loc  = geocode_city(city)
    if loc:
        return jsonify({"ok": True, **loc})
    return jsonify({"ok": False, "error": f"City '{city}' not found"}), 404

@app.route("/api/recommend", methods=["POST"])
def api_recommend():
    d = request.get_json()
    return jsonify(recommend_crops(float(d.get("temperature",25)),
                                   float(d.get("ph",6.5)),
                                   float(d.get("moisture",50))))

@app.route("/api/irrigation")
def api_irrigation_get():
    return jsonify(irrigation_status)

@app.route("/api/irrigation/<zone>", methods=["POST"])
def api_irrigation_post(zone):
    data = request.get_json()
    if zone in irrigation_status:
        irrigation_status[zone].update(data)
    return jsonify({"status": "ok", "zone": irrigation_status.get(zone)})

@app.route("/api/alerts")
def api_alerts():
    lat, lon, _ = get_coords()
    s = fetch_real_sensor_data(lat, lon)
    alerts = []
    if s["soil_moisture"] < 30:
        alerts.append({"type":"warning","icon":"💧","msg":f"Low soil moisture: {s['soil_moisture']}% — Irrigation needed"})
    if s["temperature"] > 38:
        alerts.append({"type":"danger", "icon":"🌡️","msg":f"High temperature: {s['temperature']}°C — Heat stress risk"})
    if s["ph_level"] < 5.8 or s["ph_level"] > 7.5:
        alerts.append({"type":"warning","icon":"⚗️","msg":f"pH out of range: {s['ph_level']} — Soil treatment needed"})
    if s["humidity"] > 85:
        alerts.append({"type":"info",   "icon":"🌫️","msg":f"High humidity: {s['humidity']}% — Disease risk elevated"})
    if s.get("precipitation", 0) > 5:
        alerts.append({"type":"info",   "icon":"🌧️","msg":f"Rain detected: {s['precipitation']}mm — Skip irrigation today"})
    if not alerts:
        alerts.append({"type":"success","icon":"✅","msg":"All sensors nominal — Farm conditions optimal"})
    return jsonify(alerts)

if __name__ == "__main__":
    app.run(debug=True, port=5000)
