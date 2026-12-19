import { useEffect, useState } from 'react'
import type { SetlistSong } from '../../shared/custom-setlists'
import { setlistSongId } from '../../shared/custom-setlists'
import { api, LIBRARY_REQUEST_TIMEOUT_MS } from '../lib/api'
import { languageUrl, englishSite } from '../lib/site-language'
import { InfoDialog } from './InfoDialog'

export function ScoreShareDialog({
  setlistId,
  song,
  token,
  onClose,
}: {
  setlistId: string
  song: SetlistSong
  token: string
  onClose: () => void
}) {
  const songId = setlistSongId(song)
  const [url, setUrl] = useState('')
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    api<{ token: string }>(
      `/library/setlists/${setlistId}/score-share`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ songId }),
        signal: controller.signal,
      },
      LIBRARY_REQUEST_TIMEOUT_MS,
    )
      .then(({ token: shareToken }) => {
        if (controller.signal.aborted) return
        const link = new URL(languageUrl('/playlist', englishSite), window.location.origin)
        link.hash = new URLSearchParams({ acesso: shareToken }).toString()
        setUrl(link.href)
      })
      .catch((reason: Error) => {
        if (!controller.signal.aborted) setError(reason.message)
      })
    return () => controller.abort()
  }, [retry, setlistId, songId, token])

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setFeedback('Link da partitura copiado.')
    } catch {
      setFeedback('Selecione o endereço e copie o link.')
    }
  }

  return (
    <InfoDialog
      info={{
        title: song.title,
        text: 'Este link abre apenas a partitura e fica disponível por 24 horas.',
      }}
      closeLabel="Fechar compartilhamento"
      confirmLabel="Fechar"
      onClose={onClose}
    >
      {url ? (
        <div className="custom-score-share">
          <label>
            Link da partitura
            <input value={url} readOnly onFocus={(event) => event.currentTarget.select()} />
          </label>
          <button className="button button-outline" type="button" onClick={() => void copy()}>
            Copiar link
          </button>
          {feedback && <p role="status">{feedback}</p>}
        </div>
      ) : error ? (
        <>
          <p role="alert">{error}</p>
          <button
            className="button button-outline"
            type="button"
            onClick={() => {
              setError('')
              setRetry((value) => value + 1)
            }}
          >
            Tentar novamente
          </button>
        </>
      ) : (
        <p role="status">Gerando link da partitura…</p>
      )}
    </InfoDialog>
  )
}
