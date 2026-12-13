import * as THREE from 'three';

const STORAGE_KEY = 'dvb_robonexus_trajectories_v1';

/**
 * Stratégie autonome 45s pré-configurée pour Hermès & Argos (Équipe Bleue) :
 * Chaque robot collecte 3 drapeaux de son demi-terrain en respectant l'ordre physique
 * des aimants, rentre dans sa zone de départ 70x70 cm, relâche ses 3 drapeaux (+9 pts chacun
 * avec le bonus autonome +1 pt/drapeau = 18 pts garantis en ~20 s) puis recule pour libérer la zone.
 */
export function createDefaultStrategies() {
  return [
    {
      id: 'strat_blue_6flags',
      name: 'Ouverture Bleue · 6 Drapeaux (18 pts)',
      createdAt: '2026-12-14',
      robots: {
        r1: [
          { id: 's1', label: 'Approche Drapeau G1', x: -1.00, z: 1.50, yawDeg: -50, speedPct: 95, waitSec: 0.15, magnetAction: 'arm_all', customMagnets: [true,true,true,true,true,true,true] },
          { id: 's2', label: 'Collecte Drapeau Av-G', x: -0.52, z: 0.75, yawDeg: 30, speedPct: 85, waitSec: 0.15, magnetAction: 'arm_all', customMagnets: [true,true,true,true,true,true,true] },
          { id: 's3', label: 'Collecte Drapeau Centre-G', x: -1.00, z: 0.50, yawDeg: 165, speedPct: 85, waitSec: 0.15, magnetAction: 'arm_all', customMagnets: [true,true,true,true,true,true,true] },
          { id: 's4', label: 'Retour Zone Bleue G', x: -1.65, z: 0.75, yawDeg: 0, speedPct: 90, waitSec: 0.25, magnetAction: 'drop_all', customMagnets: [false,false,false,false,false,false,false] },
          { id: 's5', label: 'Dégagement hors zone', x: -1.12, z: 0.75, yawDeg: 0, speedPct: 75, waitSec: 0.10, magnetAction: 'keep', customMagnets: [false,false,false,false,false,false,false] },
        ],
        r2: [
          { id: 'a1', label: 'Approche Drapeau D1', x: -1.00, z: -1.50, yawDeg: 50, speedPct: 95, waitSec: 0.15, magnetAction: 'arm_all', customMagnets: [true,true,true,true,true,true,true] },
          { id: 'a2', label: 'Collecte Drapeau Av-D', x: -0.52, z: -0.75, yawDeg: -30, speedPct: 85, waitSec: 0.15, magnetAction: 'arm_all', customMagnets: [true,true,true,true,true,true,true] },
          { id: 'a3', label: 'Collecte Drapeau Centre-D', x: -1.00, z: -0.50, yawDeg: -165, speedPct: 85, waitSec: 0.15, magnetAction: 'arm_all', customMagnets: [true,true,true,true,true,true,true] },
          { id: 'a4', label: 'Retour Zone Bleue D', x: -1.65, z: -0.75, yawDeg: 0, speedPct: 90, waitSec: 0.25, magnetAction: 'drop_all', customMagnets: [false,false,false,false,false,false,false] },
          { id: 'a5', label: 'Dégagement hors zone', x: -1.12, z: -0.75, yawDeg: 0, speedPct: 75, waitSec: 0.10, magnetAction: 'keep', customMagnets: [false,false,false,false,false,false,false] },
        ],
        r3: [],
        r4: [],
      },
    },
    {
      id: 'strat_rush_steal',
      name: 'Rush Couloir · Vol Adverse (+5 pts)',
      createdAt: '2026-12-14',
      robots: {
        r1: [
          { id: 'r1_1', label: 'Entrée Couloir Gauche 60cm', x: -0.55, z: 1.70, yawDeg: 0, speedPct: 100, waitSec: 0.0, magnetAction: 'arm_all', customMagnets: [true,true,true,true,true,true,true] },
          { id: 'r1_2', label: 'Franchissement Arche 50cm', x: 0.55, z: 1.70, yawDeg: 0, speedPct: 100, waitSec: 0.0, magnetAction: 'arm_all', customMagnets: [true,true,true,true,true,true,true] },
          { id: 'r1_3', label: 'Vol Drapeau Orange G', x: 1.00, z: 1.50, yawDeg: 25, speedPct: 85, waitSec: 0.20, magnetAction: 'arm_all', customMagnets: [true,true,true,true,true,true,true] },
          { id: 'r1_4', label: 'Retour Couloir Gauche', x: -0.55, z: 1.70, yawDeg: 180, speedPct: 105, waitSec: 0.0, magnetAction: 'keep', customMagnets: [true,true,true,true,true,true,true] },
          { id: 'r1_5', label: 'Dépôt Vol Zone Bleue G', x: -1.65, z: 0.75, yawDeg: 135, speedPct: 90, waitSec: 0.25, magnetAction: 'drop_all', customMagnets: [false,false,false,false,false,false,false] },
          { id: 'r1_6', label: 'Sortie de zone', x: -1.15, z: 0.75, yawDeg: 0, speedPct: 80, waitSec: 0.10, magnetAction: 'keep', customMagnets: [false,false,false,false,false,false,false] },
        ],
        r2: [
          { id: 'r2_1', label: 'Collecte Drapeau Centre', x: -0.52, z: 0.00, yawDeg: 0, speedPct: 90, waitSec: 0.15, magnetAction: 'arm_all', customMagnets: [true,true,true,true,true,true,true] },
          { id: 'r2_2', label: 'Collecte Drapeau Av-D', x: -0.52, z: -0.75, yawDeg: -90, speedPct: 85, waitSec: 0.15, magnetAction: 'arm_all', customMagnets: [true,true,true,true,true,true,true] },
          { id: 'r2_3', label: 'Dépôt Zone Bleue D', x: -1.65, z: -0.75, yawDeg: 180, speedPct: 90, waitSec: 0.25, magnetAction: 'drop_all', customMagnets: [false,false,false,false,false,false,false] },
          { id: 'r2_4', label: 'Dégagement', x: -1.15, z: -0.75, yawDeg: 0, speedPct: 80, waitSec: 0.10, magnetAction: 'keep', customMagnets: [false,false,false,false,false,false,false] },
        ],
        r3: [],
        r4: [],
      },
    },
  ];
}

