<p align="center">
  <h1 align="center">🌾 CrispRoots</h1>
  <p align="center">
    <strong>A comprehensive AI-powered agricultural technology platform that transforms traditional farming into a smart, digital-first experience.</strong>
  </p>
  <p align="center">
    <a href="#-key-features">Features</a> •
    <a href="#-architecture">Architecture</a> •
    <a href="#-tech-stack">Tech Stack</a> •
    <a href="#-getting-started">Getting Started</a> •
    <a href="#-docker-deployment">Docker</a> •
    <a href="#-license">License</a>
  </p>
  <p align="center">
    <img src="https://img.shields.io/badge/Next.js-15-black?logo=next.js" alt="Next.js" />
    <img src="https://img.shields.io/badge/React-18-61DAFB?logo=react" alt="React" />
    <img src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Python-3.11-3776AB?logo=python" alt="Python" />
    <img src="https://img.shields.io/badge/TailwindCSS-4-06B6D4?logo=tailwindcss" alt="Tailwind" />
    <img src="https://img.shields.io/badge/Firebase-Firestore-FFCA28?logo=firebase" alt="Firebase" />
    <img src="https://img.shields.io/badge/Google_Gemini-AI-4285F4?logo=google" alt="Gemini AI" />
    <img src="https://img.shields.io/badge/License-MIT-green" alt="License" />
  </p>
</p>

---

## 📖 Overview

**CrispRoots** is a real-time digital twin of farms, designed to empower farmers, agronomists, and developers with AI-driven insights, predictive analytics, and intelligent monitoring capabilities. The platform reimagines agriculture through multiple core domains — market analysis, crop simulation, plant disease detection, livestock health management, and more — combining data-driven decision making with real-time monitoring to optimize agricultural operations, increase profitability, and ensure sustainable farming practices.

---

## ✨ Key Features

### 🧠 AI Garden Advisor
| Capability | Description |
|---|---|
| **Personalized Recommendations** | Tailored crop suggestions powered by Google Gemini AI |
| **Multi-language Support** | Translations available in 10+ Indian regional languages |
| **Smart Input Processing** | Considers location, soil type, budget, and experience level |

### 📊 Market Demand Analysis
| Capability | Description |
|---|---|
| **Predictive Analytics** | Neural Perceptron model for 12-month demand forecasting |
| **Market Intelligence** | Seasonality analysis and optimal selling period recommendations |
| **Pricing Strategy** | Net market price calculations including transportation costs |
| **Data Source** | Variety-wise Daily Market Prices from Open Government Data Platform |

### 🌱 Crop Simulation & Growth Monitoring
| Capability | Description |
|---|---|
| **PCSE Framework** | Python Crop Simulation Environment based on WOFOST principles |
| **Real-time Monitoring** | Daily plant growth simulation with live updates |
| **Growth Metrics** | Yield predictions, biomass accumulation, Leaf Area Index (LAI) |
| **BBCH Integration** | Growth stage identification based on research standards |

### 🔍 Plant Disease Detection
| Capability | Description |
|---|---|
| **High Accuracy** | 90% accuracy using MobileNetV2 architecture |
| **Comprehensive Coverage** | Detects 80 different plant diseases |
| **Dataset** | Trained on Plant Village and 20K Crop Disease datasets |
| **Instant Results** | Real-time disease identification with confidence scores |

### 🐄 Livestock Disease Prediction
**Dual-Model Approach:**
| Model | Accuracy | Method | Coverage |
|---|---|---|---|
| **Symptom-Based** | 80% | Random Forest algorithm | Pneumonia, Lumpy Skin Virus, Blackleg, FMD, Anthrax |
| **Appearance-Based** | 70% | MobileNetV2 (CNN) | 7 cattle conditions |

### 🌍 Green Guardian
| Capability | Description |
|---|---|
| **Environmental Monitoring** | Real-time weather alerts and emergency response |
| **Interactive Features** | Chat interface, live dashboard, map views |
| **Satellite Integration** | Satellite imagery analysis for comprehensive monitoring |

