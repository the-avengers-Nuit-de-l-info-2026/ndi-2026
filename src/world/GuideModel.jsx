// Aurélien, le guide : personnage réaliste (Microsoft Rocketbox, licence MIT, public/models/guide.glb).
// Tout est animé par le code : marche à pieds posés (comme Avatar.jsx), gestes pendant qu'il parle,
// bouche synchronisée sur la voix (visèmes), clignements, sourcils, regard.
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'

export const GUIDE_URL = '/models/guide.glb'
useGLTF.preload(GUIDE_URL)

// Noms des os (three.js remplace les espaces par « _ »)
const B = {
  pelvis: 'Bip01_Pelvis',
  spine1: 'Bip01_Spine1',
  spine2: 'Bip01_Spine2',
  neck: 'Bip01_Neck',
  head: 'Bip01_Head',
  jaw: 'Bip01_MJaw',
  eye_l: 'Bip01_LEye',
  eye_r: 'Bip01_REye',
}
for (const s of ['l', 'r']) {
  const S = s.toUpperCase()
  Object.assign(B, {
    [`thigh_${s}`]: `Bip01_${S}_Thigh`,
    [`calf_${s}`]: `Bip01_${S}_Calf`,
    [`foot_${s}`]: `Bip01_${S}_Foot`,
    [`toe_${s}`]: `Bip01_${S}_Toe0`,
    [`clav_${s}`]: `Bip01_${S}_Clavicle`,
    [`arm_${s}`]: `Bip01_${S}_UpperArm`,
    [`fore_${s}`]: `Bip01_${S}_Forearm`,
    [`hand_${s}`]: `Bip01_${S}_Hand`,
  })
}
// côtés et clés d'os par côté, construits une fois : aucune chaîne ni tableau recréé à chaque image
const SIDES = ['l', 'r']
const K = {}
for (const s of SIDES) {
  K[s] = {}
  for (const b of ['thigh', 'calf', 'foot', 'toe', 'clav', 'arm', 'fore', 'hand']) K[s][b] = `${b}_${s}`
}
const FINGERS = ['1', '11', '12', '2', '21', '22', '3', '31', '32', '4', '41', '42']
const THUMB = ['0', '01', '02']

const TAU = Math.PI * 2
const ss = THREE.MathUtils.smoothstep
const clamp = THREE.MathUtils.clamp
const AX = new THREE.Vector3(1, 0, 0)
const AY = new THREE.Vector3(0, 1, 0)
const AZ = new THREE.Vector3(0, 0, 1)
const STANCE = 0.58
const TOE_OFF = 0.5
const HEEL_UP = 0.2
const LIFT = 0.09
// pose de repos en A : bras à 44° sous l'horizontale, coudes déjà pliés d'environ 21°
const ARM_DOWN = 0.47
const ELBOW_REST = 0.32
// sens de la rotation de l'humérus sur son axe (ramène l'avant-bras plié vers le ventre)
const TWIST = 1

/*
 * Gestes : cibles pour chaque bras. a = balancement (négatif = vers l'avant), f = écart (positif = s'écarte),
 * y = rotation de l'avant-bras vers l'intérieur (+) ou l'extérieur (−), e = flexion du coude (négatif = plié),
 * w = poignet, c = doigts repliés (0..1).
 */
