# AEGIS-7 — Autonomous Mission & Resilience Simulation Platform

**AI-Driven Surveillance, Mission Intelligence, and Communication Resilience Demonstrator**  
*Project Category: Aerospace Technology, Artificial Intelligence, Computer Vision, Autonomous Systems, Digital Simulation*  
*Target Event: AeroFusion | NICAT AeroHack 2026 (Student FYP & Hackathon Competition Platform)*  
*System Verification: 84/84 Passing Tests Across 14 Test Suites (0 Failures)*

---

## 1. Executive Summary

**AEGIS-7** is an edge-first aerospace Command & Control (C2) demonstrator and digital simulation testbed engineered for contested and degraded operational environments. The platform integrates real-time client-side computer vision with deterministic flight physics, high-fidelity RF degradation modeling, 6S LiPo electro-chemistry, aerospace subsystem damage tolerance, and an automated research benchmark framework.

### Core Aerospace Research Pillars:
1. **Edge Computer Vision:** Client-side object detection utilizing TensorFlow.js and COCO-SSD running directly in-browser on live webcams, pre-recorded aerial videos, or synthetic tactical streams — with zero cloud API dependencies.
2. **16-State Finite State Machine (FSM):** Deterministic flight state management with formal transition gating, autonomous return-to-home (RTH), and emergency damage stabilization.
3. **RF Communication Resilience:** Spectrum analyzer & waterfall heatmap canvas, 5 RF interference profiles, autonomous failsafe timeouts upon carrier blackout, and a deterministic 4-step link recovery sequence calculating Mean Time To Recovery (MTTR).
4. **Threat & Incident Triage:** Multi-source incident ingestion correlating CV detections, RF anomalies, state violations, and failsafe triggers into 4 severity levels (`NOTICE`, `WARNING`, `CRITICAL`, `EMERGENCY`) with 5-second temporal deduplication.
5. **6S LiPo Power & Damage Dynamics:** Dynamic voltage sag under motor load ($V_{load} = V_{oc} - I \cdot R_{int}$), flight time estimation, and a 4-subsystem weighted health index (Propulsion 40%, Structure 25%, Sensors 20%, Payload 15%) supporting fault injections (motor degradation, GPS spoofing drift, structural drag, bird strike).
6. **Scientific Experiment Framework:** 5 repeatable benchmark scenarios (`EXP-A` through `EXP-E`), exact Intersection-over-Union (IoU) calculation, precision/recall/F1 metrics, Chart.js time-series analytics, and one-click printable HTML research dossiers.
7. **Competition Presentation Walkthrough:** Built-in automated 7-stage presentation mode with an interactive floating HUD overlay, judge talking points, and auto-play progression designed specifically for hackathon judging panels.

> **Research Principle:** AEGIS-7 strictly differentiates *actual local computer vision inference* from *simulated aerospace telemetry*. Flight kinematics and RF propagation are simulated via mathematical models; computer vision detection and performance telemetry are measured on actual local compute hardware.

---

## 2. System Architecture

```text
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                                AEGIS-7 C2 DASHBOARD (BROWSER)                          │
├────────────────────────────────┬───────────────────────────┬───────────────────────────┤
│    TACTICAL C2 & RADAR CANVAS  │   TF.JS COMPUTER VISION   │    CHART.JS ANALYTICS     │
│  - 2D Polar Radar Simulation   │ - In-Browser COCO-SSD     │ - Battery Sag & Voltage   │
│  - Waypoint Routing & Geofence │ - Real-time Bounding Box  │ - RF Link Resilience      │
│  - Kinematics & Coordinates    │ - FPS & Latency Statistics│ - CV Inference Latency    │
│  - Dynamic FSM State Monitor   │ - Threat Engine Ingestion │ - Subsystem Health Matrix │
├────────────────────────────────┴───────────────────────────┴───────────────────────────┤
│            SHOWCASE DEMONSTRATION OVERLAY & AUDIO ALERT SYNTHESIZER (WEB AUDIO)        │
└──────────────────────────────────────────▲─────────────────────────────────────────────┘
                                           │ WebSocket (Socket.IO) & REST HTTP
┌──────────────────────────────────────────▼─────────────────────────────────────────────┐
│                           BACKEND SIMULATION ENGINE (NODE.JS)                          │
├───────────────────────┬────────────────────────┬───────────────────────┬───────────────┤
│ 16-STATE FSM          │ KINEMATICS PHYSICS     │ RF SPECTRUM & RECOVERY│ 6S LIPO POWER │
│ - 16 Formal States    │ - 2 Hz Physics Loop    │ - 5 RF Profiles       │ - Voltage Sag │
│ - Audit Trail Logging │ - Haversine Steering   │ - Failsafe Timeout    │ - Cell Balance│
│ - Strict Guard Rules  │ - Speed & Climb Rates  │ - 4-Step Re-acquire   │ - RTL Cutoff  │
├───────────────────────┼────────────────────────┼───────────────────────┼───────────────┤
│ THREAT INCIDENT TRIAGE│ SUBSYSTEM DAMAGE       │ SCENARIO BENCHMARKS   │ DATA EXPORTS  │
│ - Multi-Source Ingest │ - 4 Subsystem Weights  │ - 5 Repeatable Trials │ - CSV Exporter│
│ - Severity Mapping    │ - 5 Fault Injections   │ - IoU, P/R/F1 Math    │ - HTML Dossier│
│ - 5s Deduplication    │ - Health Index (0-100%)│ - Automated Execution │ - JSON Archive│
└───────────────────────┴────────────────────────┴───────────────────────┴───────────────┘
```

