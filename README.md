# Simulateur Tactique RoboNexus — DaVinciBot (`Capture the Flag`)

> **Devise DaVinciBot :** *« Concevoir. Construire. Concourir. »*

Simulateur 3D WebGL temps réel conçu à partir des assemblages CAO SolidWorks de l'équipe **DaVinciBot (ESILV)** pour l'entraînement au pilotage et la conception des stratégies autonomes (45 secondes) du **RoboNexus World Championship (*Tactical Capture the Flag*)**.

## Accès en ligne (GitHub Pages)

Le simulateur est accessible directement dans n'importe quel navigateur sans aucune installation :
- **Lien direct :** https://alexandrefry.github.io/robonexus-simu/

Pour une exécution locale hors-ligne sous Windows, double-cliquez simplement sur **`Lancer_Simulateur_RoboNexus.bat`** (`http://127.0.0.1:8765`).

## Fonctionnalités principales

- **Éditeur de Trajectoire Autonome (45 secondes)** :
  - Positionnement et orientation des 4 robots à la souris en 3D (anneau cyan au sol + flèche de cap orientable à 360°, `Shift` pour aimanter par pas de 45°), par saisie numérique (`X`, `Z`, `Cap°`) ou au clavier (`ZQSD` + `A/E`), puis enregistrement instantané avec `+ Sauvegarder (P)` ou la touche `P`.
  - **Historique chronologique complet à droite de l'écran** avec estimation du temps cumulé sur les `45.0 s`, détection de collision avec le tube PVC central, réglage de la vitesse et de l'action des 7 électro-aimants à chaque étape (`Collecter`, `Lâcher tout`, `Conserver`, `Aimants ciblés`).
  - **Exécution autonome multi-robots (`▶ Tester les 45s`)** : rejeu simultané des séquences programmées sur les 4 robots et enchaînement automatique avec la période téléopérée (`2 min 15 s`) lors d'un match complet `3:00`.
  - Import / export des stratégies au format `.json` pour partager les ouvertures entre membres de l'équipe.
- **Terrain officiel 4 × 4 m (`Assem1_simu.glb`) & 15 Drapeaux (`flag2_simu.glb`)** :
  - Murs périphériques de 40 cm, obstacle central en tubes PVC Ø10 cm, passages latéraux de 60 cm sous arches à 50 cm, socle central de 26 cm, 2 *Safe Cylinders* et 4 *Start Areas* (70 × 70 cm).
  - 7 drapeaux bleus, 7 drapeaux oranges et le *Golden Flag* central avec collisions complètes entre drapeaux (au sol comme suspendus sous les robots) et guidage physique sans rebond dans l'entonnoir en V du châssis.
- **4 Robots nommés (`Hermès` & `Argos` — Équipe Bleue & Équipe Orange)** :
  - Changement instantané du robot piloté en 1 clic ou via `Tab`.
  - Propulsion holonome 4 roues parallèles Ø100 mm, pilotable au clavier (AZERTY/QWERTY), à 2 joueurs sur le même clavier ou via manettes USB/Bluetooth (Xbox / PlayStation), avec IA tactique intégrée.
  - 7 électro-aimants Ø30 mm pilotables individuellement (`1` à `7`), portée magnétique et vitesse de centrage réglables en direct.
- **Import CAO à chaud (`.glb`)** : glissez-déposez un nouvel assemblage SolidWorks exporté en `.glb` directement dans la fenêtre pour mettre à jour la géométrie du robot et ses rails de collision.