const POSES = {
  rest: { l: { a: 0.04, f: 0, y: 0, e: -0.12, w: 0, c: 0.3 }, r: { a: 0.04, f: 0, y: 0, e: -0.12, w: 0, c: 0.3 } },
  clasp: { l: { a: -0.3, f: -0.1, y: 0.62, e: -1.05, w: 0.1, c: 0.55 }, r: { a: -0.3, f: -0.1, y: 0.62, e: -1.05, w: 0.1, c: 0.5 } },
  open: { l: { a: -0.42, f: 0.12, y: -0.28, e: -1.25, w: -0.25, c: 0.12 }, r: { a: -0.42, f: 0.12, y: -0.28, e: -1.25, w: -0.25, c: 0.12 } },
  right: { l: { a: -0.18, f: -0.05, y: 0.45, e: -0.85, w: 0.05, c: 0.4 }, r: { a: -0.72, f: 0.18, y: -0.15, e: -1.35, w: -0.3, c: 0.1 } },
  left: { l: { a: -0.7, f: 0.2, y: -0.15, e: -1.3, w: -0.3, c: 0.1 }, r: { a: 0.02, f: 0, y: 0, e: -0.18, w: 0, c: 0.3 } },
  chest: { l: { a: -0.35, f: -0.15, y: 0.95, e: -1.75, w: 0.2, c: 0.2 }, r: { a: -0.55, f: 0.1, y: -0.2, e: -1.2, w: -0.25, c: 0.15 } },
  count: { l: { a: -0.5, f: 0.0, y: 0.45, e: -1.45, w: 0.0, c: 0.45 }, r: { a: -0.5, f: 0.0, y: 0.35, e: -1.45, w: 0.1, c: 0.65 } },
  point: { l: { a: -0.12, f: -0.02, y: 0.3, e: -0.6, w: 0, c: 0.35 }, r: { a: -1.05, f: 0.55, y: -0.1, e: -0.32, w: -0.1, c: 0.2 } },
}
const TALK_POSES = ['open', 'right', 'count', 'left', 'open', 'chest', 'right', 'clasp']

// visèmes ouverts (voyelles) et fermés (consonnes) ; le poids suit le volume de la voix
const VOWELS = ['AA_VI_10_aa', 'AA_VI_11_E', 'AA_VI_12_I', 'AA_VI_13_O', 'AA_VI_14_U', 'AA_VI_10_aa', 'AA_VI_11_E', 'AA_VI_09_RR']
const CONSONANTS = ['AA_VI_01_PP', 'AA_VI_02_FF', 'AA_VI_07_SS', 'AA_VI_08_nn', 'AA_VI_04_DD', 'AA_VI_06_CH', 'AA_VI_05_KK']
const FACE = ['AK_25_JawOpen', 'AK_09_EyeBlinkLeft', 'AK_10_EyeBlinkRight', 'AK_44_MouthSmileLeft', 'AK_45_MouthSmileRight', 'AK_03_BrowInnerUp', 'AK_04_BrowOuterUpLeft', 'AK_05_BrowOuterUpRight', 'AK_19_EyeSquintLeft', 'AK_20_EyeSquintRight']

const tq = new THREE.Quaternion()
const tp = new THREE.Quaternion()
const td = new THREE.Quaternion()
const troot = new THREE.Quaternion()
const tinv = new THREE.Quaternion()
const q1 = new THREE.Quaternion()
const q2 = new THREE.Quaternion()
const q3 = new THREE.Quaternion()

const lerpPose = (cur, want, k) => {
  for (const side of SIDES) for (const key in want[side]) cur[side][key] += (want[side][key] - cur[side][key]) * k
}
const copyPose = (p) => ({ l: { ...p.l }, r: { ...p.r } })

// ---------------- pose du squelette : fonctions au niveau du module ----------------
// Rien n'est recréé à chaque image : useFrame écrit les valeurs de l'image dans G (objet réutilisé), les pieds dans
// FL / FR. Les callbacks useFrame s'exécutent l'un après l'autre : deux guides montés partagent G sans se gêner.
const G = { get: null, w: 0, yaw: 0, roll: 0, sway: 0, hb: 0, hh: 0, len: 0, la: 0, lb: 0, travel: 0, front: 0, yOff: 0, P: null, swing: 0, beatK: 0, fingers: null }
const FL = { x: 0, rise: 0, pitch: 0, toe: 0 }
const FR = { x: 0, rise: 0, pitch: 0, toe: 0 }