---

## 3. Technology Stack

- **Runtime & Backend:** Node.js (v18+ / v20+), Express.js (v4.19), Socket.IO (v4.7)
- **Frontend Core:** Vanilla ES6+ Modular JavaScript, HTML5 Canvas 2D, Responsive CSS3 (Aerospace Command & Control Dark Theme)
- **Inference & Analytics:** TensorFlow.js, COCO-SSD, Chart.js (v4.4 via CDN)
- **Audio Synthesizer:** HTML5 Web Audio API (tactical procedural frequency synthesizer)
- **Persistence:** Local JSON file store, RFC-4180 CSV exports, standalone printable HTML dossiers
- **Testing:** Node.js native test runner (`node --test`), 84 automated unit and integration tests

---

## 4. Navigation & View Modules

AEGIS-7 features 9 specialized aerospace operational views accessible via the sidebar navigation:

| View | Module Name | Description & Capabilities |
| :--- | :--- | :--- |
| **VIEW 1** | **Overview Dashboard** | Real-time C2 telemetry ribbon, FSM status card, 2D mini-radar, rapid command strip (`Launch`, `Pause`, `RTH`, `Reset`), and active audit event log. |
| **VIEW 2** | **Telemetry Monitor** | High-precision numeric telemetry: latitude, longitude, altitude AGL, pitch/roll/yaw, 3D velocity vectors, cross-track error, and satellite count. |
| **VIEW 3** | **Mission Control** | 2D tactical radar canvas, waypoint CRUD editor, route profile selector, no-fly geofence zones, and live kinematic flight steering. |
| **VIEW 4** | **AI Surveillance & CV** | TensorFlow.js object detection HUD, live webcam / video / synthetic feed switcher, confidence threshold slider, target bounding boxes, and rolling FPS/latency stats. |
| **VIEW 5** | **RF Spectrum Simulator** | Live frequency spectrum analyzer, waterfall spectrogram canvas, 5 RF profile toggles, autonomous failsafe timeout countdown, and 4-step recovery handshake. |
| **VIEW 6** | **Threat & Incident Desk** | Rules-based incident triage table, severity indicators (`NOTICE`, `WARNING`, `CRITICAL`, `EMERGENCY`), manual incident creator, and individual/bulk acknowledgment. |
| **VIEW 7** | **Power & Subsystem Health**| 6S LiPo electro-chemical monitor (voltage sag, remaining minutes, individual cell voltages), 4-subsystem health breakdown, and 5 interactive fault injection buttons. |
| **VIEW 8** | **Experiments & Benchmarks**| Scenario library (Scenarios A through E), automated trial executor with progress monitor, and historical experiment runs table. |
| **VIEW 9** | **Reports & Settings** | 4 multi-series Chart.js plots, interactive CV IoU threshold evaluator, printable HTML dossier generator, procedural audio alert synthesizer, and master system reset. |

---

## 5. Quickstart & Installation

### Prerequisites
- **Node.js** (v18.0.0 or later installed on Windows, Linux, or macOS)
- **npm** (v9.0.0 or later)
- Modern web browser (Chrome, Edge, or Firefox)

### Setup & Launch
```powershell
# 1. Clone or navigate to the repository directory
cd "c:\Users\PMLS\OneDrive\Desktop\FYP\fyp 2"

# 2. Install dependencies (Node, Express, Socket.IO)
npm install

# 3. Start the C2 server
npm start
```

Open your browser to: **`http://localhost:3000`**

---

## 6. Verification & Automated Test Suite

AEGIS-7 includes a comprehensive automated test harness covering all simulation engines, math utilities, REST endpoints, and end-to-end integration workflows.

### Run All 84 Tests
```powershell
node --test tests/*.test.js
```

