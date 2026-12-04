import { useRef } from 'react'
import Humanoid from './Humanoid'
import { DETECTIVE_POS, DETECTIVE_ROOM, sideOf } from './state'

/** Tenue de l'inspectrice Maïa Kessler, personnage imaginaire de 2046 : imperméable beige et chapeau. */
const INSPECTOR_LOOK = {
  body: 'female',
  skin: '#c98f6b',
  hairStyle: 'bun',
  hair: '#2a1c16',
  beard: false,
  outfit: '#b08a4e',
  pants: '#2b2b33',
  accessory: 'hat',
}

// tournée vers l'allée centrale, un peu vers l'entrée : elle regarde arriver les visiteurs
const YAW = Math.atan2(-sideOf(DETECTIVE_ROOM), 0.6)

/** L'inspectrice attend dans la salle V ; s'en approcher (touche E ou marqueur) ouvre l'interrogatoire. */
export default function Inspector() {
  const motion = useRef({ speed: 0, talk: 0, gesture: false })
  return (
    <group position={[DETECTIVE_POS.x, 0, DETECTIVE_POS.z]} rotation={[0, YAW, 0]}>
      <Humanoid look={INSPECTOR_LOOK} motion={motion} />
    </group>
  )
}