const R = (q, ax, a) => q.setFromAxisAngle(ax, a)
// 2 ou 3 rotations composées dans la première, sans tableau « ...qs » alloué à chaque appel
const C = (a, b, c) => (c ? a.multiply(b).multiply(c) : a.multiply(b))

/** Rotation « delta » exprimée dans les axes du personnage (troot), appliquée sur la pose de repos de l'os. */
function rot(key, delta) {
  const b = G.get(key)
  if (!b) return
  b.parent.updateWorldMatrix(true, false)
  b.parent.getWorldQuaternion(tp)
  td.copy(troot).multiply(delta).multiply(tinv)
  tq.copy(tp).invert().multiply(td).multiply(tp).multiply(b.userData.rest)
  b.quaternion.copy(tq)
}

/** Pied à la phase q (marche à pieds posés) : avance, hauteur, inclinaison et orteils, écrits dans out. */
function plan(out, q, hipZ) {
  const { w, hb, hh, travel, front } = G
  const c = ((((q - Math.PI / 2) / TAU) % 1) + 1) % 1
  let x, rise, pitch, toe
  if (c < STANCE) {
    const u = c / STANCE
    const xb = front + hb - travel * u
    const ph = TOE_OFF * ss(u, 0.6, 1)
    x = xb - hb * Math.cos(ph) + hh * Math.sin(ph)
    rise = hb * Math.sin(ph) + hh * (Math.cos(ph) - 1)
    pitch = ph - HEEL_UP * (1 - ss(u, 0, 0.18))
    toe = ph
  } else {
    const u = (c - STANCE) / (1 - STANCE)
    const xb = front + hb - travel
    const x0 = xb - hb * Math.cos(TOE_OFF) + hh * Math.sin(TOE_OFF)
    const r0 = hb * Math.sin(TOE_OFF) + hh * (Math.cos(TOE_OFF) - 1)
    const tg = (-travel * (1 - STANCE)) / STANCE
    const u2 = u * u
    const u3 = u2 * u
    x = (2 * u3 - 3 * u2 + 1) * x0 + (u3 - 2 * u2 + u) * tg + (-2 * u3 + 3 * u2) * front + (u3 - u2) * tg
    rise = r0 * (1 - ss(u, 0, 1)) + LIFT * Math.sin(Math.PI * u)
    pitch = TOE_OFF * (1 - ss(u, 0, 0.5)) - HEEL_UP * ss(u, 0.45, 1)
    toe = Math.max(0, pitch) * (1 - ss(u, 0, 0.35))
  }
  out.x = x * w - hipZ
  out.rise = rise * w
  out.pitch = pitch * w
  out.toe = toe * w
  return out
}

/** Abaissement du bassin nécessaire pour que le pied f reste atteignable (jambe de longueur len, tendue à lMax). */
const bound = (f, lMax, len) => Math.sqrt(Math.max(0, lMax * lMax - f.x * f.x)) - len + f.rise

/** IK à deux os : cuisse, mollet, pied et orteils d'un côté. */
function solve(side, f, swayK) {
  const { len, yOff, la, lb } = G
  const v = len + yOff - f.rise
  const d = clamp(Math.hypot(f.x, v), 0.2 * len, len - 1e-4)
  const k = Math.PI - Math.acos(clamp((la * la + lb * lb - d * d) / (2 * la * lb), -1, 1))
  const al = Math.acos(clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1))
  const th = -(Math.atan2(f.x, v) + al)
  rot(K[side].thigh, C(R(q1, AX, th), R(q2, AZ, -G.roll - G.sway * swayK), R(q3, AY, -G.yaw)))
  rot(K[side].calf, R(q1, AX, k))
  rot(K[side].foot, R(q1, AX, f.pitch - (th + k)))
  rot(K[side].toe, R(q1, AX, -f.toe))
}

