import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import type { SharedSetlist } from '../../shared/setlist-share'

afterEach(() => {
  window.history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('abre a partitura ao selecionar a faixa e usa o mesmo player ao avançar', async () => {
  window.history.replaceState(null, '', '/playlist#acesso=share-test')
  const playlist: SharedSetlist = {
    title: 'Recepção',
    tracks: ['A Bênção', 'Girassol', 'Bondade de Deus'].map((title, index) => ({
      id: String(index + 1),
      title,
      artist: '',
      playback: { kind: 'library' },
      scores: 1,
      ...(index === 2 ? { guided: true } : {}),
    })),
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      const match = /\/tracks\/(\d+)(\/materials)?$/.exec(path)
      if (!match) return Response.json(playlist)
      const [id, materials] = match.slice(1)
      return Response.json(
        materials
          ? {
              scores: [
                { title: `Partitura ${id}`, format: 'png', url: `https://media.test/${id}.png` },
              ],
              guided: id === '3' ? 'https://media.test/3.mp4' : null,
            }
          : { url: `https://media.test/${id}.mp3` },
      )
    }),
  )
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  const play = vi.mocked(HTMLMediaElement.prototype.play)
  const { SharedSetlistPage } = await import('../components/SharedSetlistPage')
  const user = userEvent.setup()
  const { container } = render(<SharedSetlistPage />)
  const first = await screen.findByRole('button', { name: /A Bênção/ })
  await user.click(first)

  const dialog = screen.getByRole('dialog', { name: 'Materiais de A Bênção' })
  expect(await within(dialog).findByRole('img', { name: 'Partitura 1' })).toBeVisible()
  const player = dialog.querySelector('audio')!
  await waitFor(() => expect(player.src).toBe('https://media.test/1.mp3'))
  expect(play.mock.contexts).toContain(player)

  await user.click(within(dialog).getByRole('button', { name: 'Próxima' }))
  expect(await within(dialog).findByRole('img', { name: 'Partitura 2' })).toBeVisible()
  await waitFor(() => expect(player.src).toBe('https://media.test/2.mp3'))
  expect(container.querySelectorAll('audio')).toHaveLength(1)
  expect(screen.queryByRole('img', { name: 'Partitura 1' })).not.toBeInTheDocument()

  await user.click(within(dialog).getByRole('button', { name: 'Próxima' }))
  expect(await within(dialog).findByRole('img', { name: 'Partitura 3' })).toBeVisible()
  await waitFor(() => expect(player.src).toBe('https://media.test/3.mp3'))
  expect(dialog.querySelector('video')).toBeNull()
  await user.selectOptions(
    within(dialog).getByRole('combobox', { name: 'Escolher partitura' }),
    'guided',
  )
  expect(dialog.querySelector('video')).toHaveAttribute('src', 'https://media.test/3.mp4')
  await waitFor(() => expect(player).not.toHaveAttribute('src'))

  await user.click(within(dialog).getByRole('button', { name: 'Fechar materiais' }))
  expect(container.querySelector('audio, video')).toBeNull()
  expect(first).toHaveFocus()
})
