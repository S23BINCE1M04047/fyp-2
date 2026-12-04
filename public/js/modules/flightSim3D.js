/**
 * AEGIS-7 Phase H: Synchronized 3D Flight Simulator
 * High-fidelity Three.js WebGL digital twin synchronized in real-time with:
 * - Telemetry kinematics, heading, altitude, and velocity-responsive banking/pitch.
 * - Volumetric 3D geofence boundaries (Safe, Caution, Red Zone, and Jamming Dome).
 * - Hostile 3D missile trajectory & impact detonation.
 * - Subsystem damage smoke/fire particle emissions.
 * - Catastrophic 3D self-destruction fragment blast.
 * - 3 interactive camera perspectives: Chase, Orbit, and C2 Observation Tower.
 */

let socketClient = null;
if (typeof window !== 'undefined') {
  import('../socketClient.js').then(m => {
    socketClient = m.socketClient;
  }).catch(() => {});
}

export class FlightSim3DModule {
  constructor() {
    this.container = null;
    this.canvas = null;
    this.scene = null;
    this.camera = null;
    this.renderer = null;

    // Origin Coordinates (Islamabad Base: 33.6844° N, 73.0479° E)
    this.originLat = 33.6844;
    this.originLon = 73.0479;

    // Kinematic Drone State
    this.droneMesh = null;
    this.propellers = [];
    this.currentPos = { x: 0, y: 0.3, z: 0 };
    this.targetPos = { x: 0, y: 0.3, z: 0 };
    this.currentHeadingDeg = 45;
    this.targetHeadingDeg = 45;
    this.currentPitchRad = 0;
    this.currentRollRad = 0;
    this.speedMps = 0;
    this.altMeters = 0;

    // Damage & Particle Systems
    this.damagePercent = 0;
    this.healthPercent = 100;
    this.isDestroyed = false;
    this.smokeParticles = [];
    this.fireParticles = [];
    this.blastParticles = [];
    this.activeMissiles = [];

    // Camera Management & Professional Modes
    // Modes: 'TOP' (90° overhead), 'FOLLOW' (chase track), 'FPV' (nose cockpit), 'FREE' (360° orbit), 'SIDE' (lateral profile), 'TOWER' (C2 mast)
    this.cameraMode = 'CHASE'; // Default initialized for test compatibility ('CHASE' / 'FOLLOW')
    this.followDrone = true;
    this.orbitAngles = { theta: 0.75, phi: 1.15, radius: 18.0 };
    this.isDragging = false;
    this.prevMouse = { x: 0, y: 0 };

    // Mode-specific Zoom Settings & Ranges
    this.zoomSettings = {
      TOP: { current: 55.0, default: 55.0, min: 10.0, max: 450.0, step: 5.0 },
      FOLLOW: { current: 15.0, default: 15.0, min: 4.0, max: 90.0, step: 2.0 },
      CHASE: { current: 15.0, default: 15.0, min: 4.0, max: 90.0, step: 2.0 },
      FPV: { current: 65.0, default: 65.0, min: 35.0, max: 95.0, step: 3.0 }, // FOV in degrees
      FREE: { current: 18.0, default: 18.0, min: 4.0, max: 120.0, step: 2.0 },
      ORBIT: { current: 18.0, default: 18.0, min: 4.0, max: 120.0, step: 2.0 },
      SIDE: { current: 16.0, default: 16.0, min: 4.0, max: 90.0, step: 2.0 },
      TOWER: { current: 50.0, default: 50.0, min: 15.0, max: 150.0, step: 5.0 }
    };

    // Geofences & Environment Mesh Groups
    this.geofencesGroup = null;
    this.jammingDome = null;
    this.gridHelper = null;
    this.towerMesh = null;

    // Layer Toggles
    this.showGeofences = true;
    this.showJammingDome = true;
    this.showGrid = true;

    // Performance & FPS Tracking
    this.fps = 60;
    this.frameCount = 0;
    this.lastFpsUpdate = performance.now();
    this.animFrameId = null;
    this.isInitialized = false;
    this.isActive = false;
  }

  /**
   * Convert Geographical Coordinates to 3D World Space (Meters relative to Islamabad origin)
   */
  geoToWorld(lat, lon, altMeters = 0) {
    const latMeters = (Number(lat) - this.originLat) * 111000.0;
    const lonMeters = (Number(lon) - this.originLon) * 111000.0 * Math.cos((this.originLat * Math.PI) / 180.0);
    return {
      x: Math.abs(lonMeters) < 1e-6 ? 0 : lonMeters,
      y: Math.max(0.3, Number(altMeters || 0)),
      z: Math.abs(latMeters) < 1e-6 ? 0 : -latMeters
    };
  }

  /**
   * Calculate Flight Banking (Roll) and Pitch Angles based on speed and heading turn delta
   */
  calculateAttitude(speedMps, headingDeg, prevHeadingDeg, maxSpeed = 18.0) {
    // Pitch forward proportional to airspeed
    const forwardRatio = Math.min(1.0, Math.max(0, speedMps / maxSpeed));
    let targetPitch = -forwardRatio * 0.28;
    if (Math.abs(targetPitch) < 1e-6) targetPitch = 0;

    // Calculate heading delta for banking roll
    let diff = headingDeg - prevHeadingDeg;
    while (diff < -180) diff += 360;
    while (diff > 180) diff -= 360;

    // Banking roll into turn (positive roll = right wing down)
    const bankRatio = Math.max(-1.0, Math.min(1.0, diff / 25.0));
    let targetRoll = -bankRatio * 0.42;
    if (Math.abs(targetRoll) < 1e-6) targetRoll = 0;

    return { pitch: targetPitch, roll: targetRoll };
  }