/** Bras d'un côté (sg = 1 à gauche, −1 à droite) : geste courant, balancement de marche, emphase, doigts. */
function arm(side, sg) {
  const { get, swing, beatK, w } = G
  const g = G.P[side]
  const a = g.a + (side === 'l' ? swing : -swing) - beatK * 0.08
  const f = g.f
  rot(K[side].clav, R(q1, AZ, sg * -0.02 * beatK))
  // abaisser le bras de la pose en A et l'écarter (f), le balancer (a) : axes du personnage ;
  // puis rotation de l'humérus sur lui-même (y), le coude et le poignet : axes propres des os
  rot(K[side].arm, C(R(q1, AX, a), R(q2, AZ, sg * (-ARM_DOWN + f))))
  get(K[side].arm).quaternion.multiply(R(q1, AX, sg * g.y * TWIST))
  const bend = g.e + ELBOW_REST - (side === 'l' ? Math.max(0, -swing) : Math.max(0, swing)) * 0.6 * w - beatK * 0.18
  const fore = get(K[side].fore)
  fore.quaternion.copy(fore.userData.rest).multiply(R(q1, AZ, bend))
  const hand = get(K[side].hand)
  hand.quaternion.copy(hand.userData.rest).multiply(R(q1, AZ, g.w * 0.6 + 0.1))
  // doigts : repli local autour de leur axe Z
  const curl = g.c
  const list = G.fingers[side]
  for (let i = 0; i < list.length; i++) {
    const b = list[i]
    const seg = i % 3
    b.quaternion.copy(b.userData.rest).multiply(R(q1, AZ, curl * (0.55 + seg * 0.25) + 0.08 * seg))
  }
  for (let i = 0; i < list.thumb.length; i++) {
    const b = list.thumb[i]
    b.quaternion.copy(b.userData.rest).multiply(R(q1, AZ, curl * 0.25))
  }
}