### Test Suite Breakdown
| Test Suite | Port | Tests | Focus Area |
| :--- | :--- | :---: | :--- |
| `tests/server.test.js` | 3099 | 3 | Server bootstrap, `/api/health`, static assets |
| `tests/ui.test.js` | 3098 | 3 | CSS delivery, ES6 modules, HTML DOM integrity |
| `tests/stateMachine.test.js` | — | 5 | 16-state FSM transitions, guard rules, audit trail |
| `tests/telemetry.test.js` | 3097 | 5 | 2 Hz kinematics, GPS coordinates, battery drain |
| `tests/mission.test.js` | 3096 | 6 | Waypoints CRUD, Haversine math, geofences |
| `tests/detection.test.js` | — | 5 | CV bounding box scaling, confidence filter, FPS |
| `tests/communication.test.js` | 3095 | 12 | 5 RF profiles, blackout failsafes, 4-step recovery |
| `tests/threat.test.js` | 3094 | 10 | Severity classification, deduplication, ack workflow |
| `tests/batteryDamage.test.js` | 3093 | 12 | 6S LiPo voltage sag, fault injection, health index |
| `tests/experiment.test.js` | 3092 | 16 | Benchmark scenarios, exact IoU math, CSV/HTML export |
| `tests/integration.test.js` | 3091 | 7 | Full-pipeline E2E system integration & master reset |
| **Total** | | **84** | **100% Pass Rate (0 Failures)** |

---

## 7. Competition Presentation Guide (AeroFusion / AeroHack 2026)

When demonstrating AEGIS-7 to judges, use the automated **Competition Showcase Mode**:

### Launching the Showcase Mode:
1. Click the glowing cyan **`✨ Competition Showcase`** button in the top navigation bar.
2. An interactive aerospace HUD card will appear at the bottom-right of the screen.
3. The system will guide judges through a structured **7-stage demonstration pipeline** with automated view switching, live event injection, and presenter talking points:

```text
[Stage 1: System Diagnostics] ➔ [Stage 2: Waypoint Patrol] ➔ [Stage 3: Edge CV Inference]
                                                                        │
[Stage 6: Subsystem Damage]  ▲ [Stage 5: RF Link Recovery] ◄ [Stage 4: EW Jamming & RTH]
        │
        ▼
[Stage 7: Research Analytics & HTML Dossier Export]
```

- **Stage 1 (Avionics & C2):** Pre-flight zero-fault diagnostics across power, sensors, and RF datalink.
- **Stage 2 (Autopilot / Kinematics):** Arming to READY, autonomous launch, and 2 Hz GPS waypoint patrol.
- **Stage 3 (Computer Vision):** Real-time TensorFlow.js target acquisition and threat triage.
- **Stage 4 (Electronic Warfare):** Barrage jamming injection, 0% signal blackout, and autonomous failsafe RTH.
- **Stage 5 (Resilience):** Autonomous 4-step frequency re-acquisition handshake and MTTR calculation.
- **Stage 6 (Damage Tolerance):** Motor degradation fault injection, health index collapse, and power compensation.
- **Stage 7 (Research Analytics):** Chart.js time-series plots, ground-truth IoU evaluation, and printable HTML dossier.

*Controls:* Use **`Next ▶`** or **`◀ Prev`** to navigate manually, or let **Auto-Play** advance every 18 seconds.

---

## 8. REST API Reference

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `/api/health` | `GET` | Server status, uptime, and active engine states |
| `/api/telemetry` | `GET` | Real-time flight coordinates, speed, battery, and RF |
| `/api/state/history` | `GET` | Audit log of finite state machine transitions |
| `/api/mission` | `GET` | Active flight plan, waypoints list, and geofences |
| `/api/mission/waypoints`| `POST` | Add custom waypoint `{ id, name, lat, lon, altMeters }` |
| `/api/rf` | `GET` | Current RF link metrics, active profile, and failsafe policy |
| `/api/threats` | `GET` | Incident history, severity counts, and pending incidents |
| `/api/battery` | `GET` | 6S LiPo power dynamics, voltage, current, and cell balance |
| `/api/damage` | `GET` | Subsystem health matrix, active faults, and flight effects |
| `/api/scenarios` | `GET` | Library of 5 repeatable benchmark scenarios |
| `/api/experiments` | `GET` | List of archived experimental trial runs |
| `/api/experiments/:id` | `GET` | Detailed time-series log for a specific trial |
| `/api/experiments/run` | `POST` | Launch an experimental trial `{ scenarioId, options }` |
| `/api/experiments/stop`| `POST` | Abort the actively executing trial |
| `/api/experiments/:id/export/csv` | `GET` | Direct download of RFC-4180 CSV telemetry records |
| `/api/experiments/:id/export/report`| `GET` | Printable standalone HTML research dossier |
| `/api/metrics/cv/evaluate` | `POST` | Exact IoU, TP/FP/FN, Precision, Recall, and F1 computation |
| `/api/metrics/cv/synthetic`| `GET` | Synthetic aerospace ground-truth target dataset |
| `/api/system/status` | `GET` | System-wide diagnostic health snapshot |
| `/api/system/reset` | `POST` | Master subsystem reset to nominal launchpad state |

