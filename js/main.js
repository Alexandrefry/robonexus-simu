import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { ARENA, INITIAL_FLAGS, MATCH_RULES, TEAM_COLORS } from './constants.js';
import { analyzeAndPrepareRobotModel } from './glbAnalyzer.js';
import { createOmniWheelAssembly } from './omniWheel.js';
import { PhysicsEngine } from './physics.js';
import { InputController } from './controls.js';
import { MatchManager, TacticalBotAI } from './rules.js';
import { TrajectoryManager, degToRad, radToDeg } from './trajectory.js';

class RoboNexusSimulator {
  constructor() {
    this.canvas = document.getElementById('sim-canvas');
    this.container = document.getElementById('viewport-container');

    this.gltfLoader = new GLTFLoader();
    this.glbCache = new Map();

    this.physics = new PhysicsEngine();
    this.match = new MatchManager();
    this.botAI = new TacticalBotAI();

    this.robotsConfig = { profiles: [] };
    this.robots = [];
    this.flags = [];
    this.flagTemplate = null;

    this.focusRobotId = 'r1';
    this.lineupMode = '2v2';
    this.othersUseAI = false;
    this.selectedProfileId = null;

    this.rightTab = 'config'; // 'config' (Pilotage libre par défaut) | 'traj' (Éditeur Trajectoire 45s)
    this.useMouseGizmo = true;
    this.runAutoInMatch = true;
    this.autoTestOnly45s = false;
    this._lastHighlightedPlaybackStep = -2;

    this.cameraMode = 'iso';
    this.camGlide = null;
    this._mobileDriverView = false;
    this._camDirVec = new THREE.Vector3();
    this.studioTheme = 'studio';
    this.showMagnetCones = true;
    this.showTrails = true;
    this.fieldCentric = false;
    this.replaceOmniWheels = true;

    this.clock = new THREE.Clock();
    this._uiTick = 0;

    this._initThree();
    this._initTrajectoryManager();
    this._initInputs();
    this._bindUI();
  }

  async init() {
    await this._loadRobotsConfig();
    this.selectedProfileId =
      this.robotsConfig.defaultRobot1 || this.robotsConfig.profiles[0]?.id || null;
    await this._loadArenaAndFlagAssets();
    this._buildTacticalFloorOverlays();
    this._populateProfileSelectors();
    await this.rebuildLineup(this.lineupMode);
    this.resetMatchState();
    this._renderTrajectoryPanel();

    this.clock.start();
    this._animate();
  }

  _isMobileViewport() {
    return (
      window.innerWidth <= 960 ||
      (window.matchMedia && window.matchMedia('(pointer: coarse)').matches && window.innerWidth <= 1180)
    );
  }

