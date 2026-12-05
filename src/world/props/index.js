// Registre des objets 3D des étapes : clé `obj` de timeline.js → composant.
import {
  Bioreactor,
  Brain,
  Cells,
  Dna,
  Hand,
  Prosthetic,
  Protein,
  Scanner,
  Spine,
  Vial,
} from './bio'
import { EARTH } from './earth'
import {
  Blackhole,
  Car,
  Evtol,
  Jwst,
  Maglev,
  Plane,
  Probe,
  Rocket,
  Solarplane,
  Station,
  Telescope,
} from './move'
import {
  Agora,
  Attention,
  Book,
  ChatMonitor,
  Coins,
  Controller,
  Dome,
  Glasses,
  GoBoard,
  Gpu,
  Kiosk,
  Laptop,
  Medal,
  Phone,
  Tablet,
} from './tech'

/** Objets de tech.jsx. */
const TECH = {
  laptop: Laptop,
  tablet: Tablet,
  phone: Phone,
  chat: ChatMonitor,
  glasses: Glasses,
  kiosk: Kiosk,
  gpu: Gpu,
  goboard: GoBoard,
  attention: Attention,
  medal: Medal,
  controller: Controller,
  coins: Coins,
  book: Book,
  agora: Agora,
  dome: Dome,
}

/** Objets de bio.jsx. */
const BIO = {
  cells: Cells,
  dna: Dna,
  vial: Vial,
  protein: Protein,
  spine: Spine,
  scanner: Scanner,
  bioreactor: Bioreactor,
  brain: Brain,
  prosthetic: Prosthetic,
  hand: Hand,
}

/** Objets de move.jsx. */
const MOVE = {
  car: Car,
  maglev: Maglev,
  solarplane: Solarplane,
  plane: Plane,
  evtol: Evtol,
  rocket: Rocket,
  probe: Probe,
  blackhole: Blackhole,
  jwst: Jwst,
  station: Station,
  telescope: Telescope,
}

export const PROPS = { ...TECH, ...BIO, ...EARTH, ...MOVE }
