import * as THREE from 'three';
import { MATCH_RULES } from './constants.js';

/**
 * Analyse automatiquement n'importe quel assemblage robot SolidWorks (.glb) :
 *  1. Détecte l'échelle (mètres vs millimètres) et pose les roues exactement à Y = 0.
 *  2. Vérifie la conformité réglementaire RoboNexus (50x50x50 cm au départ, <= 93 cm max).
 *  3. Détecte automatiquement les disques d'électro-aimants (~Ø30 mm orientés vers le bas)
 *     si le profil n'a pas déjà une liste d'aimants calibrés.
 *  4. Extrait les coupes 2D exactes des rails de guidage CAO (à Y = 3 cm pour la base Ø15 cm
 *     des drapeaux et Y = 13 cm pour le mât Ø6 cm) afin que n'importe quel châssis en U
 *     guide physiquement les drapeaux vers ses aimants sans configuration manuelle !
 */
export function analyzeAndPrepareRobotModel(rawScene, profile) {
  const root = rawScene.clone(true);

  // Supprimer les noeuds caméra exportés par SolidWorks s'il y en a
  const toRemove = [];
  root.traverse((obj) => {
    if (obj.isCamera || (obj.name && obj.name.toLowerCase().includes('camera'))) {
      toRemove.push(obj);
    }
  });
  toRemove.forEach((o) => o.parent && o.parent.remove(o));

  root.updateMatrixWorld(true);
  let bbox = new THREE.Box3().setFromObject(root);
  let size = new THREE.Vector3();
  bbox.getSize(size);

  // 1. Détection automatique d'échelle (mm -> m si exporté en millimètres)
  let appliedScale = typeof profile.scale === 'number' ? profile.scale : 1.0;
  if (profile.scale === 'auto') {
    const maxDim = Math.max(size.x, size.y, size.z);
    if (maxDim > 10.0) {
      appliedScale = 0.001; // Millimètres -> Mètres
    } else if (maxDim > 2.5) {
      appliedScale = 0.01;  // Centimètres -> Mètres
    } else {
      appliedScale = 1.0;
    }
  }

  // Pivot interne pour appliquer échelle + rotation de référence CAO + mise au sol
  const pivot = new THREE.Group();
  pivot.name = 'RobotCADPivot';
  root.scale.setScalar(appliedScale);

  const yawRad = THREE.MathUtils.degToRad(profile.yawOffsetDeg || 0);
  root.rotation.y = yawRad;
  pivot.add(root);

  pivot.updateMatrixWorld(true);
  bbox = new THREE.Box3().setFromObject(pivot);

  // 2. Mise au sol automatique (Y_min = 0) ou groundOffset explicite
  let groundOffset = 0;
  if (typeof profile.groundOffset === 'number') {
    groundOffset = profile.groundOffset;
  } else {
    groundOffset = -bbox.min.y + 0.0005;
  }
  root.position.y += groundOffset;
  pivot.updateMatrixWorld(true);

  bbox = new THREE.Box3().setFromObject(pivot);
  size = new THREE.Vector3();
  bbox.getSize(size);

  // 3. Extraction des triangles dans le repère local du robot (pivot)
  const triangles = extractLocalTriangles(pivot);

  // 4. Détection automatique des électro-aimants si demandée ou si liste vide
  let magnets = Array.isArray(profile.magnets) && profile.magnets.length > 0
    ? profile.magnets.map((m, i) => ({ ...m, id: m.id || i + 1 }))
    : [];

  if (magnets.length === 0 || profile.autoDetectMagnets) {
    const detected = autoDetectElectromagnets(pivot, triangles);
    if (detected.length > 0) {
      magnets = detected;
    } else if (magnets.length === 0) {
      // Repli intelligent : 1 électro-aimant central sous le châssis
      magnets = [
        {
          id: 1,
          label: 'M1 · Aimant Central',
          x: (bbox.min.x + bbox.max.x) * 0.5,
          y: Math.min(bbox.max.y - 0.01, 0.238),
          z: 0,
          diameter: 0.030,
        },
      ];
    }
  }

  // 5. Extraction des segments de collision 2D exacts du châssis pour guider les drapeaux
  const baseSegments = sliceTrianglesAtHeight(triangles, 0.030);
  const stemSegments = sliceTrianglesAtHeight(triangles, 0.135);

  // 6. Repérage des roues factices SolidWorks (roue_80mm) pour remplacement optionnel par vraies roues omni 45°
  const placeholderWheels = [];
  const detectedWheelCenters = [];
  pivot.updateMatrixWorld(true);
  const invPivot = new THREE.Matrix4().copy(pivot.matrixWorld).invert();

  root.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => {
        if (m.roughness !== undefined) {
          m.roughness = Math.max(0.18, Math.min(0.85, m.roughness));
        }
        m.envMapIntensity = 1.15;
      });
    }

    // Détection des disques de roues placeholder (ex: roue_80mm ou disques verticaux bas Ø70-110mm, épaisseur <= 20mm)
    const wb = new THREE.Box3().setFromObject(obj);
    wb.applyMatrix4(invPivot);
    const ws = new THREE.Vector3();
    const wc = new THREE.Vector3();
    wb.getSize(ws);
    wb.getCenter(wc);

    const nameHint = ((obj.name || '') + ' ' + (obj.parent?.name || '')).toLowerCase();
    const looksLikeThinWheelDisc =
      wb.min.y < 0.02 &&
      Math.abs(ws.y - 0.08) < 0.035 &&
      ((Math.abs(ws.x - ws.y) < 0.015 && ws.z < 0.028) ||
       (Math.abs(ws.z - ws.y) < 0.015 && ws.x < 0.028));

    if (nameHint.includes('roue') || nameHint.includes('wheel') || looksLikeThinWheelDisc) {
      placeholderWheels.push(obj);
      detectedWheelCenters.push({
        x: wc.x,
        y: 0.050,
        z: wc.z,
        // Roues Ø100 mm strictement parallèles au châssis (rouleaux Mecanum à ±45°)
        angleDeg: 0,
        rollerSkew: (wc.x >= 0 ? 1 : -1) * (wc.z >= 0 ? 45 : -45),
      });
    }
  });

  // Vérification homologation règlement (50 x 50 x 50 cm au départ, max 93 cm de haut)
  const tol = 0.002; // 2 mm tolérance métrologique
  const fitsStartBox =
    size.x <= MATCH_RULES.ROBOT_START_MAX + tol &&
    size.z <= MATCH_RULES.ROBOT_START_MAX + tol &&
    size.y <= MATCH_RULES.ROBOT_START_MAX + tol;

  const inspection = {
    lengthCm: +(size.x * 100).toFixed(1),
    widthCm: +(size.z * 100).toFixed(1),
    heightCm: +(size.y * 100).toFixed(1),
    fitsStartBox,
    withinMaxHeight: size.y <= MATCH_RULES.ROBOT_HEIGHT_MAX + tol,
  };

  return {
    pivot,
    bbox,
    size,
    magnets,
    baseSegments,
    stemSegments,
    placeholderWheels,
    wheelPositions:
      Array.isArray(profile.wheelPositions) && profile.wheelPositions.length > 0
        ? profile.wheelPositions
        : detectedWheelCenters,
    inspection,
    appliedScale,
    groundOffset,
  };
}