---

## 9. Socket.IO Real-Time Event Protocol

### Server ➔ Client Broadcasts
- `telemetry:update`: 2 Hz structured flight kinematics, battery, RF, and coordinates snapshot.
- `state:change`: Broadcast on every valid FSM transition with reason and timestamp.
- `rf:metrics`: 500ms RF carrier metrics (signal %, packet loss %, latency ms).
- `rf:failsafe_triggered`: Emitted when carrier blackout exceeds safety timeout.
- `rf:recovery_completed`: Emitted when 4-step recovery handshake succeeds.
- `incident:new`: Real-time threat alert created from CV or anomaly ingestion.
- `battery:metrics`: 6S LiPo electro-chemical updates and cell voltages.
- `damage:metrics`: Airframe subsystem health index and active fault updates.
- `experiment:progress`: Real-time elapsed time and completion percentage for running trials.
- `experiment:complete`: Finalized trial summary metrics and artifact generation status.

### Client ➔ Server Commands
- `cmd:set_state`: Command state transition (`READY`, `MISSION_ACTIVE`, `RETURN_HOME`, etc.).
- `rf:set_profile`: Switch RF interference profile (`NORMAL`, `COMPLETE_LOSS`, etc.).
- `rf:trigger_recovery`: Initiate autonomous 4-stage link re-acquisition.
- `damage:inject_fault`: Inject mechanical or sensor fault scenario.
- `damage:repair_all`: Instant 100% nominal restoration of all subsystems.
- `battery:set_level` / `battery:recharge`: Set SoC percentage or hot-swap pack.
- `experiment:start` / `experiment:stop`: Automate benchmark scenario execution.
- `system:reset_all`: Master reset of all 8 subsystems to launchpad IDLE.

---

## 10. Research Experiment Benchmark Scenarios

AEGIS-7 implements 5 standardized scenarios for comparative aerospace research:

1. **`EXP-A-NOMINAL` (Nominal Perimeter Patrol)**: 30s zero-fault baseline. Verifies standard kinematics, baseline current consumption (18.5A), and zero-loss RF.
2. **`EXP-B-RF-JAMMING` (EW Jamming & Blackout)**: 35s contested environment. Injects barrage jamming at $t=12s$, tests 4s failsafe timeout triggering RTH, and logs link recovery MTTR.
3. **`EXP-C-LOW-POWER` (Battery Depletion & Emergency RTL)**: 25s power stress. Battery discharges past 15% threshold at $t=8s$, validating autonomous state change to `LOW_BATTERY` and emergency base navigation.
4. **`EXP-D-DAMAGE-FAULT` (Motor Degradation & Bird Strike)**: 30s mechanical damage. Rotor 3 bearing degradation at $t=8s$ followed by catastrophic bird strike at $t=16s$. Measures health index collapse and `DAMAGE_DETECTED` state handling.
5. **`EXP-E-MULTI-HAZARD` (Compound Cascading Stress)**: 40s multi-hazard benchmark. Simultaneous RF jamming blackout, airframe skin drag, and battery depletion evaluating emergency priority triage.

---

## 11. Judging Rubric Alignment (AeroFusion / NICAT AeroHack 2026)

| Evaluation Criterion | Implementation in AEGIS-7 |
| :--- | :--- |
| **Autonomous Systems & Decision Making** | 16-state deterministic FSM with automated safety gating, autonomous RTH failsafe on RF blackout, and emergency low-battery cutoffs without human intervention. |
| **Communication Resilience** | Software-defined RF interference modeling, spectrum waterfall analysis, automated 4-stage carrier re-acquisition handshake, and MTTR tracking. |
| **Edge AI & Computer Vision** | Client-side TensorFlow.js inference executing directly on device compute; real-time threat triage and confidence classification with zero cloud dependence. |
| **Aerospace Physics & Modeling** | Realistic 2 Hz kinematics physics, 6S LiPo load voltage sag ($V = V_{oc} - I \cdot R$), and 4-subsystem weighted health index with mechanical fault compensation. |
| **Empirical Rigor & Research Quality** | Standardized benchmark scenario executor, exact mathematical IoU calculation, precision/recall/F1 curves, and publication-ready HTML/CSV research dossiers. |
| **Software Architecture & Stability** | Clean modular architecture, dark aerospace theme, 84/84 passing automated tests across 14 test suites, zero flaky timeouts, and isolated test ports. |

---

## 12. Authors & Acknowledgments

- **Platform:** AEGIS-7 Aerospace Command & Control Platform
- **Target Event:** AeroFusion | NICAT AeroHack 2026
- **Architecture:** Local Edge Node.js C2 Server + Modern Modular Web Client
- **License:** MIT License — Open for academic, research, and educational demonstration.
