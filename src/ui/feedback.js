// Retour sonore des contrôles de l'interface (sans React).
import { audio } from '../audio'

/** Petit clic d'interface ; démarre le moteur audio au premier geste de l'utilisateur. */
export const tick = () => {
  audio.init()
  audio.click()
}
