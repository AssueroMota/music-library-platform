import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { FileMusic, Play, SkipBack, SkipForward } from 'lucide-react'
import type { SharedSetlist, SharedSetlistMaterials } from '../../shared/setlist-share'
import { api, LIBRARY_REQUEST_TIMEOUT_MS } from '../lib/api'
import { LibrarySelect } from './LibrarySelect'
import { StudyDialog } from './StudyDialog'
import '../styles/shared-setlist.css'

const shareToken = new URLSearchParams(window.location.hash.slice(1)).get('acesso')
const shareHeaders = { Authorization: `Bearer ${shareToken ?? ''}` }
const ScorePdf = lazy(() => import('./ScorePdf').then((module) => ({ default: module.ScorePdf })))
type Track = SharedSetlist['tracks'][number]

function TrackMaterials({
  track,
  guided,
  onGuidedChange,
}: {
  track: Track
  guided: boolean
  onGuidedChange: (guided: boolean) => void
}) {
  const [materials, setMaterials] = useState<SharedSetlistMaterials | null>(null)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [selectedScore, setSelectedScore] = useState(0)
  const loadError = useCallback(() => setFailed(true), [])

  useEffect(() => {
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
  }, [loadError, retry, track.id])

  const score = materials?.scores[selectedScore]
  return (
    <div className="repertoire-score">
      {failed ? (
        <div className="repertoire-media shared-setlist-error">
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
          {materials.scores.length + Number(Boolean(materials.guided)) > 1 && (
            <div className="repertoire-media-heading">
              <LibrarySelect
                label="Escolher partitura"
                value={guided ? 'guided' : String(selectedScore)}
                onChange={(event) => {
                  const picked = event.target.value
                  setFailed(false)
                  onGuidedChange(picked === 'guided')
                  if (picked !== 'guided') setSelectedScore(Number(picked))
                }}
              >
                {materials.scores.map((item, index) => (
                  <option value={index} key={item.url}>
                    {item.title}
                  </option>
                ))}
                {materials.guided && <option value="guided">Partitura guiada</option>}
              </LibrarySelect>
            </div>
          )}
          <div className="repertoire-media">
            {guided && materials.guided ? (
              <video
                className="shared-setlist-guided"
                src={materials.guided}
                controls
                autoPlay
                playsInline
                preload="metadata"
                aria-label={`Partitura guiada de ${track.title}`}
                onError={loadError}
              />
            ) : score?.format === 'png' ? (
              <div className="repertoire-image" key={score.url}>
                <img src={score.url} alt={score.title} onError={loadError} />
              </div>
            ) : score ? (
              <Suspense
                fallback={
                  <p className="repertoire-loading" role="status">
                    Preparando partitura…
                  </p>
                }
              >
                <ScorePdf key={score.url} url={score.url} title={score.title} onError={loadError} />
              </Suspense>
            ) : null}
          </div>
        </>
      ) : (
        <p className="repertoire-loading" role="status">
          Carregando partitura…
        </p>
      )}
    </div>
  )
}

function hasMaterials(track: Track) {
  return Boolean(track.playback || track.scores || track.guided)
}

type PlaybackRequest = { trackId: string; attempt: number; url: string | null }

