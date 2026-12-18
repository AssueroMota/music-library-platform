import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { CatalogSearch } from '../components/CatalogSearch'

it('suggests public score pages while typing and tolerates mixed search terms and spelling', async () => {
  render(<CatalogSearch english={false} />)
  const input = screen.getByRole('combobox', { name: 'Buscar por música ou artista' })
  input.focus()
  fireEvent.input(input, { target: { value: 'thou' } })
  expect(
    await screen.findByRole('option', { name: /A Thousand Years.*Christina Perri/ }),
  ).toHaveAttribute('href', '/partituras-para-violino/a-thousand-years')
  fireEvent.input(input, { target: { value: 'PERFECT PARTITURA VIOLIN' } })
  const list = await screen.findByRole('listbox')
  const perfect = await within(list).findByRole('option', { name: /Perfect.*Ed Sheeran/ })
  expect(perfect).toHaveAttribute('href', '/partituras-para-violino/perfect-ed-sheeran')
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  expect(perfect).toHaveAttribute('aria-selected', 'true')
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(input).toHaveAttribute('aria-expanded', 'false')

  for (const query of [
    'perfetc violin score',
    'perfect violin',
    'perfect violino',
    'partitura perfect',
  ]) {
    fireEvent.input(input, { target: { value: query } })
    await waitFor(() =>
      expect(screen.getAllByRole('option')[0]).toHaveAttribute(
        'href',
        '/partituras-para-violino/perfect-ed-sheeran',
      ),
    )
  }

  fireEvent.input(input, { target: { value: 'PHOTOGRAFY' } })
  const photograph = await screen.findByRole('option', { name: /Photograph.*Ed Sheeran/ })
  expect(photograph).toHaveAttribute('href', '/partituras-para-violino/photograph-ed-sheeran')
})
