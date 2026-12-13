/* oxlint-disable react/only-export-components -- These components render static HTML on the server. */
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { violinDemonstration as demo } from './data/demonstration'
import { scorePages, type ScorePage } from './data/score-pages'
import { CatalogSearch } from './components/CatalogSearch'
import { publicEnv } from './lib/public-env'
import { localizedStyle } from './lib/site-language'

const origin = 'https://www.partiturasebases.com.br'
const catalogPath = '/partituras-para-violino'
const englishCatalogPath = '/violin-sheet-music'
const catalogName = 'Partituras para violino'
const englishCatalogName = 'Violin sheet music'
const logo = '/images/music-library-violinista-transparent.png'
const image = `${origin}/images/violin-cover.jpg`
const mediaOrigins = new Set(
  [import.meta.env.VITE_API_URL, import.meta.env.VITE_SUPABASE_URL].flatMap((value) => {
    const url = URL.parse(publicEnv(value))
    return url?.protocol === 'https:' ? [url.origin] : []
  }),
)

const songPath = (score: ScorePage) => `${catalogPath}/${score.slug}`

function availableFormats(
  score: Pick<ScorePage, 'hasScore' | 'hasPlayback' | 'hasGuide'>,
  english = false,
) {
  return [
    score.hasScore && (english ? 'Violin score' : 'Partitura'),
    score.hasPlayback && (english ? 'Backing track' : 'Playback'),
    score.hasGuide && (english ? 'Play-along score video' : 'Partitura guiada em vídeo'),
  ].filter(Boolean)
}

function ScoreLinks({
  scores,
  english = false,
}: {
  scores: readonly ScorePage[]
  english?: boolean
}) {
  return (
    <ul className="examples score-list">
      {scores.map((score) => (
        <li key={score.slug}>
          <h3>
            <a
              href={(english ? '/en' : '') + songPath(score)}
              hrefLang={english ? 'en' : undefined}
            >
              {score.title}
            </a>
          </h3>
          {english ? (
            score.artist && <p>{score.artist}</p>
          ) : (
            <p>
              {score.artist ? `${score.artist} · ` : ''}
              {score.style}
            </p>
          )}
          <p className="score-formats">{availableFormats(score, english).join(' · ')}</p>
        </li>
      ))}
    </ul>
  )
}

