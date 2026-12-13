import { ARENA, FLAG_SPEC, MATCH_RULES } from './constants.js';

/**
 * Moteur de règles officielles RoboNexus Capture the Flag (Rulebook v1.0)
 * + Intelligence Artificielle tactique pour s'entraîner seul contre un adversaire ou avec un coéquipier.
 */
export class MatchManager {
  constructor() {
    this.mode = 'match'; // 'match' (3:00 = 45s Auto + 2m15s Teleop) | 'practice' (libre + chrono) | 'tiebreaker' (Golden Flag)
    this.phase = 'READY'; // 'READY' | 'AUTONOMOUS' | 'TELEOP' | 'FINISHED'
    this.timeRemaining = MATCH_RULES.TOTAL_DURATION;
    this.elapsedTime = 0;
    this.running = false;
    this.winnerMessage = '';

    // Bonus autonomes acquis définitivement (Rulebook Table 3 : restent acquis même si le drapeau bouge ensuite)
    this.autoBonusFlags = {
      purple: new Set(),
      orange: new Set(),
    };

    // État calculé en temps réel
    this.score = {
      purple: { total: 0, ownFlags: 0, stolenFlags: 0, autoBonus: 0, penaltyPts: 0 },
      orange: { total: 0, ownFlags: 0, stolenFlags: 0, autoBonus: 0, penaltyPts: 0 },
    };
    this.zoneStats = {};
  }

  reset(mode = this.mode) {
    this.mode = mode;
    this.running = false;
    this.elapsedTime = 0;
    this.winnerMessage = '';
    this.autoBonusFlags.purple.clear();
    this.autoBonusFlags.orange.clear();

    if (mode === 'match') {
      this.timeRemaining = MATCH_RULES.TOTAL_DURATION;
      this.phase = 'READY';
    } else if (mode === 'tiebreaker') {
      this.timeRemaining = 120; // Tie-breaker driver-controlled
      this.phase = 'READY';
    } else {
      this.timeRemaining = 0;
      this.phase = 'PRACTICE';
    }
  }

  start() {
    if (this.phase === 'FINISHED') {
      this.reset(this.mode);
    }
    this.running = true;
    if (this.mode === 'match' && this.phase === 'READY') {
      this.phase = 'AUTONOMOUS';
    } else if (this.mode === 'tiebreaker' && this.phase === 'READY') {
      this.phase = 'TELEOP';
    } else if (this.mode === 'practice') {
      this.phase = 'PRACTICE';
    }
  }

  pause() {
    this.running = false;
  }

  toggleStartPause() {
    if (this.running) this.pause();
    else this.start();
  }

  update(dt, robots, flags) {
    if (this.running) {
      this.elapsedTime += dt;
      if (this.mode === 'match') {
        this.timeRemaining = Math.max(0, MATCH_RULES.TOTAL_DURATION - this.elapsedTime);
        if (this.elapsedTime < MATCH_RULES.AUTO_DURATION) {
          this.phase = 'AUTONOMOUS';
        } else if (this.timeRemaining > 0) {
          this.phase = 'TELEOP';
        } else {
          this.phase = 'FINISHED';
          this.running = false;
          this._computeWinner();
        }
      } else if (this.mode === 'tiebreaker') {
        this.timeRemaining = Math.max(0, 120 - this.elapsedTime);
        if (this.timeRemaining <= 0) {
          this.phase = 'FINISHED';
          this.running = false;
          this.winnerMessage = 'Temps écoulé en Golden Flag !';
        }
      } else {
        // Mode Entraînement libre : chronomètre croissant pour mesurer ses temps de cycle !
        this.timeRemaining = this.elapsedTime;
      }
    }

    this._evaluateScores(flags);
  }