function extractLocalTriangles(pivot) {
  pivot.updateMatrixWorld(true);
  const invPivot = new THREE.Matrix4().copy(pivot.matrixWorld).invert();
  const tris = [];
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const mat = new THREE.Matrix4();

  pivot.traverse((mesh) => {
    if (!mesh.isMesh || !mesh.geometry) return;
    const geom = mesh.geometry;
    const pos = geom.attributes.position;
    if (!pos) return;
    mat.multiplyMatrices(invPivot, mesh.matrixWorld);
    const index = geom.index;
    const triCount = index ? index.count / 3 : pos.count / 3;

    for (let t = 0; t < triCount; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

      v0.fromBufferAttribute(pos, i0).applyMatrix4(mat);
      v1.fromBufferAttribute(pos, i1).applyMatrix4(mat);
      v2.fromBufferAttribute(pos, i2).applyMatrix4(mat);

      tris.push([
        v0.x, v0.y, v0.z,
        v1.x, v1.y, v1.z,
        v2.x, v2.y, v2.z,
      ]);
    }
  });
  return tris;
}

/**
 * Détecte automatiquement les disques horizontaux orientés vers le bas (diamètre ~22 à 44 mm)
 * représentant les électro-aimants dans un assemblage SolidWorks.
 */
function autoDetectElectromagnets(pivot, triangles) {
  // 1. Priorité aux noeuds nommés explicitement "aimant" / "magnet"
  const named = [];
  pivot.updateMatrixWorld(true);
  const invPivot = new THREE.Matrix4().copy(pivot.matrixWorld).invert();
  pivot.traverse((obj) => {
    if (!obj.name) return;
    const low = obj.name.toLowerCase();
    if (low.includes('aimant') || low.includes('magnet') || low.includes('electro')) {
      const b = new THREE.Box3().setFromObject(obj);
      if (!b.isEmpty()) {
        b.applyMatrix4(invPivot);
        const sz = new THREE.Vector3();
        const ct = new THREE.Vector3();
        b.getSize(sz);
        b.getCenter(ct);
        if (sz.x < 0.08 && sz.z < 0.08) {
          named.push({
            x: +ct.x.toFixed(4),
            y: +b.min.y.toFixed(4),
            z: +ct.z.toFixed(4),
            diameter: +((sz.x + sz.z) * 0.5).toFixed(3),
          });
        }
      }
    }
  });
  if (named.length > 0) {
    return sortAndLabelMagnets(named);
  }

  // 2. Analyse géométrique : recherche des disques horizontaux orientés vers le bas (ny < -0.96)
  const byY = new Map();
  for (let i = 0; i < triangles.length; i++) {
    const tr = triangles[i];
    const ux = tr[3] - tr[0], uy = tr[4] - tr[1], uz = tr[5] - tr[2];
    const vx = tr[6] - tr[0], vy = tr[7] - tr[1], vz = tr[8] - tr[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const area2 = Math.hypot(nx, ny, nz);
    if (area2 < 1e-9) continue;
    const nyUnit = ny / area2;
    if (nyUnit > -0.96) continue;

    const ym = (tr[1] + tr[4] + tr[7]) / 3;
    if (ym < 0.08) continue; // Les électro-aimants sont en hauteur (> 8 cm du sol)
    const key = Math.round(ym * 2000) / 2000; // Pas de 0.5 mm
    if (!byY.has(key)) byY.set(key, []);
    byY.get(key).push({
      cx: (tr[0] + tr[3] + tr[6]) / 3,
      cz: (tr[2] + tr[5] + tr[8]) / 3,
      y: ym,
      area: 0.5 * area2,
      tr,
    });
  }

  const candidates = [];
  for (const [, list] of byY.entries()) {
    // Regroupement spatial (rayon 28 mm)
    const parent = list.map((_, idx) => idx);
    const find = (a) => {
      while (parent[a] !== a) {
        parent[a] = parent[parent[a]];
        a = parent[a];
      }
      return a;
    };
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (Math.hypot(list[i].cx - list[j].cx, list[i].cz - list[j].cz) < 0.028) {
          const ri = find(i), rj = find(j);
          if (ri !== rj) parent[ri] = rj;
        }
      }
    }

    const clusters = new Map();
    list.forEach((item, idx) => {
      const r = find(idx);
      if (!clusters.has(r)) clusters.set(r, []);
      clusters.get(r).push(item);
    });

    for (const cl of clusters.values()) {
      if (cl.length < 6) continue;
      let totArea = 0, wx = 0, wz = 0, wy = 0;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const it of cl) {
        totArea += it.area;
        wx += it.cx * it.area;
        wz += it.cz * it.area;
        wy += it.y * it.area;
        const t = it.tr;
        minX = Math.min(minX, t[0], t[3], t[6]);
        maxX = Math.max(maxX, t[0], t[3], t[6]);
        minZ = Math.min(minZ, t[2], t[5], t[8]);
        maxZ = Math.max(maxZ, t[2], t[5], t[8]);
      }
      const dx = maxX - minX;
      const dz = maxZ - minZ;
      const areaCm2 = totArea * 1e4;
      // Disque de Ø20mm à Ø46mm (aire 3.1 à 16.6 cm², ratio aspect circulaire ~1:1)
      if (
        dx >= 0.020 && dx <= 0.046 &&
        dz >= 0.020 && dz <= 0.046 &&
        Math.abs(dx - dz) <= 0.006 &&
        areaCm2 >= 3.0 && areaCm2 <= 17.0
      ) {
        candidates.push({
          x: +(wx / totArea).toFixed(4),
          y: +(wy / totArea).toFixed(4),
          z: +(wz / totArea).toFixed(4),
          diameter: +((dx + dz) * 0.5).toFixed(3),
        });
      }
    }
  }

  return sortAndLabelMagnets(candidates);
}