export default function GuideModel({ motion }) {
  const root = useRef()
  const { scene } = useGLTF(GUIDE_URL)

  const rig = useMemo(() => {
    const obj = cloneSkinned(scene)
    const bones = {}
    let head = null
    obj.traverse((o) => {
      if (o.isBone) bones[o.name] = o
      if (o.isSkinnedMesh) {
        o.frustumCulled = false
        if (o.morphTargetDictionary && Object.keys(o.morphTargetDictionary).length) head = o
        // matériaux : la peau et les tissus ne brillent pas comme du plastique
        const m = o.material
        if (m) {
          m.envMapIntensity = 0.7
          if (o.name === 'Guide_Hair') m.alphaToCoverage = true
        }
      }
    })
    obj.updateMatrixWorld(true)
    Object.values(bones).forEach((b) => (b.userData.rest = b.quaternion.clone()))
    const get = (k) => bones[B[k]]
    const wp = (k) => get(k).getWorldPosition(new THREE.Vector3())
    const legs = { thigh: wp('thigh_l').distanceTo(wp('calf_l')), shin: wp('calf_l').distanceTo(wp('foot_l')), hw: Math.abs(wp('thigh_l').x) }
    const ank = wp('foot_l')
    const ball = wp('toe_l')
    legs.hb = Math.max(0.04, ball.z - ank.z)
    legs.hh = Math.max(0, ank.y - ball.y)
    legs.len = legs.thigh + legs.shin
    const morph = {}
    if (head) for (const name of [...VOWELS, ...CONSONANTS, ...FACE]) if (head.morphTargetDictionary[name] !== undefined) morph[name] = head.morphTargetDictionary[name]
    const fingers = { l: [], r: [] }
    for (const s of ['l', 'r']) {
      const S = s.toUpperCase()
      for (const f of FINGERS) if (bones[`Bip01_${S}_Finger${f}`]) fingers[s].push(bones[`Bip01_${S}_Finger${f}`])
      fingers[s].thumb = THUMB.map((f) => bones[`Bip01_${S}_Finger${f}`]).filter(Boolean)
    }
    // morphs de clignement : repérés une fois, pas de recherche de sous-chaîne à chaque image
    const blink = new Set(Object.keys(morph).filter((n) => n.includes('Blink'))) // greenskill-ignore : une fois, dans useMemo
    return { obj, bones, get, legs, head, morph, blink, fingers }
  }, [scene])

  const st = useRef({
    phase: 0,
    pose: copyPose(POSES.clasp),
    gesture: 'clasp',
    gestureT: 0,
    gestureLen: 3,
    blink: 2,
    blinkT: -1,
    vis: '',
    visT: 0,
    weights: {},
    gaze: 0,
    gazeT: 1.5,
    nod: 0,
    lastLevel: 0,
    emph: 0,
  })

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const m = motion.current
    const s = st.current
    const t = state.clock.elapsedTime
    const sp = m.speed || 0
    const talk = clamp(m.talk || 0, 0, 1)
    const { legs } = rig
    G.get = rig.get
    G.fingers = rig.fingers
    root.current.getWorldQuaternion(troot)
    tinv.copy(troot).invert()

    // ---------------- marche (pieds posés au sol, IK à deux os) ----------------
    const w = ss(sp, 0.05, 0.7)
    const stepLen = clamp(0.38 + 0.16 * sp, 0.45, 0.8)
    s.phase += dt * (sp > 0.05 ? (sp / (2 * stepLen)) * TAU : 2)
    const p = s.phase
    const yaw = -Math.sin(p) * 0.11 * w
    const roll = -Math.cos(p) * 0.05 * w
    const shoulders = Math.sin(p - 0.15) * 0.07 * w
    // au repos : léger transfert du poids d'une jambe sur l'autre
    const sway = (1 - w) * Math.sin(t * 0.37) * 0.018
    G.w = w
    G.yaw = yaw
    G.roll = roll
    G.sway = sway
    rot('pelvis', C(R(q1, AY, yaw), R(q2, AZ, roll + sway)))
    rot('spine1', C(R(q1, AX, 0.04 * w - 0.015 * talk), R(q2, AZ, -roll * 0.8 - sway * 0.7)))
    rot('spine2', C(R(q1, AY, (shoulders - yaw) * 0.55), R(q2, AX, 0.01 + Math.sin(t * 1.5) * 0.008)))
    rot('neck', C(R(q1, AX, 0.015 + Math.sin(t * 1.5 + 0.4) * 0.008), R(q2, AY, (shoulders - yaw) * 0.45)))

    const { len } = legs
    G.hb = legs.hb
    G.hh = legs.hh
    G.len = len
    G.la = legs.thigh
    G.lb = legs.shin
    G.travel = 2 * STANCE * stepLen
    G.front = 0.4 * G.travel
    const fl = plan(FL, p, -legs.hw * Math.sin(yaw))
    const fr = plan(FR, p + Math.PI, legs.hw * Math.sin(yaw))
    const lMax = len * (1 - 0.006 * w)
    const yOff = Math.min(0, bound(fl, lMax, len), bound(fr, lMax, len))
    G.yOff = yOff
    root.current.position.set(0, yOff, 0)
    solve('l', fl, 1)
    solve('r', fr, 1)

    // ---------------- gestes du haut du corps ----------------
    const standing = w < 0.15
    const speaking = talk > 0.02 || m.gesture
    s.gestureT += dt
    let want = s.gesture
    if (!standing) want = 'rest'
    else if (m.point) want = 'point'
    else if (speaking) {
      if (s.gestureT > s.gestureLen || s.gesture === 'rest' || s.gesture === 'point' || (s.gesture === 'clasp' && s.gestureT > 0.8)) {
        let next = s.gesture
        while (next === s.gesture) next = TALK_POSES[Math.floor(Math.random() * TALK_POSES.length)]
        want = next
      }
    } else if (s.gesture !== 'clasp' && s.gestureT > 1.2) want = 'clasp'
    if (want !== s.gesture) {
      s.gesture = want
      s.gestureT = 0
      s.gestureLen = 2.2 + Math.random() * 2.2
    }
    lerpPose(s.pose, POSES[s.gesture], 1 - Math.exp(-dt * (standing ? 3.2 : 6)))
    G.P = s.pose

    // emphase : pics de la voix → petits mouvements de mains et de tête
    const rising = talk - s.lastLevel
    s.lastLevel = talk
    s.emph = Math.max(s.emph - dt * 2.5, rising > 0.06 ? Math.min(1, s.emph + rising * 3) : 0)
    const beatK = standing && speaking ? s.emph : 0

    // balancement des bras pendant la marche
    G.swing = Math.sin(p - 0.3) * 0.45 * w
    G.beatK = beatK
    arm('l', 1)
    arm('r', -1)

    // ---------------- tête et regard ----------------
    s.gazeT -= dt
    if (s.gazeT <= 0) {
      s.gaze = (Math.random() - 0.5) * (speaking ? 0.16 : 0.3)
      s.gazeT = 1.2 + Math.random() * 2.8
    }
    s.nod += ((speaking ? Math.sin(t * 2.6) * 0.035 * talk + beatK * 0.06 : 0) - s.nod) * (1 - Math.exp(-dt * 8))
    const look = (m.lookYaw || 0) + s.gaze * 0.6 - shoulders + Math.sin(t * 0.5) * 0.05 * (1 - w)
    rot('head', C(R(q1, AX, s.nod - 0.03 * w + 0.02), R(q2, AY, look), R(q3, AZ, Math.sin(t * 0.7) * 0.025 * (speaking ? 1 : 0.4))))

    // ---------------- visage : visèmes, clignements, sourcils ----------------
    const head = rig.head
    if (head) {
      const inf = head.morphTargetInfluences
      const W = s.weights
      for (const k in rig.morph) W[k] = 0
      // bouche : un visème toutes les ~90 ms tant que la voix est forte, la mâchoire suit le volume
      s.visT -= dt
      if (s.visT <= 0) {
        s.visT = 0.07 + Math.random() * 0.06
        s.vis = ''
        if (talk > 0.1) {
          const set = Math.random() < 0.7 ? VOWELS : CONSONANTS
          s.vis = set[Math.floor(Math.random() * 7)]
        }
      }
      const open = ss(talk, 0.04, 0.6)
      if (s.vis) W[s.vis] = (VOWELS.includes(s.vis) ? 0.75 : 0.55) * open + 0.15 * open
      W.AK_25_JawOpen = open * 0.32
      // sourire bienveillant, plus marqué en silence
      const smile = speaking ? 0.12 : 0.22
      W.AK_44_MouthSmileLeft = smile
      W.AK_45_MouthSmileRight = smile * 0.92
      W.AK_19_EyeSquintLeft = W.AK_20_EyeSquintRight = smile * 0.4
      W.AK_03_BrowInnerUp = beatK * 0.45 + (speaking ? 0.08 : 0)
      W.AK_04_BrowOuterUpLeft = W.AK_05_BrowOuterUpRight = beatK * 0.3
      // clignements
      s.blink -= dt
      if (s.blink <= 0) {
        s.blinkT = 0
        s.blink = 2.2 + Math.random() * 3.6
        if (Math.random() < 0.15) s.blink = 0.25 // double clignement
      }
      if (s.blinkT >= 0) {
        s.blinkT += dt
        const b = s.blinkT < 0.07 ? s.blinkT / 0.07 : 1 - (s.blinkT - 0.07) / 0.1
        W.AK_09_EyeBlinkLeft = W.AK_10_EyeBlinkRight = clamp(b, 0, 1)
        if (s.blinkT > 0.17) s.blinkT = -1
      }
      const k = 1 - Math.exp(-dt * 22)
      for (const name in rig.morph) {
        const i = rig.morph[name]
        inf[i] += ((W[name] || 0) - inf[i]) * (rig.blink.has(name) ? 1 : k)
      }
    }
  })

  return (
    <group ref={root}>
      <primitive object={rig.obj} />
    </group>
  )
}