  _evaluateScores(flags) {
    const zones = [
      ...ARENA.START_AREAS.map((z) => ({ ...z, type: 'rect' })),
      { ...ARENA.SAFE_CYLINDERS.purple, type: 'circle' },
      { ...ARENA.SAFE_CYLINDERS.orange, type: 'circle' },
    ];

    const breakdown = {
      purple: { total: 0, ownFlags: 0, stolenFlags: 0, autoBonus: 0 },
      orange: { total: 0, ownFlags: 0, stolenFlags: 0, autoBonus: 0 },
    };
    const zStats = {};

    for (const z of zones) {
      const validInZone = [];
      for (const fl of flags) {
        // Règle officielle p.21 : debout, entièrement dans la zone, et NON tenu par un robot
        if (fl.heldByRobotId !== null || fl.knockedOver) continue;
        if (fl.y > 0.05) continue; // Doit être posé au sol

        let inside = false;
        const margin = FLAG_SPEC.BASE_RADIUS - 0.020; // Tolérance visuelle de ligne de 2 cm
        if (z.type === 'rect') {
          inside =
            fl.x - margin >= z.minX &&
            fl.x + margin <= z.maxX &&
            fl.z - margin >= z.minZ &&
            fl.z + margin <= z.maxZ;
        } else {
          const d = Math.hypot(fl.x - z.cx, fl.z - z.cz);
          inside = d + margin <= z.radius;
        }

        if (inside) {
          validInZone.push(fl);
        }
      }

      // Tie-Breaker Golden Flag : victoire instantanée dès que le Golden Flag est posé dans sa zone !
      if (this.mode === 'tiebreaker' && this.running) {
        const hasGold = validInZone.some((f) => f.team === 'gold');
        if (hasGold) {
          this.phase = 'FINISHED';
          this.running = false;
          this.winnerMessage =
            z.team === 'purple'
              ? 'Victoire immédiate Équipe Bleue (Golden Flag capturé)'
              : 'Victoire immédiate Équipe Orange (Golden Flag capturé)';
        }
      }

      // Trier pour compter d'abord les drapeaux adverses volés (+4 pts) avant les propres drapeaux (+2 pts)
      validInZone.sort((a, b) => {
        const pa = a.team !== z.team ? 4 : 2;
        const pb = b.team !== z.team ? 4 : 2;
        return pb - pa;
      });

      const counted = validInZone.slice(0, MATCH_RULES.MAX_FLAGS_PER_ZONE);
      zStats[z.id] = {
        label: z.shortLabel || z.label,
        team: z.team,
        totalPresent: validInZone.length,
        counted: counted.length,
        saturated: validInZone.length > MATCH_RULES.MAX_FLAGS_PER_ZONE,
      };

      for (const fl of counted) {
        if (fl.team === 'gold') continue; // Golden flag ne compte qu'en tie-breaker (ou +5 si custom)
        const isSteal = fl.team !== z.team;
        if (isSteal) {
          breakdown[z.team].stolenFlags += 1;
          breakdown[z.team].total += MATCH_RULES.POINTS_STOLEN_FLAG;
        } else {
          breakdown[z.team].ownFlags += 1;
          breakdown[z.team].total += MATCH_RULES.POINTS_OWN_FLAG;
        }

        // Bonus Autonome (+1 pt permanent acquis pendant les 45 premières secondes)
        if (this.mode === 'match' && this.running && this.phase === 'AUTONOMOUS') {
          this.autoBonusFlags[z.team].add(fl.id);
        }
      }
    }

    for (const team of ['purple', 'orange']) {
      breakdown[team].autoBonus = this.autoBonusFlags[team].size * MATCH_RULES.POINTS_AUTO_BONUS;
      breakdown[team].total += breakdown[team].autoBonus;
    }

    this.score = breakdown;
    this.zoneStats = zStats;
  }

  _computeWinner() {
    const p = this.score.purple.total;
    const o = this.score.orange.total;
    if (p > o) {
      this.winnerMessage = `Victoire Équipe Bleue (${p} à ${o})`;
    } else if (o > p) {
      this.winnerMessage = `Victoire Équipe Orange (${o} à ${p})`;
    } else {
      this.winnerMessage = `Égalité (${p} - ${o}) — Tie-Breaker Golden Flag recommandé`;
    }
  }
}

