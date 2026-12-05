import { ROOMS } from './rooms'
import { DEFAULT_NAME, callLine, farewell, greeting, narration, voiceTest } from './script'
import { tourOf } from './tour'

/**
 * Toutes les répliques fixes du guide, sans doublon : ce que `npm run voix` enregistre dans public/voice/.
 * Les salutations existent avec le prénom par défaut et sans prénom (pour les visiteurs qui ont choisi le leur).
 */
export function voiceLines() {
  const lines = new Set([voiceTest, callLine])
  for (const name of [DEFAULT_NAME, '']) lines.add(greeting(name)).add(farewell(name))
  ROOMS.forEach((room, i) => {
    lines.add(narration(i))
    const tour = tourOf(room)
    lines.add(tour.intro).add(tour.outro)
    for (const step of tour.steps) for (const beat of step.beats) lines.add(beat.text)
  })
  return [...lines]
}
