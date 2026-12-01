import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { FileMusic, Play, SkipBack, SkipForward } from 'lucide-react'
import type { SharedSetlist, SharedSetlistMaterials } from '../../shared/setlist-share'
import { api, LIBRARY_REQUEST_TIMEOUT_MS } from '../lib/api'
import '../styles/shared-setlist.css'

const shareToken = new URLSearchParams(window.location.hash.slice(1)).get('acesso')
const shareHeaders = { Authorization: `Bearer ${shareToken ?? ''}` }
const ScorePdf = lazy(() => import('./ScorePdf').then((module) => ({ default: module.ScorePdf })))

function TrackMaterials({ track }: { track: SharedSetlist['tracks'][number] }) {
  const [materials, setMaterials] = useState<SharedSetlistMaterials | null>(null)
  const [opened, setOpened] = useState(!track.playback && Boolean(track.guided))
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [selectedScore, setSelectedScore] = useState(0)
  const loadError = useCallback(() => setFailed(true), [])

  useEffect(() => {
    if (!opened) return
    const controller = new AbortController()
    api<SharedSetlistMaterials>(
      `/shared-setlist/tracks/${track.id}/materials`,
      { headers: shareHeaders, signal: controller.signal },
      LIBRARY_REQUEST_TIMEOUT_MS,
    )
      .then((result) => {
        if (!controller.signal.aborted) setMaterials(result)
      })
      .catch(() => {
        if (!controller.signal.aborted) loadError()
      })
    return () => controller.abort()
  }, [loadError, opened, retry, track.id])

  const score = materials?.scores[selectedScore]
  return (
    <div className={opened ? 'shared-setlist-score' : undefined}>
      <button
        className="shared-setlist-material-button"
        type="button"
        aria-expanded={opened}
        onClick={(event) => {
          const player = event.currentTarget.closest('.shared-setlist-player')
          setFailed(false)
          setOpened(!opened)
          if (!opened && player) {
            requestAnimationFrame(() =>
              player.scrollIntoView({ block: 'start', behavior: 'instant' }),
            )
          }
        }}
      >
        <FileMusic size={18} aria-hidden="true" />
        {opened ? 'Fechar partitura' : track.scores ? 'Ver partitura' : 'Ver partitura guiada'}
      </button>
      {opened &&
        (failed ? (
          <div className="shared-setlist-error">
            <p role="alert">Não foi possível abrir este material.</p>
            <button
              type="button"
              onClick={() => {
                setFailed(false)
                setMaterials(null)
                setRetry((value) => value + 1)
              }}
            >
              Tentar novamente
            </button>
          </div>
        ) : materials ? (
          <>
            {materials.scores.length > 1 && (
              <label className="shared-setlist-material-picker">
                Partitura
                <select
                  value={selectedScore}
                  onChange={(event) => setSelectedScore(Number(event.target.value))}
                >
                  {materials.scores.map((item, index) => (
                    <option value={index} key={item.url}>
                      {item.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {score &&
              (score.format === 'png' ? (
                <img
                  className="shared-setlist-sheet-image"
                  src={score.url}
                  alt={score.title}
                  onError={loadError}
                />
              ) : (
                <Suspense fallback={<p role="status">Preparando partitura…</p>}>
                  <ScorePdf
                    key={score.url}
                    url={score.url}
                    title={score.title}
                    onError={loadError}
                  />
                </Suspense>
              ))}
            {materials.guided && (
              <video
                className="shared-setlist-guided"
                src={materials.guided}
                controls
                playsInline
                preload="metadata"
                aria-label={`Partitura guiada de ${track.title}`}
                onError={loadError}
              />
            )}
          </>
        ) : (
          <p role="status">Carregando partitura…</p>
        ))}
    </div>
  )
}

function hasMaterials(track: SharedSetlist['tracks'][number]) {
  return Boolean(track.playback || track.scores || track.guided)
}

function TrackPlayer({
  track,
  onEnded,
}: {
  track: SharedSetlist['tracks'][number]
  onEnded: () => void
}) {
  const audio = useRef<HTMLAudioElement>(null)
  const [url, setUrl] = useState(track.playback?.kind === 'reference' ? track.playback.path : '')
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (track.playback?.kind !== 'library') return
    const controller = new AbortController()
    api<{ url: string }>(
      `/shared-setlist/tracks/${track.id}`,
      { headers: shareHeaders, signal: controller.signal },
      LIBRARY_REQUEST_TIMEOUT_MS,
    )
      .then((response) => {
        if (!controller.signal.aborted) setUrl(response.url)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [retry, track])

  useEffect(() => {
    if (url) void audio.current?.play().catch(() => {})
  }, [url])

  if (track.playback?.kind === 'video') {
    const { videoId } = track.playback
    return (
      <>
        <iframe
          className="shared-setlist-video"
          title={track.title}
          src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0`}
          referrerPolicy="strict-origin-when-cross-origin"
          allow="autoplay; encrypted-media; picture-in-picture"
          allowFullScreen
        />
        <a
          className="shared-setlist-external"
          href={`https://www.youtube.com/watch?v=${videoId}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Ver referência no YouTube
        </a>
      </>
    )
  }

  if (failed) {
    return (
      <div className="shared-setlist-error">
        <p role="alert">Não foi possível tocar esta faixa.</p>
        <button
          type="button"
          onClick={() => {
            setFailed(false)
            if (track.playback?.kind === 'library') setUrl('')
            setRetry((value) => value + 1)
          }}
        >
          Tentar novamente
        </button>
      </div>
    )
  }

  return url ? (
    <audio
      key={retry}
      ref={audio}
      src={url}
      controls
      autoPlay
      preload="metadata"
      controlsList="nodownload"
      aria-label={track.title}
      onEnded={onEnded}
      onError={() => setFailed(true)}
    />
  ) : (
    <p role="status">Carregando faixa…</p>
  )
}

export function SharedSetlistPage() {
  const [playlist, setPlaylist] = useState<SharedSetlist | null>(null)
  const [failed, setFailed] = useState(!shareToken)
  const [retry, setRetry] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  useEffect(() => {
    if (!shareToken) return
    const controller = new AbortController()
    api<SharedSetlist>(
      '/shared-setlist',
      { headers: shareHeaders, signal: controller.signal },
      LIBRARY_REQUEST_TIMEOUT_MS,
    )
      .then((result) => {
        if (!controller.signal.aborted) setPlaylist(result)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [retry])

  const track = selected === null ? null : playlist?.tracks[selected]
  const previous =
    selected === null
      ? -1
      : (playlist?.tracks.findLastIndex((item, index) => index < selected && hasMaterials(item)) ??
        -1)
  const next =
    selected === null
      ? -1
      : (playlist?.tracks.findIndex((item, index) => index > selected && hasMaterials(item)) ?? -1)

  return (
    <main className="shared-setlist-page">
      <img
        src="/images/music-library-violinista-transparent.png"
        alt="Music Library"
        width={58}
        height={58}
      />
      <h1>{playlist?.title ?? 'Playlist compartilhada'}</h1>
      {failed ? (
        <div className="shared-setlist-error">
          <p role="alert">Este link não está disponível ou expirou.</p>
          {shareToken && (
            <button
              type="button"
              onClick={() => {
                setFailed(false)
                setRetry((value) => value + 1)
              }}
            >
              Tentar novamente
            </button>
          )}
        </div>
      ) : playlist ? (
        <>
          {track && (
            <section
              className="shared-setlist-player"
              aria-label="Player da playlist"
              onPlayCapture={(event) => {
                if (!(event.target instanceof HTMLMediaElement)) return
                for (const media of event.currentTarget.querySelectorAll('audio, video')) {
                  if (media instanceof HTMLMediaElement && media !== event.target) media.pause()
                }
              }}
            >
              <h2>{track.title}</h2>
              {track.playback && (
                <TrackPlayer
                  key={track.id}
                  track={track}
                  onEnded={() => {
                    if (next !== -1) setSelected(next)
                  }}
                />
              )}
              <div className="shared-setlist-transport">
                <button
                  type="button"
                  disabled={previous === -1}
                  onClick={() => setSelected(previous)}
                >
                  <SkipBack size={17} aria-hidden="true" /> Anterior
                </button>
                <button type="button" disabled={next === -1} onClick={() => setSelected(next)}>
                  Próxima <SkipForward size={17} aria-hidden="true" />
                </button>
              </div>
              {(track.scores || track.guided) && <TrackMaterials key={track.id} track={track} />}
            </section>
          )}
          <ol className="shared-setlist-tracks">
            {playlist.tracks.map((item, index) => (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={!hasMaterials(item)}
                  aria-current={selected === index ? 'true' : undefined}
                  onClick={() => setSelected(index)}
                >
                  <span className="shared-setlist-number">{index + 1}</span>
                  <span>
                    <strong>{item.title}</strong>
                    {item.artist && <small>{item.artist}</small>}
                  </span>
                  {item.playback?.kind !== 'library' && (
                    <small>
                      {item.playback ? 'Referência' : item.guided ? 'Guiada' : 'Sem áudio'}
                    </small>
                  )}
                  {item.playback ? (
                    <Play size={17} aria-hidden="true" />
                  ) : (
                    <FileMusic size={17} aria-hidden="true" />
                  )}
                </button>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p role="status">Carregando playlist…</p>
      )}
    </main>
  )
}