/**
 * Pilote IA Tactique (pour s'entraîner en 1v1 contre un robot adverse autonome,
 * ou tester la coopération à 2 robots, ou simuler la phase Autonome de 45 s).
 * Contourne intelligemment l'obstacle central en PVC via les couloirs latéraux de 60 cm (|Z| = 1.68 m) !
 */
export class TacticalBotAI {
  constructor() {
    this.stateByRobot = new Map();
  }

  reset() {
    this.stateByRobot.clear();
  }

  computeControl(dt, robot, allRobots, flags, matchManager, strategy = 'balanced') {
    if (!this.stateByRobot.has(robot.id)) {
      this.stateByRobot.set(robot.id, {
        mode: 'COLLECT',
        dropCooldown: 0,
        stuckTimer: 0,
        lastX: robot.x,
        lastZ: robot.z,
      });
    }
    const st = this.stateByRobot.get(robot.id);

    // Anti-blocage si le robot patine contre un obstacle
    if (Math.hypot(robot.x - st.lastX, robot.z - st.lastZ) < 0.008) {
      st.stuckTimer += dt;
    } else {
      st.stuckTimer = 0;
      st.lastX = robot.x;
      st.lastZ = robot.z;
    }
    if (st.stuckTimer > 1.2) {
      if (st.stuckTimer > 1.9) st.stuckTimer = 0;
      return { forward: -0.65, strafe: 0.55, turn: 0.7, boost: 0.9, liftDelta: 0 };
    }

    if (st.dropCooldown > 0) {
      st.dropCooldown -= dt;
      // Reculer proprement après avoir déposé ses drapeaux dans la Start Area
      return { forward: -0.75, strafe: 0, turn: 0, boost: 0.85, liftDelta: 0 };
    }

    const heldCount = robot.magnets.filter((m) => m.capturedFlagId !== null).length;
    const totalMagnets = robot.magnets.length;

    // Zones de dépôt de l'équipe du robot non saturées (< 3 drapeaux)
    const teamZones = ARENA.START_AREAS.filter((z) => {
      if (z.team !== robot.team) return false;
      const zs = matchManager.zoneStats[z.id];
      return !zs || zs.totalPresent < MATCH_RULES.MAX_FLAGS_PER_ZONE;
    });

    // Choisir s'il faut aller déposer (dès 3 drapeaux capturés pour remplir une Start Area, ou plus aucun drapeau libre)
    const freeTargets = this._findCandidateFlags(robot, flags, matchManager, strategy);
    if ((heldCount >= Math.min(3, totalMagnets) && teamZones.length > 0) || (heldCount > 0 && freeTargets.length === 0)) {
      st.mode = 'SCORE';
    } else if (heldCount === 0) {
      st.mode = 'COLLECT';
    }

    if (st.mode === 'COLLECT') {
      // Activer tous les électro-aimants libres
      for (const m of robot.magnets) {
        if (m.capturedFlagId === null) m.active = true;
      }
      if (freeTargets.length === 0) {
        return { forward: 0, strafe: 0, turn: 0, boost: 1.0, liftDelta: 0 };
      }
      const target = freeTargets[0];
      return this._navigateTo(robot, target.x, target.z, 0.88);
    }

    // Mode SCORE : rentrer dans la Start Area libre la plus proche et couper les aimants
    if (teamZones.length === 0) {
      return { forward: 0, strafe: 0, turn: 0, boost: 1.0, liftDelta: 0 };
    }
    teamZones.sort(
      (a, b) => Math.hypot(a.spawnX - robot.x, a.spawnZ - robot.z) - Math.hypot(b.spawnX - robot.x, b.spawnZ - robot.z)
    );
    const zone = teamZones[0];
    const dist = Math.hypot(zone.spawnX - robot.x, zone.spawnZ - robot.z);
    if (dist < 0.16) {
      // Lâcher jusqu'à (3 - déjà présents) drapeaux !
      const zs = matchManager.zoneStats[zone.id];
      let slotsLeft = MATCH_RULES.MAX_FLAGS_PER_ZONE - (zs ? zs.totalPresent : 0);
      for (const m of robot.magnets) {
        if (m.capturedFlagId !== null && slotsLeft > 0) {
          m.active = false;
          slotsLeft--;
        } else if (m.capturedFlagId === null) {
          m.active = false;
        }
      }
      st.dropCooldown = 0.85;
      st.mode = 'COLLECT';
      return { forward: -0.5, strafe: 0, turn: 0, boost: 0.8, liftDelta: 0 };
    }

    return this._navigateTo(robot, zone.spawnX, zone.spawnZ, 0.92);
  }

