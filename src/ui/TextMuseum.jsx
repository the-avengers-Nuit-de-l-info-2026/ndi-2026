import { useMemo } from 'react'
import { INTRO, ROMAN, ROOMS } from '../data/rooms'
import { tourOf } from '../data/tour'
import { openDetective } from '../world/actions'
import { Btn } from './Ui'

/** Une personne d'une étape, sur sa propre ligne : portrait libre crédité, ou mention « personnage imaginaire ». */
function Person({ p }) {
  return (
    <li className="textmode__person">
      {p.photo && <img src={p.photo.src} alt={`Portrait de ${p.name}`} width="56" height="56" loading="lazy" />}
      <span>
        <strong>{p.name}</strong>, {p.role}
        {p.award && ` · ${p.award}`}
        {p.fiction && <em className="textmode__fiction"> (personnage imaginaire)</em>}
        {p.photo && (
          <small className="textmode__credit">
            {' '}
            Portrait&nbsp;: <a href={p.photo.url}>{p.photo.credit}</a>, Wikimedia Commons.
          </small>
        )}
      </span>
    </li>
  )
}

/** Une étape : titre, puis les quatre temps nommés, le chiffre et les personnes. */
function Step({ st, id }) {
  const [hook, how, impact, people] = st.beats
  return (
    <article className="textmode__step" aria-labelledby={id}>
      <h3 id={id}>
        {st.y} · {st.eraLabel} — {st.t}
      </h3>
      <dl className="textmode__beats">
        <dt>{hook.label}</dt>
        <dd>{hook.text}</dd>
        <dt>{how.label}</dt>
        <dd>{how.text}</dd>
        <dt>{impact.label}</dt>
        <dd>
          {impact.text}{' '}
          <span className="textmode__stat">
            Le chiffre&nbsp;: <strong>{st.stat[0]}</strong> {st.stat[1]}.
          </span>
        </dd>
        {people && (
          <>
            <dt>{people.label}</dt>
            <dd>
              <ul className="textmode__people">
                {st.people.map((p) => (
                  <Person key={p.name} p={p} />
                ))}
              </ul>
            </dd>
          </>
        )}
      </dl>
    </article>
  )
}

/** Version texte complète du musée : toutes les salles, toutes les étapes, sans 3D.
 * `landmark` : false quand elle s'affiche dans le <main> de la visite (pas de <main> imbriqué). */
export default function TextMuseum({ onBack, notice, landmark = true }) {
  const Root = landmark ? 'main' : 'div'
  const tours = useMemo(() => ROOMS.map((r) => tourOf(r).steps), [])
  return (
    <Root className="textmode">
      {notice && (
        <p className="textmode__notice" role="alert">
          {notice}
        </p>
      )}
      {onBack && <Btn onClick={onBack}>← Retour au musée 3D</Btn>}
      <h1>Musée de l’Avenir · 2046</h1>
      <p className="textmode__lead">{INTRO.text}</p>
      <aside className="textmode__detective" aria-label="Humain ou IA ?">
        <p>
          <strong>Humain ou IA&nbsp;?</strong> En 2046, humains et IA visitent les musées ensemble. L’inspectrice Maïa Kessler,
          personnage imaginaire, vous pose entre cinq et huit questions puis rend un verdict argumenté. C’est un jeu&nbsp;: vous
          quittez quand vous voulez.
        </p>
        <Btn onClick={openDetective}>Passer l’interrogatoire</Btn>
      </aside>
      {ROOMS.map((r, i) => (
        <section key={r.id} aria-labelledby={`h-${r.id}`}>
          <p className="textmode__year">
            Salle {ROMAN[i]} · {r.year}
          </p>
          <h2 id={`h-${r.id}`}>{r.title}</h2>
          <p className="textmode__sub">{r.subtitle}</p>
          <p>{r.text}</p>
          <p className="textmode__tags">Thèmes&nbsp;: {r.tags.join(', ')}</p>
          {tours[i].map((st, k) => (
            <Step key={st.y + '-' + k} st={st} id={`h-${r.id}-${k}`} />
          ))}
        </section>
      ))}
    </Root>
  )
}
