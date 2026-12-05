import { Suspense, useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { createPortal, useFrame } from '@react-three/fiber'
import { useGLTF, useTexture } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { Accessory } from './Humanoid'

// Personnages Quaternius (« Universal Base Characters », CC0), préparés par blender/build_avatars.py.
// Le pack est livré en T-pose, sans vêtements ni animation : on
//  - habille le corps avec des « coques » découpées dans son propre maillage (haut, pantalon, chaussures),
//  - baisse les bras et anime les os à la main (marche, gestes, regard).

const AVATAR_URLS = {
  male: '/models/avatar_male.glb',
  female: '/models/avatar_female.glb',
  hair: '/models/avatar_hair.glb',
}
Object.values(AVATAR_URLS).forEach((u) => useGLTF.preload(u))

const T = '/textures/avatar/'
const TEX = [
  T + 'male_light.jpg', T + 'female_light.jpg', T + 'male_normal.jpg', T + 'female_normal.jpg', T + 'eye.jpg', T + 'hair1.jpg',
]

// coiffure du profil -> maillage du pack
const HAIR_MESH = {
  male: { short: 'Hair_Buzzed', parted: 'Hair_SimpleParted', long: 'Hair_Long', bun: 'Hair_Buns' },
  female: { short: 'Hair_BuzzedFemale', parted: 'Hair_SimpleParted', long: 'Hair_Long', bun: 'Hair_Buns' },
}
const ALL_HAIR = ['Hair_Buzzed', 'Hair_BuzzedFemale', 'Hair_SimpleParted', 'Hair_Long', 'Hair_Buns', 'Hair_Beard', 'Eyebrows_Regular', 'Eyebrows_Female']

const SHIRT = /^(spine|clavicle|upperarm|lowerarm)/
const PANTS = /^(pelvis|thigh|calf)/
const SHOES = /^(foot|ball)/

const SKIN_REF = new THREE.Color().setRGB(0.62, 0.46, 0.34, THREE.SRGBColorSpace) // teinte moyenne de la texture

/** Découpe une coque (copie gonflée) des triangles touchant les os demandés. */
function makeShell(body, test, offset) {
  const g = body.geometry
  const skeleton = body.skeleton
  const si = g.attributes.skinIndex
  const sw = g.attributes.skinWeight
  const index = g.index.array
  const dominant = new Array(si.count)
  for (let v = 0; v < si.count; v++) {
    let best = 0
    let bw = -1
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(v, k)
      if (w > bw) {
        bw = w
        best = si.getComponent(v, k)
      }
    }
    dominant[v] = test(skeleton.bones[best].name)
  }
  const keep = []
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2]
    if (dominant[a] || dominant[b] || dominant[c]) keep.push(a, b, c)
  }
  const geo = new THREE.BufferGeometry()
  const pos = g.attributes.position.clone()
  const nor = g.attributes.normal
  for (let v = 0; v < pos.count; v++) {
    pos.setXYZ(
      v,
      pos.getX(v) + nor.getX(v) * offset,
      pos.getY(v) + nor.getY(v) * offset,
      pos.getZ(v) + nor.getZ(v) * offset,
    )
  }
  geo.setAttribute('position', pos)
  geo.setAttribute('normal', nor)
  geo.setAttribute('skinIndex', si)
  geo.setAttribute('skinWeight', sw)
  geo.setIndex(keep)
  const mesh = new THREE.SkinnedMesh(geo)
  mesh.bind(skeleton, body.bindMatrix)
  mesh.frustumCulled = false
  return mesh
}

const tmpQ = new THREE.Quaternion()
const tmpP = new THREE.Quaternion()
const tmpD = new THREE.Quaternion()
const tmpRoot = new THREE.Quaternion()
const AX = new THREE.Vector3(1, 0, 0)
const AY = new THREE.Vector3(0, 1, 0)
const AZ = new THREE.Vector3(0, 0, 1)
const TAU = Math.PI * 2
const ss = THREE.MathUtils.smoothstep
// Marche : part du cycle où le pied est au sol, angle du pied quand il quitte le sol (talon levé),
// pointe relevée à la pose du talon, hauteur de levée de la cheville.
const STANCE = 0.58
const TOE_OFF = 0.5
const HEEL_UP = 0.2
const LIFT = 0.09
const qa = new THREE.Quaternion()
const qc = new THREE.Quaternion()
// pool de quaternions temporaires pour l'animation procédurale (grandit une fois, puis réutilisé)
const QPOOL = []
let qi = 0
const tmpQuat = () => QPOOL[qi++] ?? (QPOOL[qi - 1] = new THREE.Quaternion())

