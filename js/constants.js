// Constantes officielles — RoboNexus World Championship (Capture the Flag v1.0)
// Toutes les dimensions sont en mètres (système Three.js : Y vertical vers le haut).

export const ARENA = {
  SIZE: 4.0,
  HALF: 2.0,
  WALL_HEIGHT: 0.40,
  // Décalage exact extrait de Assem1_simu.glb pour centrer le tapis 4x4m en (0, 0, 0) avec sol à Y = 0
  GLB_OFFSET: { x: -1.8306, y: -0.2794, z: -2.1908 },

  // Obstacle central en tubes PVC Ø10 cm + passages latéraux de 60 cm (hauteur max 50 cm)
  CENTRAL_OBSTACLE: {
    MAIN_PIPE: { x1: 0.0, z1: -1.35, x2: 0.0, z2: 1.35, radius: 0.054, height: 0.135 },
    CROSS_BAR_NEG: { x1: -0.55, z1: -1.35, x2: 0.55, z2: -1.35, radius: 0.054, height: 0.130 },
    CROSS_BAR_POS: { x1: -0.55, z1: 1.35, x2: 0.55, z2: 1.35, radius: 0.054, height: 0.130 },
    CENTER_STAND: { x: 0.0, z: 0.0, radius: 0.095, height: 0.260 },
    SIDE_ARCH_CLEARANCE_Y: 0.50,
    SIDE_ARCH_Z_MIN: 1.35,
  },

  // Safe Cylinders aux coins opposés (rayon 50 cm, hauteur paroi 65 cm, max 3 drapeaux)
  SAFE_CYLINDERS: {
    purple: { id: 'purple_safe', team: 'purple', label: 'Cylindre Bleu', cx: -2.0, cz: 2.0, radius: 0.50, height: 0.65, maxFlags: 3 },
    orange: { id: 'orange_safe', team: 'orange', label: 'Cylindre Orange', cx: 2.0, cz: -2.0, radius: 0.50, height: 0.65, maxFlags: 3 },
  },

  // Start Areas (70 x 70 cm marquées au sol, sans relief, valides comme zones de score, max 3 drapeaux chacune)
  START_AREAS: [
    {
      id: 'purple_left',
      team: 'purple',
      label: 'Départ Hermès · Bleu',
      shortLabel: 'Bleu G',
      minX: -2.00, maxX: -1.30,
      minZ: 0.40, maxZ: 1.10,
      spawnX: -1.65, spawnZ: 0.75, spawnYaw: 0,
      maxFlags: 3,
    },
    {
      id: 'purple_right',
      team: 'purple',
      label: 'Départ Argos · Bleu',
      shortLabel: 'Bleu D',
      minX: -2.00, maxX: -1.30,
      minZ: -1.10, maxZ: -0.40,
      spawnX: -1.65, spawnZ: -0.75, spawnYaw: 0,
      maxFlags: 3,
    },
    {
      id: 'orange_right',
      team: 'orange',
      label: 'Départ Hermès · Orange',
      shortLabel: 'Orange D',
      minX: 1.30, maxX: 2.00,
      minZ: -1.10, maxZ: -0.40,
      spawnX: 1.65, spawnZ: -0.75, spawnYaw: Math.PI,
      maxFlags: 3,
    },
    {
      id: 'orange_left',
      team: 'orange',
      label: 'Départ Argos · Orange',
      shortLabel: 'Orange G',
      minX: 1.30, maxX: 2.00,
      minZ: 0.40, maxZ: 1.10,
      spawnX: 1.65, spawnZ: 0.75, spawnYaw: Math.PI,
      maxFlags: 3,
    },
  ],
};

export const FLAG_SPEC = {
  BASE_RADIUS: 0.075,         // Ø 15 cm officiel
  RAIL_COLLIDE_RADIUS: 0.0695, // Glissement fluide sans coincement dans l'entonnoir et le couloir CAO de 15.2 cm
  STEM_RADIUS: 0.030,         // Ø 6 cm corps central
  HEIGHT: 0.235,              // 23 cm + aimant néodyme 5 mm au sommet
  MAGNET_DIAMETER: 0.028,     // Ø 28 mm x 5 mm NdFeB
  MASS: 0.50,                 // ~500 g
};

// Positions exactes des 15 drapeaux relevées sur l'assemblage SolidWorks (grille dalles 50 cm)
export const INITIAL_FLAGS = [
  // 7 Drapeaux Équipe Bleue (Camp X < 0)
  { id: 1, team: 'purple', x: -1.00, y: 0.0, z: 1.50, onStand: false },
  { id: 2, team: 'purple', x: -1.00, y: 0.0, z: 0.50, onStand: false },
  { id: 3, team: 'purple', x: -1.00, y: 0.0, z: -0.50, onStand: false },
  { id: 4, team: 'purple', x: -1.00, y: 0.0, z: -1.50, onStand: false },
  { id: 5, team: 'purple', x: -0.50, y: 0.0, z: 0.75, onStand: false },
  { id: 6, team: 'purple', x: -0.50, y: 0.0, z: 0.00, onStand: false },
  { id: 7, team: 'purple', x: -0.50, y: 0.0, z: -0.75, onStand: false },

  // 7 Drapeaux Équipe Orange (Camp X > 0)
  { id: 8,  team: 'orange', x: 1.00, y: 0.0, z: 1.50, onStand: false },
  { id: 9,  team: 'orange', x: 1.00, y: 0.0, z: 0.50, onStand: false },
  { id: 10, team: 'orange', x: 1.00, y: 0.0, z: -0.50, onStand: false },
  { id: 11, team: 'orange', x: 1.00, y: 0.0, z: -1.50, onStand: false },
  { id: 12, team: 'orange', x: 0.50, y: 0.0, z: 0.75, onStand: false },
  { id: 13, team: 'orange', x: 0.50, y: 0.0, z: 0.00, onStand: false },
  { id: 14, team: 'orange', x: 0.50, y: 0.0, z: -0.75, onStand: false },

  // 15e Drapeau : Golden Flag central sur socle à 26 cm de hauteur
  { id: 15, team: 'gold',   x: 0.00, y: 0.260, z: 0.00, onStand: true },
];

export const MATCH_RULES = {
  TOTAL_DURATION: 180,       // 3 minutes (180 s)
  AUTO_DURATION: 45,         // 45 s Autonome
  TELEOP_DURATION: 135,      // 2 min 15 s Driver-Controlled
  POINTS_OWN_FLAG: 2,        // +2 pts propre drapeau en zone valide
  POINTS_STOLEN_FLAG: 4,     // +4 pts drapeau adverse volé en zone valide
  POINTS_AUTO_BONUS: 1,      // +1 pt permanent par drapeau marqué pendant les 45s d'Autonome
  MAX_FLAGS_PER_ZONE: 3,     // Max 3 drapeaux comptabilisés par zone
  ROBOT_START_MAX: 0.50,     // 50 x 50 x 50 cm au départ
  ROBOT_HEIGHT_MAX: 0.93,    // 93 cm max en cours de match
};

export const TEAM_COLORS = {
  purple: {
    hex: 0x2b4bdb,
    css: '#3B66F5',
    emissive: 0x16287a,
    name: 'Équipe Bleue',
  },
  orange: {
    hex: 0xea580c,
    css: '#F97316',
    emissive: 0x5c1d06,
    name: 'Équipe Orange',
  },
  gold: {
    hex: 0xf59e0b,
    css: '#F59E0B',
    emissive: 0x78350f,
    name: 'Golden Flag',
  },
};