### 🎤 Multilingual AI Assistant
| Capability | Description |
|---|---|
| **Voice & Text Support** | Available in 10+ Indian languages |
| **Call-based AI Bot** | Phone support for farmers with feature phones |
| **WhatsApp Integration** | Bot support for broader accessibility |

### 🌾 Crop Management Advisor
| Capability | Description |
|---|---|
| **Contextual Crop Planning** | Recommends crops based on prior history, pest issues, and land conditions |
| **Goal-Based Suggestions** | Adapts to farmer's goals — high yield, low maintenance, or short-duration harvests |
| **Smart Estimations** | Provides yield, growth duration, and profitability metrics |
| **Dynamic Adjustment** | Learns from outcomes to refine future recommendations |

### 🌿 Biosphere & Integrated Farming Modeling
| Capability | Description |
|---|---|
| **Multi-layer Farming** | Supports co-cultivation systems like fish-rice farming |
| **Resource Optimization** | Enhances productivity through biodiversity-driven planning |
| **Sustainability Focused** | Promotes climate-resilient and regenerative practices |

### 🧬 CRISP Gene Compatibility Scoring
| Capability | Description |
|---|---|
| **Hybridization Predictor** | Evaluates cross-breeding feasibility of plant varieties |
| **Data-Driven Scoring** | Uses genomic and phenotypic data for compatibility scores |
| **Breeder Guidance** | Selects optimal genetic combinations for yield and disease resistance |

---

## 🏗️ Architecture

<p align="center">
  <img src="docs/Architecture.png" alt="CrispRoots Architecture" width="800"/>
</p>

> _"Farmer-Centric Smart Agriculture Architecture: CrispRoots Platform"_

The architecture flows through a multi-layered intelligent system that bridges user actions with data-driven insights and automation:

```
┌─────────────────────────────────────────────────────────────────┐
│                    👨‍🌾 Farmer Interaction Layer                  │
│   Voice · Image Upload · Manual Input · Multilingual UI · Call  │
├─────────────────────────────────────────────────────────────────┤
│                    📱 Presentation Layer                         │
│          React.js Web Portal · PWA · Offline Sync               │
├─────────────────────────────────────────────────────────────────┤
│                    🔐 API Gateway Layer                          │
│        OAuth 2.0 · MFA · Biometric · Rate Limiting              │
├─────────────────────────────────────────────────────────────────┤
│                ⚙️ Core Microservices Layer                       │
│  Crop Sim │ Disease Det │ Livestock │ Market │ Schemes │ Forum  │
├─────────────────────────────────────────────────────────────────┤
│                 🤖 Data Processing & AI Layer                    │
│       Apache Kafka · Spark · MLOps · Model Management           │
├─────────────────────────────────────────────────────────────────┤
│                    💾 Data Layer                                  │
│   Firebase Firestore · PostgreSQL · MongoDB · Redis · AWS S3    │
├─────────────────────────────────────────────────────────────────┤
│                    🌐 External APIs                              │
│   OpenWeatherMap · ISRIC SoilGrids · Agmarknet · Gov Data API   │
└─────────────────────────────────────────────────────────────────┘
```

---

## 🛠️ Tech Stack

### Frontend
| Technology | Purpose |
|---|---|
| **Next.js 15** | Server-side rendering, Turbopack dev server |
| **React 18** | Component-based UI |
| **TypeScript 5** | Type-safe development |
| **Tailwind CSS 4** | Utility-first styling |
| **Recharts / Plotly.js** | Data visualization & analytics charts |
| **Leaflet / React-Leaflet** | Interactive geospatial maps |
| **Three.js / React Three Fiber** | 3D visualizations |
| **Lucide React / React Icons** | Iconography |

### Backend & Services
| Technology | Purpose |
|---|---|
| **Node.js** | Runtime environment |
| **Python Flask** | ML model inference APIs |
| **Firebase / Firestore** | Real-time data & cattle farm management |
| **Google Gemini AI** | Recommendations, translations, chat |
| **Appwrite** | Backend-as-a-Service |
| **Axios** | HTTP client for API communication |

