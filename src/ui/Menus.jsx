import { useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { audio } from '../audio'
import { DEFAULT_PROFILE, useGame, useSettings } from '../store'
import { ROMAN, ROOMS } from '../data/rooms'
import { PHOTOS } from '../data/photos'
import { GUIDE_NAME, voiceTest } from '../data/script'
import { openDetective, openText, quitToTitle, resume, startGame } from '../world/actions'
import { NAME_MAX, WISH_MAX, addWish, listWishes, readCount, wishCooldown } from '../services/backend'
import { tick } from './feedback'
import { Btn, Icon, RoundButton, Segmented, Slider, Swatches, Toggle, Field } from './Ui'
import { arrowIndex, useDialog, useReducedMotion, useSystemReducedMotion } from './a11y'

const fmt = (n) => n.toLocaleString('fr-FR')

/* ---------- Menu principal ---------- */

/** Ce que l'interface dit de la voix du guide, selon le moteur actif (`voiceEngine`). */
const VOICE_ENGINES = {
  elevenlabs: { name: 'ElevenLabs', hint: 'ElevenLabs', note: 'La voix naturelle ElevenLabs est active.' },
  recorded: {
    name: 'voix enregistrée',
    hint: 'Enregistrée',
    note: 'Voix enregistrée : la même sur tous les appareils, sans connexion à un service de synthèse.',
  },
  browser: {
    name: 'voix du navigateur',
    hint: 'Navigateur',
    note: 'Aucun enregistrement disponible : la voix du navigateur est utilisée. Si elle reste muette, les sous-titres disent tout.',
  },
}

const voiceInfo = (engine) => VOICE_ENGINES[engine] ?? VOICE_ENGINES.browser

export function TitleMenu() {
  const root = useRef(null)
  const setOverlay = useGame((s) => s.setOverlay)
  const engine = useGame((s) => s.voiceEngine)
  const [visits, setVisits] = useState(null)
  const reduce = useReducedMotion()

  useEffect(() => {
    let live = true
    void audio.fetchStatus() // annonce la bonne voix dès l'écran titre ; ne lève jamais (repli navigateur)
    void readCount('visits').then((n) => live && setVisits(n)) // readCount ne lève jamais (null si hors ligne)
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    if (reduce) return // animations réduites : le menu s'affiche tout de suite, sans intro
    // fromTo et non from : from() lit sa position d'arrivée dans le style calculé, qui peut être
    // en pleine transition CSS (boutons) quand l'effet est rejoué ; le menu restait alors décalé.
    // clearProps rend ensuite la main aux transitions de survol.
    const ctx = gsap.context(() => {
      const shown = { opacity: 1, x: 0, y: 0, clearProps: 'opacity,transform' }
      gsap
        .timeline({ defaults: { ease: 'power3.out' } })
        .fromTo('.title__eyebrow', { opacity: 0, y: 12 }, { ...shown, duration: 0.9 }, 0.2)
        .fromTo('.title__word', { opacity: 0, y: 50 }, { ...shown, stagger: 0.12, duration: 1.1 }, 0.4)
        .fromTo('.title__lead', { opacity: 0, y: 12 }, { ...shown, duration: 0.9 }, 1.0)
        .fromTo('.title__menu > *', { opacity: 0, x: -24 }, { ...shown, stagger: 0.08, duration: 0.7 }, 1.2)
    }, root)
    return () => ctx.revert()
  }, [reduce])

  return (
    <div className="title" ref={root}>
      <p className="title__eyebrow">Nuit de l’Info 2026 · 20ème édition</p>
      <h1 className="title__name" aria-label="Musée de l’Avenir">
        <span className="title__word">Musée</span>
        <span className="title__word title__word--thin">de l’Avenir</span>
      </h1>
      <p className="title__lead">Les réussites de l’Humanité, de 2006 à 2046.</p>
      <nav className="title__menu" aria-label="Menu principal">
        <Btn variant="primary" onClick={startGame}>Commencer la visite</Btn>
        <Btn onClick={() => setOverlay('customize')}>Personnaliser</Btn>
        <Btn onClick={() => setOverlay('wishes')}>Vœux pour 2046</Btn>
        <Btn onClick={openDetective}>Humain ou IA ?</Btn>
        <Btn onClick={() => setOverlay('settings')}>Paramètres</Btn>
        <Btn onClick={openText}>Version texte accessible</Btn>
        <Btn onClick={() => setOverlay('credits')}>Crédits</Btn>
      </nav>
      <p className="title__status">
        <span className={`dot ${engine === 'elevenlabs' || engine === 'recorded' ? 'dot--on' : ''}`} />
        Voix de {GUIDE_NAME} : {voiceInfo(engine).name}
        {visits > 0 && (
          <span className="title__visits">
            · {fmt(visits)} {visits > 1 ? 'visites' : 'visite'} du musée
          </span>
        )}
      </p>
    </div>
  )
}

/* ---------- Pause ---------- */

export function PauseMenu() {
  const setOverlay = useGame((s) => s.setOverlay)
  const dialog = useDialog()
  return (
    <div className="pause" role="dialog" aria-modal="true" aria-label="Menu pause" ref={dialog}>
      <div className="card">
        <p className="card__kicker">Pause</p>
        <h2 className="card__title">Musée de l’Avenir</h2>
        <div className="card__list">
          <Btn variant="primary" onClick={resume}>Reprendre</Btn>
          <Btn onClick={() => setOverlay('collection')}>Collection</Btn>
          <Btn onClick={() => setOverlay('wishes')}>Vœux pour 2046</Btn>
          <Btn onClick={openDetective}>Humain ou IA ?</Btn>
          <Btn onClick={() => setOverlay('customize')}>Personnaliser</Btn>
          <Btn onClick={() => setOverlay('settings')}>Paramètres</Btn>
          <Btn onClick={openText}>Version texte accessible</Btn>
          <Btn onClick={quitToTitle}>Quitter vers le menu</Btn>
        </div>
      </div>
    </div>
  )
}

/* ---------- Panneau latéral (paramètres, personnalisation…) ---------- */

export function Sheet({ title, onClose, children, wide, className = '' }) {
  const dialog = useDialog()
  return (
    <aside className={`sheet ${wide ? 'sheet--wide' : ''} ${className}`} role="dialog" aria-modal="true" aria-label={title} ref={dialog}>
      <header className="sheet__head">
        <h2>{title}</h2>
        <RoundButton icon="close" label="Fermer" onClick={onClose} />
      </header>
      <div className="sheet__body">{children}</div>
    </aside>
  )
}

/* ---------- Paramètres ---------- */

const TABS = [
  ['audio', 'Son'],
  ['graphics', 'Image'],
  ['controls', 'Commandes'],
  ['access', 'Accessibilité'],
]

export function SettingsSheet({ onClose }) {
  const [tab, setTab] = useState('audio')
  const s = useSettings()
  const engine = useGame((g) => g.voiceEngine)
  const set = s.setSetting
  const pct = (v) => `${Math.round(v * 100)} %`
  const [testing, setTesting] = useState(false)
  const systemMotion = useSystemReducedMotion() // le système impose déjà moins d'animations : l'interrupteur le montre
  const testRun = useRef(0) // seul le dernier essai efface le sous-titre (un second clic coupe le premier)
  const testVoice = () => {
    const id = ++testRun.current
    setTesting(true)
    // la voix peut échouer (hors ligne, navigateur muet) : le sous-titre s'efface quand elle se termine, quoi qu'il arrive
    Promise.resolve(audio.speak(voiceTest))
      .catch(() => {})
      .finally(() => id === testRun.current && setTesting(false))
  }

  return (
    <Sheet title="Paramètres" onClose={onClose}>
      <div className="tabs" role="tablist" aria-label="Rubriques des paramètres">
        {TABS.map(([k, label], i) => (
          <button
            key={k}
            id={`tab-${k}`}
            role="tab"
            aria-selected={tab === k}
            aria-controls="settings-panel"
            tabIndex={tab === k ? 0 : -1}
            className={tab === k ? 'is-on' : ''}
            onClick={() => {
              tick()
              setTab(k)
            }}
            onKeyDown={(e) => {
              // flèches, Début et Fin : onglet voisin, comme le motif ARIA des onglets
              const n = arrowIndex(e.key, i, TABS.length)
              if (n < 0) return
              e.preventDefault()
              setTab(TABS[n][0])
              e.currentTarget.parentElement.children[n].focus()
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="tabpanel" id="settings-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'audio' && (
          <>
            <Slider label="Volume général" value={s.master} onChange={(v) => set('master', v)} format={pct} />
            <Slider label="Musique" value={s.music} onChange={(v) => set('music', v)} format={pct} />
            <Slider label="Voix du guide" value={s.voice} onChange={(v) => set('voice', v)} format={pct} />
            <Slider label="Effets (pas, interface)" value={s.sfx} onChange={(v) => set('sfx', v)} format={pct} />
            <Field label="Voix du guide" hint={voiceInfo(engine).hint}>
              <p className="note">{voiceInfo(engine).note}</p>
              <Btn onClick={testVoice}>Tester la voix</Btn>
              {/* sous-titre de l'essai : rien n'est dit sans être écrit */}
              <p className="note voicetest" role="status">
                {testing && `${GUIDE_NAME}\u00a0: «\u00a0${voiceTest}\u00a0»`}
              </p>
            </Field>
          </>
        )}

        {tab === 'graphics' && (
          <>
            <Segmented
              label="Qualité graphique"
              value={s.quality}
              onChange={(v) => set('quality', v)}
              options={[
                { value: 'low', label: 'Basse' },
                { value: 'medium', label: 'Moyenne' },
                { value: 'high', label: 'Haute' },
              ]}
            />
            <p className="note">Basse&nbsp;: sans reflets au sol, pour les ordinateurs modestes.</p>
            <Slider
              label="Champ de vision"
              value={s.fov}
              onChange={(v) => set('fov', v)}
              min={55}
              max={100}
              step={1}
              format={(v) => `${v}°`}
            />
          </>
        )}

        {tab === 'controls' && (
          <>
            <Segmented
              label="Caméra"
              value={s.cameraMode}
              onChange={(v) => set('cameraMode', v)}
              options={[
                { value: 'first', label: 'Première personne' },
                { value: 'third', label: 'Troisième personne' },
              ]}
            />
            <Slider
              label="Sensibilité de la souris"
              value={s.sensitivity}
              onChange={(v) => set('sensitivity', v)}
              min={0.3}
              max={2.5}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
            />
            <Toggle label="Inverser l’axe vertical" value={s.invertY} onChange={(v) => set('invertY', v)} />
            <Toggle label="Balancement de la caméra" value={s.headBob} onChange={(v) => set('headBob', v)} />
            <div className="keys">
              <p><kbd>Z</kbd><kbd>Q</kbd><kbd>S</kbd><kbd>D</kbd> / flèches&nbsp;: se déplacer</p>
              <p><kbd>J</kbd><kbd>L</kbd>&nbsp;: tourner la tête · <kbd>Page ↑</kbd><kbd>Page ↓</kbd>&nbsp;: regarder en haut, en bas</p>
              <p><kbd>Maj</kbd>&nbsp;: courir · <kbd>E</kbd>&nbsp;: lire une œuvre, entrer dans un portail ou parler au guide</p>
              <p><kbd>Échap</kbd> ou <kbd>P</kbd>&nbsp;: pause · <kbd>M</kbd>&nbsp;: couper la voix</p>
              <p><kbd>C</kbd>&nbsp;: collection · <kbd>I</kbd>&nbsp;: l’interrogatoire «&nbsp;Humain ou IA&nbsp;?&nbsp;»</p>
              <p>Frise d’une salle&nbsp;: <kbd>←</kbd><kbd>→</kbd> repères · <kbd>Espace</kbd> lecture ou pause · <kbd>Échap</kbd> fermer</p>
              <p>Monde d’une salle&nbsp;: <kbd>←</kbd><kbd>→</kbd> étapes · <kbd>Espace</kbd> pause · <kbd>Échap</kbd> sortir</p>
              <p><kbd>Tab</kbd> passe d’un bouton à l’autre, <kbd>Entrée</kbd> l’active.</p>
              <p>Mobile&nbsp;: joystick à gauche, glisser à droite pour regarder.</p>
            </div>
          </>
        )}

        {tab === 'access' && (
          <>
            <Toggle label="Sous-titres du guide" value={s.subtitles} onChange={(v) => set('subtitles', v)} />
            <Segmented
              label="Taille des sous-titres"
              value={s.subtitleSize}
              onChange={(v) => set('subtitleSize', v)}
              options={[
                { value: 'small', label: 'Petite' },
                { value: 'medium', label: 'Moyenne' },
                { value: 'large', label: 'Grande' },
              ]}
            />
            <Toggle
              label="Réduire les animations"
              hint={systemMotion ? 'Imposé par votre système (préférence «\u00a0réduire les animations\u00a0»)' : 'Moins de mouvements de caméra'}
              value={s.reducedMotion || systemMotion}
              locked={systemMotion}
              onChange={(v) => set('reducedMotion', v)}
            />
          </>
        )}
      </div>

      <div className="sheet__foot">
        <Btn onClick={s.resetSettings}>Réinitialiser</Btn>
        <Btn variant="primary" onClick={onClose}>Terminé</Btn>
      </div>
    </Sheet>
  )
}

/* ---------- Personnalisation du visiteur ---------- */

const SKINS = ['#f1c9a5', '#e0ac86', '#c68863', '#a1664a', '#7a4a34', '#4e2f22']
const HAIRS = ['#1b1411', '#3a2a1e', '#6b4a2b', '#b88a4a', '#c9c4bb', '#8a2b2b', '#3b5b8c']
const OUTFITS = ['#2f4b7c', '#5a0f1e', '#2d5a3d', '#6b5a2a', '#3a3a40', '#7a3b6b', '#c9a24b']
const PANTS = ['#2b2b33', '#3b2f2a', '#1f2f45', '#4a4a4a', '#6b5a46']
// noms lus par les lecteurs d'écran, dans l'ordre des pastilles
const SKIN_NAMES = ['Très clair', 'Clair', 'Médian', 'Mat', 'Foncé', 'Très foncé']
const HAIR_NAMES = ['Noir', 'Brun foncé', 'Châtain', 'Blond', 'Gris argent', 'Roux acajou', 'Bleu nuit']
const OUTFIT_NAMES = ['Bleu marine', 'Bordeaux', 'Vert forêt', 'Kaki', 'Anthracite', 'Prune', 'Doré']
const PANTS_NAMES = ['Anthracite', 'Brun', 'Bleu nuit', 'Gris', 'Taupe']
const pick = (a) => a[Math.floor(Math.random() * a.length)]

export function CustomizeSheet({ onClose }) {
  const { profile, setProfile, resetProfile } = useSettings()
  return (
    <Sheet title="Personnaliser" onClose={onClose}>
      <Field label="Votre nom" hint="Le guide s’adressera à vous">
        <input
          className="input"
          value={profile.name}
          maxLength={16}
          onChange={(e) => setProfile({ name: e.target.value })}
          onBlur={() => !profile.name.trim() && setProfile({ name: DEFAULT_PROFILE.name })}
          aria-label="Votre nom"
        />
      </Field>
      <Segmented
        label="Silhouette"
        value={profile.body || 'male'}
        onChange={(v) => setProfile({ body: v })}
        options={[
          { value: 'male', label: 'Masculine' },
          { value: 'female', label: 'Féminine' },
        ]}
      />
      <Swatches label="Teint" value={profile.skin} colors={SKINS} names={SKIN_NAMES} onChange={(v) => setProfile({ skin: v })} />
      <Segmented
        label="Coiffure"
        value={profile.hairStyle}
        onChange={(v) => setProfile({ hairStyle: v })}
        options={[
          { value: 'short', label: 'Courts' },
          { value: 'parted', label: 'Coiffés' },
          { value: 'long', label: 'Longs' },
          { value: 'bun', label: 'Chignon' },
          { value: 'bald', label: 'Aucun' },
        ]}
      />
      {(profile.body || 'male') === 'male' && (
        <Segmented
          label="Barbe"
          value={profile.beard ? 'yes' : 'no'}
          onChange={(v) => setProfile({ beard: v === 'yes' })}
          options={[
            { value: 'no', label: 'Non' },
            { value: 'yes', label: 'Oui' },
          ]}
        />
      )}
      <Swatches label="Cheveux" value={profile.hair} colors={HAIRS} names={HAIR_NAMES} onChange={(v) => setProfile({ hair: v })} />
      <Swatches label="Veste" value={profile.outfit} colors={OUTFITS} names={OUTFIT_NAMES} onChange={(v) => setProfile({ outfit: v })} />
      <Swatches label="Pantalon" value={profile.pants} colors={PANTS} names={PANTS_NAMES} onChange={(v) => setProfile({ pants: v })} />
      <Segmented
        label="Accessoire"
        value={profile.accessory}
        onChange={(v) => setProfile({ accessory: v })}
        options={[
          { value: 'none', label: 'Aucun' },
          { value: 'glasses', label: 'Lunettes' },
          { value: 'cap', label: 'Casquette' },
          { value: 'hat', label: 'Chapeau' },
        ]}
      />
      <p className="note">
        Visible en caméra troisième personne (Paramètres &gt; Commandes) et dans les reflets du sol.
      </p>
      <div className="sheet__foot">
        <Btn
          onClick={() =>
            setProfile({
              skin: pick(SKINS),
              hair: pick(HAIRS),
              outfit: pick(OUTFITS),
              pants: pick(PANTS),
              body: pick(['male', 'female']),
              beard: Math.random() < 0.3,
              hairStyle: pick(['short', 'parted', 'long', 'bun', 'bald']),
              accessory: pick(['none', 'glasses', 'cap', 'hat']),
            })
          }
        >
          Aléatoire
        </Btn>
        <Btn onClick={resetProfile}>Réinitialiser</Btn>
        <Btn variant="primary" onClick={onClose}>Valider</Btn>
      </div>
    </Sheet>
  )
}

/* ---------- Collection (grille de cartes, comme la référence) ---------- */

export function CollectionSheet({ onClose }) {
  const seen = useGame((s) => s.seen)
  const openReading = useGame((s) => s.openReading)
  const setScreen = useGame((s) => s.setScreen)
  const setOverlay = useGame((s) => s.setOverlay)
  const pct = Math.round((seen.length / ROOMS.length) * 100)
  const dialog = useDialog()

  return (
    <div className="collmodal" role="dialog" aria-modal="true" aria-label="Collection" ref={dialog}>
      <div className="collmodal__panel">
        <button className="collmodal__close" onClick={() => { tick(); onClose() }} aria-label="Fermer">
          <Icon name="close" size={18} />
        </button>
        <h2>Collection</h2>
        <p className="collmodal__sub">Explorez le musée pour compléter la collection.</p>
        <div className="collmodal__progress">
          <span>Salles</span>
          <div className="collmodal__bar"><i style={{ width: `${pct}%` }} /></div>
          <strong>{pct} %</strong>
        </div>
        <ul className="cards">
          {ROOMS.map((r, i) => {
            const ok = seen.includes(i)
            return (
              <li key={r.id}>
                <button
                  className={`card-item ${ok ? 'is-seen' : ''}`}
                  disabled={!ok}
                  onClick={() => {
                    tick()
                    setOverlay(null)
                    setScreen('playing')
                    openReading(i)
                  }}
                  style={{ '--accent': r.accent }}
                >
                  <span className="card-item__art" aria-hidden="true">
                    <b>{ROMAN[i]}</b>
                    {!ok && <Icon name="lock" size={18} />}
                  </span>
                  <span className="card-item__name">{ok ? r.title : `Salle ${ROMAN[i]}`}</span>
                  <span className="card-item__sub">{ok ? r.subtitle : 'À découvrir dans le musée'}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}

/* ---------- Vœux pour 2046 (enregistrés dans Firestore) ---------- */

const rtf = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' })
function ago(d) {
  if (!d) return 'à l’instant'
  const s = (d.getTime() - Date.now()) / 1000
  for (const [unit, n] of [['day', 86400], ['hour', 3600], ['minute', 60]]) {
    if (Math.abs(s) >= n) return rtf.format(Math.round(s / n), unit)
  }
  return 'à l’instant'
}

export function WishesSheet({ onClose }) {
  const { profile } = useSettings()
  const roomId = useGame((s) => s.wishRoom) ?? ''
  const room = ROOMS.find((r) => r.id === roomId)
  const [name, setName] = useState(profile.name === DEFAULT_PROFILE.name ? '' : profile.name)
  const [text, setText] = useState('')
  const [wishes, setWishes] = useState(null)
  const [state, setState] = useState({ busy: false, msg: '', ok: false })

  // listWishes ne lève jamais : null hors ligne, affiché comme « mur indisponible »
  const load = () => listWishes(30).then((w) => setWishes(w ?? false))
  useEffect(() => {
    void load()
    // le monde d'origine ne vaut que pour cette ouverture du panneau (Échap compris)
    return () => useGame.getState().patch({ wishRoom: null })
  }, [])

  const submit = async (e) => {
    e.preventDefault()
    if (state.busy) return
    setState({ busy: true, msg: '', ok: false })
    const res = await addWish({ name, text, room: roomId })
    if (res.ok) {
      audio.click()
      setText('')
      setState({ busy: false, msg: 'Merci ! Votre vœu rejoint le mur de 2046.', ok: true })
      void load()
    } else setState({ busy: false, msg: res.error, ok: false })
  }

  const left = WISH_MAX - text.length
  return (
    <Sheet title="Vœux pour 2046" onClose={onClose} wide>
      <p className="note">
        Ce futur n’est pas écrit. Laissez un vœu pour le monde de 2046{room ? ` (souvenir de « ${room.title} »)` : ''} : il
        sera visible par tous les visiteurs. Pas de données personnelles, pas de liens.
      </p>
      <form className="wishform" onSubmit={submit}>
        <label className="wishform__label" htmlFor="wish-text">
          Votre vœu pour 2046
        </label>
        <textarea
          id="wish-text"
          className="input wishform__text"
          value={text}
          maxLength={WISH_MAX}
          rows={3}
          placeholder="En 2046, j’espère que…"
          onChange={(e) => setText(e.target.value)}
          required
        />
        <label className="wishform__label" htmlFor="wish-name">
          Prénom ou pseudo <small>(facultatif)</small>
        </label>
        <div className="wishform__row">
          <input
            id="wish-name"
            className="input"
            value={name}
            maxLength={NAME_MAX}
            placeholder="Anonyme si vide"
            onChange={(e) => setName(e.target.value)}
          />
          <button className="btn btn--primary" type="submit" disabled={state.busy || text.trim().length < 3}>
            <Icon name="star" size={18} /> {state.busy ? 'Envoi…' : 'Envoyer'}
          </button>
        </div>
        <p className={`wishform__msg ${state.ok ? 'is-ok' : ''}`} role="status">
          {state.msg || (left < 40 ? `${left} caractères restants` : '')}
          {!state.msg && wishCooldown() > 0 ? ` Prochain vœu possible dans ${wishCooldown()} s.` : ''}
        </p>
      </form>

      <h3 className="wishes__head">Le mur des vœux</h3>
      {wishes === null && <p className="note">Chargement des vœux…</p>}
      {wishes === false && <p className="note">Le mur des vœux est injoignable pour le moment.</p>}
      {wishes && wishes.length === 0 && <p className="note">Aucun vœu pour l’instant : soyez le premier !</p>}
      {wishes && wishes.length > 0 && (
        <ul className="wishes">
          {wishes.map((w) => {
            const r = ROOMS.find((x) => x.id === w.room)
            return (
              <li key={w.id} className="wish" style={r ? { '--accent': r.accent } : undefined}>
                <p className="wish__text">« {w.text} »</p>
                <p className="wish__meta">
                  <strong>{w.name}</strong>
                  {r && <span> · {r.title}</span>}
                  <span> · {ago(w.at)}</span>
                </p>
              </li>
            )
          })}
        </ul>
      )}
    </Sheet>
  )
}

/* ---------- Crédits ---------- */

export function CreditsSheet({ onClose }) {
  return (
    <Sheet title="Crédits" onClose={onClose}>
      <p className="note">
        Musée de l’Avenir, créé pour la Nuit de l’Info 2026 (20ème édition) : un voyage dans les réussites de
        l’Humanité entre 2006 et 2046.
      </p>
      <p className="note">
        React, Three.js et GSAP. Voix du guide : synthèse Piper, voix «&nbsp;UPMC Pierre&nbsp;» (données UPMC et MaryTTS,
        licence CC BY-SA 4.0). Musique et bruitages générés dans le navigateur.
        Compteurs de visites et vœux pour 2046 : Cloud Firestore.
      </p>
      <p className="note">
        Aurélien, le guide : personnage Microsoft Rocketbox (licence MIT). Visiteurs : Quaternius (CC0).
        Les étapes du passé et du présent racontent des faits réels ; celles du futur sont imaginées, comme leurs
        personnages, et l’interface l’indique toujours. Aucune citation n’est prêtée aux personnes réelles.
      </p>
      <details className="credits__photos">
        <summary>Portraits ({Object.keys(PHOTOS).length}) : Wikimedia Commons, licences libres</summary>
        <ul>
          {Object.entries(PHOTOS).map(([name, ph]) => (
            <li key={name}>
              <a href={ph.url} target="_blank" rel="noreferrer">
                {name}
              </a>{' '}
              : {ph.credit}
            </li>
          ))}
        </ul>
      </details>
      <div className="sheet__foot">
        <Btn variant="primary" onClick={onClose}>Retour</Btn>
      </div>
    </Sheet>
  )
}
