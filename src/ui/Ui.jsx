import { useId } from 'react'
import { audio } from '../audio'
import { tick } from './feedback'

const ICONS = {
  stack: (
    <>
      <rect x="4" y="7" width="16" height="12" rx="2" />
      <path d="M7 4h10" />
    </>
  ),
  wave: <path d="M5 10v4M9 7v10M13 4v16M17 8v8M21 11v2" />,
  waveOff: (
    <>
      <path d="M5 10v4M9 7v10M13 9v6M17 11v2" />
      <path d="M3 3l18 18" />
    </>
  ),
  menu: <path d="M5 9h14M5 15h14" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  headphones: (
    <>
      <path d="M4 15v-3a8 8 0 0116 0v3" />
      <rect x="3" y="14" width="4" height="6" rx="1.5" />
      <rect x="17" y="14" width="4" height="6" rx="1.5" />
    </>
  ),
  pause: <path d="M9 5v14M15 5v14" />,
  play: <path d="M8 5l11 7-11 7z" />,
  prev: <path d="M15 5l-7 7 7 7" />,
  next: <path d="M9 5l7 7-7 7" />,
  check: <path d="M5 12l5 5 9-10" />,
  star: <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />,
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="M20 20l-5-5" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 018 0v3" />
    </>
  ),
}

export function Icon({ name, size = 20 }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  )
}

export function RoundButton({ icon, label, onClick, active, className = '', ...rest }) {
  return (
    <button
      className={`round ${active ? 'is-active' : ''} ${className}`}
      onClick={(e) => {
        tick()
        onClick?.(e)
      }}
      onMouseEnter={() => audio.ctx && audio.hover()}
      aria-label={label}
      title={label}
      {...rest}
    >
      <Icon name={icon} />
    </button>
  )
}

/**
 * Zone vivante permanente, lue par les lecteurs d'écran seulement : elle est dans la page avant son texte, sinon le
 * premier message n'est pas annoncé. Changer `text` l'annonce (poliment, sans couper la lecture en cours).
 */
export function LiveRegion({ text = '' }) {
  return (
    <p className="sr-only" aria-live="polite" aria-atomic="true">
      {text}
    </p>
  )
}

export function Btn({ children, onClick, variant = 'ghost', ...rest }) {
  return (
    <button
      className={`btn btn--${variant}`}
      onClick={(e) => {
        tick()
        onClick?.(e)
      }}
      onMouseEnter={() => audio.ctx && audio.hover()}
      {...rest}
    >
      {children}
    </button>
  )
}

export function Field({ label, hint, children }) {
  return (
    <div className="field">
      <div className="field__label">
        <span>{label}</span>
        {hint != null && <span className="field__hint">{hint}</span>}
      </div>
      {children}
    </div>
  )
}

export function Slider({ label, value, onChange, min = 0, max = 1, step = 0.01, format }) {
  return (
    <Field label={label} hint={format ? format(value) : `${Math.round(value * 100)} %`}>
      <input
        type="range"
        className="slider"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        aria-valuetext={format ? format(value) : `${Math.round(value * 100)} %`}
        onChange={(e) => onChange(Number(e.target.value))}
        onMouseUp={() => audio.ctx && audio.hover()}
      />
    </Field>
  )
}

/** Interrupteur. `locked` : imposé ailleurs (le système), il reste lisible et focalisable mais ne bascule pas. */
export function Toggle({ label, value, onChange, hint, locked = false }) {
  const hintId = useId()
  return (
    <div className="field field--row">
      <div className="field__label">
        <span>{label}</span>
        {hint && (
          <span className="field__hint" id={hintId}>
            {hint}
          </span>
        )}
      </div>
      <button
        role="switch"
        aria-checked={value}
        aria-label={label}
        aria-describedby={hint ? hintId : undefined}
        aria-disabled={locked || undefined}
        className={`switch ${value ? 'is-on' : ''} ${locked ? 'switch--locked' : ''}`}
        onClick={() => {
          if (locked) return
          tick()
          onChange(!value)
        }}
      >
        <span />
      </button>
    </div>
  )
}

export function Segmented({ label, value, options, onChange }) {
  return (
    <Field label={label}>
      <div className="segmented" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.value}
            role="radio"
            aria-checked={value === o.value}
            className={value === o.value ? 'is-on' : ''}
            onClick={() => {
              tick()
              onChange(o.value)
            }}
          >
            {o.label}
          </button>
        ))}
      </div>
    </Field>
  )
}

/** Pastilles de couleur ; `names` (même ordre que `colors`) donne le nom lu par un lecteur d'écran. */
export function Swatches({ label, value, colors, names = [], onChange }) {
  return (
    <Field label={label}>
      <div className="swatches" role="radiogroup" aria-label={label}>
        {colors.map((c, i) => (
          <button
            key={c}
            role="radio"
            aria-checked={value === c}
            aria-label={names[i] ?? c}
            className={value === c ? 'is-on' : ''}
            style={{ background: c }}
            onClick={() => {
              tick()
              onChange(c)
            }}
          />
        ))}
      </div>
    </Field>
  )
}