### Machine Learning & AI
| Model | Use Case | Accuracy |
|---|---|---|
| **MobileNetV2** | Plant & livestock disease detection | 90% / 70% |
| **Random Forest** | Livestock symptom-based diagnosis | 80% |
| **Neural Perceptron** | Market demand forecasting | 12-month predictions |
| **PCSE/WOFOST** | Crop simulation & growth modeling | Research-grade |

### DevOps & Tooling
| Tool | Purpose |
|---|---|
| **Docker** | Containerized multi-service deployment |
| **ESLint** | Code quality & linting |
| **PostCSS** | CSS transformations |
| **jsPDF / AutoTable** | PDF report generation |

---

## 🚀 Getting Started

### Prerequisites

- **Node.js** v18 or higher
- **Python** 3.8+
- **npm** (comes with Node.js)
- **Git**
- **Firebase** account
- **Google Gemini API** key

### Installation

```bash
# 1. Clone the repository
git clone https://github.com/batmandevx/CrispRoots.git
cd CrispRoots

# 2. Install frontend dependencies
npm install

# 3. Install Python backend dependencies
cd src/crisp-backend
pip install -r requirements.txt
cd ../..

# 4. Install livestock backend dependencies
cd src/app/livestock
pip install -r requirements.txt
cd ../../..
```

### Environment Setup

Create a `.env.local` file in the project root with the following variables:

```env
# Google Gemini AI
GOOGLE_GEMINI_API_KEY=your_gemini_api_key

# Firebase Configuration
NEXT_PUBLIC_FIREBASE_API_KEY=your_firebase_api_key
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=your_project.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=your_project_id
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=your_project.appspot.com
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
NEXT_PUBLIC_FIREBASE_APP_ID=your_app_id

# Weather API
WEATHER_API_KEY=your_openweathermap_api_key

# Appwrite (if applicable)
NEXT_PUBLIC_APPWRITE_ENDPOINT=https://cloud.appwrite.io/v1
NEXT_PUBLIC_APPWRITE_PROJECT_ID=your_project_id
```

### Running the Application

```bash
# Start the Next.js frontend (with Turbopack)
npm run dev

# In a separate terminal — start the Crisp backend
cd src/crisp-backend
python main.py

# In another terminal — start the Livestock backend
cd src/app/livestock
python application.py
```

The application will be available at **http://localhost:3000**

---

## 🐳 Docker Deployment

Build and run the entire platform in a single container:

```bash
# Build the Docker image
docker build -t crisproot .

# Run the container
docker run -p 7860:7860 crisproot
```

The Docker setup uses `nikolaik/python-nodejs:python3.11-nodejs20` as the base image and starts all services (Crisp Backend, Livestock Backend, and the AI Form Filling App) automatically via `start.sh`.

---

## 📂 Project Structure

