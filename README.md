# 🌿 AgroSense — Smart Farming Monitoring System

A full-stack Smart Farm dashboard built with **Python Flask** + **HTML/CSS/JS**.

---

## 👨‍💻 Author
Harshit Dani

----

## 📁 Project Structure

```
smart_farm/
├── app.py                  # Flask backend (API + routing)
├── requirements.txt
├── templates/
│   └── index.html          # Main frontend
└── static/
    ├── css/style.css
    └── js/app.js
```

---

## 🚀 Setup & Run

### 1. Install Python dependencies
```bash
cd smart_farm
pip install -r requirements.txt
```

### 2. Run the Flask server
```bash
python app.py
```


---

## 📦 Modules

| Module | Description |
|---|---|
| 📊 Dashboard | Real-time sensor overview, alerts, NPK chart |
| 📡 Sensor Readings | Live cards for all 8 sensors with status |
| 🌾 Crop Advisor | AI-scored crop recommendations by conditions |
| 💧 Irrigation Control | Zone toggle, duration, schedule management |
| 📈 Analytics | 24h trends, farm health score, data log |

---

## 🌐 API Endpoints

| Endpoint | Method | Description |
|---|---|---|
| `/api/sensors` | GET | Latest sensor readings |
| `/api/history` | GET | 24h historical data |
| `/api/alerts` | GET | Active farm alerts |
| `/api/recommend` | POST | Crop recommendations |
| `/api/irrigation` | GET | Irrigation zone status |
| `/api/irrigation/<zone>` | POST | Update zone settings |

---

## 📋 Deliverables Checklist (Project P14)

- [x] Sensor Data Collection module
- [x] Farm Monitoring Dashboard
- [x] Crop Recommendation system
- [x] Irrigation Control system
- [x] Data Analytics & logs

## 💡 Future Improvements
- AI chatbot assistant (Gemini)
- IoT integration with real sensors
- Mobile app version