function Catalog({ english }: { english: boolean }) {
  const alphabeticalScores = [...scorePages].sort((first, second) =>
    first.title.localeCompare(second.title, english ? 'en' : 'pt-BR'),
  )
  return (
    <article>
      <header className="intro">
        <h1>
          {english ? 'Violin sheet music' : 'Partituras para violino'}
        </h1>
        <p>
          {english
            ? 'Find a violin score by song or artist. Browse wedding favorites, pop songs, Brazilian music and film themes. Check which songs have a backing track or a play-along score video.'
            : 'Encontre a partitura de violino da sua próxima música. Explore repertório para casamentos, MPB, gospel, pop e trilhas sonoras. Veja quais músicas têm playback ou partitura guiada em vídeo.'}
        </p>
        <p>
          <a href="#demonstracao">
            {english
              ? 'Try the free score and backing track'
              : 'Experimente partitura e playback grátis'}
          </a>
        </p>
      </header>
      <section aria-labelledby="musicas" data-catalog-results="">
        <h2 id="musicas">{english ? 'Browse violin scores by song' : 'Procure uma música'}</h2>
        <CatalogSearch english={english} />
        <p
          className="catalog-result-count"
          role="status"
          data-result-count=""
          data-one={english ? '1 song found' : '1 música encontrada'}
          data-many={english ? 'songs found' : 'músicas encontradas'}
        >
          {alphabeticalScores.length} {english ? 'songs found' : 'músicas encontradas'}
        </p>
        <p data-no-results="" hidden>
          {english ? 'Try a different song or artist.' : 'Tente outro título ou artista.'}
        </p>
        <ul className="examples score-list catalog-results">
          {alphabeticalScores.map((song) => {
            const style = localizedStyle(song.style, english)
            const format = availableFormats(song, english).join(' · ')
            return (
              <li
                key={song.id}
                data-song-search={[
                  song.title,
                  song.artist,
                  song.style,
                  style,
                  song.alternateTitle,
                ].join(' ')}
              >
                <h3>
                  <a
                    className="catalog-song"
                    href={(english ? '/en' : '') + songPath(song)}
                  >
                    {song.title}
                  </a>
                </h3>
                <p>
                  {song.artist ? `${song.artist} · ` : ''}
                  {style}
                </p>
                <p className="score-formats">{format}</p>
                <div className="catalog-result-actions">
                  <a
                    data-song-checkout=""
                    href={`${english ? '/en' : ''}/checkout/partitura?musica=${song.id}`}
                  >
                    {english ? 'View plans' : 'Ver planos'}
                  </a>
                </div>
              </li>
            )
          })}
        </ul>
      </section>
      <PublicSample english={english} />
      <section className="next" aria-labelledby="biblioteca-completa">
        <h2 id="biblioteca-completa">{english ? 'Explore the library' : 'Explore a biblioteca'}</h2>
        <p>
          {english
            ? 'The Basic plan includes sheet music. The Complete plan also includes backing tracks and play-along score videos.'
            : 'O Plano Básico inclui partituras. O Completo também inclui playbacks e partituras guiadas em vídeo.'}
        </p>
        <a className="action" href={english ? '/en#biblioteca' : '/#biblioteca'}>
          {english ? 'Search the full library' : 'Consultar o acervo por título ou artista'}
        </a>
        <a href={english ? '/en/repertorio-para-violino' : '/repertorio-para-violino'}>
          {english ? 'Find violin repertoire by occasion' : 'Montar repertório por ocasião'}
        </a>
      </section>
    </article>
  )
}

function PublicSample({ english = false }: { english?: boolean }) {
  return (
    <section aria-labelledby="demonstracao">
      <h2 id="demonstracao">
        {english ? 'Free sample: A Thousand Years' : 'Demonstração de A Thousand Years'}
      </h2>
      <p>
        {english ? 'B♭ major' : demo.key} · {english ? 'Time signature' : 'Compasso'} {demo.meter} ·{' '}
        {demo.tempo}
      </p>
      <div className="examples score-demo">
        <div>
          <h3>{english ? 'Violin score' : 'Partitura para violino'}</h3>
          <a href={demo.score}>
            <img
              src={demo.score}
              width={demo.scoreWidth}
              height={demo.scoreHeight}
              loading="lazy"
              alt={
                english
                  ? 'A Thousand Years violin sheet music sample'
                  : 'Página de demonstração da partitura de A Thousand Years para violino'
              }
            />
            {english
              ? 'Open the full-size sheet music sample'
              : 'Abrir partitura em tamanho original'}
          </a>
        </div>
        <div>
          <h3>{english ? 'Sample backing track' : 'Playback de demonstração'}</h3>
          <audio
            controls
            preload="none"
            src={demo.backing}
            aria-label={english ? 'A Thousand Years backing track' : 'Playback de A Thousand Years'}
          >
            <a href={demo.backing}>
              {english ? 'Listen to the backing track' : 'Ouvir o playback'}
            </a>
          </audio>
        </div>
      </div>
    </section>
  )
}

