import { lazy, Suspense, useCallback, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { SongPreview } from '../shared/song-preview'
import { api, ApiError, LIBRARY_REQUEST_TIMEOUT_MS } from './lib/api'
import './styles/song-preview.css'

const ScorePdf = lazy(() =>
  import('./components/ScorePdf').then(({ ScorePdf }) => ({
    default: ScorePdf,
  })),
)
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

function SongPreviewPanel({ id, title }: { id: string; title: string }) {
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
  const [busy, setBusy] = useState(false)
  const [materials, setMaterials] = useState<SongPreview | null>(null)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(0)
  const file = materials?.files[selected]
  const mediaError = useCallback(
    () =>
      setError(
        english
          ? 'Could not load the material. Reopen this song to try again.'
          : 'Não foi possível carregar o material. Reabra esta música para tentar novamente.',
      ),
    [english],
  )

  async function open() {
    setBusy(true)
    setError('')
    try {
      const visitor = await visitorId()
      const result = await api<SongPreview>(
        '/song-preview',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ visitor, songId: id }),
        },
        LIBRARY_REQUEST_TIMEOUT_MS,
      )
      localStorage.setItem(selectionKey, id)
      setSelected(0)
      setMaterials(result)
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === 'PREVIEW_ALREADY_SELECTED') setLocked(true)
      else
        setError(
          text(
            'Não foi possível abrir a música. Verifique se o navegador permite salvar dados e tente novamente.',
            'Could not open the song. Check that browser storage is allowed and try again.',
          ),
        )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="song-preview">
      <h2>{text('Toque uma música grátis', 'Play one song for free')}</h2>
      {locked ? (
        <>
          <p>
            {text(
              'Você já escolheu sua música grátis. Para tocar esta e outras músicas, escolha um plano.',
              'You already picked your free song. Choose a plan to play this song and the rest of the library.',
            )}
          </p>
          <a className="action" href={english ? '/en#planos' : '/#planos'}>
            {text('Ver planos', 'View plans')}
          </a>
        </>
      ) : (
        <>
          {!materials && (
            <p>
              {text(
                'Escolha uma música para abrir a partitura completa e ouvir o playback, quando disponível. Sua escolha fica salva neste navegador.',
                'Pick one song to open the full score and hear its backing track when available. Your choice is saved in this browser.',
              )}
            </p>
          )}
          {(!materials || error) && (
            <button className="action" type="button" disabled={busy} onClick={() => void open()}>
              {busy
                ? text('Abrindo música…', 'Opening song…')
                : error
                  ? text('Tentar novamente', 'Try again')
                  : text('Escolher esta música grátis', 'Choose this free song')}
            </button>
          )}
          {error && <p role="alert">{error}</p>}
          {materials?.playback && (
            <>
              <h3>Playback</h3>
              <audio
                key={materials.playback}
                controls
                preload="none"
                src={materials.playback}
                aria-label={`Playback — ${title}`}
                onError={mediaError}
              />
            </>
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
          {file?.format === 'png' && <img src={file.url} alt={file.title} onError={mediaError} />}
          {file?.format === 'mp4' && (
            <video
              src={file.url}
              controls
              playsInline
              preload="metadata"
              aria-label={file.title}
              onError={mediaError}
            />
          )}
          {file?.format === 'pdf' && (
            <Suspense
              fallback={<p role="status">{text('Abrindo partitura…', 'Opening score…')}</p>}
            >
              <ScorePdf key={file.url} url={file.url} title={file.title} onError={mediaError} />
            </Suspense>
          )}
        </>
      )}
    </div>
  )
}

export function mountSongPreview(element: HTMLElement) {
  const { songPreview, songTitle } = element.dataset
  if (songPreview && songTitle) {
    createRoot(element).render(<SongPreviewPanel id={songPreview} title={songTitle} />)
  }
}