/** Matériau d'hologramme : contour lumineux (Fresnel), lignes de balayage, léger scintillement. */
function holoMaterial(color) {
  const m = new THREE.MeshStandardMaterial({
    color: 0x000000,
    emissive: color,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const uTime = { value: 0 }
  m.userData.uTime = uTime
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime
    sh.uniforms.uHolo = { value: new THREE.Color(color) }
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec3 uHolo;')
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        float fres = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 1.7);
        float scan = 0.62 + 0.38 * sin(gl_FragCoord.y * 0.85 - uTime * 7.0);
        float flick = 0.92 + 0.08 * sin(uTime * 31.0);
        gl_FragColor = vec4(uHolo * (0.55 + fres * 2.4) * scan * flick, 0.55 + fres * 0.45);`,
      )
  }
  m.customProgramCacheKey = () => 'holo'
  return m
}

/* ---------- Clips capturés (Quaternius « Universal Animation Library », CC0) ----------
   Préparés par blender/build_animations.py dans public/models/avatar_anims.glb : idle, walk, talk…
   Même squelette que les personnages : les pistes s'appliquent directement. S'ils manquent,
   l'animation procédurale ci-dessous prend le relais. */

export const ANIM_URL = '/models/avatar_anims.glb'
let clipsState = null // null = inconnu, true / false
const clipsWaiters = new Set()
const settleClips = (ok) => {
  clipsState = ok
  clipsWaiters.forEach((f) => f(ok))
}
// réseau en erreur ou page HTML (réécriture de l'hébergeur) : pas de clips, animation par le code
fetch(ANIM_URL, { method: 'HEAD' })
  .then((r) => r.ok && !(r.headers.get('content-type') || '').includes('text/html'))
  .then(settleClips, () => settleClips(false))

const subscribeClips = (cb) => {
  clipsWaiters.add(cb)
  return () => clipsWaiters.delete(cb)
}
const clipsReady = () => clipsState === true

/** Vrai dès que la sonde a trouvé les clips capturés ; faux tant qu'on ne sait pas ou s'ils manquent. */
function useClipsAvailable() {
  return useSyncExternalStore(subscribeClips, clipsReady)
}

/** Retire le déplacement horizontal des clips (la marche est pilotée par le jeu). */
function inPlace(clip) {
  const c = clip.clone()
  c.tracks = c.tracks.filter((tr) => !/^root\.position$/i.test(tr.name))
  for (const tr of c.tracks) {
    if (!/^pelvis\.position$/i.test(tr.name)) continue
    const v = tr.values
    const n = v.length / 3
    if (n < 2) continue
    const dx = v[(n - 1) * 3] - v[0]
    const dz = v[(n - 1) * 3 + 2] - v[2]
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1)
      v[i * 3] -= dx * f
      v[i * 3 + 2] -= dz * f
    }
  }
  return c
}

const CLIP_WALK_SPEED = 1.45 // m/s de la marche capturée

function ClipDriver({ rig, motion }) {
  const { animations } = useGLTF(ANIM_URL)
  const ctl = useMemo(() => {
    const mixer = new THREE.AnimationMixer(rig.obj)
    const find = (name) => animations.find((a) => a.name === name)
    const make = (name) => {
      const clip = find(name)
      if (!clip) return null
      const a = mixer.clipAction(inPlace(clip))
      a.play()
      a.setEffectiveWeight(0)
      return a
    }
    const acts = { idle: make('idle'), walk: make('walk'), talk: make('talk'), talk2: make('talk2') }
    if (acts.idle) acts.idle.setEffectiveWeight(1)
    return { mixer, acts, w: { idle: 1, walk: 0, talk: 0 } }
  }, [rig, animations])

  useEffect(() => {
    rig.mixer = ctl.mixer
    return () => {
      ctl.mixer.stopAllAction()
      rig.mixer = null
    }
  }, [rig, ctl])

  useFrame((state, dt) => {
    const m = motion.current
    const sp = m.speed || 0
    const { acts, w } = ctl
    const want = { idle: 0, walk: 0, talk: 0 }
    if (sp > 0.15 && acts.walk) want.walk = 1
    else if (m.gesture && acts.talk) want.talk = 1
    else want.idle = 1
    const k = 1 - Math.exp(-dt * 6)
    for (const key of ['idle', 'walk', 'talk']) {
      w[key] += (want[key] - w[key]) * k
      acts[key]?.setEffectiveWeight(w[key])
    }
    if (acts.walk) acts.walk.timeScale = sp > 0.15 ? sp / CLIP_WALK_SPEED : 1
    ctl.mixer.update(Math.min(dt, 0.05))

    // par-dessus : petit hochement quand il parle, regard
    const head = rig.bones.Head
    if (head) {
      const t = state.clock.elapsedTime
      qc.setFromAxisAngle(AX, Math.sin(t * 3.4) * 0.05 * (m.talk || 0))
      head.quaternion.multiply(qc)
      if (m.lookYaw) head.quaternion.multiply(qc.setFromAxisAngle(AY, m.lookYaw))
    }
  })
  return null
}

export default function Avatar({ look, motion, variant = 'visitor', holo = null }) {
  const isGuide = variant === 'guide'
  const bodyKind = look.body === 'female' ? 'female' : 'male'
  const root = useRef()
  const phase = useRef(0)
  const { scene: srcBody } = useGLTF(AVATAR_URLS[bodyKind])
  const { scene: srcHair } = useGLTF(AVATAR_URLS.hair)
  const [mLight, fLight, mNor, fNor, eyeTex, hairTex] = useTexture(TEX, (list) => {
    list.forEach((t, i) => {
      t.flipY = false
      t.colorSpace = i === 2 || i === 3 ? THREE.NoColorSpace : THREE.SRGBColorSpace
      t.anisotropy = 4
    })
  })

  // Corps cloné + coques de vêtements + coiffures accrochées à la tête
  const rig = useMemo(() => {
    const obj = cloneSkinned(srcBody)
    const bones = {}
    let body = null
    const extra = {}
    obj.traverse((o) => {
      if (o.isBone) bones[o.name] = o
      if (o.isSkinnedMesh) {
        o.frustumCulled = false
        if (!body || o.geometry.attributes.position.count > body.geometry.attributes.position.count) body = o
        extra[o.name] = o
      }
    })
    obj.updateMatrixWorld(true)
    const eyes = Object.values(extra).find((m) => /^eyes/i.test(m.name))
    const brows = Object.values(extra).find((m) => /^eyebrows/i.test(m.name))
    const shirt = makeShell(body, (n) => SHIRT.test(n), 0.011)
    const pants = makeShell(body, (n) => PANTS.test(n), 0.008)
    const shoes = makeShell(body, (n) => SHOES.test(n), 0.02)
    body.parent.add(shirt, pants, shoes)

    // coiffures : maillages simples, accrochés à l'os de la tête en gardant leur place
    const head = bones.Head
    const hairs = {}
    const hairClone = srcHair.clone(true)
    hairClone.updateMatrixWorld(true)
    hairClone.traverse((o) => {
      if (o.isMesh && ALL_HAIR.includes(o.name)) hairs[o.name] = o
    })
    Object.values(hairs).forEach((m) => {
      m.visible = false
      m.frustumCulled = false
      head.attach(m)
    })
    const accessory = new THREE.Group()
    accessory.position.set(0, bones.Head.getWorldPosition(new THREE.Vector3()).y + 0.1, 0.02)
    accessory.scale.setScalar(0.82)
    head.attach(accessory)

    Object.values(bones).forEach((b) => (b.userData.rest = b.quaternion.clone()))
    // longueurs des segments de jambe (repère du personnage) : elles règlent le pas et la hauteur du bassin
    const wp = (n) => bones[n].getWorldPosition(new THREE.Vector3())
    const legs = { thigh: 0.45, shin: 0.43, hw: 0.1, hb: 0.12, hh: 0.05 }
    if (bones.thigh_l && bones.calf_l && bones.foot_l) {
      const hip = wp('thigh_l')
      const ank = wp('foot_l')
      legs.thigh = hip.distanceTo(wp('calf_l'))
      legs.shin = wp('calf_l').distanceTo(ank)
      legs.hw = Math.abs(hip.x) // demi-écart des hanches
      if (bones.ball_l) {
        // cheville → base des orteils : pivot du talon qui se lève
        const ball = wp('ball_l')
        legs.hb = Math.max(0.04, ball.z - ank.z)
        legs.hh = Math.max(0, ank.y - ball.y)
      }
    }
    legs.len = legs.thigh + legs.shin
    return { obj, bones, body, eyes, brows, shirt, pants, shoes, hairs, accessory, legs }
  }, [srcBody, srcHair])

  // Apparence : teint, vêtements, cheveux
  useEffect(() => {
    const light = bodyKind === 'female' ? fLight : mLight
    const nor = bodyKind === 'female' ? fNor : mNor
    const skin = new THREE.Color(look.skin)
    const tint = new THREE.Color(skin.r / SKIN_REF.r, skin.g / SKIN_REF.g, skin.b / SKIN_REF.b)
    rig.body.material = new THREE.MeshStandardMaterial({ map: light, normalMap: nor, color: tint, roughness: 0.62 })
    if (rig.eyes) rig.eyes.material = new THREE.MeshStandardMaterial({ map: eyeTex, roughness: 0.15 })
    const cloth = (color, rough = 0.85) => new THREE.MeshStandardMaterial({ color, roughness: rough, side: THREE.DoubleSide })
    rig.shirt.material = cloth(look.outfit)
    rig.pants.material = cloth(look.pants)
    rig.shoes.material = cloth('#17110f', 0.4)

    const hairMat = new THREE.MeshStandardMaterial({ map: hairTex, color: new THREE.Color(look.hair).multiplyScalar(2.2), roughness: 0.7, side: THREE.DoubleSide })
    const wanted = look.hairStyle === 'bald' ? null : HAIR_MESH[bodyKind][look.hairStyle] || HAIR_MESH[bodyKind].short
    const browName = bodyKind === 'female' ? 'Eyebrows_Female' : 'Eyebrows_Regular'
    for (const [name, m] of Object.entries(rig.hairs)) {
      m.material = hairMat
      m.visible = name === wanted || name === browName || (name === 'Hair_Beard' && !!look.beard && bodyKind === 'male')
    }
    if (rig.brows) rig.brows.visible = false // les sourcils du pack sont remplacés par ceux du jeu (teinte des cheveux)
    let hm = null
    if (holo) {
      // personnage historique : tout le corps devient lumière
      hm = holoMaterial(holo)
      rig.holo = hm
      for (const m of [rig.body, rig.eyes, rig.shirt, rig.pants, rig.shoes, ...Object.values(rig.hairs)]) {
        if (!m) continue
        m.material = hm
        m.renderOrder = 8 // après les surfaces transparentes (eau, verre) qu'il traverse
      }
      rig.accessory.visible = false
    }
    return () => {
      rig.body.material.dispose()
      hairMat.dispose()
      hm?.dispose()
    }
  }, [rig, holo, look.skin, look.outfit, look.pants, look.hair, look.hairStyle, look.beard, bodyKind, mLight, fLight, mNor, fNor, eyeTex, hairTex])

  // Animation des os : tout est exprimé dans les axes du modèle (x = côté, y = haut, z = devant)
  useFrame((state, dt) => {
    const m = motion.current
    const t = state.clock.elapsedTime
    const sp = m.speed || 0
    if (rig.holo) rig.holo.userData.uTime.value = t
    if (rig.mixer) {
      // des clips capturés animent le corps (ClipDriver)
      root.current.position.set(0, 0, 0)
      return
    }
    const w = THREE.MathUtils.smoothstep(sp, 0.05, 0.7) // 0 à l'arrêt, 1 en marche
    // pas plus longs quand on accélère ; la cadence suit la vitesse : les pieds ne glissent pas
    const stepLen = THREE.MathUtils.clamp(0.38 + 0.16 * sp, 0.45, 0.8)
    phase.current += dt * (sp > 0.05 ? (sp / (2 * stepLen)) * Math.PI * 2 : 2)
    const p = phase.current
    const { bones, legs } = rig
    const talk = m.talk || 0
    root.current.getWorldQuaternion(tmpRoot)

    // rotation « delta » dans les axes monde, appliquée à partir de la pose de repos de l'os
    const rot = (name, delta) => {
      const b = bones[name]
      if (!b) return
      b.parent.updateWorldMatrix(true, false)
      b.parent.getWorldQuaternion(tmpP)
      tmpD.copy(tmpRoot).multiply(delta).multiply(qa.copy(tmpRoot).invert())
      tmpQ.copy(tmpP).invert().multiply(tmpD).multiply(tmpP).multiply(b.userData.rest)
      b.quaternion.copy(tmpQ)
    }
    // Quaternions temporaires pris dans un pool remis à zéro à chaque image : ~35 allocations
    // par avatar et par image évitées (les valeurs ne servent que pendant cette image).
    qi = 0
    const R = (ax, a) => tmpQuat().setFromAxisAngle(ax, a)
    const comp = (a, b, c) => {
      const q = tmpQuat().copy(a).multiply(b)
      return c ? q.multiply(c) : q
    }

    // Bassin : il tourne avec la jambe qui avance et s'abaisse du côté de la jambe en l'air ;
    // les épaules tournent dans l'autre sens et la tête reste face au chemin.
    // Repères : x = gauche du personnage, AX positif = membre vers l'arrière / buste vers l'avant.
    const yaw = -Math.sin(p) * 0.11 * w
    const roll = -Math.cos(p) * 0.05 * w
    const shoulders = Math.sin(p - 0.15) * 0.07 * w
    rot('pelvis', comp(R(AY, yaw), R(AZ, roll)))
    rot('spine_01', comp(R(AX, 0.05 * w), R(AZ, -roll * 0.8 + Math.sin(t * 0.45) * 0.012 * (1 - w))))
    rot('spine_02', R(AY, (shoulders - yaw) * 0.55))
    rot('spine_03', comp(R(AX, 0.02 + Math.sin(t * 1.6) * 0.012), R(AY, (shoulders - yaw) * 0.45)))

    // Jambes : chaque pied est posé au sol pendant l'appui (il recule sous la hanche exactement
    // à la vitesse du corps), le talon se lève en fin d'appui en pivotant sur la base des orteils,
    // puis le pied repart en l'air. Une IK à deux os (cuisse, tibia) place la cheville.
    const { hb, hh, len, thigh: la, shin: lb } = legs
    const travel = 2 * STANCE * stepLen // trajet du corps pendant un appui
    const front = 0.4 * travel // cheville en avant de la hanche à la pose du talon
    const plan = (q, hipZ) => {
      const c = (((q - Math.PI / 2) / TAU) % 1 + 1) % 1 // 0 = le talon touche le sol
      let x, rise, pitch, toe
      if (c < STANCE) {
        const s = c / STANCE
        const xb = front + hb - travel * s // base des orteils, immobile au sol
        const ph = TOE_OFF * ss(s, 0.6, 1) // le talon se lève
        x = xb - hb * Math.cos(ph) + hh * Math.sin(ph)
        rise = hb * Math.sin(ph) + hh * (Math.cos(ph) - 1)
        pitch = ph - HEEL_UP * (1 - ss(s, 0, 0.18)) // pointe relevée, puis pied à plat
        toe = ph // les orteils restent à plat au sol
      } else {
        const s = (c - STANCE) / (1 - STANCE)
        const xb = front + hb - travel
        const x0 = xb - hb * Math.cos(TOE_OFF) + hh * Math.sin(TOE_OFF)
        const r0 = hb * Math.sin(TOE_OFF) + hh * (Math.cos(TOE_OFF) - 1)
        // Hermite : le pied quitte et retrouve le sol sans à-coup (vitesse nulle par rapport au sol)
        const tan = (-travel * (1 - STANCE)) / STANCE
        const s2 = s * s
        const s3 = s2 * s
        x = (2 * s3 - 3 * s2 + 1) * x0 + (s3 - 2 * s2 + s) * tan + (-2 * s3 + 3 * s2) * front + (s3 - s2) * tan
        rise = r0 * (1 - ss(s, 0, 1)) + LIFT * Math.sin(Math.PI * s)
        pitch = TOE_OFF * (1 - ss(s, 0, 0.5)) - HEEL_UP * ss(s, 0.45, 1)
        toe = Math.max(0, pitch) * (1 - ss(s, 0, 0.35))
      }
      return { x: x * w - hipZ, rise: rise * w, pitch: pitch * w, toe: toe * w }
    }
    // la rotation du bassin avance la hanche gauche (x > 0) quand yaw < 0
    const fl = plan(p, -legs.hw * Math.sin(yaw))
    const fr = plan(p + Math.PI, legs.hw * Math.sin(yaw))
    // hauteur du bassin : la plus haute qui laisse chaque cheville atteindre sa cible
    const lMax = len * (1 - 0.006 * w)
    const bound = (f) => Math.sqrt(Math.max(0, lMax * lMax - f.x * f.x)) - len + f.rise
    const yOff = Math.min(0, bound(fl), bound(fr))
    root.current.position.set(0, yOff, 0)

    const solve = (side, f) => {
      const v = len + yOff - f.rise // descente hanche → cheville
      const d = THREE.MathUtils.clamp(Math.hypot(f.x, v), 0.2 * len, len - 1e-4)
      const k = Math.PI - Math.acos(THREE.MathUtils.clamp((la * la + lb * lb - d * d) / (2 * la * lb), -1, 1))
      const al = Math.acos(THREE.MathUtils.clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1))
      const th = -(Math.atan2(f.x, v) + al) // négatif = cuisse vers l'avant, genou devant
      // on annule la rotation du bassin : la jambe reste dans l'axe de la marche
      rot(`thigh_${side}`, comp(R(AX, th), R(AZ, -roll), R(AY, -yaw)))
      rot(`calf_${side}`, R(AX, k))
      rot(`foot_${side}`, R(AX, f.pitch - (th + k)))
      rot(`ball_${side}`, R(AX, -f.toe))
    }
    solve('l', fl)
    solve('r', fr)

    // bras : on les rabaisse de la T-pose, puis ils balancent à l'opposé des jambes
    const down = 1.2
    const armL = (a, f) => comp(R(AX, a), R(AZ, -down + f))
    const armR = (a, f) => comp(R(AX, a), R(AZ, down - f))
    const swing = Math.sin(p - 0.3) * 0.5 * w
    let aL = swing
    let aR = -swing
    let eL = -0.18 - 0.22 * w - Math.max(0, -aL) * 0.7 // le coude se plie quand le bras avance
    let eR = -0.18 - 0.22 * w - Math.max(0, -aR) * 0.7
    let fL = 0.04 * w
    let fR = 0.04 * w
    if (m.gesture) {
      aR = -0.9 + Math.sin(t * 2.3) * 0.22
      fR = 0.3
      eR = -1.1 + Math.sin(t * 3.1) * 0.2
    }
    if (isGuide && !m.gesture && w < 0.1) {
      aL = 0.45
      eL = -0.7
    }
    rot('upperarm_l', armL(aL, fL))
    rot('upperarm_r', armR(aR, fR))
    rot('lowerarm_l', R(AX, eL))
    rot('lowerarm_r', R(AX, eR))

    rot('Head', comp(R(AX, Math.sin(t * 3.4) * 0.05 * talk + (m.gesture ? -0.04 : 0) - 0.04 * w), R(AY, Math.sin(t * 0.6) * 0.08 * (1 - w) - shoulders + (m.lookYaw || 0))))
  })

  const clips = useClipsAvailable()
  return (
    <group ref={root}>
      <primitive object={rig.obj} />
      {clips && (
        <Suspense fallback={null}>
          <ClipDriver rig={rig} motion={motion} />
        </Suspense>
      )}
      {/* les accessoires du jeu suivent la tête */}
      {createPortal(<Accessory kind={look.accessory} />, rig.accessory)}
    </group>
  )
}
