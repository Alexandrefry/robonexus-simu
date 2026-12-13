import { ARENA, FLAG_SPEC } from './constants.js';

/**
 * Moteur physique temps réel sous-échantillonné (240 Hz) dédié à RoboNexus Capture the Flag :
 *  - Dynamique holonome 4 roues omnidirectionnelles à 45° (inertie, accélération, freinage, lacet)
 *  - Collisions exactes contre les murs 4x4 m, l'obstacle central PVC, les arches à 50 cm,
 *    le socle central Golden Flag (26 cm) et les 2 Safe Cylinders (rayon 50 cm, hauteur 65 cm)
 *  - Collisions exactes Drapeaux <-> Rails internes du châssis en U (coupes CAO 2D)
 *  - Collisions Robot <-> Robot avec détection d'enfermement prolongé (R-04 Extended Pinning > 5s)
 *  - Capture magnétique réglable sur les 7 électro-aimants : attraction progressive, centrage
 *    exact sous l'aimant actif, suspension du drapeau au-dessus du sol, oscillation pendulaire
 *    réaliste à l'accélération et dépose verticale propre à la coupure de l'aimant.
 */
export class PhysicsEngine {
  constructor() {
    this.magnetSettings = {
      captureRadius: 0.090, // 9.0 cm par défaut (réglable via slider de 2 cm à 25 cm)
      pullStiffness: 18.0,  // Vitesse d'alignement sous l'électro-aimant
      detachOnHardImpact: false,
    };
    this.pinningTimer = 0;
    this.pinningAlert = false;
  }

  step(dt, robots, flags) {
    const clampedDt = Math.min(dt, 0.05);
    const substeps = 4;
    const h = clampedDt / substeps;

    for (let s = 0; s < substeps; s++) {
      this._substep(h, robots, flags);
    }
  }

  _substep(dt, robots, flags) {
    // 1. Cinématique et dynamique holonome des robots
    for (const r of robots) {
      if (!r.enabled) continue;
      this._integrateRobot(dt, r);
      this._collideRobotWithArena(r);
    }

    // 2. Collision Robot <-> Robot
    if (robots.length >= 2) {
      this._collideRobots(dt, robots);
    }

    // 3. Logique des 7 électro-aimants (capture, centrage exact sous l'aimant, suspension, lâcher)
    for (const r of robots) {
      if (!r.enabled) continue;
      this._updateRobotMagnets(dt, r, flags);
    }

    // 4. Physique des drapeaux libres au sol & interactions avec les rails de guidage CAO des robots
    this._updateFreeFlags(dt, robots, flags);
  }

