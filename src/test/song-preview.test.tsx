import { act, fireEvent, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { mountSongPreview } from '../song-preview'

it('opens the first song without interaction and locks a different song', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      files: [{ title: 'Perfect', format: 'png', url: '/perfect.png' }],
      playback: '/perfect.mp3',
    }),
  )
  const element = document.createElement('section')
  const start = vi.spyOn(performance, 'now').mockReturnValue(0)
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.useFakeTimers()
  document.body.append(element)
  element.dataset.songPreview = 'perfect--ed-sheeran'
  element.dataset.songTitle = 'Perfect'
  element.dataset.songPending = ''
  let root: ReturnType<typeof mountSongPreview>
  try {
    await act(async () => {
      root = mountSongPreview(element)
    })
    const score = screen.getByRole('img', { name: 'Perfect' })
    expect(screen.getByRole('status')).toHaveTextContent('Preparando partitura')
    expect(element).toHaveAttribute('data-song-pending')
    fireEvent.load(score)
    expect(element).not.toHaveAttribute('data-song-pending')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    const player = screen.getByLabelText('Playback — Perfect')
    expect(player).toHaveAttribute('preload', 'auto')
    expect(request).toHaveBeenCalledTimes(1)
    const dialog = screen.getByRole<HTMLDialogElement>('dialog')
    dialog.showModal = () => {
      dialog.open = true
    }
    dialog.close = () => {
      dialog.open = false
    }
    fireEvent.click(score)
    expect(screen.getByRole('button', { name: 'Fechar partitura ampliada' })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Página inteira', pressed: true }),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Zoom' }))
    expect(score.closest('[data-fit]')).toHaveAttribute('data-fit', 'width')
    fireEvent.click(screen.getByRole('button', { name: 'Página inteira' }))
    expect(score.closest('[data-fit]')).toHaveAttribute('data-fit', 'page')
    expect(screen.getByLabelText('Playback — Perfect')).toBe(player)
    act(() => vi.advanceTimersByTime(4999))
    expect(play).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(play).toHaveBeenCalledTimes(1)

    act(() => root?.unmount())
    element.dataset.songPreview = 'river-flows-in-you--yiruma'
    element.dataset.songTitle = 'River Flows In You'
    await act(async () => {
      root = mountSongPreview(element)
    })
    expect(screen.getByRole('link', { name: 'Ver planos' })).toBeInTheDocument()
    expect(request).toHaveBeenCalledTimes(1)
  } finally {
    act(() => root?.unmount())
    element.remove()
    localStorage.clear()
    request.mockRestore()
    start.mockRestore()
    play.mockRestore()
    vi.useRealTimers()
  }
})
