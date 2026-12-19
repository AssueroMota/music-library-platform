import { useEffect, useState } from 'react'
import { api, LIBRARY_REQUEST_TIMEOUT_MS } from '../lib/api'
import { InfoDialog } from './InfoDialog'

export type ScoreAttachment = { id: string; title: string; format: 'pdf' | 'png' }

type PreparedScore = { file: File; url: string }

function filename(score: ScoreAttachment) {
  return score.title.replace(/[\\/:*?"<>|]/g, '-') + '.' + score.format
}

export function ScoreShareDialog({
  title,
  scores,
  token,
  onClose,
}: {
  title: string
  scores: ScoreAttachment[]
  token: string
  onClose: () => void
}) {
  const [prepared, setPrepared] = useState<PreparedScore[]>([])
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const urls: string[] = []
    Promise.all(
      scores.map(async (score) => {
        const { url } = await api<{ url: string }>(
          `/library/assets/${score.id}/view?refresh=1`,
          { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal },
          LIBRARY_REQUEST_TIMEOUT_MS,
        )
        const response = await fetch(url, {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(LIBRARY_REQUEST_TIMEOUT_MS),
          ]),
        })
        if (!response.ok) throw new Error('Não foi possível carregar a partitura.')
        const blob = await response.blob()
        const type = score.format === 'pdf' ? 'application/pdf' : 'image/png'
        return new File([blob], filename(score), { type })
      }),
    )
      .then((files) => {
        if (controller.signal.aborted) return
        setPrepared(
          files.map((file) => {
            const url = URL.createObjectURL(file)
            urls.push(url)
            return { file, url }
          }),
        )
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Não foi possível preparar a partitura.')
      })
    return () => {
      controller.abort()
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [retry, scores, token])

  const shareData = { files: prepared.map(({ file }) => file) }
  const canShare =
    prepared.length > 0 && typeof navigator.share === 'function' && navigator.canShare?.(shareData)

  async function share() {
    setFeedback('')
    try {
      await navigator.share(shareData)
    } catch (reason) {
      if (!(reason instanceof DOMException && reason.name === 'AbortError'))
        setFeedback('Baixe a partitura abaixo para enviá-la como anexo.')
    }
  }

  return (
    <InfoDialog
      info={{ title, text: 'Compartilhe ou baixe o arquivo da partitura.' }}
      closeLabel="Fechar compartilhamento"
      confirmLabel="Fechar"
      onClose={onClose}
    >
      {prepared.length ? (
        <div className="custom-score-share">
          {canShare && (
            <button className="button button-outline" type="button" onClick={() => void share()}>
              Compartilhar arquivo
            </button>
          )}
          {prepared.map(({ file, url }) => (
            <a key={url} className="button button-outline" href={url} download={file.name}>
              {prepared.length === 1 ? 'Baixar partitura' : `Baixar ${file.name}`}
            </a>
          ))}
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
        <p role="status">Preparando arquivo da partitura…</p>
      )}
    </InfoDialog>
  )
}
