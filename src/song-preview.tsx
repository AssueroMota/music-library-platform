import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { LockKeyhole, Scan, ZoomIn } from 'lucide-react'
import type { SongPreview } from '../shared/song-preview'
import { api, ApiError, LIBRARY_REQUEST_TIMEOUT_MS } from './lib/api'
import { StudyDialog } from './components/StudyDialog'
import './styles/song-preview.css'

const loadScorePdf = () =>
  import('./components/ScorePdf').then(({ ScorePdf }) => ({
    default: ScorePdf,
  }))
const ScorePdf = lazy(loadScorePdf)
const visitorKey = 'music-library:preview-visitor'
const selectionKey = 'music-library:preview-song'

function visitorId() {
  const readOrCreate = () => {
    const existing = localStorage.getItem(visitorKey)
    if (existing) return existing
    const visitor = crypto.randomUUID()
    localStorage.setItem(visitorKey, visitor)
    return visitor
  }
  return navigator.locks
    ? navigator.locks.request(visitorKey, readOrCreate)
    : Promise.resolve(readOrCreate())
}

function SongPreviewPanel({
  id,
  title,
  hasScore,
  entry,
}: {
  id: string
  title: string
  hasScore: boolean
  entry: HTMLElement
}) {
  const english = document.documentElement.lang === 'en'
  const text = (pt: string, en: string) => (english ? en : pt)
  const [locked, setLocked] = useState(() => {
    try {
      const selection = localStorage.getItem(selectionKey)
      return Boolean(selection && selection !== id)
    } catch {
      return false
    }
  })
  const [busy, setBusy] = useState(true)
  const [materials, setMaterials] = useState<SongPreview | null>(null)
  const [error, setError] = useState('')
  const [playbackFailed, setPlaybackFailed] = useState(false)
  const [selected, setSelected] = useState(0)
  const [loadedScore, setLoadedScore] = useState<string>()
  const [expanded, setExpanded] = useState(false)
  const [zoomed, setZoomed] = useState(false)
  const audio = useRef<HTMLAudioElement>(null)
  const expandButton = useRef<HTMLButtonElement>(null)
  const played = useRef(false)
  const playback = materials?.playback
  const file = materials?.files[selected]
  const fileUrl = file?.url
  const scoreReady = Boolean(fileUrl && loadedScore === fileUrl)
  const scoreLoaded = useCallback(() => setLoadedScore(fileUrl), [fileUrl])
  const loadingLabel = text('Preparando partitura…', 'Preparing sheet music…')
  const fit = expanded && zoomed ? 'width' : 'page'
  const mediaError = useCallback(
    () =>
      setError(
        english
          ? 'Could not load the material. Reopen this song to try again.'
          : 'Não foi possível carregar o material. Reabra esta música para tentar novamente.',
      ),
    [english],
  )

  const open = useCallback(async () => {
    setBusy(true)
    setError('')
    try {
      const visitor = await visitorId()
      const request = api<SongPreview>(
        '/song-preview',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ visitor, songId: id }),
        },
        LIBRARY_REQUEST_TIMEOUT_MS,
      )
      if (hasScore) void loadScorePdf().catch(() => {})
      const result = await request
      localStorage.setItem(selectionKey, id)
      setSelected(0)
      setPlaybackFailed(false)
      setMaterials(result)
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === 'PREVIEW_ALREADY_SELECTED') setLocked(true)
      else setError(english ? 'Could not open the song.' : 'Não foi possível abrir a música.')
    } finally {
      setBusy(false)
    }
  }, [english, hasScore, id])

  useEffect(() => {
    if (!locked) void open()
  }, [locked, open])

  useLayoutEffect(() => {
    if (locked || error || scoreReady) entry.removeAttribute('data-song-pending')
  }, [entry, error, locked, scoreReady])

  useEffect(() => {
    if (!fileUrl || scoreReady || error) return
    const timer = window.setTimeout(mediaError, 25000)
    return () => window.clearTimeout(timer)
  }, [error, fileUrl, mediaError, scoreReady])

  useEffect(() => {
    if (!playback || !scoreReady) return
    const timer = window.setTimeout(
      () => {
        if (!played.current) void audio.current?.play()?.catch(() => {})
      },
      Math.max(0, 5000 - performance.now()),
    )
    return () => window.clearTimeout(timer)
  }, [playback, scoreReady])

  function closeScore() {
    setZoomed(false)
    setExpanded(false)
    requestAnimationFrame(() => expandButton.current?.focus({ preventScroll: true }))
  }

  return (
    <div className="song-preview">
      {locked ? (
        <div className="song-locked">
          <div className="song-locked-sheet" aria-hidden="true">
            <strong>{title}</strong>
            {['♪ ♫ ♩ ♪ ♬ ♫ ♩ ♪', '♫ ♪ ♩ ♬ ♪ ♫ ♪ ♩', '♩ ♪ ♫ ♪ ♬ ♩ ♪ ♫', '♪ ♩ ♬ ♫ ♪ ♩ ♫ ♪'].map(
              (staff) => (
                <span key={staff}>{staff}</span>
              ),
            )}
          </div>
          <div className="song-locked-message">
            <LockKeyhole size={24} aria-hidden="true" />
            <p>
              {text(
                'Para visualizar esta e outras partituras, escolha um plano.',
                'Choose a plan to view this and other scores.',
              )}
            </p>
            <a className="action" href={english ? '/en#planos' : '/#planos'}>
              {text('Ver planos', 'View plans')}
            </a>
          </div>
        </div>
      ) : (
        <>
          {busy && (
            <p className="song-score-loading" role="status">
              {loadingLabel}
            </p>
          )}
          {error && !busy && (
            <div>
              <p role="alert">{error}</p>
              <button className="action" type="button" onClick={() => void open()}>
                {text('Tentar novamente', 'Try again')}
              </button>
            </div>
          )}
          {file && (
            <StudyDialog
              title={title}
              label={text(`Partitura de ${title}`, `Score for ${title}`)}
              closeLabel={text('Fechar partitura ampliada', 'Close enlarged score')}
              className={expanded ? 'song-material-dialog is-expanded' : 'song-material-dialog'}
              expanded={expanded}
              onClose={closeScore}
            >
              {expanded && (
                <header className="song-study-header">
                  <p className="song-study-title">{title}</p>
                  {file.format !== 'mp4' && (
                    <div
                      className="song-study-fit"
                      role="group"
                      aria-label={text('Tamanho da partitura', 'Score size')}
                    >
                      <button type="button" aria-pressed={!zoomed} onClick={() => setZoomed(false)}>
                        <Scan size={16} aria-hidden="true" />
                        {text('Página inteira', 'Fit page')}
                      </button>
                      <button type="button" aria-pressed={zoomed} onClick={() => setZoomed(true)}>
                        <ZoomIn size={16} aria-hidden="true" />
                        {text('Zoom', 'Zoom')}
                      </button>
                    </div>
                  )}
                </header>
              )}
              <div className="song-material-toolbar">
                {!expanded && file.format !== 'mp4' && (
                  <button
                    ref={expandButton}
                    className="action"
                    type="button"
                    onClick={() => setExpanded(true)}
                  >
                    {text('Ampliar partitura', 'Enlarge score')}
                  </button>
                )}
                {materials && materials.files.length > 1 && (
                  <label>
                    {text('Partitura', 'Score')}
                    <select
                      value={selected}
                      onChange={(event) => setSelected(Number(event.target.value))}
                    >
                      {materials.files.map((item, index) => (
                        <option key={item.url} value={index}>
                          {item.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <div
                className="song-material-score"
                data-score-format={file.format}
                data-fit={fit}
                onClick={(event) => {
                  if (
                    !expanded &&
                    event.target instanceof Element &&
                    event.target.matches('canvas, img') &&
                    !window.getSelection()?.toString()
                  ) {
                    setExpanded(true)
                  }
                }}
              >
                {file?.format === 'png' && (
                  <>
                    {!error && !scoreReady && (
                      <p className="song-score-loading" role="status">
                        {loadingLabel}
                      </p>
                    )}
                    <img
                      className="song-score-image"
                      src={file.url}
                      alt={file.title}
                      onLoad={scoreLoaded}
                      onError={mediaError}
                    />
                  </>
                )}
                {file?.format === 'mp4' && (
                  <video
                    src={file.url}
                    controls
                    playsInline
                    preload="metadata"
                    aria-label={file.title}
                    onLoadedMetadata={scoreLoaded}
                    onError={mediaError}
                  />
                )}
                {file?.format === 'pdf' && (
                  <Suspense
                    fallback={
                      <p className="song-score-loading" role="status">
                        {loadingLabel}
                      </p>
                    }
                  >
                    <ScorePdf
                      key={file.url}
                      url={file.url}
                      title={file.title}
                      onError={mediaError}
                      onLoad={scoreLoaded}
                      loadingLabel={loadingLabel}
                      fit={fit}
                    />
                  </Suspense>
                )}
              </div>
              {playback && (
                <div className="song-material-playback">
                  <h2>Playback</h2>
                  <audio
                    ref={audio}
                    controls
                    preload="auto"
                    src={playback}
                    aria-label={`Playback — ${title}`}
                    onPlay={() => {
                      played.current = true
                    }}
                    onError={() => setPlaybackFailed(true)}
                  />
                  {playbackFailed && (
                    <p role="status">
                      {text('Playback indisponível.', 'Backing track unavailable.')}
                    </p>
                  )}
                </div>
              )}
            </StudyDialog>
          )}
        </>
      )}
    </div>
  )
}

export function mountSongPreview(element: HTMLElement) {
  const { songPreview, songTitle, hasScore } = element.dataset
  if (songPreview && songTitle) {
    const root = createRoot(element)
    root.render(
      <SongPreviewPanel
        id={songPreview}
        title={songTitle}
        hasScore={hasScore === 'true'}
        entry={element}
      />,
    )
    return root
  }
}
