// Registre des objets 3D des étapes : clé `obj` de timeline.js → composant.
import { BIO } from './bio'
import { EARTH } from './earth'
import { MOVE } from './move'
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

export const PROPS = { ...TECH, ...BIO, ...EARTH, ...MOVE }