function sortAndLabelMagnets(list) {
  // Trier de l'avant (+X) vers l'arrière (-X), puis de gauche (-Z) à droite (+Z)
  const sorted = [...list].sort((a, b) => {
    if (Math.abs(b.x - a.x) > 0.04) return b.x - a.x;
    return a.z - b.z;
  });
  return sorted.map((m, idx) => ({
    id: idx + 1,
    label: `M${idx + 1} · Aimant (${Math.round(m.x * 100)}, ${Math.round(m.z * 100)} cm)`,
    x: m.x,
    y: m.y,
    z: m.z,
    diameter: m.diameter || 0.030,
  }));
}

/**
 * Coupe le maillage 3D par un plan horizontal Y = height et simplifie les segments 2D
 * obtenus via une grille spatiale de 5 mm pour garantir des performances temps réel (<0.05 ms).
 */
function sliceTrianglesAtHeight(triangles, height) {
  const rawSegments = [];
  for (let i = 0; i < triangles.length; i++) {
    const t = triangles[i];
    const pts = [
      [t[0], t[1], t[2]],
      [t[3], t[4], t[5]],
      [t[6], t[7], t[8]],
    ];
    const hits = [];
    for (let e = 0; e < 3; e++) {
      const a = pts[e];
      const b = pts[(e + 1) % 3];
      const da = a[1] - height;
      const db = b[1] - height;
      if ((da < 0 && db > 0) || (da > 0 && db < 0) || (da === 0 && db !== 0)) {
        const u = (height - a[1]) / (b[1] - a[1]);
        hits.push([a[0] + u * (b[0] - a[0]), a[2] + u * (b[2] - a[2])]);
      }
    }
    if (hits.length >= 2) {
      const dx = hits[1][0] - hits[0][0];
      const dz = hits[1][1] - hits[0][1];
      if (dx * dx + dz * dz > 1e-7) {
        rawSegments.push([hits[0][0], hits[0][1], hits[1][0], hits[1][1]]);
      }
    }
  }

  // Précision fine (1 mm) en ignorant les micro-triangles (< 3 mm) des vis moteurs pour garder un entonnoir parfaitement lisse
  const quant = (v) => Math.round(v * 1000) / 1000;
  const seen = new Set();
  const clean = [];
  for (const s of rawSegments) {
    if (Math.hypot(s[2] - s[0], s[3] - s[1]) < 0.003) continue;
    const x1 = quant(s[0]), z1 = quant(s[1]);
    const x2 = quant(s[2]), z2 = quant(s[3]);
    if (x1 === x2 && z1 === z2) continue;
    const k1 = `${x1},${z1}`;
    const k2 = `${x2},${z2}`;
    const key = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
    if (!seen.has(key)) {
      seen.add(key);
      clean.push({ x1, z1, x2, z2 });
    }
  }
  return clean;
}