  _integrateRobot(dt, r) {
    const ctrl = r.controlInput || { forward: 0, strafe: 0, turn: 0, boost: 1.0 };
    const maxV = r.profile.maxSpeed * (ctrl.boost || 1.0);
    const maxW = r.profile.maxOmega * (ctrl.boost && ctrl.boost < 1 ? 0.65 : 1.0);

    // Commande de vitesse désirée dans le repère monde
    // Convention robot CAO : +X local = Avant du robot, +Z local = Droite du robot
    // Avec rotation Three.js autour de +Y d'angle yaw :
    //   Forward_world = ( cos(yaw), 0, -sin(yaw) )
    //   Right_world   = ( sin(yaw), 0,  cos(yaw) )
    let targetVx = 0;
    let targetVz = 0;

    let fwd = ctrl.forward || 0;
    let str = ctrl.strafe || 0;
    const mag = Math.hypot(fwd, str);
    if (mag > 1.0) {
      fwd /= mag;
      str /= mag;
    }

    if (r.fieldCentric) {
      // Pilotage référentiel table (vue tactique dessus : Haut = -X violet / ou selon caméra)
      // En vue dessus standard : Haut écran = -X (camp Violet), Bas = +X (camp Orange), Gauche = +Z, Droite = -Z
      // Pour rester intuitif : Forward = vers le camp adverse (+X pour Violet, -X pour Orange) ou axe écran :
      // Utilisons l'axe écran universel : Haut (fwd>0) -> -X monde, Droite (str>0) -> -Z monde
      targetVx = -fwd * maxV;
      targetVz = -str * maxV;
    } else {
      const c = Math.cos(r.yaw);
      const s = Math.sin(r.yaw);
      targetVx = (fwd * c + str * s) * maxV;
      targetVz = (-fwd * s + str * c) * maxV;
    }

    const targetOmega = -(ctrl.turn || 0) * maxW;

    // Rampe d'accélération réaliste (moteurs + adhérence roues omni)
    const accel = r.profile.acceleration || 6.5;
    const dvx = targetVx - r.vx;
    const dvz = targetVz - r.vz;
    const dv = Math.hypot(dvx, dvz);
    const maxDv = accel * dt;
    if (dv <= maxDv || dv < 1e-6) {
      r.vx = targetVx;
      r.vz = targetVz;
    } else {
      r.vx += (dvx / dv) * maxDv;
      r.vz += (dvz / dv) * maxDv;
    }

    const angAcc = r.profile.angularAccel || 14.0;
    const dw = targetOmega - r.omega;
    const maxDw = angAcc * dt;
    if (Math.abs(dw) <= maxDw) {
      r.omega = targetOmega;
    } else {
      r.omega += Math.sign(dw) * maxDw;
    }

    const prevVx = r.vx;
    const prevVz = r.vz;

    r.x += r.vx * dt;
    r.z += r.vz * dt;
    r.yaw += r.omega * dt;

    // Accélération instantanée lissée (pour l'oscillation pendulaire des drapeaux suspendus)
    r.ax = (r.vx - prevVx) / Math.max(dt, 1e-4);
    r.az = (r.vz - prevVz) / Math.max(dt, 1e-4);

    // Rotation visuelle des 4 roues Mecanum Ø100 mm montées parallèles au châssis
    const c = Math.cos(r.yaw);
    const s = Math.sin(r.yaw);
    const localVx = r.vx * c - r.vz * s;
    const localVz = r.vx * s + r.vz * c;
    if (r.omniWheels && r.omniWheels.length > 0) {
      for (const w of r.omniWheels) {
        const skewSign = Math.sign(w.rollerSkew || 45);
        const lever = Math.abs(w.x) + Math.abs(w.z);
        const yawSign = w.z >= 0 ? -1 : 1;
        const wheelLinearV = localVx + skewSign * localVz + yawSign * r.omega * lever * 0.5;
        w.spinAngle = (w.spinAngle || 0) - (wheelLinearV / (w.radius || 0.050)) * dt;
      }
    }

    r.liftY = 0;
  }

  _robotLocalToWorld(r, lx, lz) {
    const c = Math.cos(r.yaw);
    const s = Math.sin(r.yaw);
    return {
      x: r.x + lx * c + lz * s,
      z: r.z - lx * s + lz * c,
    };
  }

  _worldToRobotLocal(r, wx, wz) {
    const dx = wx - r.x;
    const dz = wz - r.z;
    const c = Math.cos(r.yaw);
    const s = Math.sin(r.yaw);
    return {
      x: dx * c - dz * s,
      z: dx * s + dz * c,
    };
  }