```
CrispRoots/
├── 📁 src/
│   ├── 📁 app/                        # Next.js app router pages
│   │   ├── 📁 ai-form-filling/        # AI-powered form automation
│   │   ├── 📁 aigardenadvisor/        # AI Garden Advisor page
│   │   ├── 📁 cattlefarmmanagement/   # Cattle farm management page
│   │   ├── 📁 community-blogs/        # Community blog platform
│   │   ├── 📁 crisp/                  # CRISP gene compatibility module
│   │   ├── 📁 crop-management/        # Crop management advisor
│   │   ├── 📁 crop-simulation-overview/ # Crop simulation overview
│   │   ├── 📁 cropsimulation/         # Crop simulation (basic)
│   │   ├── 📁 cropsimulation-v/       # Crop simulation (advanced)
│   │   ├── 📁 demandanalysis/         # Market demand analysis
│   │   ├── 📁 farmer-education/       # Educational resources
│   │   ├── 📁 government-plans/       # Government scheme navigator
│   │   ├── 📁 greenguardian/          # Environmental monitoring
│   │   ├── 📁 krishi/                 # Krishi marketplace integration
│   │   ├── 📁 livestock/              # Livestock health management
│   │   ├── 📁 plantdiseaseprediction/ # Plant disease detection
│   │   ├── page.tsx                   # Homepage
│   │   ├── layout.tsx                 # Root layout
│   │   └── globals.css                # Global styles
│   ├── 📁 aigardenadvisor/            # AI Advisor components
│   ├── 📁 biospheremixing/            # Biosphere & integrated farming
│   ├── 📁 cattlefarmmanagement/       # Cattle farm components
│   ├── 📁 components/                 # Shared UI components
│   ├── 📁 crisp/                      # CRISP scoring components
│   ├── 📁 crisp-backend/              # Python backend for CRISP
│   ├── 📁 cropsimulation/             # Crop simulation engine
│   ├── 📁 cropsimulation-v/           # Advanced crop simulation
│   ├── 📁 demandanalysis/             # Market analysis components
│   ├── 📁 greenguardian/              # Green Guardian components
│   └── 📁 plantdiseaseprediction/     # Disease detection components
├── 📁 Notebooks/                       # Jupyter ML training notebooks
│   ├── Biosphere_mix_farming.ipynb
│   ├── livestock-disease-mobilenet.ipynb
│   ├── livestock-symptoms-random-forest-disease.ipynb
│   └── plant_disease_prediction_.ipynb
├── 📁 docs/                            # Documentation & diagrams
│   └── Architecture.png
├── 📁 public/                          # Static assets
├── 📁 unified-farm-app/                # Unified farm application module
├── Dockerfile                          # Multi-service container config
├── start.sh                            # Docker entrypoint script
├── start_all_local.ps1                 # Windows local startup script
├── start_all_local.sh                  # Linux/Mac local startup script
├── package.json                        # Node.js dependencies
├── tsconfig.json                       # TypeScript configuration
├── next.config.ts                      # Next.js configuration
├── postcss.config.mjs                  # PostCSS / Tailwind config
├── eslint.config.mjs                   # ESLint configuration
└── .gitignore                          # Git ignore rules
```

---

## 📊 Performance Metrics

| Module | Metric | Value |
|---|---|---|
| Plant Disease Detection | Accuracy | **90%** |
| Livestock Symptom Analysis | Accuracy | **80%** |
| Livestock Appearance Analysis | Accuracy | **70%** |
| Market Prediction | Forecasting Window | **12 months** |
| Disease Coverage | Plant Diseases | **80 diseases** |
| Livestock Coverage | Cattle Conditions | **7 conditions** |
| Language Support | Indian Languages | **10+ languages** |
| Real-time Updates | Refresh Interval | **2–30 sec configurable** |

---

## 📱 Accessibility Features

- 🖥️ **Responsive Design** — Works on smartphones, tablets, and desktops
- 🎙️ **Voice Integration** — Voice-to-text and text-to-speech capabilities
- 🌐 **Multi-language Support** — 10+ Indian regional languages
- 📞 **Offline Capable** — Phone call support for feature phones
- 🎮 **Gamification** — Engaging user experience with gamified elements
- ♿ **Inclusive Design** — Designed for farmers with varying technical literacy

---

## 🤝 Contributing

Contributions are welcome! Here's how to get started:

1. **Fork** the repository
2. **Create** a feature branch (`git checkout -b feature/amazing-feature`)
3. **Commit** your changes (`git commit -m 'Add amazing feature'`)
4. **Push** to the branch (`git push origin feature/amazing-feature`)
5. **Open** a Pull Request

---

## 📄 License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details.

---

## 🙏 Acknowledgments

- **Plant Village Dataset** and **20K Crop Disease Dataset** from Kaggle
- **BBCH Scale Documentation** for crop growth modeling
- **Open Government Data Platform** for market price data
- **SLIIT-KUEMD Dataset** for cattle disease prediction
- **ISRIC SoilGrids** for soil data integration
- **OpenWeatherMap** for weather data APIs

---

<p align="center">
  <strong>Built with ❤️ for the farming community</strong>
  <br/>
  <sub>🌱 Empowering 140M+ Indian farmers with AI-driven agriculture</sub>
</p>