function Song({ score }: { score: ScorePage }) {
  const related = scorePages
    .filter((item) => item !== score && item.style === score.style)
    .slice(0, 3)
  return (
    <article>
      <header className="song-page-heading">
        <div>
          <h1>{score.title}</h1>
          {score.artist && <p>{score.artist}</p>}
        </div>
        <div className="song-catalog-actions">
          <CatalogSearch english={false} />
          <a className="song-catalog-link" href={catalogPath + '#musicas'}>
            Ver todas as músicas
          </a>
        </div>
      </header>
      <section
        className="song-page-material"
        data-song-preview={score.id}
        data-song-title={score.title}
        data-has-score={score.hasScore}
        data-song-pending=""
      >
        <p className="song-score-loading" role="status">Preparando partitura…</p>
      </section>
      <section aria-labelledby="formatos">
        <h2 id="formatos">Onde encontrar a música</h2>
        <p className="score-artist">{score.style}</p>
        {score.introduction && <p>{score.introduction}</p>}
        <ul className="steps">
          {score.hasScore && (
            <li>
              <strong>Partitura para violino.</strong> Incluída nos planos Básico e Completo.
            </li>
          )}
          {score.hasPlayback && (
            <li>
              <strong>Playback para ensaiar.</strong> Incluído no Plano Completo.
            </li>
          )}
          {score.hasGuide && (
            <li>
              <strong>Partitura guiada em vídeo.</strong> Incluída no Plano Completo.{' '}
              <a href="/partituras-guiadas-para-violino">Veja como estudar com o vídeo.</a>
            </li>
          )}
        </ul>
      </section>
      <section className="next" aria-labelledby="acesso">
        <h2 id="acesso">Acesse o acervo da Music Library</h2>
        <a className="action" href={score.hasScore ? '/#planos' : '/#plano-complete'}>
          {score.hasScore ? 'Ver planos' : 'Conhecer o Plano Completo'}
        </a>
        <a href="/biblioteca">Entrar na biblioteca</a>
      </section>
      {related.length > 0 && (
        <section aria-labelledby="relacionadas">
          <h2 id="relacionadas">Mais músicas de {score.style}</h2>
          <ScoreLinks scores={related} />
        </section>
      )}
    </article>
  )
}

function renderPage(
  path: string,
  title: string,
  description: string,
  body: ReactNode,
  score?: ScorePage,
) {
  const url = origin + path
  const english = path === englishCatalogPath
  const lang = english ? 'en' : 'pt-BR'
  const trail = [
    { name: 'Music Library', path: '/' },
    {
      name: english ? englishCatalogName : catalogName,
      path: english ? englishCatalogPath : catalogPath,
    },
    ...(score ? [{ name: score.title, path }] : []),
  ]
  const breadcrumbs = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map(({ name, path }, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name,
      item: origin + path,
    })),
  }).replaceAll('<', '\\u003c')

  return {
    path,
    url,
    lang,
    head: renderToStaticMarkup(
      <>
        <title>{title}</title>
        <meta name="description" content={description} />
        {score && [...mediaOrigins].map((href) => (
          <link key={href} rel="preconnect" href={href} crossOrigin="anonymous" />
        ))}
        <link rel="canonical" href={url} />
        {!score && (
          <>
            <link rel="alternate" hrefLang="pt-BR" href={origin + catalogPath} />
            <link rel="alternate" hrefLang="en" href={origin + englishCatalogPath} />
          </>
        )}
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="Music Library" />
        <meta property="og:locale" content={english ? 'en_US' : 'pt_BR'} />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={description} />
        <meta property="og:url" content={url} />
        <meta property="og:image" content={image} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbs }} />
      </>,
    ),
    body: renderToStaticMarkup(
      <>
        {score && (
          <>
            <div className="song-opening-screen" role="status" data-nosnippet="">
              <div className="song-opening-stage">
                <div className="song-opening-art" aria-hidden="true">
                  <span>♪</span>
                  <img src={logo} alt="" width="192" height="192" decoding="async" />
                  <span>♫</span>
                </div>
                <p className="song-opening-status">Preparando partitura…</p>
                <div className="song-opening-pulse" aria-hidden="true"><i /></div>
              </div>
            </div>
            <noscript>
              <style>{'body:has([data-song-pending]) { overflow: visible !important } .song-opening-screen { display: none !important } .song-page-material { display: none }'}</style>
            </noscript>
          </>
        )}
        <a className="skip" href="#conteudo">
          {english ? 'Skip to content' : 'Pular para o conteúdo'}
        </a>
        <header className={score ? 'guide-header' : 'guide-header catalog-header'}>
          <div className="wrap">
            <a
              href={english ? '/en' : '/'}
              aria-label={english ? 'Music Library home' : 'Music Library — início'}
            >
              <img src={logo} alt="Music Library" width="72" height="72" />
            </a>
            <div className="catalog-header-actions">
              {!score && (
                <a
                  href={(english ? catalogPath : englishCatalogPath) + '#musicas'}
                  data-catalog-language=""
                  hrefLang={english ? 'pt-BR' : 'en'}
                  lang={english ? 'pt-BR' : 'en'}
                  aria-label={english ? 'Português (Brasil)' : 'English'}
                >
                  {english ? 'PT-BR' : 'English'}
                </a>
              )}
              <a className="action" href={english ? '/en#planos' : '/#planos'}>
                {english ? 'View plans' : 'Ver planos'}
              </a>
            </div>
          </div>
        </header>
        <main id="conteudo" className="wrap" tabIndex={-1}>
          <nav className="breadcrumbs" aria-label={english ? 'Breadcrumb' : 'Você está aqui'}>
            <ol>
              {trail.map(({ name, path }, index) =>
                index === trail.length - 1 ? (
                  <li key={path} aria-current="page">
                    {name}
                  </li>
                ) : (
                  <li key={path}>
                    <a href={path}>{name}</a>
                  </li>
                ),
              )}
            </ol>
          </nav>
          {body}
        </main>
        <footer className="guide-footer">
          <div className="wrap">
            <a href={catalogPath} hrefLang="pt-BR" lang="pt-BR">
              Partituras para violino por música
            </a>
          </div>
        </footer>
        {score && <div data-song-contact="" />}
      </>,
    ),
  }
}