  _findCandidateFlags(robot, flags, matchManager, strategy) {
    // Exclure les drapeaux déjà posés dans une de nos propres Start Areas
    const ownZones = ARENA.START_AREAS.filter((z) => z.team === robot.team);
    const isAlreadyScoredForUs = (fl) =>
      ownZones.some(
        (z) => fl.x >= z.minX && fl.x <= z.maxX && fl.z >= z.minZ && fl.z <= z.maxZ
      );

    const list = flags.filter((fl) => {
      if (fl.heldByRobotId !== null || fl.onStand || fl.team === 'gold') return false;
      if (isAlreadyScoredForUs(fl)) return false;
      return true;
    });

    list.sort((a, b) => {
      const da = Math.hypot(a.x - robot.x, a.z - robot.z);
      const db = Math.hypot(b.x - robot.x, b.z - robot.z);
      // Pondération stratégique : 'aggressive' favorise le vol chez l'adversaire (+4 pts)
      const bonusA = strategy === 'aggressive' && a.team !== robot.team ? -0.9 : 0;
      const bonusB = strategy === 'aggressive' && b.team !== robot.team ? -0.9 : 0;
      return da + bonusA - (db + bonusB);
    });
    return list;
  }

  _navigateTo(robot, tx, tz, speedScale = 0.9) {
    let wx = tx;
    let wz = tz;

    // Si la cible est de l'autre côté du tube PVC central (X = 0), passer par le couloir latéral de 60 cm (|Z| = 1.68 m)
    const crossesCenter = (robot.x < -0.12 && tx > 0.12) || (robot.x > 0.12 && tx < -0.12);
    if (crossesCenter && Math.abs(robot.z) < 1.48) {
      const sideZ = robot.z >= 0 ? 1.70 : -1.70;
      wx = robot.x < 0 ? -0.35 : 0.35;
      wz = sideZ;
    } else if (crossesCenter && Math.abs(robot.z) >= 1.48) {
      // Traverser le couloir latéral tout droit avant de rabattre vers le centre
      wx = tx < 0 ? -0.38 : 0.38;
      wz = robot.z >= 0 ? 1.70 : -1.70;
    }

    const dx = wx - robot.x;
    const dz = wz - robot.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.02) {
      return { forward: 0, strafe: 0, turn: 0, boost: 1.0, liftDelta: 0 };
    }

    // Orienter l'avant (+X) du robot vers la cible tout en se déplaçant en holonome !
    const desiredYaw = Math.atan2(-dz, dx);
    let yawErr = desiredYaw - robot.yaw;
    while (yawErr > Math.PI) yawErr -= Math.PI * 2;
    while (yawErr < -Math.PI) yawErr += Math.PI * 2;

    const c = Math.cos(robot.yaw);
    const s = Math.sin(robot.yaw);
    const vxNorm = (dx / dist) * speedScale * Math.min(1, dist * 3.2);
    const vzNorm = (dz / dist) * speedScale * Math.min(1, dist * 3.2);

    const localFwd = vxNorm * c - vzNorm * s;
    const localStr = vxNorm * s + vzNorm * c;
    const turn = Math.max(-1, Math.min(1, -yawErr * 1.9));

    return {
      forward: localFwd,
      strafe: localStr,
      turn,
      boost: dist < 0.25 ? 0.55 : 0.95,
      liftDelta: 0,
    };
  }
}