  _collideRobotWithArena(r) {
    const b = r.localBounds; // { minX, maxX, minZ, maxZ, maxY }
    const corners = [
      this._robotLocalToWorld(r, b.minX, b.minZ),
      this._robotLocalToWorld(r, b.maxX, b.minZ),
      this._robotLocalToWorld(r, b.maxX, b.maxZ),
      this._robotLocalToWorld(r, b.minX, b.maxZ),
    ];

    // 1. Murs périphériques de l'arène 4.00 m x 4.00 m
    const limit = ARENA.HALF - 0.005;
    let pushMinX = 0, pushMaxX = 0, pushMinZ = 0, pushMaxZ = 0;
    for (const pt of corners) {
      if (pt.x < -limit) pushMinX = Math.max(pushMinX, -limit - pt.x);
      if (pt.x > limit)  pushMaxX = Math.max(pushMaxX, pt.x - limit);
      if (pt.z < -limit) pushMinZ = Math.max(pushMinZ, -limit - pt.z);
      if (pt.z > limit)  pushMaxZ = Math.max(pushMaxZ, pt.z - limit);
    }
    if (pushMinX > 0) { r.x += pushMinX; if (r.vx < 0) r.vx = 0; }
    if (pushMaxX > 0) { r.x -= pushMaxX; if (r.vx > 0) r.vx = 0; }
    if (pushMinZ > 0) { r.z += pushMinZ; if (r.vz < 0) r.vz = 0; }
    if (pushMaxZ > 0) { r.z -= pushMaxZ; if (r.vz > 0) r.vz = 0; }

    // 2. Obstacle central en tubes PVC (collision boîte orientée <-> capsules 2D)
    const obs = ARENA.CENTRAL_OBSTACLE;
    this._collideRobotOBBWithSegment(r, obs.MAIN_PIPE.x1, obs.MAIN_PIPE.z1, obs.MAIN_PIPE.x2, obs.MAIN_PIPE.z2, obs.MAIN_PIPE.radius);
    this._collideRobotOBBWithSegment(r, obs.CROSS_BAR_NEG.x1, obs.CROSS_BAR_NEG.z1, obs.CROSS_BAR_NEG.x2, obs.CROSS_BAR_NEG.z2, obs.CROSS_BAR_NEG.radius);
    this._collideRobotOBBWithSegment(r, obs.CROSS_BAR_POS.x1, obs.CROSS_BAR_POS.z1, obs.CROSS_BAR_POS.x2, obs.CROSS_BAR_POS.z2, obs.CROSS_BAR_POS.radius);

    // Arches latérales de 60 cm : ne bloquent le robot QUE si sa hauteur totale dépasse 50 cm !
    const currentTopY = b.maxY + (r.liftY || 0);
    if (currentTopY > obs.SIDE_ARCH_CLEARANCE_Y) {
      this._collideRobotOBBWithSegment(r, 0, -2.0, 0, -1.35, 0.05);
      this._collideRobotOBBWithSegment(r, 0, 1.35, 0, 2.0, 0.05);
    }

    // Socle central du Golden Flag (hauteur 26 cm, rayon 9.5 cm)
    this._collideRobotOBBWithCircle(r, obs.CENTER_STAND.x, obs.CENTER_STAND.z, obs.CENTER_STAND.radius);

    // 3. Parois quart-de-cercle des 2 Safe Cylinders (rayon 50 cm aux coins (-2,+2) et (+2,-2))
    for (const key of ['purple', 'orange']) {
      const sc = ARENA.SAFE_CYLINDERS[key];
      this._collideRobotOBBWithCircle(r, sc.cx, sc.cz, sc.radius + 0.015);
    }
  }