function renderCatalogPage(english = false) {
  return renderPage(
    english ? englishCatalogPath : catalogPath,
    english
      ? 'Violin Sheet Music | Music Library'
      : 'Partituras para violino | Music Library',
    english
      ? 'Find a violin score by song or artist. Browse backing tracks and play-along videos, or try the free A Thousand Years sheet music sample.'
      : 'Encontre a partitura de violino da sua música favorita. Veja playbacks e vídeos guiados e experimente grátis a partitura e o playback de A Thousand Years.',
    <Catalog english={english} />,
  )
}

function renderSongPage(score: ScorePage) {
  const format = score.hasScore ? 'partitura para violino' : 'partitura guiada para violino'
  const alternateTitle = score.alternateTitle ? ` (${score.alternateTitle})` : ''
  const attribution = score.artist ? `, de ${score.artist},` : ''
  const description = score.hasScore
    ? `Partitura para violino de ${score.title}${alternateTitle}${score.artist ? `, de ${score.artist}` : ''}. Abra sua primeira música grátis na Music Library.`
    : `Acompanhe ${score.title}${alternateTitle}${attribution} no violino com a partitura guiada em vídeo na Music Library.`
  return {
    ...renderPage(
      songPath(score),
      `${score.title} – ${format}${score.artist ? ` | ${score.artist}` : ''}`,
      description,
      <Song score={score} />,
      score,
    ),
    englishDescription: `${score.hasScore ? 'Violin sheet music' : 'Violin play-along score video'} for ${score.title}${score.artist ? ` by ${score.artist}` : ''}. Open your first song free on Music Library.`,
  }
}

export function renderScorePage(path: string) {
  if (path === catalogPath) return renderCatalogPage()
  if (path === englishCatalogPath) return renderCatalogPage(true)
  const score = scorePages.find((item) => songPath(item) === path)
  return score && renderSongPage(score)
}

export function renderScorePages() {
  return [renderCatalogPage(), renderCatalogPage(true), ...scorePages.map(renderSongPage)]
}

export function fillScorePage(
  template: string,
  page: { head: string; body: string; lang: string },
) {
  return template
    .replace('<html lang="pt-BR">', () => `<html lang="${page.lang}">`)
    .replace('<!-- score-page-head -->', () => page.head)
    .replace('<!-- score-page-body -->', () => page.body)
}
