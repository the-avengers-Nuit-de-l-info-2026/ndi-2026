// Backend gratuit du musée : Cloud Firestore (offre Spark), sans serveur à héberger.
// - counters/{id}  : visites et voyages terminés (règles : +1 seulement)
// - wishes/{id}    : « Vœux pour 2046 », messages publics validés par firestore.rules
// Le SDK est chargé à la demande : il ne ralentit pas l'ouverture du musée.
// Hors ligne ou en cas d'erreur, tout renvoie null : le jeu continue sans ces extras.
import { firebaseConfig, isConfigured } from './firebaseConfig'

let ready = null
function fs() {
  if (!isConfigured()) return Promise.reject(new Error('Firebase non configuré (VITE_FIREBASE_API_KEY)'))
  ready ??= Promise.all([import('firebase/app'), import('firebase/firestore/lite')]).then(([app, lite]) => ({
    ...lite,
    db: lite.getFirestore(app.initializeApp(firebaseConfig)),
  }))
  return ready
}

const safe = async (fn) => {
  try {
    return await fn(await fs())
  } catch (e) {
    if (import.meta.env.DEV) console.warn('[backend]', e.message)
    return null
  }
}

const store = {
  get: (k, d) => {
    try {
      return JSON.parse(localStorage.getItem(k)) ?? d
    } catch {
      return d
    }
  },
  set: (k, v) => {
    try {
      localStorage.setItem(k, JSON.stringify(v))
    } catch {
      /* navigation privée */
    }
  },
}

/** Valeur d'un compteur (ou null). */
export const readCount = (id) =>
  safe(async ({ db, doc, getDoc }) => {
    const snap = await getDoc(doc(db, 'counters', id))
    return snap.exists() ? snap.data().count : 0
  })

/** Ajoute 1 au compteur, sans relire sa valeur (un seul aller-retour). Renvoie true, ou null en cas d'échec. */
export const inc = (id) =>
  safe(async ({ db, doc, setDoc, increment }) => {
    await setDoc(doc(db, 'counters', id), { count: increment(1) }, { merge: true })
    return true
  })

/** Ajoute 1 au compteur puis renvoie sa valeur (deux allers-retours : à réserver aux valeurs affichées). */
export const bump = (id) =>
  safe(async ({ db, doc, setDoc, getDoc, increment }) => {
    const ref = doc(db, 'counters', id)
    await setDoc(ref, { count: increment(1) }, { merge: true })
    const snap = await getDoc(ref) // greenskill-ignore : la valeur exacte est affichée au joueur
    return snap.data()?.count ?? null
  })

/** Une visite par session de navigateur. */
export function countVisit() {
  try {
    if (sessionStorage.getItem('musee-visit')) return
    sessionStorage.setItem('musee-visit', '1')
  } catch {
    /* stockage indisponible : on compte quand même */
  }
  void inc('visits') // ne lève jamais (safe) ; valeur non utilisée : pas de relecture
}

/**
 * Fin du voyage dans un monde : compté une seule fois par navigateur et par monde.
 * Renvoie le nombre de voyageurs qui ont terminé ce monde.
 */
export async function countJourney(roomId) {
  const done = store.get('musee-worlds-done', [])
  if (done.includes(roomId)) return readCount(`world-${roomId}`)
  const n = await bump(`world-${roomId}`)
  if (n !== null) {
    store.set('musee-worlds-done', [...done, roomId])
    void inc('journeys') // ne lève jamais (safe) ; valeur non utilisée : pas de relecture
  }
  return n
}

export const WISH_MAX = 200
export const NAME_MAX = 24

/** Derniers vœux, du plus récent au plus ancien. */
export const listWishes = (n = 30) =>
  safe(async ({ db, collection, query, orderBy, limit, getDocs }) => {
    const snap = await getDocs(query(collection(db, 'wishes'), orderBy('createdAt', 'desc'), limit(n)))
    return snap.docs.map((d) => {
      const w = d.data()
      return { id: d.id, name: w.name, text: w.text, room: w.room, at: w.createdAt?.toDate?.() ?? null }
    })
  })

const WAIT_MS = 60_000

/** Secondes à attendre avant de pouvoir envoyer un nouveau vœu (0 si c'est possible). */
export function wishCooldown() {
  const last = store.get('musee-wish-at', 0)
  return Math.max(0, Math.ceil((last + WAIT_MS - Date.now()) / 1000))
}

/** Nettoie un texte saisi : espaces, caractères invisibles, longueur. */
export const clean = (s, max) =>
  String(s ?? '')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ') // caractères de contrôle et invisibles
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)

/** Publie un vœu. Renvoie { ok: true } ou { error: message lisible }. */
export async function addWish({ name, text, room = '' }) {
  const t = clean(text, WISH_MAX)
  const n = clean(name, NAME_MAX) || 'Anonyme'
  if (t.length < 3) return { error: 'Écrivez au moins quelques mots.' }
  if (/(https?:\/\/|www\.)/i.test(t)) return { error: 'Les liens ne sont pas acceptés.' }
  if (wishCooldown() > 0) return { error: `Patientez ${wishCooldown()} s avant un nouveau vœu.` }
  const res = await safe(async ({ db, collection, addDoc, serverTimestamp }) => {
    await addDoc(collection(db, 'wishes'), { name: n, text: t, room: /^[a-z]{0,20}$/.test(room) ? room : '', createdAt: serverTimestamp() })
    return true
  })
  if (!res) return { error: 'Envoi impossible pour le moment. Vérifiez votre connexion.' }
  store.set('musee-wish-at', Date.now())
  return { ok: true }
}