  _collideRobotOBBWithCircle(r, cx, cz, radius) {
    const loc = this._worldToRobotLocal(r, cx, cz);
    const b = r.localBounds;
    // Pour le socle central, les doigts avant hauts (>26cm si liftY > 0.03) peuvent passer au-dessus
    const maxBodyX = (r.liftY || 0) > 0.035 && cx === 0 && cz === 0 ? Math.min(b.maxX, 0.20) : b.maxX;

    const closestX = Math.max(b.minX, Math.min(maxBodyX, loc.x));
    const closestZ = Math.max(b.minZ, Math.min(b.maxZ, loc.z));
    const dx = loc.x - closestX;
    const dz = loc.z - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      const dist = Math.sqrt(distSq);
      let nx, nz, pen;
      if (dist > 1e-6) {
        // Normale du cercle vers le robot en repère local = (-dx/dist, -dz/dist)
        nx = -dx / dist;
        nz = -dz / dist;
        pen = radius - dist;
      } else {
        nx = -1;
        nz = 0;
        pen = radius;
      }
      const c = Math.cos(r.yaw);
      const s = Math.sin(r.yaw);
      const wnx = nx * c + nz * s;
      const wnz = -nx * s + nz * c;
      r.x += wnx * pen;
      r.z += wnz * pen;
      const vn = r.vx * wnx + r.vz * wnz;
      if (vn < 0) {
        r.vx -= vn * wnx;
        r.vz -= vn * wnz;
      }
    }
  }

  _collideRobotOBBWithSegment(r, x1, z1, x2, z2, segRadius) {
    // Échantillonnage rapide de la capsule en sphères rapprochées (ultra stable contre une OBB)
    const len = Math.hypot(x2 - x1, z2 - z1);
    const steps = Math.max(2, Math.ceil(len / 0.08));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      this._collideRobotOBBWithCircle(r, x1 + t * (x2 - x1), z1 + t * (z2 - z1), segRadius);
    }
  }

  _collideRobots(dt, robots) {
    let closeContact = false;
    for (let i = 0; i < robots.length; i++) {
      for (let j = i + 1; j < robots.length; j++) {
        const a = robots[i];
        const b = robots[j];
        if (!a.enabled || !b.enabled) continue;

        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dz);
        const ra = a.outerRadius || 0.245;
        const rb = b.outerRadius || 0.245;
        const minDist = ra + rb;

        if (dist < minDist) {
          closeContact = true;
          const nx = dist > 1e-5 ? dx / dist : 1.0;
          const nz = dist > 1e-5 ? dz / dist : 0.0;
          const pen = minDist - dist;
          const ma = a.profile.mass || 6.5;
          const mb = b.profile.mass || 6.5;
          const invSum = 1 / (ma + mb);

          a.x -= nx * pen * (mb * invSum);
          a.z -= nz * pen * (mb * invSum);
          b.x += nx * pen * (ma * invSum);
          b.z += nz * pen * (ma * invSum);

          const rvx = b.vx - a.vx;
          const rvz = b.vz - a.vz;
          const vn = rvx * nx + rvz * nz;
          if (vn < 0) {
            const restitution = 0.15;
            const imp = -(1 + restitution) * vn * invSum;
            a.vx -= imp * mb * nx;
            a.vz -= imp * mb * nz;
            b.vx += imp * ma * nx;
            b.vz += imp * ma * nz;
          }
        }
      }
    }

    // Détection règle R-04 : Extended Pinning (> 5 secondes de blocage contre un mur/obstacle)
    if (closeContact) {
      this.pinningTimer += dt;
      this.pinningAlert = this.pinningTimer > 5.0;
    } else {
      this.pinningTimer = Math.max(0, this.pinningTimer - dt * 2.0);
      if (this.pinningTimer < 4.5) this.pinningAlert = false;
    }
  }

  /**
   * Gestion physique des 7 électro-aimants d'un robot :
   * - Chaque électro-aimant actif cherche le drapeau libre le plus proche dans `captureRadius`.
   * - Dès qu'il l'accroche, le drapeau glisse pour s'aligner PILE sous le centre (mx, mz) de
   *   l'aimant et se soulève légèrement du sol (suspendu par son sommet aimanté).
   * - Tant que l'aimant reste actif, le drapeau suit le robot (avec léger balancement inertiel).
   * - Dès que l'aimant est coupé, le drapeau retombe verticalement au sol.
   */
  _updateRobotMagnets(dt, r, flags) {
    const capRad = r.magnetRange ?? this.magnetSettings.captureRadius;
    const pullK = this.magnetSettings.pullStiffness;
    const liftOffset = r.liftY || 0;

    for (const mag of r.magnets) {
      const wpos = this._robotLocalToWorld(r, mag.x, mag.z);
      const my = mag.y + liftOffset;
      mag.worldX = wpos.x;
      mag.worldY = my;
      mag.worldZ = wpos.z;

      // Si l'aimant est DÉSACTIVÉ mais tenait un drapeau -> lâcher vertical propre sans glissade !
      if (!mag.active) {
        if (mag.capturedFlagId !== null) {
          const fl = flags.find((f) => f.id === mag.capturedFlagId);
          if (fl && fl.heldByRobotId === r.id && fl.heldByMagnetId === mag.id) {
            fl.heldByRobotId = null;
            fl.heldByMagnetId = null;
            fl.vx = r.vx * 0.08;
            fl.vz = r.vz * 0.08;
            fl.vy = 0;
          }
          mag.capturedFlagId = null;
        }
        continue;
      }

      // L'aimant est ACTIVÉ : s'il ne tient pas encore de drapeau, chercher un drapeau libre à portée
      if (mag.capturedFlagId === null) {
        let bestFlag = null;
        let bestDist = Infinity;

        for (const fl of flags) {
          if (fl.heldByRobotId !== null || fl.knockedOver) continue;
          const flagTopY = fl.y + FLAG_SPEC.HEIGHT;
          const dy = Math.abs(my - flagTopY);
          const dxz = Math.hypot(wpos.x - fl.x, wpos.z - fl.z);

          // Tolérance verticale proportionnelle à la puissance de l'aimant (permet de soulever à distance réglée)
          const maxVertGap = Math.max(0.055, capRad * 1.15);
          if (dxz <= capRad && dy <= maxVertGap) {
            const d3 = Math.hypot(dxz, dy * 0.6);
            if (d3 < bestDist) {
              bestDist = d3;
              bestFlag = fl;
            }
          }
        }

        if (bestFlag) {
          mag.capturedFlagId = bestFlag.id;
          bestFlag.heldByRobotId = r.id;
          bestFlag.heldByMagnetId = mag.id;
          bestFlag.onStand = false;
          bestFlag.vx = 0;
          bestFlag.vz = 0;
          bestFlag.vy = 0;
        }
      }

      // Si un drapeau est capturé par cet aimant : alignement exact pile en dessous + suspension
      if (mag.capturedFlagId !== null) {
        const fl = flags.find((f) => f.id === mag.capturedFlagId);
        if (!fl || fl.heldByRobotId !== r.id || fl.heldByMagnetId !== mag.id) {
          mag.capturedFlagId = null;
          continue;
        }

        // Hauteur suspendue : le sommet du drapeau (FLAG_SPEC.HEIGHT = 0.235) colle à la face inférieure de l'aimant
        // On garantit au moins 7 mm de garde au sol pour visualiser clairement que le drapeau est suspendu !
        const targetY = Math.max(0.007, my - FLAG_SPEC.HEIGHT);
        const alpha = 1.0 - Math.exp(-pullK * dt * 2.2);

        fl.x += (wpos.x - fl.x) * alpha;
        fl.z += (wpos.z - fl.z) * alpha;
        fl.y += (targetY - fl.y) * alpha;

        // Balancement pendulaire subtil lié à l'accélération du robot
        const targetTiltX = Math.max(-0.14, Math.min(0.14, -r.az * 0.012));
        const targetTiltZ = Math.max(-0.14, Math.min(0.14, r.ax * 0.012));
        fl.tiltX = (fl.tiltX || 0) + (targetTiltX - (fl.tiltX || 0)) * Math.min(1, dt * 14);
        fl.tiltZ = (fl.tiltZ || 0) + (targetTiltZ - (fl.tiltZ || 0)) * Math.min(1, dt * 14);

        // Si un drapeau suspendu sur un doigt extérieur heurte violemment un mur de l'arène
        const wallLim = ARENA.HALF - FLAG_SPEC.BASE_RADIUS;
        if (Math.abs(fl.x) > wallLim || Math.abs(fl.z) > wallLim) {
          if (this.magnetSettings.detachOnHardImpact && Math.hypot(r.vx, r.vz) > 1.2) {
            fl.heldByRobotId = null;
            fl.heldByMagnetId = null;
            mag.capturedFlagId = null;
          } else {
            // Repousse légèrement le robot pour empêcher le drapeau suspendu de traverser la paroi
            if (fl.x > wallLim)  { const p = fl.x - wallLim;  fl.x -= p; r.x -= p; }
            if (fl.x < -wallLim) { const p = -wallLim - fl.x; fl.x += p; r.x += p; }
            if (fl.z > wallLim)  { const p = fl.z - wallLim;  fl.z -= p; r.z -= p; }
            if (fl.z < -wallLim) { const p = -wallLim - fl.z; fl.z += p; r.z += p; }
          }
        }
      }
    }
  }

  _updateFreeFlags(dt, robots, flags) {
    const obs = ARENA.CENTRAL_OBSTACLE;

    for (const fl of flags) {
      if (fl.heldByRobotId !== null) continue;

      // Retombée au sol sous gravité après lâcher par un électro-aimant
      const floorY = fl.onStand ? obs.CENTER_STAND.height : 0.0;
      if (fl.y > floorY) {
        fl.vy = (fl.vy || 0) - 9.81 * dt;
        fl.y += fl.vy * dt;
        if (fl.y <= floorY) {
          fl.y = floorY;
          fl.vy = 0;
        }
      } else {
        fl.y = floorY;
        fl.vy = 0;
      }

      // Retour amorti à la verticale (drapeau lesté stable)
      fl.tiltX = (fl.tiltX || 0) * Math.exp(-12 * dt);
      fl.tiltZ = (fl.tiltZ || 0) * Math.exp(-12 * dt);

      // Si le Golden Flag sur son socle central est poussé hors du socle (> 9 cm du centre), il descend au sol
      if (fl.onStand && Math.hypot(fl.x, fl.z) > 0.095) {
        fl.onStand = false;
      }

      // Intégration glissement au sol + forte adhérence sur dalles mousse EVA (zéro patinage / zéro rebond)
      fl.x += (fl.vx || 0) * dt;
      fl.z += (fl.vz || 0) * dt;
      const damping = Math.exp(-26.0 * dt);
      fl.vx = (fl.vx || 0) * damping;
      fl.vz = (fl.vz || 0) * damping;
      if (Math.hypot(fl.vx, fl.vz) < 0.012) {
        fl.vx = 0;
        fl.vz = 0;
      }

      // Collisions contre l'entonnoir et les rails de guidage CAO de chaque robot (glissement sans rebond !)
      for (const r of robots) {
        if (!r.enabled) continue;
        if (Math.hypot(fl.x - r.x, fl.z - r.z) > 0.50) continue;
        if (fl.onStand) continue;

        this._collideFlagWithRobotSegments(fl, r);
      }

      // Collisions sans rebond contre les murs de l'arène 4 x 4 m
      const lim = ARENA.HALF - FLAG_SPEC.BASE_RADIUS;
      if (fl.x < -lim) { fl.x = -lim; if (fl.vx < 0) fl.vx = 0; }
      if (fl.x > lim)  { fl.x = lim;  if (fl.vx > 0) fl.vx = 0; }
      if (fl.z < -lim) { fl.z = -lim; if (fl.vz < 0) fl.vz = 0; }
      if (fl.z > lim)  { fl.z = lim;  if (fl.vz > 0) fl.vz = 0; }

      // Collisions contre les tubes PVC au sol et le socle central (sauf si le drapeau est posé dessus)
      if (!fl.onStand) {
        this._pushCircleFromSegment(fl, obs.MAIN_PIPE.x1, obs.MAIN_PIPE.z1, obs.MAIN_PIPE.x2, obs.MAIN_PIPE.z2, FLAG_SPEC.BASE_RADIUS + obs.MAIN_PIPE.radius);
        this._pushCircleFromSegment(fl, obs.CROSS_BAR_NEG.x1, obs.CROSS_BAR_NEG.z1, obs.CROSS_BAR_NEG.x2, obs.CROSS_BAR_NEG.z2, FLAG_SPEC.BASE_RADIUS + obs.CROSS_BAR_NEG.radius);
        this._pushCircleFromSegment(fl, obs.CROSS_BAR_POS.x1, obs.CROSS_BAR_POS.z1, obs.CROSS_BAR_POS.x2, obs.CROSS_BAR_POS.z2, FLAG_SPEC.BASE_RADIUS + obs.CROSS_BAR_POS.radius);
        this._pushCircleFromPoint(fl, obs.CENTER_STAND.x, obs.CENTER_STAND.z, FLAG_SPEC.BASE_RADIUS + obs.CENTER_STAND.radius);
      }

      // Parois des Safe Cylinders : si un drapeau est à l'extérieur, il bute sur l'arc r=0.50m ;
      // s'il a été déposé à l'intérieur (depuis le dessus > 65cm), la paroi le retient à l'intérieur !
      for (const key of ['purple', 'orange']) {
        const sc = ARENA.SAFE_CYLINDERS[key];
        const dx = fl.x - sc.cx;
        const dz = fl.z - sc.cz;
        const d = Math.hypot(dx, dz);
        if (fl.y < sc.height) {
          const outerMin = sc.radius + FLAG_SPEC.BASE_RADIUS;
          const innerMax = sc.radius - FLAG_SPEC.BASE_RADIUS;
          if (d >= sc.radius && d < outerMin && d > 1e-5) {
            fl.x = sc.cx + (dx / d) * outerMin;
            fl.z = sc.cz + (dz / d) * outerMin;
          } else if (d < sc.radius && d > innerMax && d > 1e-5) {
            fl.x = sc.cx + (dx / d) * innerMax;
            fl.z = sc.cz + (dz / d) * innerMax;
          }
        }
      }
    }

    // Collisions Drapeau <-> Drapeau (bases Ø15 cm), y compris les drapeaux suspendus aux aimants
    // qui poussent les drapeaux posés au sol. 3 passes pour éviter toute interpénétration en grappe.
    const minD = FLAG_SPEC.BASE_RADIUS * 2;
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < flags.length; i++) {
        const a = flags[i];
        if (a.onStand) continue;
        const aHeld = a.heldByRobotId !== null;
        for (let j = i + 1; j < flags.length; j++) {
          const b = flags[j];
          if (b.onStand) continue;
          const bHeld = b.heldByRobotId !== null;
          if (aHeld && bHeld && a.heldByRobotId === b.heldByRobotId) continue;
          if (Math.abs(a.y - b.y) > 0.12) continue;
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const d = Math.hypot(dx, dz);
          if (d >= minD) continue;
          const nx = d > 1e-5 ? dx / d : 1;
          const nz = d > 1e-5 ? dz / d : 0;
          const pen = minD - d;
          if (aHeld && bHeld) {
            const ra = robots.find((r) => r.id === a.heldByRobotId);
            const rb = robots.find((r) => r.id === b.heldByRobotId);
            if (ra && rb) {
              ra.x -= nx * pen * 0.5;
              ra.z -= nz * pen * 0.5;
              rb.x += nx * pen * 0.5;
              rb.z += nz * pen * 0.5;
            }
          } else if (aHeld) {
            b.x += nx * pen;
            b.z += nz * pen;
            b.vx *= 0.3;
            b.vz *= 0.3;
          } else if (bHeld) {
            a.x -= nx * pen;
            a.z -= nz * pen;
            a.vx *= 0.3;
            a.vz *= 0.3;
          } else {
            a.x -= nx * pen * 0.5;
            a.z -= nz * pen * 0.5;
            b.x += nx * pen * 0.5;
            b.z += nz * pen * 0.5;
            const vn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
            if (vn < 0) {
              a.vx += vn * 0.5 * nx;
              a.vz += vn * 0.5 * nz;
              b.vx -= vn * 0.5 * nx;
              b.vz -= vn * 0.5 * nz;
            }
          }
        }
      }
    }

    // Repasse finale : un drapeau poussé par un autre ne doit jamais traverser un châssis ni un mur
    const lim = ARENA.HALF - FLAG_SPEC.BASE_RADIUS;
    for (const fl of flags) {
      if (fl.heldByRobotId !== null || fl.onStand) continue;
      for (const r of robots) {
        if (!r.enabled) continue;
        if (Math.hypot(fl.x - r.x, fl.z - r.z) > 0.50) continue;
        this._collideFlagWithRobotSegments(fl, r);
      }
      fl.x = Math.max(-lim, Math.min(lim, fl.x));
      fl.z = Math.max(-lim, Math.min(lim, fl.z));
    }
  }

  _collideFlagWithRobotSegments(fl, r) {
    const loc = this._worldToRobotLocal(r, fl.x, fl.z);
    let lx = loc.x;
    let lz = loc.z;
    let hit = false;

    const resolveList = (segments, rad) => {
      if (!segments) return;
      const radSq = rad * rad;
      for (let i = 0; i < segments.length; i++) {
        const s = segments[i];
        const abx = s.x2 - s.x1;
        const abz = s.z2 - s.z1;
        const abLenSq = abx * abx + abz * abz;
        let t = abLenSq > 1e-8 ? ((lx - s.x1) * abx + (lz - s.z1) * abz) / abLenSq : 0;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const cx = s.x1 + t * abx;
        const cz = s.z1 + t * abz;
        const dx = lx - cx;
        const dz = lz - cz;
        const dSq = dx * dx + dz * dz;
        if (dSq < radSq) {
          const d = Math.sqrt(dSq);
          if (d > 1e-6) {
            const pen = rad - d;
            lx += (dx / d) * pen;
            lz += (dz / d) * pen;
          } else {
            lx += rad;
          }
          hit = true;
        }
      }
    };

    // 4 passes de relaxation géométrique : la paroi de l'entonnoir glisse sans frottement tangentiel
    // ni rebond autour du socle du drapeau, ce qui le guide naturellement au centre du trou !
    for (let pass = 0; pass < 4; pass++) {
      resolveList(r.baseSegments, FLAG_SPEC.RAIL_COLLIDE_RADIUS);
      resolveList(r.stemSegments, FLAG_SPEC.STEM_RADIUS + 0.003);
    }

    if (hit) {
      const w = this._robotLocalToWorld(r, lx, lz);
      fl.x = w.x;
      fl.z = w.z;
      // Zéro impulsion de rebond : le drapeau reste plaqué au sol en mousse et glisse le long de l'entonnoir
      fl.vx *= 0.08;
      fl.vz *= 0.08;
    }
  }

  _pushCircleFromPoint(fl, px, pz, minD) {
    const dx = fl.x - px;
    const dz = fl.z - pz;
    const d = Math.hypot(dx, dz);
    if (d < minD && d > 1e-6) {
      fl.x = px + (dx / d) * minD;
      fl.z = pz + (dz / d) * minD;
    }
  }

  _pushCircleFromSegment(fl, x1, z1, x2, z2, minD) {
    const abx = x2 - x1;
    const abz = z2 - z1;
    const lenSq = abx * abx + abz * abz;
    let t = lenSq > 1e-8 ? ((fl.x - x1) * abx + (fl.z - z1) * abz) / lenSq : 0;
    t = Math.max(0, Math.min(1, t));
    this._pushCircleFromPoint(fl, x1 + t * abx, z1 + t * abz, minD);
  }
}