  _initThree() {
    const isMob = this._isMobileViewport();
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMob ? 1.75 : 2));
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    this.scene = new THREE.Scene();

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;

    this.camera = new THREE.PerspectiveCamera(
      46,
      this.container.clientWidth / Math.max(1, this.container.clientHeight),
      0.05,
      40
    );
    this.camera.position.set(0.0, 4.55, 4.45);

    this.orbit = new OrbitControls(this.camera, this.canvas);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.minPolarAngle = 0.0005;
    this.orbit.maxPolarAngle = Math.PI * 0.492;
    this.orbit.minDistance = 0.45;
    this.orbit.maxDistance = 12.0;
    this.orbit.target.set(0, 0.10, 0);

    this.hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x94a3b8, 0.85);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xffffff, 1.5);
    this.dirLight.position.set(3.2, 5.8, 2.8);
    this.dirLight.castShadow = true;
    const shadowRes = isMob ? 1024 : 2048;
    this.dirLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.dirLight.shadow.camera.near = 0.5;
    this.dirLight.shadow.camera.far = 16;
    const d = 2.85;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;
    this.dirLight.shadow.bias = -0.0004;
    this.scene.add(this.dirLight);

    this.fillLight = new THREE.DirectionalLight(0xc7d2fe, 0.5);
    this.fillLight.position.set(-3.5, 3.2, -2.6);
    this.scene.add(this.fillLight);

    const studioFloorGeo = new THREE.PlaneGeometry(18, 18);
    studioFloorGeo.rotateX(-Math.PI / 2);
    this.studioFloorMat = new THREE.MeshStandardMaterial({
      color: 0xd5dced,
      roughness: 0.9,
      metalness: 0.02,
    });
    this.studioFloor = new THREE.Mesh(studioFloorGeo, this.studioFloorMat);
    this.studioFloor.position.y = -0.025;
    this.studioFloor.receiveShadow = true;
    this.scene.add(this.studioFloor);

    this.arenaGroup = new THREE.Group();
    this.flagsGroup = new THREE.Group();
    this.robotsGroup = new THREE.Group();
    this.trailsGroup = new THREE.Group();
    this.overlaysGroup = new THREE.Group();
    this.scene.add(this.arenaGroup, this.overlaysGroup, this.trailsGroup, this.flagsGroup, this.robotsGroup);

    this._applyStudioTheme('studio');
    this._onResize();
    window.addEventListener('resize', () => this._onResize());
    window.addEventListener('orientationchange', () => {
      setTimeout(() => this._onResize(), 90);
    });
    window.visualViewport?.addEventListener('resize', () => this._onResize());
  }

  _initTrajectoryManager() {
    this.traj = new TrajectoryManager(this.scene, this.camera, this.canvas, {
      getFocusedRobot: () => this.robots.find((r) => r.id === this.focusRobotId) || this.robots[0],
      setOrbitEnabled: (enabled) => {
        if (this.cameraMode !== 'chase') {
          this.orbit.enabled = enabled;
        }
      },
      onManipulateRobot: (robot) => {
        this._syncPoseInputsFromRobot(robot, true);
      },
      onPlanChanged: (rebuildList = true) => {
        this.traj.rebuild3DPathVisuals(this.robots, this.focusRobotId);
        this._renderQuickRobotGrid();
        if (rebuildList !== false) {
          this._renderTrajectoryPanel();
        } else {
          this._updateTrajectoryTimingHeader();
        }
      },
      onStepProgress: () => {
        this._highlightRunningStepInDOM();
      },
    });
  }

  _applyStudioTheme(theme) {
    this.studioTheme = theme;
    const btn = document.getElementById('btn-toggle-theme');
    if (theme === 'studio') {
      this.scene.background = new THREE.Color(0xe4e9f4);
      this.scene.fog = new THREE.Fog(0xe4e9f4, 9.5, 19.0);
      this.studioFloorMat.color.setHex(0xd6deef);
      this.hemiLight.intensity = 0.9;
      this.dirLight.intensity = 1.5;
      this.renderer.toneMappingExposure = 1.06;
      if (btn) btn.textContent = 'Clair';
    } else {
      this.scene.background = new THREE.Color(0x070d2b);
      this.scene.fog = new THREE.Fog(0x070d2b, 8.5, 17.5);
      this.studioFloorMat.color.setHex(0x0a1130);
      this.hemiLight.intensity = 0.55;
      this.dirLight.intensity = 1.7;
      this.renderer.toneMappingExposure = 1.0;
      if (btn) btn.textContent = 'Sombre';
    }
  }

  _onResize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    this.camera.aspect = aspect;
    // Sur smartphone tenu à la verticale (portrait), élargit le FOV vertical pour que tout le terrain 4x4m reste visible
    this.camera.fov = aspect < 0.95 ? Math.min(78, 46 / Math.pow(aspect, 0.64)) : 46;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  async _loadGLB(path) {
    if (this.glbCache.has(path)) {
      return this.glbCache.get(path);
    }
    try {
      const gltf = await new Promise((resolve, reject) => {
        this.gltfLoader.load(path, resolve, undefined, reject);
      });
      this.glbCache.set(path, gltf.scene);
      return gltf.scene;
    } catch (err) {
      throw new Error(
        `Échec lecture GLB (${path}) : vérifiez dans SolidWorks que les composants ne sont pas en mode allégé avant l'export .glb. (${err.message})`
      );
    }
  }

  async _loadRobotsConfig() {
    try {
      const res = await fetch('/api/robots');
      if (res.ok) {
        const payload = await res.json();
        if (payload.ok && payload.config) {
          this.robotsConfig = payload.config;
          return;
        }
      }
    } catch (_) {
      // Mode statique GitHub Pages
    }
    const res = await fetch('./config/robots.json');
    this.robotsConfig = await res.json();
  }

  async _loadArenaAndFlagAssets() {
    const arenaScene = (await this._loadGLB('./assets/Assem1_simu.glb')).clone(true);
    const toDrop = [];
    arenaScene.traverse((obj) => {
      if (obj.isCamera || (obj.name && obj.name.toLowerCase().includes('camera'))) {
        toDrop.push(obj);
      }
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => {
          if (!m) return;
          const mname = (m.name || '').toLowerCase();
          if (mname.includes('aluminum')) {
            if (m.color.r > 0.4) {
              m.roughness = 0.28;
              m.metalness = 0.80;
            } else {
              m.roughness = 0.45;
              m.metalness = 0.25;
            }
          } else if (mname.includes('treadplate')) {
            m.color.setRGB(0.11, 0.115, 0.13);
            m.roughness = 0.84;
          } else if (mname.includes('greenhighgloss')) {
            m.color.setHex(TEAM_COLORS.purple.hex);
            m.roughness = 0.30;
          }
          m.envMapIntensity = 1.05;
        });
      }
    });
    toDrop.forEach((o) => o.parent && o.parent.remove(o));

    arenaScene.position.set(
      ARENA.GLB_OFFSET.x,
      ARENA.GLB_OFFSET.y,
      ARENA.GLB_OFFSET.z
    );
    this.arenaGroup.add(arenaScene);

    const rawFlag = (await this._loadGLB('./assets/flag2_simu.glb?v=stl_solid2')).clone(true);
    const dropCams = [];
    rawFlag.traverse((o) => {
      if (o.isCamera || (o.name && o.name.toLowerCase().includes('camera'))) dropCams.push(o);
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    dropCams.forEach((o) => o.parent && o.parent.remove(o));
    this.flagTemplate = rawFlag;
  }

  _buildTacticalFloorOverlays() {
    this.overlaysGroup.clear();

    const gridPts = [];
    for (let i = -4; i <= 4; i++) {
      const c = i * 0.5;
      gridPts.push(new THREE.Vector3(-2, 0.0012, c), new THREE.Vector3(2, 0.0012, c));
      gridPts.push(new THREE.Vector3(c, 0.0012, -2), new THREE.Vector3(c, 0.0012, 2));
    }
    const gridGeo = new THREE.BufferGeometry().setFromPoints(gridPts);
    const gridMat = new THREE.LineBasicMaterial({ color: 0x0b0f1c, transparent: true, opacity: 0.42 });
    this.overlaysGroup.add(new THREE.LineSegments(gridGeo, gridMat));

    for (const sa of ARENA.START_AREAS) {
      const w = sa.maxX - sa.minX;
      const d = sa.maxZ - sa.minZ;
      const cx = (sa.minX + sa.maxX) * 0.5;
      const cz = (sa.minZ + sa.maxZ) * 0.5;
      const col = sa.team === 'purple' ? TEAM_COLORS.purple.hex : TEAM_COLORS.orange.hex;

      const planeGeo = new THREE.PlaneGeometry(w, d);
      planeGeo.rotateX(-Math.PI / 2);
      const planeMat = new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.11,
        depthWrite: false,
      });
      const fill = new THREE.Mesh(planeGeo, planeMat);
      fill.position.set(cx, 0.002, cz);
      this.overlaysGroup.add(fill);

      const borderPts = [
        new THREE.Vector3(sa.minX, 0.003, sa.minZ),
        new THREE.Vector3(sa.maxX, 0.003, sa.minZ),
        new THREE.Vector3(sa.maxX, 0.003, sa.maxZ),
        new THREE.Vector3(sa.minX, 0.003, sa.maxZ),
        new THREE.Vector3(sa.minX, 0.003, sa.minZ),
      ];
      const lineGeo = new THREE.BufferGeometry().setFromPoints(borderPts);
      const lineMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.82 });
      this.overlaysGroup.add(new THREE.Line(lineGeo, lineMat));
    }

    const ringGeo = new THREE.RingGeometry(0.068, 0.095, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.3,
      metalness: 0.5,
      side: THREE.DoubleSide,
    });
    const standRing = new THREE.Mesh(ringGeo, ringMat);
    standRing.position.set(0, 0.2605, 0);
    this.overlaysGroup.add(standRing);
  }

  _spawnFlags(onlyGoldenFlag = false) {
    this.flagsGroup.clear();
    this.flags = [];

    const specs = onlyGoldenFlag
      ? INITIAL_FLAGS.filter((f) => f.team === 'gold')
      : INITIAL_FLAGS;

    for (const sp of specs) {
      const meshGroup = this.flagTemplate.clone(true);
      const tcol = TEAM_COLORS[sp.team];

      const teamMat = new THREE.MeshStandardMaterial({
        color: tcol.hex,
        roughness: sp.team === 'gold' ? 0.22 : 0.38,
        metalness: sp.team === 'gold' ? 0.68 : 0.04,
        transparent: false,
        opacity: 1.0,
        depthWrite: true,
        side: THREE.DoubleSide,
      });
      const poleMat = new THREE.MeshStandardMaterial({
        color: 0xd5dce8,
        roughness: 0.36,
        metalness: 0.28,
        transparent: false,
        opacity: 1.0,
        depthWrite: true,
        side: THREE.DoubleSide,
      });
      const capMat = new THREE.MeshStandardMaterial({
        color: 0xeef2f7,
        roughness: 0.16,
        metalness: 0.88,
        transparent: false,
        opacity: 1.0,
        depthWrite: true,
        side: THREE.DoubleSide,
      });

      meshGroup.traverse((obj) => {
        if (!obj.isMesh) return;
        obj.castShadow = true;
        obj.receiveShadow = true;
        const origMats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const mapped = origMats.map((m) => {
          const nm = (m?.name || '').toLowerCase();
          if (nm === 'team_plastic' || (m?.color && m.color.r > 0.5 && m.color.b < 0.35)) {
            return teamMat;
          }
          if (nm === 'neodymium_cap') {
            return capMat;
          }
          return poleMat;
        });
        obj.material = Array.isArray(obj.material) ? mapped : mapped[0];
      });

      const solidBaseGeo = new THREE.CylinderGeometry(0.068, 0.0745, 0.026, 36);
      const solidBase = new THREE.Mesh(solidBaseGeo, teamMat);
      solidBase.position.y = 0.014;
      solidBase.castShadow = true;
      solidBase.receiveShadow = true;
      meshGroup.add(solidBase);

      meshGroup.position.set(sp.x, sp.y, sp.z);
      this.flagsGroup.add(meshGroup);

      this.flags.push({
        id: sp.id,
        team: sp.team,
        x: sp.x,
        y: sp.y,
        z: sp.z,
        vx: 0,
        vy: 0,
        vz: 0,
        tiltX: 0,
        tiltZ: 0,
        onStand: !!sp.onStand,
        knockedOver: false,
        heldByRobotId: null,
        heldByMagnetId: null,
        mesh: meshGroup,
      });
    }
  }

  async rebuildLineup(mode = this.lineupMode) {
    this.lineupMode = mode;
    this.robotsGroup.clear();
    this.trailsGroup.clear();
    this.robots = [];

    const profId =
      document.getElementById('select-model-all')?.value ||
      this.selectedProfileId ||
      this.robotsConfig.defaultRobot1 ||
      this.robotsConfig.profiles[0]?.id;
    this.selectedProfileId = profId;

    const zBleuG   = ARENA.START_AREAS[0];
    const zBleuD   = ARENA.START_AREAS[1];
    const zOrangeD = ARENA.START_AREAS[2];
    const zOrangeG = ARENA.START_AREAS[3];

    if (mode === '1v0') {
      await this._spawnRobot('r1', 'Hermès', 'Hermès · Bleu', 'purple', profId, zBleuG);
    } else if (mode === '2v0') {
      await this._spawnRobot('r1', 'Hermès', 'Hermès · Bleu', 'purple', profId, zBleuG);
      await this._spawnRobot('r2', 'Argos',  'Argos · Bleu',  'purple', profId, zBleuD);
    } else if (mode === '1v1') {
      await this._spawnRobot('r1', 'Hermès', 'Hermès · Bleu',   'purple', profId, zBleuG);
      await this._spawnRobot('r3', 'Hermès', 'Hermès · Orange', 'orange', profId, zOrangeD);
    } else {
      await this._spawnRobot('r1', 'Hermès', 'Hermès · Bleu',   'purple', profId, zBleuG);
      await this._spawnRobot('r2', 'Argos',  'Argos · Bleu',    'purple', profId, zBleuD);
      await this._spawnRobot('r3', 'Hermès', 'Hermès · Orange', 'orange', profId, zOrangeD);
      await this._spawnRobot('r4', 'Argos',  'Argos · Orange',  'orange', profId, zOrangeG);
    }

    if (!this.robots.some((r) => r.id === this.focusRobotId)) {
      this.focusRobotId = this.robots[0]?.id || 'r1';
    }
    this._applyPilotAssignments();
    this._renderQuickRobotGrid();
    this._renderRobotRoster();
    this._renderMagnetDiagram();
    this._renderTrajectoryPanel();
    this.traj.rebuild3DPathVisuals(this.robots, this.focusRobotId);
  }

  setPilotedRobot(robotId) {
    if (!this.robots.some((r) => r.id === robotId)) return;
    this.focusRobotId = robotId;
    this.traj.selectedStepIdx = -1;
    if (this._mobileDriverView) {
      const rob = this.robots.find((r) => r.id === robotId);
      if (rob) {
        this.setCameraMode(rob.team === 'orange' ? 'side_orange' : 'side_purple', true);
      }
    }
    this._applyPilotAssignments();
    this._renderQuickRobotGrid();
    this._renderRobotRoster();
    this._renderMagnetDiagram();
    this._renderTrajectoryPanel();
    this.traj.rebuild3DPathVisuals(this.robots, this.focusRobotId);
  }

  switchNextRobot() {
    if (this.robots.length < 2) return;
    const idx = this.robots.findIndex((r) => r.id === this.focusRobotId);
    const next = this.robots[(idx + 1) % this.robots.length];
    this.setPilotedRobot(next.id);
  }

  _applyPilotAssignments() {
    const activeRobot = this.robots.find((r) => r.id === this.focusRobotId);
    for (const r of this.robots) {
      if (r.id === this.focusRobotId) {
        r.controlSource = 'auto_p1';
      } else if (r.manualSourceOverride) {
        r.controlSource = r.manualSourceOverride;
      } else if (this.othersUseAI) {
        r.controlSource = activeRobot && r.team === activeRobot.team ? 'ai_balanced' : 'ai_aggressive';
      } else {
        r.controlSource = 'idle';
      }
    }
  }

  async _spawnRobot(id, shortName, fullName, team, profileId, spawnArea) {
    const profile =
      this.robotsConfig.profiles.find((p) => p.id === profileId) ||
      this.robotsConfig.profiles[0];
    if (!profile) return;

    const rawScene = await this._loadGLB('./' + profile.glbPath.replace(/^\.?\//, ''));
    const analyzed = analyzeAndPrepareRobotModel(rawScene, profile);

    const robotGroup = new THREE.Group();
    robotGroup.name = `Robot_${id}`;

    const bodyLiftGroup = new THREE.Group();
    bodyLiftGroup.add(analyzed.pivot);
    robotGroup.add(bodyLiftGroup);

    const useOmni = this.replaceOmniWheels && (profile.replaceOmniWheels !== false);
    const wheelR = profile.wheelRadius || 0.050;
    const omniWheels = [];
    if (useOmni && analyzed.wheelPositions.length > 0) {
      analyzed.placeholderWheels.forEach((m) => { m.visible = false; });
      const accent = TEAM_COLORS[team].hex;
      for (const wp of analyzed.wheelPositions) {
        const skew = wp.rollerSkew ?? ((wp.x >= 0 ? 1 : -1) * (wp.z >= 0 ? 45 : -45));
        const wheelObj = createOmniWheelAssembly(wheelR, accent, skew);
        wheelObj.position.set(wp.x, wheelR, wp.z);
        wheelObj.rotation.y = THREE.MathUtils.degToRad(wp.angleDeg || 0);
        robotGroup.add(wheelObj);
        omniWheels.push({
          ...wp,
          y: wheelR,
          rollerSkew: skew,
          radius: wheelR,
          spinAngle: 0,
          mesh: wheelObj,
          spinner: wheelObj.userData.spinner,
        });
      }
    }

    const bb = analyzed.bbox;
    const teamColorHex = TEAM_COLORS[team].hex;
    const badgeW = Math.max(0.12, (bb.max.x - bb.min.x) * 0.55);
    const stripGeo = new THREE.BoxGeometry(badgeW, 0.007, 0.020);
    const stripMat = new THREE.MeshStandardMaterial({
      color: teamColorHex,
      emissive: teamColorHex,
      emissiveIntensity: 0.65,
      roughness: 0.25,
    });
    const stripLeft = new THREE.Mesh(stripGeo, stripMat);
    stripLeft.position.set((bb.min.x + bb.max.x) * 0.45, bb.max.y + 0.0035, bb.min.z + 0.018);
    const stripRight = stripLeft.clone();
    stripRight.position.z = bb.max.z - 0.018;
    bodyLiftGroup.add(stripLeft, stripRight);

    const nameTag = this._createRobotNameSprite(shortName, team);
    nameTag.position.set(0, bb.max.y + 0.10, 0);
    bodyLiftGroup.add(nameTag);

    const focusRingGeo = new THREE.RingGeometry(0.26, 0.278, 44);
    focusRingGeo.rotateX(-Math.PI / 2);
    const focusRingMat = new THREE.MeshBasicMaterial({
      color: 0x62e0ff,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
    });
    const focusRing = new THREE.Mesh(focusRingGeo, focusRingMat);
    focusRing.position.y = 0.0025;
    robotGroup.add(focusRing);

    const magnets = analyzed.magnets.map((m, idx) => {
      const magGroup = new THREE.Group();
      magGroup.position.set(m.x, m.y, m.z);

      const padGeo = new THREE.CylinderGeometry((m.diameter || 0.030) * 0.5, (m.diameter || 0.030) * 0.5, 0.004, 28);
      const collarMat = new THREE.MeshBasicMaterial({ color: 0x475569 });
      const collar = new THREE.Mesh(padGeo, collarMat);
      magGroup.add(collar);

      const coneGeo = new THREE.CylinderGeometry(1.0, 1.0, 1.0, 36, 1, true);
      const coneMat = new THREE.MeshBasicMaterial({
        color: 0x62e0ff,
        transparent: true,
        opacity: 0.11,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const cone = new THREE.Mesh(coneGeo, coneMat);
      magGroup.add(cone);

      const discRingGeo = new THREE.RingGeometry(0.90, 1.0, 40);
      discRingGeo.rotateX(-Math.PI / 2);
      const discRingMat = new THREE.MeshBasicMaterial({
        color: 0x62e0ff,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const discRing = new THREE.Mesh(discRingGeo, discRingMat);
      magGroup.add(discRing);

      const labelSprite = this._createNumberSprite(String(idx + 1));
      labelSprite.position.set(0, Math.max(0.028, bb.max.y - m.y + 0.018), 0);
      magGroup.add(labelSprite);

      bodyLiftGroup.add(magGroup);

      return {
        ...m,
        id: idx + 1,
        active: false,
        capturedFlagId: null,
        worldX: 0,
        worldY: m.y,
        worldZ: 0,
        visual: { group: magGroup, collarMat, cone, coneMat, discRing, discRingMat, labelSprite },
      };
    });

    const trailMaxPts = 1200;
    const trailPositions = new Float32Array(trailMaxPts * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
    trailGeo.setDrawRange(0, 0);
    const trailMat = new THREE.LineBasicMaterial({
      color: team === 'purple' ? 0x5c7cfa : 0xfb923c,
      transparent: true,
      opacity: 0.85,
    });
    const trailLine = new THREE.Line(trailGeo, trailMat);
    this.trailsGroup.add(trailLine);

    robotGroup.position.set(spawnArea.spawnX, 0, spawnArea.spawnZ);
    robotGroup.rotation.y = spawnArea.spawnYaw;
    this.robotsGroup.add(robotGroup);

    this.robots.push({
      id,
      shortName,
      name: fullName,
      team,
      enabled: true,
      profile,
      controlSource: 'idle',
      manualSourceOverride: null,
      fieldCentric: this.fieldCentric,
      spawn: { x: spawnArea.spawnX, z: spawnArea.spawnZ, yaw: spawnArea.spawnYaw },
      x: spawnArea.spawnX,
      z: spawnArea.spawnZ,
      yaw: spawnArea.spawnYaw,
      vx: 0,
      vz: 0,
      omega: 0,
      ax: 0,
      az: 0,
      liftY: 0,
      selectedMagnetIdx: 0,
      magnetRange: this.physics.magnetSettings.captureRadius,
      magnets,
      baseSegments: analyzed.baseSegments,
      stemSegments: analyzed.stemSegments,
      localBounds: {
        minX: bb.min.x,
        maxX: bb.max.x,
        minZ: bb.min.z,
        maxZ: bb.max.z,
        maxY: bb.max.y,
      },
      outerRadius: Math.max(analyzed.size.x, analyzed.size.z) * 0.47,
      inspection: analyzed.inspection,
      omniWheels,
      mesh: robotGroup,
      bodyLiftGroup,
      focusRing,
      distanceTraveled: 0,
      trail: { line: trailLine, positions: trailPositions, count: 0, lastX: spawnArea.spawnX, lastZ: spawnArea.spawnZ },
      controlInput: { forward: 0, strafe: 0, turn: 0, boost: 1.0 },
    });
  }

  _createRobotNameSprite(label, team) {
    const cnv = document.createElement('canvas');
    cnv.width = 192;
    cnv.height = 56;
    const ctx = cnv.getContext('2d');

    ctx.fillStyle = 'rgba(11, 17, 48, 0.86)';
    ctx.beginPath();
    ctx.roundRect(8, 8, 176, 40, 20);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = team === 'purple' ? '#4c6ef5' : '#f97316';
    ctx.stroke();

    ctx.fillStyle = '#f1f5f9';
    ctx.font = '600 22px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 96, 29);

    const tex = new THREE.CanvasTexture(cnv);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(0.22, 0.064, 1);
    return sp;
  }

  _createNumberSprite(text) {
    const cnv = document.createElement('canvas');
    cnv.width = 64;
    cnv.height = 64;
    const ctx = cnv.getContext('2d');
    ctx.fillStyle = 'rgba(11, 17, 48, 0.88)';
    ctx.beginPath();
    ctx.arc(32, 32, 25, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#62e0ff';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 32, 33);

    const tex = new THREE.CanvasTexture(cnv);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(0.036, 0.036, 1);
    return sp;
  }

  _renderQuickRobotGrid() {
    const grid = document.getElementById('robot-quick-grid');
    if (!grid) return;

    grid.innerHTML = this.robots
      .map((r) => {
        const isActive = r.id === this.focusRobotId;
        const stepCount = this.traj.getRobotSteps(r.id).length;
        const teamShort = r.team === 'purple' ? 'Bleu' : 'Orange';
        const showBadge = this.rightTab === 'traj' || stepCount > 0;
        return `
          <button type="button" class="rq-btn ${isActive ? 'active' : ''}" data-robot-id="${r.id}"
                  title="Sélectionner ${r.name}">
            <span class="rq-left">
              <i class="rq-dot ${r.team}"></i>
              <span class="rq-name">${r.shortName} · ${teamShort}</span>
            </span>
            ${showBadge ? `<span class="rq-count">${stepCount} pt${stepCount > 1 ? 's' : ''}</span>` : ''}
          </button>`;
      })
      .join('');

    grid.querySelectorAll('.rq-btn').forEach((btn) => {
      btn.addEventListener('click', () => this.setPilotedRobot(btn.dataset.robotId));
    });
  }

  _renderRobotRoster() {
    const roster = document.getElementById('robot-roster');
    if (!roster) return;

    roster.innerHTML = this.robots
      .map((r) => {
        const isActive = r.id === this.focusRobotId;
        const teamLabel = r.team === 'purple' ? 'Équipe Bleue' : 'Équipe Orange';
        const modeVal = isActive ? 'pilot' : (r.manualSourceOverride || (this.othersUseAI ? 'ai' : 'idle'));

        return `
          <div class="robot-row ${isActive ? 'active' : ''}" data-robot-id="${r.id}">
            <span class="team-bar ${r.team}"></span>
            <div>
              <div class="robot-name">${r.shortName}</div>
              <div class="robot-sub">${teamLabel}</div>
            </div>
            ${
              isActive
                ? `<span class="pilot-tag">Piloté</span>`
                : `<select class="select roster-mode" data-robot-id="${r.id}" title="Comportement hors autonome">
                     <option value="pilot">Piloter</option>
                     <option value="idle" ${modeVal === 'idle' ? 'selected' : ''}>Attente</option>
                     <option value="ai" ${modeVal === 'ai' ? 'selected' : ''}>IA auto</option>
                     <option value="kb2" ${modeVal === 'kb2' ? 'selected' : ''}>Clavier J2</option>
                     <option value="gp1" ${modeVal === 'gp1' ? 'selected' : ''}>Manette 2</option>
                   </select>`
            }
          </div>`;
      })
      .join('');

    roster.querySelectorAll('.robot-row').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.tagName === 'SELECT') return;
        this.setPilotedRobot(row.dataset.robotId);
      });
    });

    roster.querySelectorAll('.roster-mode').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        e.stopPropagation();
        const rid = sel.dataset.robotId;
        const val = sel.value;
        sel.blur();
        if (val === 'pilot') {
          this.setPilotedRobot(rid);
          return;
        }
        const rob = this.robots.find((x) => x.id === rid);
        if (!rob) return;
        if (val === 'ai') {
          const active = this.robots.find((x) => x.id === this.focusRobotId);
          rob.manualSourceOverride = active && rob.team === active.team ? 'ai_balanced' : 'ai_aggressive';
        } else if (val === 'idle') {
          rob.manualSourceOverride = this.othersUseAI ? 'idle' : null;
        } else {
          rob.manualSourceOverride = val;
        }
        this._applyPilotAssignments();
      });
    });

    const chip = document.getElementById('magnet-robot-chip');
    const active = this.robots.find((r) => r.id === this.focusRobotId);
    if (chip && active) {
      chip.textContent = active.name;
    }
  }

  // =========================================================================
  // PANNEAU ÉDITEUR & HISTORIQUE DES TRAJECTOIRES AUTONOMES (45s)
  // =========================================================================

  _renderTrajectoryPanel() {
    // 1. Sélecteur des stratégies sauvegardées
    const stratSel = document.getElementById('select-strategy');
    if (stratSel) {
      stratSel.innerHTML = this.traj.strategies
        .map((s) => `<option value="${s.id}">${s.name}</option>`)
        .join('');
      stratSel.value = this.traj.activeStrategyId;
    }

    const focus = this.robots.find((r) => r.id === this.focusRobotId) || this.robots[0];
    if (!focus) return;

    this._syncPoseInputsFromRobot(focus, false);
    this._updateTrajectoryTimingHeader();

    // 2. Liste chronologique des mouvements du robot sélectionné
    const listEl = document.getElementById('traj-steps-list');
    if (!listEl) return;

    const steps = this.traj.getRobotSteps(focus.id);
    if (steps.length === 0) {
      listEl.innerHTML = `
        <div class="empty-steps">
          Aucun mouvement enregistré pour <strong>${focus.name}</strong>.<br/>
          Déplacez et orientez le robot sur le terrain puis cliquez sur <strong>+ Sauvegarder (P)</strong>.
        </div>`;
      return;
    }

    const timing = this.traj.estimateTiming(focus);
    const runningIdx = this.traj.getActivePlaybackStepIndex(focus.id);

    listEl.innerHTML = steps
      .map((st, idx) => {
        const tm = timing.stepTimings[idx];
        const isSel = idx === this.traj.selectedStepIdx;
        const isRun = idx === runningIdx;
        const customSummary =
          Array.isArray(st.customMagnets) && st.customMagnets.some(Boolean)
            ? 'Aimants ' + st.customMagnets.map((on, k) => (on ? k + 1 : null)).filter(Boolean).join(',')
            : 'Aimants ciblés';

        return `
          <div class="step-item ${isSel ? 'selected' : ''} ${isRun ? 'running' : ''}" data-step-idx="${idx}">
            <div class="step-top">
              <span class="step-num">${idx + 1}</span>
              <span class="step-title" title="${st.label}">${st.label}</span>
              <span class="step-time ${tm.overTime ? 'over' : ''}">t ≈ ${tm.cumTime.toFixed(1)}s</span>
            </div>
            <div class="step-coords">
              <span>X ${st.x >= 0 ? '+' : ''}${st.x.toFixed(2)}m · Z ${st.z >= 0 ? '+' : ''}${st.z.toFixed(2)}m · ${st.yawDeg}°</span>
              <span>${tm.dist.toFixed(2)} m</span>
            </div>
            ${tm.hitsObstacle ? `<div class="step-warn">Traverse le tube PVC central (passez par Z = ±1.70 m)</div>` : ''}
            <div class="step-controls">
              <select class="select step-action-sel" data-step-idx="${idx}" title="Action des électro-aimants">
                <option value="arm_all" ${st.magnetAction === 'arm_all' ? 'selected' : ''}>Collecter (7)</option>
                <option value="drop_all" ${st.magnetAction === 'drop_all' ? 'selected' : ''}>Lâcher tout</option>
                <option value="keep" ${st.magnetAction === 'keep' ? 'selected' : ''}>Conserver</option>
                <option value="custom" ${st.magnetAction === 'custom' ? 'selected' : ''}>${customSummary}</option>
              </select>
              <select class="select step-speed-sel" data-step-idx="${idx}" title="Vitesse sur ce segment">
                <option value="50" ${st.speedPct <= 55 ? 'selected' : ''}>50%</option>
                <option value="75" ${st.speedPct > 55 && st.speedPct <= 80 ? 'selected' : ''}>75%</option>
                <option value="90" ${st.speedPct > 80 && st.speedPct <= 95 ? 'selected' : ''}>90%</option>
                <option value="100" ${st.speedPct > 95 && st.speedPct <= 110 ? 'selected' : ''}>100%</option>
                <option value="120" ${st.speedPct > 110 ? 'selected' : ''}>120%</option>
              </select>
              <div class="step-mini-btns">
                <button type="button" class="sbtn btn-step-upd" data-step-idx="${idx}" title="Remplacer par la position actuelle du robot">Maj</button>
                <button type="button" class="sbtn btn-step-up" data-step-idx="${idx}" title="Monter">↑</button>
                <button type="button" class="sbtn btn-step-dn" data-step-idx="${idx}" title="Descendre">↓</button>
                <button type="button" class="sbtn del btn-step-del" data-step-idx="${idx}" title="Supprimer cette étape">✕</button>
              </div>
            </div>
          </div>`;
      })
      .join('');

    // Clic sur une carte d'étape -> prévisualise le robot à cette position/orientation !
    listEl.querySelectorAll('.step-item').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (['SELECT', 'BUTTON', 'OPTION'].includes(e.target.tagName)) return;
        const idx = parseInt(card.dataset.stepIdx, 10);
        this.traj.selectedStepIdx = idx;
        if (!this.traj.playbackActive) {
          const st = steps[idx];
          if (st) {
            focus.x = st.x;
            focus.z = st.z;
            focus.yaw = degToRad(st.yawDeg || 0);
            focus.vx = 0;
            focus.vz = 0;
            focus.omega = 0;
            if (st.magnetAction === 'arm_all') focus.magnets.forEach((m) => { m.active = true; });
            else if (st.magnetAction === 'drop_all') focus.magnets.forEach((m) => { m.active = false; });
            else if (st.magnetAction === 'custom' && Array.isArray(st.customMagnets)) {
              focus.magnets.forEach((m, k) => { m.active = !!st.customMagnets[k]; });
            }
            this._renderMagnetDiagram();
          }
        }
        this.traj.rebuild3DPathVisuals(this.robots, this.focusRobotId);
        this._renderTrajectoryPanel();
      });
    });

    listEl.querySelectorAll('.step-action-sel').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        e.stopPropagation();
        const idx = parseInt(sel.dataset.stepIdx, 10);
        if (steps[idx]) {
          steps[idx].magnetAction = sel.value;
          if (sel.value === 'drop_all') steps[idx].waitSec = 0.25;
          this.traj.saveToStorage();
          this.traj.rebuild3DPathVisuals(this.robots, this.focusRobotId);
          this._renderTrajectoryPanel();
        }
      });
    });

    listEl.querySelectorAll('.step-speed-sel').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        e.stopPropagation();
        const idx = parseInt(sel.dataset.stepIdx, 10);
        if (steps[idx]) {
          steps[idx].speedPct = parseInt(sel.value, 10);
          this.traj.saveToStorage();
          this._updateTrajectoryTimingHeader();
          this._renderTrajectoryPanel();
        }
      });
    });

    listEl.querySelectorAll('.btn-step-upd').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.stepIdx, 10);
        this.traj.updateStepFromRobotPose(focus, idx);
      });
    });

    listEl.querySelectorAll('.btn-step-up').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.traj.moveStepOrder(focus.id, parseInt(btn.dataset.stepIdx, 10), -1);
      });
    });

    listEl.querySelectorAll('.btn-step-dn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.traj.moveStepOrder(focus.id, parseInt(btn.dataset.stepIdx, 10), +1);
      });
    });

    listEl.querySelectorAll('.btn-step-del').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.traj.deleteStep(focus.id, parseInt(btn.dataset.stepIdx, 10));
      });
    });
  }

  _updateTrajectoryTimingHeader() {
    const focus = this.robots.find((r) => r.id === this.focusRobotId) || this.robots[0];
    if (!focus) return;
    const timing = this.traj.estimateTiming(focus);
    const sumEl = document.getElementById('traj-time-summary');
    const barEl = document.getElementById('traj-time-bar');
    if (sumEl) {
      sumEl.textContent = `${timing.totalTime.toFixed(1)} s / 45.0 s · ${timing.totalDist.toFixed(1)} m`;
      sumEl.style.color = timing.totalTime > 45.0 ? '#fca5a5' : 'var(--cyan)';
    }
    if (barEl) {
      const pct = Math.min(100, (timing.totalTime / 45.0) * 100);
      barEl.style.width = `${pct.toFixed(1)}%`;
      barEl.classList.toggle('over', timing.totalTime > 45.0);
    }
  }

  _highlightRunningStepInDOM() {
    const focus = this.robots.find((r) => r.id === this.focusRobotId) || this.robots[0];
    if (!focus) return;
    const runIdx = this.traj.getActivePlaybackStepIndex(focus.id);
    if (runIdx === this._lastHighlightedPlaybackStep) return;
    this._lastHighlightedPlaybackStep = runIdx;

    const cards = document.querySelectorAll('#traj-steps-list .step-item');
    cards.forEach((c) => {
      const idx = parseInt(c.dataset.stepIdx, 10);
      c.classList.toggle('running', idx === runIdx);
    });
  }

  _syncPoseInputsFromRobot(robot, force = false) {
    if (!robot) return;
    const elX = document.getElementById('pose-x');
    const elZ = document.getElementById('pose-z');
    const elY = document.getElementById('pose-yaw');
    const active = document.activeElement;
    if (elX && (force || active !== elX)) elX.value = robot.x.toFixed(2);
    if (elZ && (force || active !== elZ)) elZ.value = robot.z.toFixed(2);
    if (elY && (force || active !== elY)) elY.value = radToDeg(robot.yaw);
  }

  _recordCurrentWaypointFromUI() {
    const focus = this.robots.find((r) => r.id === this.focusRobotId) || this.robots[0];
    if (!focus) return;
    const sel = document.getElementById('pose-mag-action')?.value || 'auto';
    const override = sel === 'auto' ? null : sel;
    this.traj.recordRobotPose(focus, override);
    const listEl = document.getElementById('traj-steps-list');
    if (listEl) listEl.scrollTop = listEl.scrollHeight;
  }

  startAutonomous45sTest() {
    const hasAnyStep = this.robots.some((r) => this.traj.hasTrajectoryFor(r.id));
    if (!hasAnyStep) {
      this._showBanner('Aucun mouvement enregistré : déplacez un robot puis cliquez sur + Sauvegarder (P) avant de tester les 45s.', false);
      return;
    }
    const modeSel = document.getElementById('select-game-mode');
    if (modeSel) modeSel.value = 'match';
    this.resetMatchState();
    this.autoTestOnly45s = true;
    this.traj.startPlayback(this.robots);
    this.match.start();
    this._highlightRunningStepInDOM();
  }

  resetMatchState() {
    const gameMode = document.getElementById('select-game-mode')?.value || 'practice';
    this.traj.stopPlayback();
    this.autoTestOnly45s = false;
    this._lastHighlightedPlaybackStep = -2;

    this.match.reset(gameMode);
    this.botAI.reset();
    this.physics.pinningTimer = 0;
    this.physics.pinningAlert = false;

    this._spawnFlags(gameMode === 'tiebreaker');

    for (const r of this.robots) {
      r.x = r.spawn.x;
      r.z = r.spawn.z;
      r.yaw = r.spawn.yaw;
      r.vx = 0;
      r.vz = 0;
      r.omega = 0;
      r.distanceTraveled = 0;
      for (const m of r.magnets) {
        m.active = false;
        m.capturedFlagId = null;
      }
      r.trail.count = 0;
      r.trail.lastX = r.x;
      r.trail.lastZ = r.z;
      r.trail.line.geometry.setDrawRange(0, 0);
    }

    this._hideBanner();
    const startBtn = document.getElementById('btn-match-start');
    if (startBtn) startBtn.textContent = 'Lancer';
    this._renderMagnetDiagram();
    this._highlightRunningStepInDOM();
  }

  _initInputs() {
    this.inputs = new InputController({
      onSwitchFocusRobot: () => this.switchNextRobot(),
      onSelectCamera: (camMode) => this.setCameraMode(camMode),
      onCycleCamera: () => {
        const order = ['iso', 'top', 'side_purple', 'side_orange', 'side_left', 'side_right', 'chase'];
        const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
        this.setCameraMode(next);
      },
      onRecordWaypoint: () => {
        if (this.rightTab === 'traj' && !this.traj.playbackActive) {
          this._recordCurrentWaypointFromUI();
        }
      },
      onToggleMagnet: (kbSource, magIdx) => {
        const r = this._resolveKeyboardTargetRobot(kbSource);
        if (!r || !r.magnets[magIdx]) return;
        r.selectedMagnetIdx = magIdx;
        r.magnets[magIdx].active = !r.magnets[magIdx].active;
        this._renderMagnetDiagram();
      },
      onSetAllMagnets: (kbSource, active) => {
        const r = this._resolveKeyboardTargetRobot(kbSource);
        if (!r) return;
        for (const m of r.magnets) m.active = active;
        this._renderMagnetDiagram();
      },
      onToggleSelectedMagnet: (kbSource) => {
        const r = this._resolveKeyboardTargetRobot(kbSource);
        if (!r) return;
        const m = r.magnets[r.selectedMagnetIdx || 0];
        if (m) m.active = !m.active;
        this._renderMagnetDiagram();
      },
      onStepSelectedMagnet: (kbSource, delta) => {
        const r = this._resolveKeyboardTargetRobot(kbSource);
        if (!r || r.magnets.length === 0) return;
        r.selectedMagnetIdx = (r.selectedMagnetIdx + delta + r.magnets.length) % r.magnets.length;
        this._renderMagnetDiagram();
      },
      onRobotStepMagnet: (robotId, delta) => {
        const r = this.robots.find((x) => x.id === robotId);
        if (!r || r.magnets.length === 0) return;
        r.selectedMagnetIdx = (r.selectedMagnetIdx + delta + r.magnets.length) % r.magnets.length;
        this._renderMagnetDiagram();
      },
      onRobotToggleSelectedMagnet: (robotId) => {
        const r = this.robots.find((x) => x.id === robotId);
        if (!r) return;
        const m = r.magnets[r.selectedMagnetIdx || 0];
        if (m) m.active = !m.active;
        this._renderMagnetDiagram();
      },
      onRobotSetAllMagnets: (robotId, active) => {
        const r = this.robots.find((x) => x.id === robotId);
        if (!r) return;
        r.magnets.forEach((m) => { m.active = active; });
        this._renderMagnetDiagram();
      },
      onGamepadChange: (pads) => {
        const el = document.getElementById('telem-gamepad');
        if (!el) return;
        el.textContent = pads.length > 0 ? `${pads.length} active` : '—';
      },
    });
  }

  _resolveKeyboardTargetRobot(kbSource) {
    if (kbSource === 'kb1') {
      return this.robots.find((r) => r.id === this.focusRobotId) || this.robots[0];
    }
    if (kbSource === 'kb2') {
      return this.robots.find((r) => r.controlSource === 'kb2') || this.robots[1];
    }
    return this.robots[0];
  }

  _animate() {
    requestAnimationFrame(() => this._animate());

    const dt = Math.min(this.clock.getDelta(), 0.05);

    // Fin automatique à t = 45.0 s pour l'exécution des trajectoires autonomes
    if (this.traj.playbackActive && this.match.running && this.match.elapsedTime >= MATCH_RULES.AUTO_DURATION) {
      this.traj.stopPlayback();
      this._highlightRunningStepInDOM();
      if (this.autoTestOnly45s) {
        this.match.pause();
        this.autoTestOnly45s = false;
        const sp = this.match.score.purple.total;
        const so = this.match.score.orange.total;
        this._showBanner(`Fin des 45s d'Autonome — Score atteint : Bleu ${sp} pts · Orange ${so} pts`, true);
      }
    }

    // Vecteur avant horizontal de la caméra active (pour pilotage référentiel terrain intuitif quel que soit l'angle de vue)
    this.camera.getWorldDirection(this._camDirVec);
    let camFx = this._camDirVec.x;
    let camFz = this._camDirVec.z;
    const camHoriz = Math.hypot(camFx, camFz);
    if (camHoriz > 0.04) {
      camFx /= camHoriz;
      camFz /= camHoriz;
    } else {
      camFx = 1;
      camFz = 0;
    }

    for (const r of this.robots) {
      r.fieldCentric = this.fieldCentric;
      r.camFwdX = camFx;
      r.camFwdZ = camFz;
      r.magnetRange = this.physics.magnetSettings.captureRadius;

      // Priorité à l'exécution de la trajectoire programmée si la lecture 45s est active
      if (this.traj.playbackActive && this.traj.hasTrajectoryFor(r.id)) {
        r.controlInput = this.traj.computePlaybackControl(dt, r);
        continue;
      }

      const src = r.controlSource;
      if (src === 'ai_balanced' || src === 'ai_aggressive') {
        const strat = src === 'ai_aggressive' ? 'aggressive' : 'balanced';
        r.controlInput = this.botAI.computeControl(dt, r, this.robots, this.flags, this.match, strat);
      } else if (src === 'idle') {
        r.controlInput = { forward: 0, strafe: 0, turn: 0, boost: 1.0 };
      } else {
        r.controlInput = this.inputs.sampleControl(src, r.id);
      }
    }

    const prevPos = this.robots.map((r) => ({ x: r.x, z: r.z }));
    this.physics.step(dt, this.robots, this.flags);
    this.match.update(dt, this.robots, this.flags);

    this._sync3DScene(prevPos);
    this._updateCamera(dt);

    if (this.orbit.enabled) {
      this.orbit.update();
    }
    this.renderer.render(this.scene, this.camera);

    this._uiTick += dt;
    if (this._uiTick >= 0.065) {
      this._uiTick = 0;
      this._updateHUD();
    }
  }

  _sync3DScene(prevPos) {
    const capRad = this.physics.magnetSettings.captureRadius;

    this.robots.forEach((r, idx) => {
      r.mesh.position.set(r.x, 0, r.z);
      r.mesh.rotation.y = r.yaw;
      r.focusRing.visible = r.id === this.focusRobotId;

      const stepDist = Math.hypot(r.x - prevPos[idx].x, r.z - prevPos[idx].z);
      r.distanceTraveled += stepDist;

      if (this.showTrails && Math.hypot(r.x - r.trail.lastX, r.z - r.trail.lastZ) > 0.03) {
        const maxPts = r.trail.positions.length / 3;
        if (r.trail.count < maxPts) {
          const base = r.trail.count * 3;
          r.trail.positions[base] = r.x;
          r.trail.positions[base + 1] = 0.006;
          r.trail.positions[base + 2] = r.z;
          r.trail.count++;
          r.trail.line.geometry.attributes.position.needsUpdate = true;
          r.trail.line.geometry.setDrawRange(0, r.trail.count);
        }
        r.trail.lastX = r.x;
        r.trail.lastZ = r.z;
      }
      r.trail.line.visible = this.showTrails;

      for (const w of r.omniWheels) {
        if (w.spinner) {
          w.spinner.rotation.z = w.spinAngle || 0;
        }
      }

      const isFocused = r.id === this.focusRobotId;
      for (const m of r.magnets) {
        const vis = m.visual;
        const isLocked = m.capturedFlagId !== null;
        vis.labelSprite.visible = isFocused;

        if (isLocked) {
          vis.collarMat.color.setHex(0x10b981);
          vis.coneMat.color.setHex(0x10b981);
          vis.discRingMat.color.setHex(0x10b981);
        } else if (m.active) {
          vis.collarMat.color.setHex(0x62e0ff);
          vis.coneMat.color.setHex(0x62e0ff);
          vis.discRingMat.color.setHex(0x62e0ff);
        } else {
          vis.collarMat.color.setHex(0x475569);
        }

        const showField = this.showMagnetCones && m.active;
        vis.cone.visible = showField;
        vis.discRing.visible = showField;
        if (showField) {
          const coneH = 0.025;
          vis.cone.scale.set(capRad, coneH, capRad);
          vis.cone.position.y = -coneH * 0.5;
          vis.discRing.scale.set(capRad, 1, capRad);
          vis.discRing.position.y = -coneH;
        }
      }
    });

    const focus = this.robots.find((r) => r.id === this.focusRobotId) || this.robots[0];
    const inTrajView = this.rightTab === 'traj' || this.traj.playbackActive;
    this.traj.visualGroup.visible = inTrajView;
    this.traj.interactiveMode = this.useMouseGizmo && this.rightTab === 'traj';
    this.traj.syncGizmoToRobot(focus, this.traj.interactiveMode);

    for (const fl of this.flags) {
      fl.mesh.position.set(fl.x, fl.y, fl.z);
      fl.mesh.rotation.x = fl.tiltX || 0;
      fl.mesh.rotation.z = fl.tiltZ || 0;
    }
  }

  setCameraMode(mode, keepDriverFlag = false) {
    if (!keepDriverFlag) {
      this._mobileDriverView = false;
    }
    this.cameraMode = mode;
    document.querySelectorAll('#camera-buttons .seg').forEach((b) => {
      b.classList.toggle('active', b.dataset.cam === mode);
    });

    const mobCamBtn = document.getElementById('mob-btn-cam');
    if (mobCamBtn) {
      const camNames = {
        iso: '3D',
        chase: 'Suivi',
        top: 'Dessus',
        side_purple: this._mobileDriverView ? 'Pilote' : 'Côté bleu',
        side_orange: this._mobileDriverView ? 'Pilote' : 'Côté orange',
        side_left: 'Gauche',
        side_right: 'Droite',
      };
      mobCamBtn.textContent = `Vue : ${camNames[mode] || '3D'}`;
    }

    this.camera.up.set(0, 1, 0);

    const presets = {
      iso:         { pos: new THREE.Vector3(0.0, 4.45, 4.35),   target: new THREE.Vector3(0, 0.10, 0) },
      top:         { pos: new THREE.Vector3(-0.004, 5.55, 0.0), target: new THREE.Vector3(0, 0.00, 0) },
      side_purple: { pos: new THREE.Vector3(-4.55, 1.55, 0.0),  target: new THREE.Vector3(0, 0.12, 0) },
      side_orange: { pos: new THREE.Vector3(4.55, 1.55, 0.0),   target: new THREE.Vector3(0, 0.12, 0) },
      side_left:   { pos: new THREE.Vector3(0.0, 1.55, 4.55),   target: new THREE.Vector3(0, 0.12, 0) },
      side_right:  { pos: new THREE.Vector3(0.0, 1.55, -4.55),  target: new THREE.Vector3(0, 0.12, 0) },
    };

    if (presets[mode]) {
      this.orbit.enabled = true;
      this.camGlide = {
        toPos: presets[mode].pos,
        toTarget: presets[mode].target,
        remaining: 0.24,
      };
    } else {
      this.camGlide = null;
      this.orbit.enabled = false;
    }
  }

  _updateCamera(dt) {
    if (this.camGlide) {
      const alpha = Math.min(1, dt * 16);
      this.camera.position.lerp(this.camGlide.toPos, alpha);
      this.orbit.target.lerp(this.camGlide.toTarget, alpha);
      this.camGlide.remaining -= dt;
      if (this.camGlide.remaining <= 0 || this.camera.position.distanceTo(this.camGlide.toPos) < 0.01) {
        this.camera.position.copy(this.camGlide.toPos);
        this.orbit.target.copy(this.camGlide.toTarget);
        this.camGlide = null;
      }
      return;
    }

    const focus = this.robots.find((r) => r.id === this.focusRobotId) || this.robots[0];
    if (!focus) return;

    if (this.cameraMode === 'chase') {
      const c = Math.cos(focus.yaw);
      const s = Math.sin(focus.yaw);
      const desiredPos = new THREE.Vector3(
        focus.x - c * 1.15,
        0.92,
        focus.z + s * 1.15
      );
      const lookTarget = new THREE.Vector3(
        focus.x + c * 0.65,
        0.18,
        focus.z - s * 0.65
      );
      this.camera.position.lerp(desiredPos, 1 - Math.exp(-8 * dt));
      this.camera.lookAt(lookTarget);
    }
  }

  _updateHUD() {
    const sp = this.match.score.purple;
    const so = this.match.score.orange;
    document.getElementById('score-purple').textContent = sp.total;
    document.getElementById('score-orange').textContent = so.total;

    const t = this.match.timeRemaining;
    const mins = Math.floor(t / 60);
    const secs = t - mins * 60;
    document.getElementById('match-timer').textContent =
      `${String(mins).padStart(2, '0')}:${secs < 10 ? '0' : ''}${secs.toFixed(1)}`;

    const badge = document.getElementById('match-phase-badge');
    if (this.match.phase === 'AUTONOMOUS') {
      badge.textContent = 'Autonome · 45s';
      badge.className = 'phase auto';
    } else if (this.match.phase === 'TELEOP') {
      badge.textContent = this.match.mode === 'tiebreaker' ? 'Golden Flag' : 'Téléopéré';
      badge.className = 'phase teleop';
    } else if (this.match.phase === 'FINISHED') {
      badge.textContent = 'Terminé';
      badge.className = 'phase finished';
    } else if (this.match.phase === 'PRACTICE') {
      badge.textContent = 'Libre';
      badge.className = 'phase';
    } else {
      badge.textContent = 'Prêt';
      badge.className = 'phase';
    }

    const startBtn = document.getElementById('btn-match-start');
    if (startBtn) {
      startBtn.textContent = this.match.running ? 'Pause' : 'Lancer';
    }

    // Synchronisation du HUD Smartphone dédié
    const mobScoreP = document.getElementById('mob-score-purple');
    const mobScoreO = document.getElementById('mob-score-orange');
    if (mobScoreP) mobScoreP.textContent = sp.total;
    if (mobScoreO) mobScoreO.textContent = so.total;

    const mobTimer = document.getElementById('mob-timer');
    if (mobTimer) {
      const wholeSec = Math.floor(t);
      const mMin = Math.floor(wholeSec / 60);
      const mSec = wholeSec % 60;
      mobTimer.textContent = `${String(mMin).padStart(2, '0')}:${String(mSec).padStart(2, '0')}`;
    }
    const mobPhase = document.getElementById('mob-phase');
    if (mobPhase) {
      mobPhase.textContent = badge.textContent;
      mobPhase.className = `mob-phase ${this.match.phase === 'AUTONOMOUS' ? 'auto' : this.match.phase === 'TELEOP' ? 'teleop' : ''}`;
    }
    const mobStart = document.getElementById('mob-btn-start');
    if (mobStart) {
      mobStart.textContent = this.match.running ? '⏸' : '▶';
    }

    if (this.match.winnerMessage) {
      this._showBanner(this.match.winnerMessage, true);
    } else if (this.physics.pinningAlert) {
      this._showBanner('Règle R-04 : contact prolongé (> 5 s), dégagez le robot adverse.', false);
    } else if (!this.autoTestOnly45s && this.match.running) {
      this._hideBanner();
    }

    const zonesContainer = document.getElementById('zones-status-list');
    if (zonesContainer) {
      zonesContainer.innerHTML = Object.values(this.match.zoneStats)
        .map((z) => {
          const cls = `zone-chip ${z.team} ${z.saturated ? 'saturated' : ''}`;
          const labelCount = z.saturated ? `${z.totalPresent}/3 !` : `${z.counted}/3`;
          return `<div class="${cls}"><span>${z.label}</span><span class="zone-count">${labelCount}</span></div>`;
        })
        .join('');
    }

    const focus = this.robots.find((r) => r.id === this.focusRobotId) || this.robots[0];
    if (focus) {
      const speed = Math.hypot(focus.vx, focus.vz);
      const held = focus.magnets.filter((m) => m.capturedFlagId !== null).length;
      document.getElementById('telem-robot-name').textContent = focus.name;
      document.getElementById('telem-speed').textContent = `${speed.toFixed(2)} m/s`;
      document.getElementById('telem-distance').textContent = `${focus.distanceTraveled.toFixed(2)} m`;
      document.getElementById('telem-held').textContent = `${held} / ${focus.magnets.length}`;

      const mobName = document.getElementById('mob-robot-name');
      if (mobName) mobName.textContent = focus.shortName;
      const mobDot = document.getElementById('mob-robot-dot');
      if (mobDot) mobDot.className = `rq-dot ${focus.team}`;
      const mobHeld = document.getElementById('mob-held-badge');
      if (mobHeld) {
        mobHeld.textContent = `${held}/${focus.magnets.length}`;
        mobHeld.classList.toggle('carrying', held > 0);
      }

      this._syncMagnetButtonsState(focus);
      this._syncPoseInputsFromRobot(focus, false);
      this._highlightRunningStepInDOM();
    }
  }

  _showBanner(msg, isVictory) {
    const el = document.getElementById('alert-banner');
    if (!el) return;
    el.textContent = msg;
    el.className = `alert-banner ${isVictory ? 'victory' : ''}`;
  }

  _hideBanner() {
    const el = document.getElementById('alert-banner');
    if (el) el.className = 'alert-banner hidden';
  }

  _renderMagnetDiagram() {
    const box = document.getElementById('magnet-slots-visual');
    const focus = this.robots.find((r) => r.id === this.focusRobotId) || this.robots[0];
    if (!box || !focus) return;

    const chip = document.getElementById('magnet-robot-chip');
    if (chip) chip.textContent = focus.name;

    const b = focus.localBounds;
    const spanX = Math.max(0.32, b.maxX - b.minX);
    const spanZ = Math.max(0.32, b.maxZ - b.minZ);
    const midX = (b.minX + b.maxX) * 0.5;
    const midZ = (b.minZ + b.maxZ) * 0.5;

    let html = '<div class="chassis-outline"></div>';
    focus.magnets.forEach((m, idx) => {
      const normX = (m.x - midX) / (spanX * 0.62);
      const normZ = (m.z - midZ) / (spanZ * 0.62);
      const topPct = Math.max(13, Math.min(87, 50 - normX * 36));
      const leftPct = Math.max(13, Math.min(87, 50 + normZ * 36));

      html += `
        <button class="mag-slot-btn" data-mag-idx="${idx}"
                style="top:${topPct.toFixed(1)}%; left:${leftPct.toFixed(1)}%;"
                title="${m.label || 'Aimant ' + (idx + 1)} (Touche ${idx + 1})">
          ${idx + 1}
          <span class="mag-flag-pip hidden"></span>
        </button>`;
    });

    box.innerHTML = html;
    box.querySelectorAll('.mag-slot-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.magIdx, 10);
        focus.selectedMagnetIdx = idx;
        focus.magnets[idx].active = !focus.magnets[idx].active;
        this._syncMagnetButtonsState(focus);
      });
    });

    // Barre mobile des 7 électro-aimants (activation individuelle 1..7 au toucher instantané)
    const mobPills = document.getElementById('mob-magnet-pills');
    if (mobPills) {
      mobPills.innerHTML = focus.magnets
        .map(
          (m, idx) => `
            <button type="button" class="mob-mag-btn" data-mag-idx="${idx}" title="${m.label || 'Aimant ' + (idx + 1)}">
              ${idx + 1}
              <span class="mob-mag-pip hidden"></span>
            </button>`
        )
        .join('');
      mobPills.querySelectorAll('.mob-mag-btn').forEach((btn) => {
        btn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const idx = parseInt(btn.dataset.magIdx, 10);
          focus.selectedMagnetIdx = idx;
          focus.magnets[idx].active = !focus.magnets[idx].active;
          this._syncMagnetButtonsState(focus);
        });
      });
    }

    this._syncMagnetButtonsState(focus);
  }

  _syncMagnetButtonsState(focus) {
    const syncList = (selector, pipSelector) => {
      document.querySelectorAll(selector).forEach((btn) => {
        const idx = parseInt(btn.dataset.magIdx, 10);
        const m = focus.magnets[idx];
        if (!m) return;
        const lockedFlag = m.capturedFlagId !== null ? this.flags.find((f) => f.id === m.capturedFlagId) : null;

        btn.classList.toggle('selected', focus.selectedMagnetIdx === idx);
        btn.classList.toggle('armed', m.active && !lockedFlag);
        btn.classList.toggle('locked', !!lockedFlag);

        const pip = btn.querySelector(pipSelector);
        if (pip) {
          if (lockedFlag) {
            pip.classList.remove('hidden');
            pip.style.background = TEAM_COLORS[lockedFlag.team]?.css || '#fff';
          } else {
            pip.classList.add('hidden');
          }
        }
      });
    };

    syncList('#magnet-slots-visual .mag-slot-btn', '.mag-flag-pip');
    syncList('#mob-magnet-pills .mob-mag-btn', '.mob-mag-pip');
  }

  _populateProfileSelectors() {
    const opts = this.robotsConfig.profiles
      .map((p) => `<option value="${p.id}">${p.name}</option>`)
      .join('');

    for (const selId of ['select-model-all', 'cfg-profile-select']) {
      const el = document.getElementById(selId);
      if (!el) continue;
      const cur = el.value || this.selectedProfileId;
      el.innerHTML = opts;
      if (cur && this.robotsConfig.profiles.some((p) => p.id === cur)) {
        el.value = cur;
      }
    }
  }

  _bindUI() {
    document.getElementById('btn-match-start')?.addEventListener('click', () => {
      const wasReady = this.match.phase === 'READY' || this.match.phase === 'FINISHED';
      this.match.toggleStartPause();
      if (wasReady && this.match.running && this.match.mode === 'match' && this.runAutoInMatch) {
        this.autoTestOnly45s = false;
        this.traj.startPlayback(this.robots);
      }
    });
    document.getElementById('btn-match-reset')?.addEventListener('click', () => {
      this.resetMatchState();
    });
    document.getElementById('select-game-mode')?.addEventListener('change', () => {
      this.resetMatchState();
    });

    document.getElementById('btn-switch-robot')?.addEventListener('click', () => this.switchNextRobot());
    document.getElementById('btn-hud-switch')?.addEventListener('click', () => this.switchNextRobot());

    // Onglets panneau droit (Pilotage & Robots par défaut vs Trajectoire 45s)
    document.querySelectorAll('.right-tabs .rtab').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        this.rightTab = tabBtn.dataset.rtab;
        document.querySelectorAll('.right-tabs .rtab').forEach((b) =>
          b.classList.toggle('active', b.dataset.rtab === this.rightTab)
        );
        document.getElementById('rtab-pane-traj')?.classList.toggle('hidden', this.rightTab !== 'traj');
        document.getElementById('rtab-pane-config')?.classList.toggle('hidden', this.rightTab !== 'config');
        this._renderQuickRobotGrid();
        if (this.rightTab === 'traj') {
          this._renderTrajectoryPanel();
        }
      });
    });

    // Contrôles Éditeur de Trajectoire 45s
    document.getElementById('select-strategy')?.addEventListener('change', (e) => {
      this.traj.setActiveStrategy(e.target.value);
    });
    document.getElementById('btn-strat-new')?.addEventListener('click', () => {
      const nm = window.prompt('Nom de la nouvelle stratégie autonome (45s) :', `Stratégie #${this.traj.strategies.length + 1}`);
      if (nm !== null) this.traj.createNewStrategy(nm);
    });
    document.getElementById('btn-strat-dup')?.addEventListener('click', () => {
      this.traj.duplicateActiveStrategy();
    });
    document.getElementById('btn-strat-rename')?.addEventListener('click', () => {
      const cur = this.traj.getActiveStrategy();
      const nm = window.prompt('Renommer la stratégie :', cur?.name || '');
      if (nm !== null) this.traj.renameActiveStrategy(nm);
    });

    document.getElementById('btn-traj-test')?.addEventListener('click', () => {
      this.startAutonomous45sTest();
    });
    document.getElementById('btn-traj-stop')?.addEventListener('click', () => {
      this.resetMatchState();
    });
    document.getElementById('chk-auto-in-match')?.addEventListener('change', (e) => {
      this.runAutoInMatch = e.target.checked;
    });
    document.getElementById('chk-mouse-gizmo')?.addEventListener('change', (e) => {
      this.useMouseGizmo = e.target.checked;
    });

    // Champs numériques directs X, Z, Cap (°)
    const applyTypedPose = () => {
      const focus = this.robots.find((r) => r.id === this.focusRobotId) || this.robots[0];
      if (!focus || this.traj.playbackActive) return;
      const vx = parseFloat(document.getElementById('pose-x').value);
      const vz = parseFloat(document.getElementById('pose-z').value);
      const vy = parseFloat(document.getElementById('pose-yaw').value);
      if (!Number.isNaN(vx)) focus.x = Math.max(-1.85, Math.min(1.85, vx));
      if (!Number.isNaN(vz)) focus.z = Math.max(-1.85, Math.min(1.85, vz));
      if (!Number.isNaN(vy)) focus.yaw = degToRad(vy);
      focus.vx = 0;
      focus.vz = 0;
      focus.omega = 0;
    };
    ['pose-x', 'pose-z', 'pose-yaw'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', applyTypedPose);
    });

    document.getElementById('btn-add-waypoint')?.addEventListener('click', () => {
      this._recordCurrentWaypointFromUI();
    });

    document.getElementById('btn-traj-clear')?.addEventListener('click', () => {
      const focus = this.robots.find((r) => r.id === this.focusRobotId) || this.robots[0];
      if (focus) this.traj.clearRobotSteps(focus.id);
    });

    document.getElementById('btn-traj-export')?.addEventListener('click', () => {
      const strat = this.traj.getActiveStrategy();
      if (!strat) return;
      const blob = new Blob([this.traj.exportActiveStrategyJSON()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${strat.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    document.getElementById('input-traj-import')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        this.traj.importStrategyJSON(text);
      } catch (err) {
        this._showBanner(`Erreur import JSON : ${err.message}`, false);
      }
      e.target.value = '';
    });

    // Autres robots & Aimants
    document.getElementById('chk-others-ai')?.addEventListener('change', (e) => {
      this.othersUseAI = e.target.checked;
      for (const r of this.robots) r.manualSourceOverride = null;
      this._applyPilotAssignments();
      this._renderRobotRoster();
    });

    document.getElementById('btn-magnets-all-on')?.addEventListener('click', () => {
      const r = this.robots.find((x) => x.id === this.focusRobotId) || this.robots[0];
      if (r) r.magnets.forEach((m) => { m.active = true; });
      this._renderMagnetDiagram();
    });
    document.getElementById('btn-magnets-all-off')?.addEventListener('click', () => {
      const r = this.robots.find((x) => x.id === this.focusRobotId) || this.robots[0];
      if (r) r.magnets.forEach((m) => { m.active = false; });
      this._renderMagnetDiagram();
    });

    document.getElementById('slider-magnet-range')?.addEventListener('input', (e) => {
      const cm = parseFloat(e.target.value);
      this.physics.magnetSettings.captureRadius = cm / 100;
      document.getElementById('label-magnet-range').textContent = `${cm.toFixed(1)} cm`;
    });

    document.getElementById('slider-pull-speed')?.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      this.physics.magnetSettings.pullStiffness = val;
      const txt = val < 12 ? 'Doux' : val < 22 ? 'Rapide' : 'Instantané';
      document.getElementById('label-pull-speed').textContent = txt;
    });

    document.getElementById('chk-show-mag-cones')?.addEventListener('change', (e) => {
      this.showMagnetCones = e.target.checked;
    });
    document.getElementById('chk-detach-impact')?.addEventListener('change', (e) => {
      this.physics.magnetSettings.detachOnHardImpact = e.target.checked;
    });

    document.querySelectorAll('#camera-buttons .seg').forEach((btn) => {
      btn.addEventListener('click', () => this.setCameraMode(btn.dataset.cam));
    });
    this.canvas.addEventListener('pointerdown', () => {
      this.camGlide = null;
    });

    const trailsBtn = document.getElementById('btn-toggle-trails');
    if (trailsBtn) trailsBtn.classList.toggle('active', this.showTrails);
    trailsBtn?.addEventListener('click', (e) => {
      this.showTrails = !this.showTrails;
      e.currentTarget.classList.toggle('active', this.showTrails);
    });
    document.getElementById('btn-clear-trails')?.addEventListener('click', () => {
      for (const r of this.robots) {
        r.trail.count = 0;
        r.trail.line.geometry.setDrawRange(0, 0);
        r.distanceTraveled = 0;
      }
    });
    document.getElementById('btn-toggle-theme')?.addEventListener('click', () => {
      this._applyStudioTheme(this.studioTheme === 'studio' ? 'dark' : 'studio');
    });

    document.getElementById('select-lineup')?.addEventListener('change', async (e) => {
      await this.rebuildLineup(e.target.value);
      this.resetMatchState();
    });

    document.getElementById('select-model-all')?.addEventListener('change', async (e) => {
      this.selectedProfileId = e.target.value;
      await this.rebuildLineup(this.lineupMode);
    });

    document.getElementById('chk-field-centric')?.addEventListener('change', (e) => {
      this.fieldCentric = e.target.checked;
      const mobRef = document.getElementById('mob-btn-ref');
      if (mobRef) {
        mobRef.textContent = this.fieldCentric ? 'Réf : Terrain' : 'Réf : Robot';
        mobRef.classList.toggle('active-ref', this.fieldCentric);
      }
    });
    document.getElementById('chk-omni-wheels')?.addEventListener('change', async (e) => {
      this.replaceOmniWheels = e.target.checked;
      await this.rebuildLineup(this.lineupMode);
    });

    // Import .glb
    document.getElementById('input-upload-glb')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) this._handleUploadedGLB(file);
      e.target.value = '';
    });

    const overlay = document.getElementById('drop-overlay');
    window.addEventListener('dragover', (e) => {
      e.preventDefault();
      overlay?.classList.remove('hidden');
    });
    overlay?.addEventListener('dragleave', (e) => {
      if (e.target === overlay) overlay.classList.add('hidden');
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      overlay?.classList.add('hidden');
      const file = e.dataTransfer?.files?.[0];
      if (file && /\.glb$/i.test(file.name || '')) {
        this._handleUploadedGLB(file);
      }
    });

    // Modales Aide, Partage & Config
    document.getElementById('btn-toggle-help')?.addEventListener('click', () => {
      document.getElementById('modal-help')?.classList.remove('hidden');
    });
    document.getElementById('btn-close-help')?.addEventListener('click', () => {
      document.getElementById('modal-help')?.classList.add('hidden');
    });

    document.getElementById('btn-share')?.addEventListener('click', () => {
      const inp = document.getElementById('share-url');
      if (inp) inp.value = window.location.href;
      document.getElementById('modal-share')?.classList.remove('hidden');
    });
    document.getElementById('btn-close-share')?.addEventListener('click', () => {
      document.getElementById('modal-share')?.classList.add('hidden');
    });
    document.getElementById('btn-copy-url')?.addEventListener('click', async () => {
      const inp = document.getElementById('share-url');
      if (inp) {
        try {
          await navigator.clipboard.writeText(inp.value);
          document.getElementById('btn-copy-url').textContent = 'Copié';
          setTimeout(() => {
            const b = document.getElementById('btn-copy-url');
            if (b) b.textContent = 'Copier';
          }, 1500);
        } catch (_) {
          inp.select();
        }
      }
    });

    document.getElementById('btn-open-config')?.addEventListener('click', () => this._openConfigModal());
    document.getElementById('btn-close-config')?.addEventListener('click', () => {
      document.getElementById('modal-config')?.classList.add('hidden');
    });
    document.getElementById('cfg-profile-select')?.addEventListener('change', (e) => {
      this._loadProfileIntoModal(e.target.value);
    });
    document.getElementById('btn-cfg-add-mag')?.addEventListener('click', () => {
      this._addMagnetRowInModal({ label: 'Aimant', x: 0.0, y: 0.243, z: 0.0 });
    });
    document.getElementById('btn-cfg-autodetect')?.addEventListener('click', () => {
      this._runAutoDetectInModal();
    });
    document.getElementById('btn-cfg-apply')?.addEventListener('click', () => {
      this._saveConfigModal();
    });

    // =====================================================================
    // COCKPIT SMARTPHONE (Double joystick multi-touch + Aimants 1..7)
    // =====================================================================
    this.inputs.bindTouchJoysticks(
      document.getElementById('joy-move'),
      document.getElementById('joy-move-knob'),
      document.getElementById('joy-turn'),
      document.getElementById('joy-turn-knob')
    );

    const bindFastTap = (id, fn) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        fn();
      });
    };

    bindFastTap('mob-btn-robot', () => this.switchNextRobot());

    bindFastTap('mob-mag-all-on', () => {
      const r = this.robots.find((x) => x.id === this.focusRobotId) || this.robots[0];
      if (!r) return;
      r.magnets.forEach((m) => { m.active = true; });
      this._syncMagnetButtonsState(r);
    });

    bindFastTap('mob-mag-all-off', () => {
      const r = this.robots.find((x) => x.id === this.focusRobotId) || this.robots[0];
      if (!r) return;
      r.magnets.forEach((m) => { m.active = false; });
      this._syncMagnetButtonsState(r);
    });

    bindFastTap('mob-btn-cam', () => {
      // Cycle spécial entraînement compétition : 3D -> Pilote (derrière le mur de son camp) -> Suivi -> Dessus
      const focus = this.robots.find((x) => x.id === this.focusRobotId) || this.robots[0];
      const driverCam = focus && focus.team === 'orange' ? 'side_orange' : 'side_purple';
      if (this.cameraMode === 'iso') {
        this._mobileDriverView = true;
        this.setCameraMode(driverCam, true);
      } else if (this._mobileDriverView || this.cameraMode === 'side_purple' || this.cameraMode === 'side_orange') {
        this._mobileDriverView = false;
        this.setCameraMode('chase');
      } else if (this.cameraMode === 'chase') {
        this.setCameraMode('top');
      } else {
        this.setCameraMode('iso');
      }
    });

    bindFastTap('mob-btn-ref', () => {
      this.fieldCentric = !this.fieldCentric;
      const deskChk = document.getElementById('chk-field-centric');
      if (deskChk) deskChk.checked = this.fieldCentric;
      const mobRef = document.getElementById('mob-btn-ref');
      if (mobRef) {
        mobRef.textContent = this.fieldCentric ? 'Réf : Terrain' : 'Réf : Robot';
        mobRef.classList.toggle('active-ref', this.fieldCentric);
      }
    });

    bindFastTap('mob-btn-start', () => {
      const wasReady = this.match.phase === 'READY' || this.match.phase === 'FINISHED';
      this.match.toggleStartPause();
      if (wasReady && this.match.running && this.match.mode === 'match' && this.runAutoInMatch) {
        this.autoTestOnly45s = false;
        this.traj.startPlayback(this.robots);
      }
    });

    bindFastTap('mob-btn-reset', () => {
      this.resetMatchState();
    });

    const mobPop = document.getElementById('mob-settings-popover');
    document.getElementById('mob-btn-settings')?.addEventListener('click', (e) => {
      e.stopPropagation();
      mobPop?.classList.toggle('hidden');
    });
    document.getElementById('mob-btn-close-settings')?.addEventListener('click', (e) => {
      e.stopPropagation();
      mobPop?.classList.add('hidden');
    });

    document.getElementById('mob-select-mode')?.addEventListener('change', (e) => {
      const deskMode = document.getElementById('select-game-mode');
      if (deskMode) deskMode.value = e.target.value;
      this.resetMatchState();
    });

    document.getElementById('mob-select-lineup')?.addEventListener('change', async (e) => {
      const deskLineup = document.getElementById('select-lineup');
      if (deskLineup) deskLineup.value = e.target.value;
      await this.rebuildLineup(e.target.value);
      this.resetMatchState();
    });

    document.getElementById('mob-chk-ai')?.addEventListener('change', (e) => {
      this.othersUseAI = e.target.checked;
      const deskAi = document.getElementById('chk-others-ai');
      if (deskAi) deskAi.checked = this.othersUseAI;
      for (const r of this.robots) r.manualSourceOverride = null;
      this._applyPilotAssignments();
      this._renderRobotRoster();
    });

    document.getElementById('mob-chk-cones')?.addEventListener('change', (e) => {
      this.showMagnetCones = e.target.checked;
      const deskCones = document.getElementById('chk-show-mag-cones');
      if (deskCones) deskCones.checked = this.showMagnetCones;
    });

    document.getElementById('mob-slider-range')?.addEventListener('input', (e) => {
      const cm = parseFloat(e.target.value);
      this.physics.magnetSettings.captureRadius = cm / 100;
      const mobLbl = document.getElementById('mob-label-range');
      if (mobLbl) mobLbl.textContent = `${cm.toFixed(1)} cm`;
      const deskSlider = document.getElementById('slider-magnet-range');
      const deskLbl = document.getElementById('label-magnet-range');
      if (deskSlider) deskSlider.value = String(cm);
      if (deskLbl) deskLbl.textContent = `${cm.toFixed(1)} cm`;
    });
  }

  async _handleUploadedGLB(file) {
    try {
      const buf = await file.arrayBuffer();
      let newProfileId = null;

      try {
        const res = await fetch('/api/upload-glb', {
          method: 'POST',
          headers: { 'X-Filename': file.name },
          body: buf,
        });
        if (res.ok) {
          const data = await res.json();
          if (data.ok && data.config) {
            this.robotsConfig = data.config;
            const found = this.robotsConfig.profiles.find((p) => p.glbPath === data.glbPath);
            if (found) newProfileId = found.id;
          }
        }
      } catch (_) {}

      if (!newProfileId) {
        const blobUrl = URL.createObjectURL(new Blob([buf], { type: 'model/gltf-binary' }));
        newProfileId = 'custom_' + Date.now();
        this.robotsConfig.profiles.push({
          id: newProfileId,
          name: file.name.replace(/\.glb$/i, ''),
          glbPath: blobUrl,
          autoDetectMagnets: true,
          scale: 'auto',
          yawOffsetDeg: 0,
          groundOffset: 'auto',
          replaceOmniWheels: true,
          wheelRadius: 0.050,
          maxSpeed: 1.85,
          acceleration: 6.5,
          maxOmega: 4.2,
          angularAccel: 14.0,
          mass: 6.5,
          magnets: [],
        });
      }

      this.selectedProfileId = newProfileId;
      this._populateProfileSelectors();
      await this.rebuildLineup(this.lineupMode);
      this._openConfigModal(newProfileId);
    } catch (err) {
      console.error('Erreur import GLB:', err);
      this._showBanner(`Erreur import GLB : ${err.message}`, false);
    }
  }

  _openConfigModal(forceProfileId = null) {
    const modal = document.getElementById('modal-config');
    if (!modal) return;
    this._populateProfileSelectors();
    const targetId =
      forceProfileId ||
      this.selectedProfileId ||
      this.robotsConfig.profiles[0]?.id;
    const sel = document.getElementById('cfg-profile-select');
    if (sel && targetId) sel.value = targetId;
    this._loadProfileIntoModal(targetId);
    modal.classList.remove('hidden');
  }

  async _loadProfileIntoModal(profileId) {
    const p = this.robotsConfig.profiles.find((x) => x.id === profileId);
    if (!p) return;

    document.getElementById('cfg-name').value = p.name || '';
    document.getElementById('cfg-speed').value = p.maxSpeed ?? 1.85;
    document.getElementById('cfg-accel').value = p.acceleration ?? 6.5;
    document.getElementById('cfg-yaw').value = String(p.yawOffsetDeg || 0);
    document.getElementById('cfg-ground').value = typeof p.groundOffset === 'number' ? p.groundOffset : '';

    const raw = await this._loadGLB(p.glbPath.startsWith('blob:') ? p.glbPath : './' + p.glbPath.replace(/^\.?\//, ''));
    const analyzed = analyzeAndPrepareRobotModel(raw, p);
    const ins = analyzed.inspection;

    const statusBox = document.getElementById('cfg-inspection-status');
    if (statusBox) {
      statusBox.textContent = ins.fitsStartBox
        ? `Dimensions CAO : ${ins.lengthCm} × ${ins.widthCm} × ${ins.heightCm} cm — conforme au volume 50 × 50 × 50 cm.`
        : `Dimensions CAO : ${ins.lengthCm} × ${ins.widthCm} × ${ins.heightCm} cm — dépasse légèrement la limite de départ 50 × 50 × 50 cm.`;
    }

    const tbody = document.getElementById('cfg-magnets-tbody');
    tbody.innerHTML = '';
    const mags = p.magnets && p.magnets.length > 0 ? p.magnets : analyzed.magnets;
    mags.forEach((m) => this._addMagnetRowInModal(m));
  }

  _addMagnetRowInModal(m) {
    const tbody = document.getElementById('cfg-magnets-tbody');
    const idx = tbody.children.length + 1;
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>M${idx}</td>
      <td><input type="text" class="m-label" value="${m.label || 'Aimant ' + idx}" /></td>
      <td><input type="number" step="0.001" class="m-x" value="${(+m.x).toFixed(4)}" /></td>
      <td><input type="number" step="0.001" class="m-y" value="${(+m.y).toFixed(4)}" /></td>
      <td><input type="number" step="0.001" class="m-z" value="${(+m.z).toFixed(4)}" /></td>
      <td><button type="button" class="btn btn-icon btn-del-mag">✕</button></td>
    `;
    tr.querySelector('.btn-del-mag').addEventListener('click', () => tr.remove());
    tbody.appendChild(tr);
  }

  async _runAutoDetectInModal() {
    const profileId = document.getElementById('cfg-profile-select').value;
    const p = this.robotsConfig.profiles.find((x) => x.id === profileId);
    if (!p) return;

    const tempProfile = {
      ...p,
      yawOffsetDeg: parseFloat(document.getElementById('cfg-yaw').value) || 0,
      groundOffset: document.getElementById('cfg-ground').value.trim() === ''
        ? 'auto'
        : parseFloat(document.getElementById('cfg-ground').value),
      autoDetectMagnets: true,
      magnets: [],
    };
    const raw = await this._loadGLB(p.glbPath.startsWith('blob:') ? p.glbPath : './' + p.glbPath.replace(/^\.?\//, ''));
    const analyzed = analyzeAndPrepareRobotModel(raw, tempProfile);
    const tbody = document.getElementById('cfg-magnets-tbody');
    tbody.innerHTML = '';
    analyzed.magnets.forEach((m) => this._addMagnetRowInModal(m));
  }

  async _saveConfigModal() {
    const profileId = document.getElementById('cfg-profile-select').value;
    const p = this.robotsConfig.profiles.find((x) => x.id === profileId);
    if (!p) return;

    p.name = document.getElementById('cfg-name').value.trim() || p.name;
    p.maxSpeed = parseFloat(document.getElementById('cfg-speed').value) || 1.85;
    p.acceleration = parseFloat(document.getElementById('cfg-accel').value) || 6.5;
    p.yawOffsetDeg = parseFloat(document.getElementById('cfg-yaw').value) || 0;
    const gStr = document.getElementById('cfg-ground').value.trim();
    p.groundOffset = gStr === '' || gStr === 'auto' ? 'auto' : parseFloat(gStr);
    p.autoDetectMagnets = false;

    const rows = Array.from(document.querySelectorAll('#cfg-magnets-tbody tr'));
    p.magnets = rows.map((tr, i) => ({
      id: i + 1,
      label: tr.querySelector('.m-label').value,
      x: parseFloat(tr.querySelector('.m-x').value) || 0,
      y: parseFloat(tr.querySelector('.m-y').value) || 0.243,
      z: parseFloat(tr.querySelector('.m-z').value) || 0,
      diameter: 0.030,
    }));

    try {
      await fetch('/api/save-robots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(this.robotsConfig),
      });
    } catch (_) {}

    this._populateProfileSelectors();
    await this.rebuildLineup(this.lineupMode);
    document.getElementById('modal-config')?.classList.add('hidden');
  }
}

window.addEventListener('DOMContentLoaded', async () => {
  const sim = new RoboNexusSimulator();
  window.__ROBONEXUS_SIM__ = sim;
  await sim.init();
});
