import { act, screen } from '@testing-library/react'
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
  document.body.append(element)
  element.dataset.songPreview = 'perfect--ed-sheeran'
  element.dataset.songTitle = 'Perfect'
  let root: ReturnType<typeof mountSongPreview>
  try {
    await act(async () => {
      root = mountSongPreview(element)
    })
    expect(await screen.findByRole('img', { name: 'Perfect' })).toBeInTheDocument()
    expect(screen.getByLabelText('Playback — Perfect')).toHaveAttribute('preload', 'auto')
    expect(request).toHaveBeenCalledTimes(1)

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
  }
})