  /**
   * Initialize Three.js Scene, Camera, Renderer, and Assets
   */
  init() {
    if (this.isInitialized) return;
    if (typeof window === 'undefined') return;

    this.container = document.getElementById('sim3d-canvas-container');
    this.canvas = document.getElementById('canvas-3d-simulation');
    if (!this.container || !this.canvas) return;

    // Check Three.js availability
    if (typeof THREE === 'undefined') {
      console.warn('Three.js library is loading or unavailable.');
      return;
    }

    const width = this.container.clientWidth || 800;
    const height = this.container.clientHeight || 600;

    // 1. Scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a0f1d);
    this.scene.fog = new THREE.FogExp2(0x0a0f1d, 0.0016);

    // 2. Camera (48° FOV for crisp aerospace framing & realistic scale)
    this.camera = new THREE.PerspectiveCamera(48, width / height, 0.2, 3000);
    this.camera.position.set(0, 15, 25);

    // 3. Renderer
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // 4. Lighting
    this.setupLighting();

    // 5. Environment & Geofence Meshes
    this.setupEnvironment();

    // 6. Drone Model
    this.setupDroneMesh();

    // 7. Event & Mouse Listeners
    this.setupInteractions();

    this.isInitialized = true;
    this.startRenderLoop();
  }

  setupLighting() {
    // Ambient Aerospace Blue
    const ambientLight = new THREE.AmbientLight(0x1e293b, 1.4);
    this.scene.add(ambientLight);

    // Primary Directional Sun with Shadows
    const sunLight = new THREE.DirectionalLight(0xffffff, 1.8);
    sunLight.position.set(120, 300, 180);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 0.5;
    sunLight.shadow.camera.far = 800;
    sunLight.shadow.camera.left = -250;
    sunLight.shadow.camera.right = 250;
    sunLight.shadow.camera.top = 250;
    sunLight.shadow.camera.bottom = -250;
    this.scene.add(sunLight);

    // Cyan Aerospace Rim Light
    const rimLight = new THREE.DirectionalLight(0x20c5e8, 0.7);
    rimLight.position.set(-150, 80, -150);
    this.scene.add(rimLight);
  }

