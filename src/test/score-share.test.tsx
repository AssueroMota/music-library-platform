import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ScoreShareDialog } from '../components/ScoreShareDialog'
import { api } from '../lib/api'

vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/api')>()),
  api: vi.fn(),
}))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('prepara o PDF para compartilhar como arquivo e para baixar', async () => {
  const signedUrl = 'https://storage.example.test/sublime.pdf'
  vi.mocked(api).mockResolvedValueOnce({ url: signedUrl })
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('%PDF-1.7'))
  const share = vi.fn().mockResolvedValue(undefined)
  const canShare = vi.fn(() => true)
  const createObjectURL = vi.fn(() => 'blob:partitura')
  const revokeObjectURL = vi.fn()

  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { share, canShare }))
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }))

  const { unmount } = render(
    <ScoreShareDialog
      title="Sublime"
      scores={[{ id: 'score-a', title: 'Sublime — Partitura', format: 'pdf' }]}
      token="session"
      onClose={() => {}}
    />,
  )

  const download = await screen.findByRole('link', { name: 'Baixar partitura' })
  expect(download).toHaveAttribute('href', 'blob:partitura')
  expect(download).toHaveAttribute('download', 'Sublime — Partitura.pdf')
  expect(api).toHaveBeenCalledWith(
    '/library/assets/score-a/view?refresh=1',
    expect.objectContaining({ headers: { Authorization: 'Bearer session' } }),
    expect.any(Number),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Compartilhar arquivo' }))
  await waitFor(() => expect(share).toHaveBeenCalledOnce())
  const { files } = share.mock.calls[0][0]
  expect(files).toHaveLength(1)
  expect(files[0]).toBeInstanceOf(File)
  expect(files[0].type).toBe('application/pdf')
  expect(share.mock.calls[0][0]).not.toHaveProperty('url')
  unmount()
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:partitura')
})
