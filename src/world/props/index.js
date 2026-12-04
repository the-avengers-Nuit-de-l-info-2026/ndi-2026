// Registre des objets 3D des étapes : clé `obj` de timeline.js → composant.
import { BIO } from './bio'
import { EARTH } from './earth'
import { MOVE } from './move'
import { TECH } from './tech'

export const PROPS = { ...TECH, ...BIO, ...EARTH, ...MOVE }