export function normalizeAngleRad(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function radToDeg(r) {
  return Math.round(THREE.MathUtils.radToDeg(normalizeAngleRad(r)));
}

export function degToRad(d) {
  return normalizeAngleRad(THREE.MathUtils.degToRad(d));
}

/**
 * Vérifie si le segment [A -> B] coupe l'obstacle central en PVC au sol (X=0, Z dans [-1.38, +1.38]
 * ou traverses X dans [-0.56, +0.56] à Z = ±1.35).
 */
export function segmentHitsCentralObstacle(ax, az, bx, bz) {
  // Coupe X = 0 entre Z = -1.38 et Z = +1.38
  if ((ax < -0.06 && bx > 0.06) || (ax > 0.06 && bx < -0.06)) {
    const t = (0 - ax) / (bx - ax);
    const zAtZero = az + t * (bz - az);
    if (Math.abs(zAtZero) < 1.39) {
      return true;
    }
  }
  return false;
}

/**
 *Gestionnaire complet des trajectoires autonomes (45 s) :
 * - Stockage multi-stratégies (localStorage + import/export JSON)
 * - Calcul précis des temps cumulés et distances sur 45.0 s
 * - Manipulation 3D interactive à la souris (glisser le robot + tourner sa poignée d'orientation + glisser un waypoint)
 * - Contrôleur d'exécution temps réel multi-robots pour tester les 45 secondes d'Autonome
 */
export class TrajectoryManager {
  constructor(scene, camera, domElement, callbacks = {}) {
    this.scene = scene;
    this.camera = camera;
    this.domElement = domElement;
    this.callbacks = callbacks; // { onPlanChanged, onStepProgress, onManipulateRobot }

    this.strategies = this._loadStrategies();
    this.activeStrategyId = this.strategies[0]?.id;

    // État d'édition 3D sur le terrain
    this.interactiveMode = true; // Manipulation directe du robot / waypoints à la souris
    this.selectedStepIdx = -1;
    this.playbackActive = false;
    this.playbackState = new Map(); // robotId -> { stepIdx, waitTimer, arrived, segApplied, finished }

    // Groupes 3D : waypoints + lignes + poignée de manipulation du robot
    this.visualGroup = new THREE.Group();
    this.visualGroup.name = 'TrajectoryVisuals';
    this.gizmoGroup = new THREE.Group();
    this.gizmoGroup.name = 'RobotPoseGizmo';
    this.scene.add(this.visualGroup, this.gizmoGroup);

    this.raycaster = new THREE.Raycaster();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.dragContext = null; // { type: 'robot_move' | 'robot_yaw' | 'waypoint_move', stepIdx, robot }

    this._buildPoseGizmo();
    this._bindPointerEvents();
  }

  _loadStrategies() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch (_) {
      // Ignorer
    }
    return createDefaultStrategies();
  }

  saveToStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.strategies));
    } catch (_) {
      // Ignorer quota
    }
    const host = window.location?.hostname || '';
    if (host === '127.0.0.1' || host === 'localhost') {
      fetch('/api/save-trajectories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(this.strategies),
      }).catch(() => {});
    }
  }

  getActiveStrategy() {
    let s = this.strategies.find((x) => x.id === this.activeStrategyId);
    if (!s) {
      s = this.strategies[0];
      if (s) this.activeStrategyId = s.id;
    }
    return s;
  }

  setActiveStrategy(id) {
    if (this.strategies.some((s) => s.id === id)) {
      this.activeStrategyId = id;
      this.selectedStepIdx = -1;
      this.callbacks.onPlanChanged?.();
    }
  }

  createNewStrategy(name = null) {
    const idx = this.strategies.length + 1;
    const strat = {
      id: 'strat_' + Date.now(),
      name: name || `Stratégie Autonome #${idx}`,
      createdAt: new Date().toISOString().slice(0, 10),
      robots: { r1: [], r2: [], r3: [], r4: [] },
    };
    this.strategies.push(strat);
    this.activeStrategyId = strat.id;
    this.selectedStepIdx = -1;
    this.saveToStorage();
    this.callbacks.onPlanChanged?.();
    return strat;
  }

  duplicateActiveStrategy() {
    const cur = this.getActiveStrategy();
    if (!cur) return;
    const copy = JSON.parse(JSON.stringify(cur));
    copy.id = 'strat_' + Date.now();
    copy.name = `${cur.name} (copie)`;
    this.strategies.push(copy);
    this.activeStrategyId = copy.id;
    this.saveToStorage();
    this.callbacks.onPlanChanged?.();
  }

  deleteActiveStrategy() {
    if (this.strategies.length <= 1) {
      // Vider simplement la dernière stratégie
      const cur = this.getActiveStrategy();
      if (cur) cur.robots = { r1: [], r2: [], r3: [], r4: [] };
    } else {
      this.strategies = this.strategies.filter((s) => s.id !== this.activeStrategyId);
      this.activeStrategyId = this.strategies[0].id;
    }
    this.selectedStepIdx = -1;
    this.saveToStorage();
    this.callbacks.onPlanChanged?.();
  }

  renameActiveStrategy(newName) {
    const cur = this.getActiveStrategy();
    if (cur && newName.trim()) {
      cur.name = newName.trim();
      this.saveToStorage();
      this.callbacks.onPlanChanged?.();
    }
  }

  getRobotSteps(robotId) {
    const strat = this.getActiveStrategy();
    if (!strat) return [];
    if (!strat.robots[robotId]) strat.robots[robotId] = [];
    return strat.robots[robotId];
  }

  /**
   * Ajoute la pose actuelle (x, z, yaw) + état des électro-aimants du robot dans son historique de mouvements
   */
  recordRobotPose(robot, actionOverride = null) {
    const steps = this.getRobotSteps(robot.id);
    const activeCount = robot.magnets.filter((m) => m.active).length;
    const totalMags = robot.magnets.length;

    let magnetAction = actionOverride;
    if (!magnetAction) {
      if (activeCount === totalMags) magnetAction = 'arm_all';
      else if (activeCount === 0) {
        // Si l'étape précédente avait des aimants actifs, proposer 'keep' par défaut sauf si en zone de départ
        const prev = steps[steps.length - 1];
        const inOwnStart =
          (robot.team === 'purple' && robot.x < -1.25 && Math.abs(Math.abs(robot.z) - 0.75) < 0.42) ||
          (robot.team === 'orange' && robot.x > 1.25 && Math.abs(Math.abs(robot.z) - 0.75) < 0.42);
        magnetAction = inOwnStart && prev && prev.magnetAction !== 'drop_all' ? 'drop_all' : 'keep';
      } else {
        magnetAction = 'custom';
      }
    }

    const idx = steps.length + 1;
    let defaultLabel = `Point #${idx}`;
    if (magnetAction === 'drop_all') defaultLabel = `Dépôt Zone #${idx}`;
    else if (magnetAction === 'arm_all') defaultLabel = `Collecte #${idx}`;
    else if (magnetAction === 'custom') defaultLabel = `Aimants ciblés #${idx}`;

    const step = {
      id: 'wp_' + Date.now() + '_' + idx,
      label: defaultLabel,
      x: +robot.x.toFixed(3),
      z: +robot.z.toFixed(3),
      yawDeg: radToDeg(robot.yaw),
      speedPct: 90,
      waitSec: magnetAction === 'drop_all' ? 0.25 : 0.15,
      magnetAction,
      customMagnets: robot.magnets.map((m) => !!m.active),
    };

    steps.push(step);
    this.selectedStepIdx = steps.length - 1;
    this.saveToStorage();
    this.callbacks.onPlanChanged?.();
    return step;
  }

  updateStepFromRobotPose(robot, stepIdx) {
    const steps = this.getRobotSteps(robot.id);
    const st = steps[stepIdx];
    if (!st) return;
    st.x = +robot.x.toFixed(3);
    st.z = +robot.z.toFixed(3);
    st.yawDeg = radToDeg(robot.yaw);
    st.customMagnets = robot.magnets.map((m) => !!m.active);
    this.saveToStorage();
    this.callbacks.onPlanChanged?.();
  }

  deleteStep(robotId, stepIdx) {
    const steps = this.getRobotSteps(robotId);
    if (stepIdx < 0 || stepIdx >= steps.length) return;
    steps.splice(stepIdx, 1);
    if (this.selectedStepIdx >= steps.length) {
      this.selectedStepIdx = steps.length - 1;
    }
    this.saveToStorage();
    this.callbacks.onPlanChanged?.();
  }

  moveStepOrder(robotId, stepIdx, dir) {
    const steps = this.getRobotSteps(robotId);
    const target = stepIdx + dir;
    if (target < 0 || target >= steps.length) return;
    const tmp = steps[stepIdx];
    steps[stepIdx] = steps[target];
    steps[target] = tmp;
    this.selectedStepIdx = target;
    this.saveToStorage();
    this.callbacks.onPlanChanged?.();
  }

  clearRobotSteps(robotId) {
    const strat = this.getActiveStrategy();
    if (!strat) return;
    strat.robots[robotId] = [];
    this.selectedStepIdx = -1;
    this.saveToStorage();
    this.callbacks.onPlanChanged?.();
  }

  /**
   * Calcule la durée estimée, le timestamp cumulé (sur 45.0 s) et la distance de chaque étape
   */
  estimateTiming(robot) {
    if (!robot) return { totalTime: 0, totalDist: 0, stepTimings: [] };
    const steps = this.getRobotSteps(robot.id);
    const maxV = robot.profile?.maxSpeed || 1.85;
    const accel = robot.profile?.acceleration || 6.5;
    const maxW = robot.profile?.maxOmega || 4.2;
    const angAcc = robot.profile?.angularAccel || 14.0;

    let px = robot.spawn.x;
    let pz = robot.spawn.z;
    let pyaw = robot.spawn.yaw;
    let cumTime = 0;
    let cumDist = 0;

    const stepTimings = steps.map((st) => {
      const dist = Math.hypot(st.x - px, st.z - pz);
      const targetYaw = degToRad(st.yawDeg || 0);
      const dYaw = Math.abs(normalizeAngleRad(targetYaw - pyaw));

      const v = maxV * ((st.speedPct || 90) / 100);
      const tLin = dist > 1e-4 ? dist / v + (v / accel) * 0.65 : 0;
      const tRot = dYaw > 1e-3 ? dYaw / maxW + (maxW / angAcc) * 0.5 : 0;
      const moveSec = Math.max(tLin, tRot);
      const stepSec = moveSec + (st.waitSec || 0);

      const hitsObstacle = segmentHitsCentralObstacle(px, pz, st.x, st.z);

      cumTime += stepSec;
      cumDist += dist;
      px = st.x;
      pz = st.z;
      pyaw = targetYaw;

      return {
        dist,
        stepSec,
        cumTime,
        hitsObstacle,
        overTime: cumTime > 45.0,
      };
    });

    return {
      totalTime: cumTime,
      totalDist: cumDist,
      stepTimings,
    };
  }

  // =========================================================================
  // EXÉCUTION TEMPS RÉEL DES TRAJECTOIRES PENDANT LES 45 SECONDES D'AUTONOME
  // =========================================================================

  startPlayback(robots) {
    this.playbackActive = true;
    this.playbackState.clear();
    for (const r of robots) {
      const steps = this.getRobotSteps(r.id);
      this.playbackState.set(r.id, {
        stepIdx: 0,
        waitTimer: 0,
        arrived: false,
        segApplied: false,
        stallTimer: 0,
        lastX: r.x,
        lastZ: r.z,
        finished: steps.length === 0,
      });
    }
  }

  stopPlayback() {
    this.playbackActive = false;
    this.playbackState.clear();
  }

  hasTrajectoryFor(robotId) {
    return this.getRobotSteps(robotId).length > 0;
  }

  getActivePlaybackStepIndex(robotId) {
    if (!this.playbackActive) return -1;
    const st = this.playbackState.get(robotId);
    if (!st || st.finished) return -1;
    return st.stepIdx;
  }

  computePlaybackControl(dt, robot) {
    const steps = this.getRobotSteps(robot.id);
    let st = this.playbackState.get(robot.id);
    if (!st) {
      st = { stepIdx: 0, waitTimer: 0, arrived: false, segApplied: false, stallTimer: 0, lastX: robot.x, lastZ: robot.z, finished: steps.length === 0 };
      this.playbackState.set(robot.id, st);
    }

    if (st.finished || st.stepIdx >= steps.length) {
      st.finished = true;
      return { forward: 0, strafe: 0, turn: 0, boost: 1.0 };
    }

    const wp = steps[st.stepIdx];

    // 1. Au début du segment : appliquer l'armement des électro-aimants (pour attraper en route / à l'entrée de l'entonnoir)
    if (!st.segApplied) {
      st.segApplied = true;
      if (wp.magnetAction === 'arm_all') {
        robot.magnets.forEach((m) => { m.active = true; });
      } else if (wp.magnetAction === 'custom' && Array.isArray(wp.customMagnets)) {
        // Activer dès maintenant les aimants qui doivent s'allumer ; ceux à couper attendront l'arrivée
        robot.magnets.forEach((m, idx) => {
          if (wp.customMagnets[idx]) m.active = true;
        });
      }
    }

    const dx = wp.x - robot.x;
    const dz = wp.z - robot.z;
    const dist = Math.hypot(dx, dz);
    const targetYaw = degToRad(wp.yawDeg || 0);
    const yawErr = normalizeAngleRad(targetYaw - robot.yaw);

    // Détection d'anti-blocage si un obstacle empêche d'atteindre le millimètre exact (> 2.2 s bloqué)
    if (Math.hypot(robot.x - st.lastX, robot.z - st.lastZ) < 0.004 && Math.abs(robot.omega) < 0.08) {
      st.stallTimer += dt;
    } else {
      st.stallTimer = 0;
      st.lastX = robot.x;
      st.lastZ = robot.z;
    }

    const posReached = dist < 0.036;
    const yawReached = Math.abs(yawErr) < THREE.MathUtils.degToRad(4.5);

    if ((posReached && yawReached) || st.stallTimer > 2.2) {
      if (!st.arrived) {
        st.arrived = true;
        st.waitTimer = wp.waitSec ?? 0.15;
        // À l'arrivée exacte sur le point : exécuter les actions de relâchement (dépôt de drapeaux dans la zone !)
        if (wp.magnetAction === 'drop_all') {
          robot.magnets.forEach((m) => { m.active = false; });
        } else if (wp.magnetAction === 'custom' && Array.isArray(wp.customMagnets)) {
          robot.magnets.forEach((m, idx) => {
            m.active = !!wp.customMagnets[idx];
          });
        }
      }

      st.waitTimer -= dt;
      if (st.waitTimer <= 0) {
        st.stepIdx += 1;
        st.arrived = false;
        st.segApplied = false;
        st.stallTimer = 0;
        if (st.stepIdx >= steps.length) {
          st.finished = true;
        }
        this.callbacks.onStepProgress?.(robot.id, st.stepIdx);
      }
      return { forward: 0, strafe: 0, turn: 0, boost: 1.0 };
    }

    // Loi de commande holonome proportionnelle amortie vers (wp.x, wp.z, targetYaw)
    const speedScale = (wp.speedPct || 90) / 100;
    const gainPos = Math.min(1.0, dist * 3.8);
    const vxWorld = dist > 1e-4 ? (dx / dist) * gainPos : 0;
    const vzWorld = dist > 1e-4 ? (dz / dist) * gainPos : 0;

    // Projection dans le repère local du robot (+X avant = (cos,-sin), +Z droite = (sin,cos))
    const c = Math.cos(robot.yaw);
    const s = Math.sin(robot.yaw);
    const localFwd = vxWorld * c - vzWorld * s;
    const localStr = vxWorld * s + vzWorld * c;
    const turnCmd = Math.max(-1.0, Math.min(1.0, -yawErr * 2.4));

    return {
      forward: localFwd,
      strafe: localStr,
      turn: turnCmd,
      boost: speedScale,
    };
  }

  // =========================================================================
  // GIZMO 3D DE MANIPULATION DIRECTE DU ROBOT & AFFICHAGE DES WAYPOINTS
  // =========================================================================

  _buildPoseGizmo() {
    this.gizmoGroup.clear();

    // Disque de préhension sous le robot pour le déplacer à la souris
    const moveDiscGeo = new THREE.CircleGeometry(0.25, 40);
    moveDiscGeo.rotateX(-Math.PI / 2);
    const moveDiscMat = new THREE.MeshBasicMaterial({
      color: 0x62e0ff,
      transparent: true,
      opacity: 0.13,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.gizmoMoveDisc = new THREE.Mesh(moveDiscGeo, moveDiscMat);
    this.gizmoMoveDisc.position.y = 0.004;
    this.gizmoMoveDisc.userData = { gizmoRole: 'robot_move' };
    this.gizmoGroup.add(this.gizmoMoveDisc);

    // Tige + poignée sphérique avant (+X local) pour orienter le robot sur 360° à la souris
    const armPts = [new THREE.Vector3(0.18, 0.015, 0), new THREE.Vector3(0.40, 0.015, 0)];
    const armGeo = new THREE.BufferGeometry().setFromPoints(armPts);
    const armLine = new THREE.Line(armGeo, new THREE.LineBasicMaterial({ color: 0x62e0ff }));
    this.gizmoGroup.add(armLine);

    const knobGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.016, 24);
    const knobMat = new THREE.MeshBasicMaterial({ color: 0x62e0ff });
    this.gizmoYawKnob = new THREE.Mesh(knobGeo, knobMat);
    this.gizmoYawKnob.position.set(0.41, 0.016, 0);
    this.gizmoYawKnob.userData = { gizmoRole: 'robot_yaw' };
    this.gizmoGroup.add(this.gizmoYawKnob);

    // Flèche pointe directionnelle
    const coneGeo = new THREE.ConeGeometry(0.026, 0.06, 16);
    coneGeo.rotateZ(-Math.PI / 2);
    const cone = new THREE.Mesh(coneGeo, knobMat);
    cone.position.set(0.46, 0.016, 0);
    cone.userData = { gizmoRole: 'robot_yaw' };
    this.gizmoGroup.add(cone);
  }

  syncGizmoToRobot(robot, showGizmo = true) {
    if (!robot || !showGizmo || this.playbackActive) {
      this.gizmoGroup.visible = false;
      return;
    }
    this.gizmoGroup.visible = true;
    this.gizmoGroup.position.set(robot.x, 0, robot.z);
    this.gizmoGroup.rotation.y = robot.yaw;
  }

  /**
   * Reconstruit l'affichage 3D au sol de toutes les trajectoires des robots (points numérotés, flèches d'orientation, rubans)
   */
  rebuild3DPathVisuals(robots, focusedRobotId) {
    this.visualGroup.clear();
    this.waypointPickMeshes = [];

    for (const r of robots) {
      const steps = this.getRobotSteps(r.id);
      if (steps.length === 0) continue;

      const isFocus = r.id === focusedRobotId;
      const baseColor = r.team === 'purple' ? 0x4c6ef5 : 0xf97316;

      // Ruban reliant Spawn -> #1 -> #2 -> ...
      const linePts = [new THREE.Vector3(r.spawn.x, 0.009, r.spawn.z)];
      steps.forEach((s) => linePts.push(new THREE.Vector3(s.x, 0.009, s.z)));
      const lineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
      const lineMat = new THREE.LineBasicMaterial({
        color: baseColor,
        transparent: true,
        opacity: isFocus ? 0.92 : 0.35,
      });
      this.visualGroup.add(new THREE.Line(lineGeo, lineMat));

      // Marqueurs d'étapes #1..#N avec flèche de cap
      steps.forEach((st, idx) => {
        const wpGroup = new THREE.Group();
        wpGroup.position.set(st.x, 0.01, st.z);
        wpGroup.rotation.y = degToRad(st.yawDeg || 0);

        const isSelected = isFocus && idx === this.selectedStepIdx;
        const isDrop = st.magnetAction === 'drop_all';
        const markerHex = isSelected ? 0x62e0ff : isDrop ? 0xf59e0b : baseColor;

        const discGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.008, 24);
        const discMat = new THREE.MeshBasicMaterial({
          color: markerHex,
          transparent: true,
          opacity: isFocus ? 0.90 : 0.38,
        });
        const disc = new THREE.Mesh(discGeo, discMat);
        if (isFocus) {
          disc.userData = { gizmoRole: 'waypoint_move', stepIdx: idx, robotId: r.id };
          this.waypointPickMeshes.push(disc);
        }
        wpGroup.add(disc);

        // Petite flèche indiquant l'orientation sauvegardée à cette étape
        const arrGeo = new THREE.ConeGeometry(0.024, 0.058, 12);
        arrGeo.rotateZ(-Math.PI / 2);
        const arr = new THREE.Mesh(arrGeo, discMat);
        arr.position.set(0.072, 0.002, 0);
        wpGroup.add(arr);

        if (isFocus) {
          const sp = this._makeStepBadge(String(idx + 1), isDrop ? '#f59e0b' : '#3b5cf0');
          sp.position.set(0, 0.065, 0);
          wpGroup.add(sp);
        }

        this.visualGroup.add(wpGroup);
      });
    }
  }

  _makeStepBadge(numStr, borderHex) {
    const cnv = document.createElement('canvas');
    cnv.width = 64;
    cnv.height = 64;
    const ctx = cnv.getContext('2d');
    ctx.fillStyle = '#0b1130';
    ctx.beginPath();
    ctx.arc(32, 32, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = borderHex;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(numStr, 32, 33);
    const tex = new THREE.CanvasTexture(cnv);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sp.scale.set(0.07, 0.07, 1);
    return sp;
  }

  _getGroundIntersection(clientX, clientY) {
    const rect = this.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    const ok = this.raycaster.ray.intersectPlane(this.groundPlane, hit);
    return ok ? hit : null;
  }

  _bindPointerEvents() {
    this.domElement.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !this.interactiveMode || this.playbackActive) return;
      const robot = this.callbacks.getFocusedRobot?.();
      if (!robot) return;

      const rect = this.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      this.raycaster.setFromCamera(ndc, this.camera);

      // 1. Test sur la poignée d'orientation ou le disque du robot
      const gizmoTargets = [...this.gizmoGroup.children, ...(this.waypointPickMeshes || [])];
      const hits = this.raycaster.intersectObjects(gizmoTargets, false);
      if (hits.length === 0) return;

      const role = hits[0].object.userData?.gizmoRole;
      if (!role) return;

      e.stopImmediatePropagation();
      this.domElement.setPointerCapture(e.pointerId);
      this.callbacks.setOrbitEnabled?.(false);

      this.dragContext = {
        pointerId: e.pointerId,
        type: role,
        stepIdx: hits[0].object.userData?.stepIdx ?? -1,
        robot,
      };
    }, true); // Capture avant OrbitControls !

    this.domElement.addEventListener('pointermove', (e) => {
      if (!this.dragContext) return;
      const pt = this._getGroundIntersection(e.clientX, e.clientY);
      if (!pt) return;

      const lim = 1.82;
      const cx = Math.max(-lim, Math.min(lim, pt.x));
      const cz = Math.max(-lim, Math.min(lim, pt.z));
      const r = this.dragContext.robot;

      if (this.dragContext.type === 'robot_move') {
        r.x = cx;
        r.z = cz;
        r.vx = 0;
        r.vz = 0;
        this.callbacks.onManipulateRobot?.(r);
      } else if (this.dragContext.type === 'robot_yaw') {
        const dx = pt.x - r.x;
        const dz = pt.z - r.z;
        if (Math.hypot(dx, dz) > 0.03) {
          let yaw = Math.atan2(-dz, dx);
          if (e.shiftKey) {
            const snap = Math.PI / 4; // Aimantation 45° avec Shift
            yaw = Math.round(yaw / snap) * snap;
          }
          r.yaw = yaw;
          r.omega = 0;
          this.callbacks.onManipulateRobot?.(r);
        }
      } else if (this.dragContext.type === 'waypoint_move') {
        const steps = this.getRobotSteps(r.id);
        const st = steps[this.dragContext.stepIdx];
        if (st) {
          st.x = +cx.toFixed(3);
          st.z = +cz.toFixed(3);
          this.selectedStepIdx = this.dragContext.stepIdx;
          this.callbacks.onPlanChanged?.(false); // Sans rebuild lourd d'input
        }
      }
    });

    const endDrag = (e) => {
      if (!this.dragContext) return;
      try {
        this.domElement.releasePointerCapture(this.dragContext.pointerId);
      } catch (_) {}
      const wasWaypoint = this.dragContext.type === 'waypoint_move';
      this.dragContext = null;
      this.callbacks.setOrbitEnabled?.(true);
      if (wasWaypoint) {
        this.saveToStorage();
        this.callbacks.onPlanChanged?.();
      }
    };

    this.domElement.addEventListener('pointerup', endDrag);
    this.domElement.addEventListener('pointercancel', endDrag);
  }

  exportActiveStrategyJSON() {
    const strat = this.getActiveStrategy();
    if (!strat) return '';
    return JSON.stringify(strat, null, 2);
  }

  importStrategyJSON(jsonStr) {
    const parsed = JSON.parse(jsonStr);
    if (!parsed || typeof parsed !== 'object' || !parsed.robots) {
      throw new Error('Format JSON de trajectoire invalide.');
    }
    parsed.id = 'strat_' + Date.now();
    parsed.name = parsed.name || 'Stratégie importée';
    this.strategies.push(parsed);
    this.activeStrategyId = parsed.id;
    this.saveToStorage();
    this.callbacks.onPlanChanged?.();
  }
}
