// Décors thématiques des mondes (un par salle), autour du chemin de la visite.
//
// CONTRAT D'UN DÉCOR
//   export function EcoleEnv({ room, layout, quality }) { ... }
//   - room    : la salle (src/data/rooms.js) : id, accent (couleur), title…
//   - quality : 'low' | 'medium' | 'high' (réduire la densité en 'low')
//   - layout  : le plan du monde (src/world/RoomWorld.jsx, useLayout) :
//       layout.START {x, z}   entrée (portail d'arrivée vers z = START.z + 7)
//       layout.END   {x, z}   sortie (portail de sortie vers z = END.z - 4)
//       Le chemin part de START et descend vers les z négatifs (≈ 100 m de long) ; il serpente un peu en x.
//       layout.pathX(z)       x du chemin à la profondeur z
//       layout.bands[]        bandes d'époque le long du chemin : { era: 'past'|'present'|'future', z0, z1 } avec z0 > z1
//                             passé = 2006-2018 (lumière chaude, sépia), présent = 2019-2026 (plein jour),
//                             futur imaginé = 2027-2046 (nuit claire, lumineux, couleur d'accent de la salle)
//       layout.stations[]     les étapes : { p (Vector3 sur le chemin), pedestal (Vector3, socle de l'objet), holo (Vector3, portraits), era, y (année) }
//   RÈGLES
//   - Couloir libre : rien de plus haut que 0,3 m à moins de 8 m du chemin (|x - pathX(z)| < 8),
//     ni à moins de 7 m d'une station (socle et portraits) ; au-delà, le décor raconte le thème de la salle.
//   - Le décor change avec l'époque de chaque bande (même thème, version passé / présent / futur).
//   - Échelle réelle (1 unité = 1 m), matériaux PBR sobres (voir ../props/common.js : mat, rng, useScreen…),
//     pas de style « jouet » ni de formes abstraites flottantes, pas de fichiers ni de réseau, pas de <Text>/<Html>.
//   - Performances : InstancedMesh pour tout ce qui se répète ; < 150 appels de dessin et < 250 k triangles au total ;
//     aucune allocation par image ; libérer géométries / matériaux / textures créés.
//   - Le ciel, la lumière, le brouillard, le sol de base, le chemin, les arches d'époque, les stations et le guide
//     sont dessinés par RoomWorld : le décor ajoute tout le reste (bâtiments, machines, végétation, eau, véhicules…).

import { CielEnv, EcoleEnv, IaEnv, OceanEnv, SoleilEnv } from './envA'
import { ForetEnv, MainsEnv, MedecineEnv } from './envB'

/** Décor de chaque salle, par identifiant de salle (src/data/rooms.js). */
export const ENVIRONMENTS = {
  ecole: EcoleEnv,
  ocean: OceanEnv,
  soleil: SoleilEnv,
  ciel: CielEnv,
  ia: IaEnv,
  medecine: MedecineEnv,
  foret: ForetEnv,
  mains: MainsEnv,
}