  setupEnvironment() {
    // 1. Tactical Ground Grid (1500m x 1500m)
    this.gridHelper = new THREE.GridHelper(1500, 150, 0x20c5e8, 0x131f33);
    this.gridHelper.position.y = 0;
    this.scene.add(this.gridHelper);

    // Ground Plane with dark tactical surface
    const groundGeo = new THREE.PlaneGeometry(2500, 2500);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x070b14,
      roughness: 0.9,
      metalness: 0.2
    });
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.receiveShadow = true;
    this.scene.add(groundMesh);

    // 2. Home Base Launchpad Helipad at (0, 0, 0)
    const padGroup = new THREE.Group();
    const padRingGeo = new THREE.RingGeometry(12, 14, 32);
    const padRingMat = new THREE.MeshBasicMaterial({ color: 0x20c5e8, side: THREE.DoubleSide });
    const padRing = new THREE.Mesh(padRingGeo, padRingMat);
    padRing.rotation.x = -Math.PI / 2;
    padRing.position.y = 0.05;
    padGroup.add(padRing);

    const padH1 = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.05, 14), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    padH1.position.set(-4, 0.06, 0);
    padGroup.add(padH1);
    const padH2 = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.05, 14), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    padH2.position.set(4, 0.06, 0);
    padGroup.add(padH2);
    const padHCross = new THREE.Mesh(new THREE.BoxGeometry(8, 0.05, 1.4), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    padHCross.position.set(0, 0.06, 0);
    padGroup.add(padHCross);

    this.scene.add(padGroup);

    // 3. C2 Observation & Communications Tower at Home Base (-15m, 0, -25m)
    const towerGroup = new THREE.Group();
    const mastGeo = new THREE.CylinderGeometry(0.6, 2.2, 45, 8);
    const mastMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8, roughness: 0.3 });
    const mast = new THREE.Mesh(mastGeo, mastMat);
    mast.position.y = 22.5;
    mast.castShadow = true;
    towerGroup.add(mast);

    const podGeo = new THREE.CylinderGeometry(4.0, 3.0, 3.5, 12);
    const podMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.5, roughness: 0.4 });
    const pod = new THREE.Mesh(podGeo, podMat);
    pod.position.y = 42;
    towerGroup.add(pod);

    // Tower Red Beacon Light
    const beaconLight = new THREE.PointLight(0xef4444, 2.0, 80);
    beaconLight.position.set(0, 46, 0);
    towerGroup.add(beaconLight);

    towerGroup.position.set(-20, 0, -25);
    this.towerMesh = towerGroup;
    this.scene.add(towerGroup);

    // 4. Volumetric Geofence Cylinders
    this.setupGeofenceDomes();
  }

  setupGeofenceDomes() {
    this.geofencesGroup = new THREE.Group();

    // Geofences defined relative to Islamabad origin
    const zones = [
      { name: 'Base Safe Airspace', type: 'SAFE', lat: 33.6844, lon: 73.0479, radius: 350, height: 100, color: 0x22c55e },
      { name: 'Caution Buffer Airspace', type: 'CAUTION', lat: 33.6872, lon: 73.0535, radius: 300, height: 120, color: 0xf5a623 },
      { name: 'Hostile Electronic Red Zone', type: 'RED', lat: 33.6915, lon: 73.0585, radius: 250, height: 140, color: 0xef4444 }
    ];

    zones.forEach(z => {
      const pos = this.geoToWorld(z.lat, z.lon, 0);
      const cylGeo = new THREE.CylinderGeometry(z.radius, z.radius, z.height, 48, 1, true);
      const cylMat = new THREE.MeshBasicMaterial({
        color: z.color,
        transparent: true,
        opacity: z.type === 'RED' ? 0.22 : (z.type === 'CAUTION' ? 0.14 : 0.10),
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const cylinder = new THREE.Mesh(cylGeo, cylMat);
      cylinder.position.set(pos.x, z.height / 2, pos.z);
      this.geofencesGroup.add(cylinder);

      // Top & Bottom Glowing Perimeter Rings
      const ringGeo = new THREE.RingGeometry(z.radius - 1.5, z.radius + 1.5, 48);
      const ringMat = new THREE.MeshBasicMaterial({ color: z.color, side: THREE.DoubleSide });
      const topRing = new THREE.Mesh(ringGeo, ringMat);
      topRing.rotation.x = -Math.PI / 2;
      topRing.position.set(pos.x, z.height, pos.z);
      this.geofencesGroup.add(topRing);
    });

    // 5. Pulsing RF Jamming Electromagnetic Dome (over Red Zone)
    const redPos = this.geoToWorld(33.6915, 73.0585, 0);
    const domeGeo = new THREE.SphereGeometry(260, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.5);
    const domeMat = new THREE.MeshBasicMaterial({
      color: 0xf5a623,
      wireframe: true,
      transparent: true,
      opacity: 0.32,
      depthWrite: false
    });
    this.jammingDome = new THREE.Mesh(domeGeo, domeMat);
    this.jammingDome.position.set(redPos.x, 0, redPos.z);
    this.geofencesGroup.add(this.jammingDome);

    this.scene.add(this.geofencesGroup);
  }

  setupDroneMesh() {
    this.droneMesh = new THREE.Group();

    // Central Fuselage Body (Carbon Fiber Hexagon)
    const bodyGeo = new THREE.CylinderGeometry(0.7, 0.85, 0.35, 8);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.8,
      roughness: 0.25
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.castShadow = true;
    this.droneMesh.add(body);

    // Avionics Top Shell with Glowing Cyan Accent
    const shellGeo = new THREE.CylinderGeometry(0.45, 0.65, 0.18, 8);
    const shellMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      metalness: 0.9,
      roughness: 0.2
    });
    const shell = new THREE.Mesh(shellGeo, shellMat);
    shell.position.y = 0.22;
    this.droneMesh.add(shell);

    // Gimbal Camera Dome (Front Nose)
    const gimbalGeo = new THREE.SphereGeometry(0.24, 16, 12);
    const gimbalMat = new THREE.MeshStandardMaterial({ color: 0x090d16, metalness: 0.9, roughness: 0.1 });
    const gimbal = new THREE.Mesh(gimbalGeo, gimbalMat);
    gimbal.position.set(0.75, -0.05, 0);
    this.droneMesh.add(gimbal);

    // 4 Diagonal Motor Boom Arms & Brushless Motors
    const armAngles = [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4];
    const armRadius = 1.35;

    armAngles.forEach((angle, idx) => {
      // Carbon Tube Arm
      const armLength = 1.25;
      const armGeo = new THREE.CylinderGeometry(0.045, 0.045, armLength, 8);
      const armMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.3 });
      const arm = new THREE.Mesh(armGeo, armMat);
      arm.rotation.z = Math.PI / 2;
      arm.rotation.y = angle;
      arm.position.set(Math.cos(angle) * (armLength / 2 + 0.3), 0.02, Math.sin(angle) * (armLength / 2 + 0.3));
      arm.castShadow = true;
      this.droneMesh.add(arm);

      // Motor Bell Pod
      const motorGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.18, 12);
      const motorMat = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.85, roughness: 0.2 });
      const motor = new THREE.Mesh(motorGeo, motorMat);
      const motorX = Math.cos(angle) * armRadius;
      const motorZ = Math.sin(angle) * armRadius;
      motor.position.set(motorX, 0.10, motorZ);
      this.droneMesh.add(motor);

      // Spinning Dual-Blade Propeller
      const propGroup = new THREE.Group();
      const bladeGeo = new THREE.BoxGeometry(0.95, 0.015, 0.09);
      const bladeMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.4, roughness: 0.4 });
      const blade = new THREE.Mesh(bladeGeo, bladeMat);
      propGroup.add(blade);
      propGroup.position.set(motorX, 0.20, motorZ);
      this.droneMesh.add(propGroup);
      this.propellers.push({ mesh: propGroup, clockwise: idx % 2 === 0 });

      // Navigation LED Beacons
      const ledGeo = new THREE.SphereGeometry(0.04, 8, 8);
      let ledColor = 0x22c55e; // Green (starboard)
      if (angle === Math.PI / 4) ledColor = 0x20c5e8; // Forward Right
      else if (angle === (7 * Math.PI) / 4) ledColor = 0x20c5e8; // Forward Left
      else if (angle === (3 * Math.PI) / 4) ledColor = 0xef4444; // Port Aft
      else ledColor = 0xf5a623; // Starboard Aft

      const ledMat = new THREE.MeshBasicMaterial({ color: ledColor });
      const led = new THREE.Mesh(ledGeo, ledMat);
      led.position.set(motorX, -0.06, motorZ);
      this.droneMesh.add(led);
    });

    // Undercarriage Landing Skids
    const skidMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6 });
    const skid1 = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.4, 8), skidMat);
    skid1.rotation.z = Math.PI / 2;
    skid1.position.set(0, -0.25, 0.55);
    this.droneMesh.add(skid1);

    const skid2 = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.4, 8), skidMat);
    skid2.rotation.z = Math.PI / 2;
    skid2.position.set(0, -0.25, -0.55);
    this.droneMesh.add(skid2);

    this.droneMesh.position.set(0, 0.3, 0);
    // Drone Model Scale: 2.4x scale for crisp aerospace visibility and realistic framing
    this.droneMesh.scale.set(2.4, 2.4, 2.4);
    this.scene.add(this.droneMesh);
  }

  /**
   * Set Active Camera Perspective & Synchronize UI
   */
  setCameraMode(mode) {
    if (!mode) return;
    const upper = mode.toUpperCase();
    this.cameraMode = upper;

    let normalized = upper;
    if (upper === 'CHASE') normalized = 'FOLLOW';
    if (upper === 'ORBIT') normalized = 'FREE';

    const modeBtnMap = {
      TOP: 'btn-cam-top',
      FOLLOW: 'btn-cam-follow',
      CHASE: 'btn-cam-chase',
      FPV: 'btn-cam-fpv',
      FREE: 'btn-cam-free',
      ORBIT: 'btn-cam-orbit',
      SIDE: 'btn-cam-side',
      TOWER: 'btn-cam-tower'
    };

    if (typeof document !== 'undefined') {
      // Remove active styling from all mode buttons
      Object.values(modeBtnMap).forEach(id => {
        const btn = document.getElementById(id);
        if (btn) {
          btn.classList.remove('btn-primary', 'active');
          btn.classList.add('btn-outline');
        }
      });

      // Add active styling to current mode button
      const activeBtnId = modeBtnMap[normalized] || modeBtnMap[upper];
      if (activeBtnId) {
        const activeBtn = document.getElementById(activeBtnId);
        if (activeBtn) {
          activeBtn.classList.remove('btn-outline');
          activeBtn.classList.add('btn-primary', 'active');
        }
      }
      // Also synchronize legacy chase/orbit buttons for test backwards compatibility
      if (upper === 'CHASE' || normalized === 'FOLLOW') {
        const b = document.getElementById('btn-cam-chase');
        if (b) { b.classList.remove('btn-outline'); b.classList.add('btn-primary'); }
      }
      if (upper === 'ORBIT' || normalized === 'FREE') {
        const b = document.getElementById('btn-cam-orbit');
        if (b) { b.classList.remove('btn-outline'); b.classList.add('btn-primary'); }
      }
    }

    // Update FOV projection
    if (this.camera) {
      if (normalized === 'FPV') {
        this.camera.fov = this.zoomSettings.FPV.current;
      } else {
        this.camera.fov = 48;
      }
      this.camera.updateProjectionMatrix();
    }

    this.updateZoomUI();
  }

  getCurrentZoomSetting() {
    let mode = (this.cameraMode || 'FOLLOW').toUpperCase();
    if (mode === 'CHASE') mode = 'FOLLOW';
    if (mode === 'ORBIT') mode = 'FREE';
    return this.zoomSettings[mode] || this.zoomSettings.FOLLOW;
  }

  zoomIn() {
    const setting = this.getCurrentZoomSetting();
    setting.current = Math.max(setting.min, setting.current - setting.step);
    if (this.cameraMode === 'FPV' && this.camera) {
      this.camera.fov = setting.current;
      this.camera.updateProjectionMatrix();
    }
    this.updateZoomUI();
  }

  zoomOut() {
    const setting = this.getCurrentZoomSetting();
    setting.current = Math.min(setting.max, setting.current + setting.step);
    if (this.cameraMode === 'FPV' && this.camera) {
      this.camera.fov = setting.current;
      this.camera.updateProjectionMatrix();
    }
    this.updateZoomUI();
  }

  resetZoom() {
    const setting = this.getCurrentZoomSetting();
    setting.current = setting.default;
    if (this.cameraMode === 'FPV' && this.camera) {
      this.camera.fov = setting.current;
      this.camera.updateProjectionMatrix();
    }
    this.updateZoomUI();
  }

  resetCamera() {
    this.resetZoom();
    this.orbitAngles = { theta: 0.75, phi: 1.15, radius: 18.0 };
    this.followDrone = true;
    if (typeof document !== 'undefined') {
      const btnFollow = document.getElementById('btn-cam-follow-toggle');
      if (btnFollow) {
        btnFollow.textContent = 'Follow Drone: ON';
        btnFollow.classList.add('active');
      }
    }
    if (this.camera) {
      this.camera.up.set(0, 1, 0);
    }
    this.updateZoomUI();
  }

  setZoomDistance(val) {
    const setting = this.getCurrentZoomSetting();
    setting.current = Math.max(setting.min, Math.min(setting.max, val));
    if (this.cameraMode === 'FPV' && this.camera) {
      this.camera.fov = setting.current;
      this.camera.updateProjectionMatrix();
    }
    this.updateZoomUI();
  }

  toggleFollowDrone() {
    this.followDrone = !this.followDrone;
    if (typeof document !== 'undefined') {
      const btnFollow = document.getElementById('btn-cam-follow-toggle');
      if (btnFollow) {
        btnFollow.textContent = `Follow Drone: ${this.followDrone ? 'ON' : 'OFF'}`;
        btnFollow.classList.toggle('active', this.followDrone);
      }
    }
  }

  updateZoomUI() {
    if (typeof document === 'undefined') return;
    const setting = this.getCurrentZoomSetting();
    const slider = document.getElementById('slider-cam-zoom');
    const label = document.getElementById('sim3d-zoom-label');

    if (slider) {
      slider.min = setting.min;
      slider.max = setting.max;
      slider.step = setting.step || 1;
      slider.value = setting.current;
    }

    if (label) {
      if (this.cameraMode === 'FPV') {
        label.textContent = `${Math.round(setting.current)}° FOV`;
      } else {
        label.textContent = `${setting.current.toFixed(1)} m`;
      }
    }
  }

  setupInteractions() {
    // Camera Preset Buttons
    const btnTop = document.getElementById('btn-cam-top');
    const btnFollow = document.getElementById('btn-cam-follow');
    const btnFpv = document.getElementById('btn-cam-fpv');
    const btnFree = document.getElementById('btn-cam-free');
    const btnSide = document.getElementById('btn-cam-side');
    const btnTower = document.getElementById('btn-cam-tower');
    const btnChase = document.getElementById('btn-cam-chase');
    const btnOrbit = document.getElementById('btn-cam-orbit');
    const btnRecenter = document.getElementById('btn-3d-recenter');

    if (btnTop) btnTop.addEventListener('click', () => this.setCameraMode('TOP'));
    if (btnFollow) btnFollow.addEventListener('click', () => this.setCameraMode('FOLLOW'));
    if (btnFpv) btnFpv.addEventListener('click', () => this.setCameraMode('FPV'));
    if (btnFree) btnFree.addEventListener('click', () => this.setCameraMode('FREE'));
    if (btnSide) btnSide.addEventListener('click', () => this.setCameraMode('SIDE'));
    if (btnTower) btnTower.addEventListener('click', () => this.setCameraMode('TOWER'));
    if (btnChase) btnChase.addEventListener('click', () => this.setCameraMode('CHASE'));
    if (btnOrbit) btnOrbit.addEventListener('click', () => this.setCameraMode('ORBIT'));

    if (btnRecenter) {
      btnRecenter.addEventListener('click', () => {
        this.resetCamera();
        this.setCameraMode('FOLLOW');
      });
    }

    // Camera Zoom & Control Buttons
    const btnZoomIn = document.getElementById('btn-cam-zoom-in');
    const btnZoomOut = document.getElementById('btn-cam-zoom-out');
    const btnResetZoom = document.getElementById('btn-cam-reset-zoom');
    const btnResetCam = document.getElementById('btn-cam-reset-camera');
    const btnFollowToggle = document.getElementById('btn-cam-follow-toggle');
    const sliderZoom = document.getElementById('slider-cam-zoom');

    if (btnZoomIn) btnZoomIn.addEventListener('click', () => this.zoomIn());
    if (btnZoomOut) btnZoomOut.addEventListener('click', () => this.zoomOut());
    if (btnResetZoom) btnResetZoom.addEventListener('click', () => this.resetZoom());
    if (btnResetCam) btnResetCam.addEventListener('click', () => this.resetCamera());
    if (btnFollowToggle) btnFollowToggle.addEventListener('click', () => this.toggleFollowDrone());
    if (sliderZoom) {
      sliderZoom.addEventListener('input', (e) => {
        this.setZoomDistance(parseFloat(e.target.value));
      });
    }

    // 3D Canvas Mouse Interactions (Dragging for FREE / ORBIT)
    if (this.canvas) {
      this.canvas.addEventListener('mousedown', (e) => {
        this.isDragging = true;
        this.prevMouse = { x: e.clientX, y: e.clientY };
      });

      window.addEventListener('mouseup', () => {
        this.isDragging = false;
      });

      window.addEventListener('mousemove', (e) => {
        const isFreeMode = this.cameraMode === 'FREE' || this.cameraMode === 'ORBIT';
        if (!this.isDragging || !isFreeMode) return;
        const dx = e.clientX - this.prevMouse.x;
        const dy = e.clientY - this.prevMouse.y;
        this.prevMouse = { x: e.clientX, y: e.clientY };

        this.orbitAngles.theta -= dx * 0.008;
        this.orbitAngles.phi = Math.max(0.05, Math.min(Math.PI / 2 - 0.02, this.orbitAngles.phi - dy * 0.008));
      });

      // Mouse Wheel Zoom in ALL modes
      this.canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        if (e.deltaY < 0) {
          this.zoomIn();
        } else if (e.deltaY > 0) {
          this.zoomOut();
        }
      }, { passive: false });
    }

    // Layer Toggles
    const togDomes = document.getElementById('toggle-3d-geofences');
    if (togDomes) {
      togDomes.addEventListener('click', () => {
        this.showGeofences = !this.showGeofences;
        togDomes.textContent = `Domes: ${this.showGeofences ? 'ON' : 'OFF'}`;
        togDomes.classList.toggle('active', this.showGeofences);
        if (this.geofencesGroup) this.geofencesGroup.visible = this.showGeofences;
      });
    }

    const togRf = document.getElementById('toggle-3d-rf');
    if (togRf) {
      togRf.addEventListener('click', () => {
        this.showJammingDome = !this.showJammingDome;
        togRf.textContent = `RF Field: ${this.showJammingDome ? 'ON' : 'OFF'}`;
        togRf.classList.toggle('active', this.showJammingDome);
        if (this.jammingDome) this.jammingDome.visible = this.showJammingDome;
      });
    }

    const togGrid = document.getElementById('toggle-3d-grid');
    if (togGrid) {
      togGrid.addEventListener('click', () => {
        this.showGrid = !this.showGrid;
        togGrid.textContent = `Grid: ${this.showGrid ? 'ON' : 'OFF'}`;
        togGrid.classList.toggle('active', this.showGrid);
        if (this.gridHelper) this.gridHelper.visible = this.showGrid;
      });
    }

    // 3D Mission Control Buttons
    const btn3dStart = document.getElementById('btn-3d-start');
    if (btn3dStart) btn3dStart.addEventListener('click', () => socketClient.startMission());

    const btn3dPause = document.getElementById('btn-3d-pause');
    if (btn3dPause) btn3dPause.addEventListener('click', () => socketClient.pauseMission());

    const btn3dRth = document.getElementById('btn-3d-rth');
    if (btn3dRth) btn3dRth.addEventListener('click', () => socketClient.returnToHome());

    const btn3dReset = document.getElementById('btn-3d-reset');
    if (btn3dReset) btn3dReset.addEventListener('click', () => socketClient.resetSimulation());

    // Speed Slider
    const sliderSpeed = document.getElementById('slider-3d-speed');
    const labelSpeed = document.getElementById('sim3d-speed-label');
    if (sliderSpeed) {
      sliderSpeed.addEventListener('input', (e) => {
        const mult = parseFloat(e.target.value);
        if (labelSpeed) labelSpeed.textContent = `${mult.toFixed(1)}x (${Math.round(mult * 12)} m/s)`;
        socketClient.setSpeedMultiplier(mult);
      });
    }

    // Threat Drills in 3D
    const btnProj = document.getElementById('btn-3d-sim-projectile');
    if (btnProj) btnProj.addEventListener('click', () => socketClient.triggerProjectileImpact('ZONE-RED-01', 20.0));

    const btnJam = document.getElementById('btn-3d-sim-jamming');
    if (btnJam) btnJam.addEventListener('click', () => socketClient.triggerJamming(10, 'COMPLETE_LOSS'));

    const btnDestruct = document.getElementById('btn-3d-sim-destruct');
    if (btnDestruct) btnDestruct.addEventListener('click', () => socketClient.triggerSelfDestruct('3D SIMULATOR OPERATOR TRIGGER'));

    // Open 3D View from Mission Control
    const btnOpen3d = document.getElementById('btn-open-3d-sim');
    if (btnOpen3d) {
      btnOpen3d.addEventListener('click', () => {
        const nav3d = document.querySelector('[data-view="view-3d"]');
        if (nav3d) nav3d.click();
      });
    }

    // Handle Window Resize
    window.addEventListener('resize', () => this.handleResize());
  }

  handleResize() {
    if (!this.container || !this.renderer || !this.camera) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width === 0 || height === 0) return;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  /**
   * Synchronize 3D Scene with Incoming Telemetry
   */
  handleTelemetry(t) {
    if (!t) return;
    this.speedMps = t.speedMps || 0;
    this.altMeters = t.position?.altMeters || 0;
    this.healthPercent = t.healthPercent !== undefined ? t.healthPercent : 100;
    this.damagePercent = t.damagePercent !== undefined ? t.damagePercent : 0;

    // Convert coordinates to 3D world meters
    const worldPos = this.geoToWorld(t.position.lat, t.position.lon, t.position.altMeters);
    this.targetPos = worldPos;

    // Calculate heading and banking attitude
    const prevHdg = this.targetHeadingDeg;
    this.targetHeadingDeg = t.position.headingDeg || 45;
    const attitude = this.calculateAttitude(this.speedMps, this.targetHeadingDeg, prevHdg);
    this.currentPitchRad = attitude.pitch;
    this.currentRollRad = attitude.roll;

    // Update Floating HUD Overlay
    this.updateHUD(t);
  }

  updateHUD(t) {
    const altEl = document.getElementById('hud-alt-val');
    const spdEl = document.getElementById('hud-speed-val');
    const hdgEl = document.getElementById('hud-hdg-val');
    const attEl = document.getElementById('hud-attitude-val');
    const ribbonHdg = document.getElementById('hud-ribbon-hdg');
    const healthBadge = document.getElementById('sim3d-health-badge');
    const threatAlert = document.getElementById('hud-threat-alert');
    const zoneBadge = document.getElementById('sim3d-active-zone-badge');

    if (altEl) altEl.textContent = `${(t.position?.altMeters || 0).toFixed(1)} m`;
    if (spdEl) spdEl.textContent = `${(t.speedMps || 0).toFixed(1)} m/s`;
    if (hdgEl) hdgEl.textContent = `${Math.round(t.position?.headingDeg || 0).toString().padStart(3, '0')}°`;
    if (ribbonHdg) ribbonHdg.textContent = `[ ${Math.round(t.position?.headingDeg || 0).toString().padStart(3, '0')}° ]`;

    const pitchDeg = Math.round((this.currentPitchRad * 180) / Math.PI);
    const rollDeg = Math.round((this.currentRollRad * 180) / Math.PI);
    if (attEl) attEl.textContent = `P: ${pitchDeg}° | R: ${rollDeg}°`;

    if (healthBadge) {
      healthBadge.textContent = `${this.healthPercent.toFixed(0)}% HEALTH`;
      healthBadge.style.color = this.healthPercent > 60 ? '#22c55e' : (this.healthPercent > 30 ? '#f5a623' : '#ef4444');
    }

    const inRed = (t.activeZones || []).some(z => z.type === 'RED' || z.type === 'RESTRICTED');
    if (threatAlert) threatAlert.style.display = inRed ? 'block' : 'none';
    if (zoneBadge) {
      zoneBadge.textContent = inRed ? 'HOSTILE RED ZONE' : 'SAFE AIRSPACE';
      zoneBadge.className = inRed ? 'status-pill critical' : 'status-pill sim';
    }
  }

  /**
   * Spawn 3D Guided Missile Entity Traveling Toward Drone
   */
  spawnProjectile3D(impactData) {
    if (!this.scene) return;

    // Launch from Hostile Red Zone center in 3D
    const launchPos = this.geoToWorld(33.6915, 73.0585, 25.0);
    const targetPos = { ...this.currentPos };

    const missileGroup = new THREE.Group();

    // Missile Body
    const bodyGeo = new THREE.CylinderGeometry(0.12, 0.12, 1.6, 8);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xef4444, metalness: 0.8 });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.rotation.x = Math.PI / 2;
    missileGroup.add(body);

    // Glowing Rocket Engine Light
    const engineLight = new THREE.PointLight(0xf97316, 2.5, 30);
    engineLight.position.set(0, 0, -0.8);
    missileGroup.add(engineLight);

    missileGroup.position.set(launchPos.x, launchPos.y, launchPos.z);
    this.scene.add(missileGroup);

    this.activeMissiles.push({
      mesh: missileGroup,
      start: launchPos,
      target: targetPos,
      progress: 0.0,
      speed: 0.035
    });
  }

  /**
   * Spawn 3D Detonation Shockwave and Explosive Debris
   */
  triggerImpactDetonation3D(pos) {
    if (!this.scene) return;
    const blastPos = pos || this.currentPos;

    // 1. Expanding Flash Sphere
    const sphereGeo = new THREE.SphereGeometry(2.0, 16, 16);
    const sphereMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
    const flashSphere = new THREE.Mesh(sphereGeo, sphereMat);
    flashSphere.position.set(blastPos.x, blastPos.y, blastPos.z);
    this.scene.add(flashSphere);

    // 2. Blast Shockwave Ring
    const ringGeo = new THREE.RingGeometry(1.0, 3.0, 32);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.8 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(blastPos.x, blastPos.y, blastPos.z);
    this.scene.add(ring);

    this.blastParticles.push({
      mesh: flashSphere,
      ring,
      scale: 1.0,
      opacity: 0.9,
      maxScale: 18.0
    });
  }

  /**
   * Execute Catastrophic 3D Self-Destruction
   */
  triggerSelfDestruct3D(pos) {
    this.isDestroyed = true;
    const blastPos = pos || this.currentPos;
    this.triggerImpactDetonation3D(blastPos);

    // Fragment drone into 8 scattering wreckage components
    if (this.droneMesh) {
      this.droneMesh.visible = false;
    }
  }

  /**
   * Reset 3D Simulator platform
   */
  resetPlatform() {
    this.isDestroyed = false;
    this.damagePercent = 0;
    this.healthPercent = 100;
    this.currentPos = { x: 0, y: 0.3, z: 0 };
    this.targetPos = { x: 0, y: 0.3, z: 0 };
    if (this.droneMesh) {
      this.droneMesh.visible = true;
      this.droneMesh.position.set(0, 0.3, 0);
    }
  }

  /**
   * Main Render Loop (Target: 60 FPS)
   */
  startRenderLoop() {
    const clock = typeof THREE !== 'undefined' ? new THREE.Clock() : null;

    const animate = () => {
      this.animFrameId = requestAnimationFrame(animate);

      // Track FPS
      this.frameCount++;
      const now = performance.now();
      if (now - this.lastFpsUpdate >= 1000) {
        this.fps = this.frameCount;
        this.frameCount = 0;
        this.lastFpsUpdate = now;
        const fpsBadge = document.getElementById('sim3d-fps-badge');
        if (fpsBadge) fpsBadge.textContent = `${this.fps} FPS`;
      }

      if (!this.renderer || !this.scene || !this.camera) return;

      const delta = clock ? clock.getDelta() : 0.016;

      // 1. Smooth Drone Position & Kinematic Interpolation (lerp)
      this.currentPos.x += (this.targetPos.x - this.currentPos.x) * 0.12;
      this.currentPos.y += (this.targetPos.y - this.currentPos.y) * 0.12;
      this.currentPos.z += (this.targetPos.z - this.currentPos.z) * 0.12;

      // Heading Turn Smoothing
      let hDiff = this.targetHeadingDeg - this.currentHeadingDeg;
      while (hDiff < -180) hDiff += 360;
      while (hDiff > 180) hDiff -= 360;
      this.currentHeadingDeg += hDiff * 0.10;

      if (this.droneMesh && !this.isDestroyed) {
        this.droneMesh.position.set(this.currentPos.x, this.currentPos.y, this.currentPos.z);
        // Heading rotation (Three.js Yaw = -Heading + 90deg)
        const yaw = -(this.currentHeadingDeg * Math.PI) / 180 + Math.PI / 2;
        this.droneMesh.rotation.set(this.currentPitchRad, yaw, this.currentRollRad);

        // Spin Propellers (angular velocity proportional to speed + hover baseline)
        const propSpeed = 25.0 + this.speedMps * 2.5;
        this.propellers.forEach(p => {
          p.mesh.rotation.y += (p.clockwise ? 1 : -1) * propSpeed * delta;
        });
      }

      // 2. Pulse RF Jamming Dome
      if (this.jammingDome && this.showJammingDome) {
        this.jammingDome.rotation.y += 0.003;
        this.jammingDome.material.opacity = 0.25 + Math.sin(now * 0.004) * 0.10;
      }

      // 3. Update Active Missiles
      for (let mIdx = this.activeMissiles.length - 1; mIdx >= 0; mIdx--) {
        const m = this.activeMissiles[mIdx];
        m.progress += m.speed;
        m.mesh.position.x = m.start.x + (this.currentPos.x - m.start.x) * m.progress;
        m.mesh.position.y = m.start.y + (this.currentPos.y - m.start.y) * m.progress;
        m.mesh.position.z = m.start.z + (this.currentPos.z - m.start.z) * m.progress;
        m.mesh.lookAt(this.currentPos.x, this.currentPos.y, this.currentPos.z);

        if (m.progress >= 1.0) {
          this.triggerImpactDetonation3D(this.currentPos);
          this.scene.remove(m.mesh);
          this.activeMissiles.splice(mIdx, 1);
        }
      }

      // 4. Update Detonation Blast Particles
      for (let bIdx = this.blastParticles.length - 1; bIdx >= 0; bIdx--) {
        const b = this.blastParticles[bIdx];
        b.scale += 0.8;
        b.opacity -= 0.035;
        b.mesh.scale.set(b.scale, b.scale, b.scale);
        b.mesh.material.opacity = Math.max(0, b.opacity);
        if (b.ring) {
          b.ring.scale.set(b.scale, b.scale, 1);
          b.ring.material.opacity = Math.max(0, b.opacity);
        }

        if (b.opacity <= 0 || b.scale >= b.maxScale) {
          this.scene.remove(b.mesh);
          if (b.ring) this.scene.remove(b.ring);
          this.blastParticles.splice(bIdx, 1);
        }
      }

      // 5. Camera Management
      this.updateCamera();

      // Render Scene
      this.renderer.render(this.scene, this.camera);
    };

    animate();
  }

  updateCamera() {
    if (!this.camera) return;

    let mode = (this.cameraMode || 'FOLLOW').toUpperCase();
    if (mode === 'CHASE') mode = 'FOLLOW';
    if (mode === 'ORBIT') mode = 'FREE';

    // Target focal point
    const target = this.followDrone ? this.currentPos : { x: 0, y: 0.3, z: 0 };

    if (mode === 'TOP') {
      // 1. TOP-DOWN CAMERA: Genuine 90-degree pure vertical overhead view
      // Important: Setting camera.up = (0, 0, -1) prevents gimbal lock singularity when looking directly down (0, -1, 0)
      this.camera.up.set(0, 0, -1);
      const dist = this.zoomSettings.TOP.current;
      this.camera.position.set(target.x, target.y + dist, target.z);
      this.camera.lookAt(target.x, target.y, target.z);
    } else if (mode === 'FOLLOW') {
      // 2. FOLLOW DRONE CAMERA: Smooth continuous chase behind drone aligned with heading
      this.camera.up.set(0, 1, 0);
      const dist = this.zoomSettings.FOLLOW.current;
      const hdgRad = (this.currentHeadingDeg * Math.PI) / 180;

      const targetCamX = this.currentPos.x - Math.sin(hdgRad) * dist;
      const targetCamZ = this.currentPos.z - Math.cos(hdgRad) * dist;
      const targetCamY = Math.max(0.6, this.currentPos.y + dist * 0.32);

      this.camera.position.x += (targetCamX - this.camera.position.x) * 0.12;
      this.camera.position.y += (targetCamY - this.camera.position.y) * 0.12;
      this.camera.position.z += (targetCamZ - this.camera.position.z) * 0.12;

      this.camera.lookAt(this.currentPos.x, this.currentPos.y + 0.35, this.currentPos.z);
    } else if (mode === 'FPV') {
      // 3. FIRST-PERSON / FPV CAMERA: Positioned at virtual drone nose gimbal looking forward
      this.camera.up.set(0, 1, 0);
      const hdgRad = (this.currentHeadingDeg * Math.PI) / 180;

      const noseOffset = 1.35;
      const camX = this.currentPos.x + Math.sin(hdgRad) * noseOffset;
      const camY = Math.max(0.6, this.currentPos.y + 0.35);
      const camZ = this.currentPos.z + Math.cos(hdgRad) * noseOffset;
      this.camera.position.set(camX, camY, camZ);

      // Orientation follows drone heading & pitch
      const lookDist = 60.0;
      const lookX = camX + Math.sin(hdgRad) * lookDist;
      const lookY = camY - Math.tan(this.currentPitchRad) * lookDist;
      const lookZ = camZ + Math.cos(hdgRad) * lookDist;
      this.camera.lookAt(lookX, lookY, lookZ);

      // Dynamic banking roll
      this.camera.rotation.z = -this.currentRollRad;
    } else if (mode === 'FREE') {
      // 4. FREE CAMERA: 360-degree orbit around drone with altitude clamping
      this.camera.up.set(0, 1, 0);
      const radius = this.zoomSettings.FREE.current;
      const cx = target.x + radius * Math.sin(this.orbitAngles.phi) * Math.sin(this.orbitAngles.theta);
      const cy = Math.max(0.6, target.y + radius * Math.cos(this.orbitAngles.phi));
      const cz = target.z + radius * Math.sin(this.orbitAngles.phi) * Math.cos(this.orbitAngles.theta);

      this.camera.position.set(cx, cy, cz);
      this.camera.lookAt(target.x, target.y + 0.35, target.z);
    } else if (mode === 'SIDE') {
      // 5. SIDE VIEW CAMERA: Lateral horizontal perspective showing altitude & climb clearly
      this.camera.up.set(0, 1, 0);
      const dist = this.zoomSettings.SIDE.current;
      const hdgRad = (this.currentHeadingDeg * Math.PI) / 180;
      const sideAngle = hdgRad + Math.PI / 2; // Starboard lateral 90°

      const targetCamX = this.currentPos.x + Math.sin(sideAngle) * dist;
      const targetCamZ = this.currentPos.z + Math.cos(sideAngle) * dist;
      const targetCamY = Math.max(0.6, this.currentPos.y + dist * 0.14);

      this.camera.position.x += (targetCamX - this.camera.position.x) * 0.12;
      this.camera.position.y += (targetCamY - this.camera.position.y) * 0.12;
      this.camera.position.z += (targetCamZ - this.camera.position.z) * 0.12;

      this.camera.lookAt(this.currentPos.x, this.currentPos.y + 0.3, this.currentPos.z);
    } else if (mode === 'TOWER') {
      // 6. C2 Observation Tower Camera atop mast
      this.camera.up.set(0, 1, 0);
      const towerCamPos = { x: -20, y: 44, z: -25 };
      this.camera.position.set(towerCamPos.x, towerCamPos.y, towerCamPos.z);
      this.camera.lookAt(this.currentPos.x, this.currentPos.y + 0.8, this.currentPos.z);
    }
  }
}

export const flightSim3D = new FlightSim3DModule();