function TrackPlayer({
  track,
  enabled,
  onEnded,
}: {
  track: Track
  enabled: boolean
  onEnded: () => void
}) {
  const audio = useRef<HTMLAudioElement>(null)
  const [request, setRequest] = useState<PlaybackRequest | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const [blockedUrl, setBlockedUrl] = useState<string | null>(null)
  const playback = enabled ? track.playback : null
  const current = request?.trackId === track.id && request.attempt === attempt ? request : null
  const url =
    playback?.kind === 'reference'
      ? playback.path
      : playback?.kind === 'library'
        ? current?.url
        : null
  const failed = current?.url === null || (url && url === failedUrl)

  useEffect(() => {
    if (playback?.kind !== 'library') return
    const controller = new AbortController()
    api<{ url: string }>(
      `/shared-setlist/tracks/${track.id}`,
      { headers: shareHeaders, signal: controller.signal },
      LIBRARY_REQUEST_TIMEOUT_MS,
    )
      .then((response) => {
        if (!controller.signal.aborted)
          setRequest({ trackId: track.id, attempt, url: response.url })
      })
      .catch(() => {
        if (!controller.signal.aborted) setRequest({ trackId: track.id, attempt, url: null })
      })
    return () => controller.abort()
  }, [attempt, playback?.kind, track.id])

  useEffect(() => {
    const player = audio.current
    if (!player || !url || failed) return
    let active = true
    player.src = url
    void player.play().catch((error: unknown) => {
      if (active && error instanceof DOMException && error.name === 'NotAllowedError') {
        setBlockedUrl(url)
      }
    })
    return () => {
      active = false
      player.pause()
      player.removeAttribute('src')
      player.load()
    }
  }, [attempt, failed, track.id, url])

  return (
    <div className="repertoire-media shared-setlist-playback" hidden={!playback}>
      <audio
        ref={audio}
        controls
        hidden={!url || Boolean(failed)}
        preload="metadata"
        controlsList="nodownload"
        aria-label={track.title}
        onEnded={onEnded}
        onPlay={() => setBlockedUrl(null)}
        onError={() => {
          if (url && audio.current?.hasAttribute('src')) setFailedUrl(url)
        }}
      />
      {playback?.kind === 'video' ? (
        <>
          <iframe
            className="shared-setlist-video"
            title={track.title}
            src={`https://www.youtube-nocookie.com/embed/${playback.videoId}?autoplay=1&rel=0`}
            referrerPolicy="strict-origin-when-cross-origin"
            allow="autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
          />
          <a
            className="shared-setlist-external"
            href={`https://www.youtube.com/watch?v=${playback.videoId}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Ver referência no YouTube
          </a>
        </>
      ) : playback && failed ? (
        <div className="shared-setlist-error">
          <p role="alert">Não foi possível tocar esta faixa.</p>
          <button
            type="button"
            onClick={() => {
              setFailedUrl(null)
              setBlockedUrl(null)
              setAttempt((value) => value + 1)
            }}
          >
            Tentar novamente
          </button>
        </div>
      ) : playback && !url ? (
        <p className="repertoire-loading" role="status">
          Carregando faixa…
        </p>
      ) : url && blockedUrl === url ? (
        <p className="repertoire-media-notice">Toque em reproduzir para iniciar o áudio.</p>
      ) : null}
    </div>
  )
}

function SharedTrackWorkspace({
  track,
  previous,
  next,
  onSelect,
  onClose,
}: {
  track: Track
  previous: number
  next: number
  onSelect: (index: number) => void
  onClose: () => void
}) {
  const [guidedTrack, setGuidedTrack] = useState<string | null>(null)
  const guided = Boolean(track.guided && (!track.scores || guidedTrack === track.id))

  return (
    <StudyDialog
      title={track.title}
      label={`Materiais de ${track.title}`}
      closeLabel="Fechar materiais"
      onClose={onClose}
    >
      <div className="repertoire-study-body">
        {track.scores || track.guided ? (
          <TrackMaterials
            key={track.id}
            track={track}
            guided={guided}
            onGuidedChange={(chosen) => setGuidedTrack(chosen ? track.id : null)}
          />
        ) : (
          <div className="repertoire-audio-only">
            <h3>{track.title}</h3>
            <p>Ouça o acompanhamento no player abaixo.</p>
          </div>
        )}
      </div>
      <footer
        className="repertoire-study-player shared-setlist-study-player"
        aria-label="Player da playlist"
      >
        <div className="shared-setlist-transport">
          <button type="button" disabled={previous === -1} onClick={() => onSelect(previous)}>
            <SkipBack size={17} aria-hidden="true" /> Anterior
          </button>
          <strong aria-live="polite">{track.title}</strong>
          <button type="button" disabled={next === -1} onClick={() => onSelect(next)}>
            Próxima <SkipForward size={17} aria-hidden="true" />
          </button>
        </div>
        <TrackPlayer
          track={track}
          enabled={!guided}
          onEnded={() => {
            if (next !== -1) onSelect(next)
          }}
        />
      </footer>
    </StudyDialog>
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
      ) : playlist?.scoreOnly && playlist.tracks[0] ? (
        <TrackMaterials track={playlist.tracks[0]} guided={false} onGuidedChange={() => {}} />
      ) : playlist ? (
        <>
          {track && (
            <SharedTrackWorkspace
              track={track}
              previous={previous}
              next={next}
              onSelect={setSelected}
              onClose={() => setSelected(null)}
            />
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
