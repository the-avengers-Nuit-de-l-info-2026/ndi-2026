import { PersonHolo } from './Themes'
import { THEMES } from './themeRegistry'
import { sideOf } from './state'

/** Piédestal d'une salle : son installation animée (si elle en a une) et l'hologramme de la personne présentée. */
export function ThemeStage({ room, index }) {
  const Theme = THEMES[room.id]
  return (
    <group>
      {Theme && (
        <group position={[0, 1.3, 0]} scale={1.35}>
          <Theme index={index} accent={room.accent} />
        </group>
      )}
      <PersonHolo index={index} side={sideOf(index)} />
    </group>
  )
}
