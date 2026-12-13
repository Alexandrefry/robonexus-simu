import * as THREE from 'three';

/**
 * Génère une roue omnidirectionnelle / Mecanum 3D réaliste de Ø100 mm (rayon = 0.050 m),
 * montée STRICTEMENT PARALLÈLE au châssis du robot (axe de rotation selon Z local),
 * équipée de 10 rouleaux en caoutchouc inclinés à ±45° pour la translation holonome.
 */
export function createOmniWheelAssembly(radius = 0.050, accentHex = 0x2b4bdb, rollerSkewDeg = 45) {
  const wheelMount = new THREE.Group();
  wheelMount.name = 'OmniWheelMount100mm';

  // Groupe tournant autour de l'arbre moteur (axe Z local)
  const spinner = new THREE.Group();
  spinner.name = 'OmniWheelSpinner';
  wheelMount.add(spinner);

  const width = 0.028; // Épaisseur roue 28 mm
  const hubMat = new THREE.MeshStandardMaterial({
    color: 0x22293d,
    metalness: 0.78,
    roughness: 0.28,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    metalness: 0.45,
    roughness: 0.32,
  });
  const rollerMat = new THREE.MeshStandardMaterial({
    color: 0x12141c,
    metalness: 0.08,
    roughness: 0.88,
  });
  const axleMat = new THREE.MeshStandardMaterial({
    color: 0xd1d8e6,
    metalness: 0.90,
    roughness: 0.18,
  });

  // Moyeu central aluminium Ø68 mm
  const hubGeo = new THREE.CylinderGeometry(radius * 0.68, radius * 0.68, width * 0.86, 24);
  hubGeo.rotateX(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, hubMat);
  hub.castShadow = true;
  spinner.add(hub);

  // Flasques latéraux couleur alliance
  const ringGeo = new THREE.TorusGeometry(radius * 0.52, 0.0032, 10, 28);
  const ring1 = new THREE.Mesh(ringGeo, accentMat);
  ring1.position.z = width * 0.44;
  const ring2 = ring1.clone();
  ring2.position.z = -width * 0.44;
  spinner.add(ring1, ring2);

  // Moyeu d'accouplement arbre moteur
  const axleGeo = new THREE.CylinderGeometry(0.008, 0.008, width * 1.05, 14);
  axleGeo.rotateX(Math.PI / 2);
  spinner.add(new THREE.Mesh(axleGeo, axleMat));

  // 10 rouleaux Mecanum inclinés à ±45° répartis sur le diamètre extérieur exact de 100 mm
  const numRollers = 10;
  const rollerRadius = radius * 0.20; // 10 mm
  const rollerLen = width * 0.95;
  const orbitR = radius - rollerRadius;
  const rollerGeo = new THREE.CapsuleGeometry(rollerRadius * 0.92, rollerLen * 0.46, 6, 12);
  const skewRad = THREE.MathUtils.degToRad(rollerSkewDeg);

  for (let i = 0; i < numRollers; i++) {
    const theta = (i / numRollers) * Math.PI * 2;
    const holder = new THREE.Group();
    holder.position.set(Math.cos(theta) * orbitR, Math.sin(theta) * orbitR, 0);
    // Aligner la tangente du rouleau sur le cercle dans le plan XY
    holder.rotation.z = theta;

    const roller = new THREE.Mesh(rollerGeo, rollerMat);
    // En position theta=0, la tangente est +Y (axe par défaut de CapsuleGeometry) et la normale radiale est +X :
    // une rotation autour de X incline le rouleau de ±45° par rapport au plan de la roue (Mecanum !)
    roller.rotation.x = skewRad;
    roller.castShadow = true;
    holder.add(roller);
    spinner.add(holder);
  }

  wheelMount.userData.spinner = spinner;
  wheelMount.userData.radius = radius;
  return wheelMount;
}
