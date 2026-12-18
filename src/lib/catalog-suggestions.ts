import { queryWords, songSearchScore, songWords } from './song-search'

let nextId = 0
const loadCatalog = () =>
  import('../data/score-pages').then(({ scorePages }) =>
    scorePages.map((song) => ({
      ...song,
      words: songWords(song.title),
      details: songWords([song.artist, song.alternateTitle, song.style].join(' ')),
    })),
  )
let catalog: ReturnType<typeof loadCatalog> | undefined

export function attachCatalogSuggestions(form: HTMLFormElement) {
  const input = form.querySelector<HTMLInputElement>('input[name="q"]')
  if (!input) return
  const english = form.getAttribute('action')?.startsWith('/violin-sheet-music')
  const list = document.createElement('ul')
  list.id = `catalog-suggestions-${++nextId}`
  list.className = 'catalog-suggestions'
  list.setAttribute('role', 'listbox')
  list.setAttribute('aria-label', english ? 'Suggested songs' : 'Sugestões de partituras')
  form.append(list)
  input.setAttribute('role', 'combobox')
  input.setAttribute('aria-autocomplete', 'list')
  input.setAttribute('aria-controls', list.id)
  input.autocomplete = 'off'
  const events = new AbortController()
  const options = { signal: events.signal }
  let links: HTMLAnchorElement[] = []
  let active = -1
  let revision = 0

  function highlight(index: number) {
    active = index
    links.forEach((link, i) => link.setAttribute('aria-selected', String(i === index)))
    if (index < 0) input?.removeAttribute('aria-activedescendant')
    else input?.setAttribute('aria-activedescendant', links[index].id)
  }

  function hide() {
    revision++
    list.hidden = true
    highlight(-1)
    input?.setAttribute('aria-expanded', 'false')
  }

  async function update() {
    if (!input) return
    hide()
    const current = revision
    const words = queryWords(input.value)
    if (words.join('').length < 2) return
    catalog ??= loadCatalog()
    const songs = await catalog.catch(() => {
      catalog = undefined
      return []
    })
    if (current !== revision || document.activeElement !== input) return
    const matches = songs
      .map((song) => ({ song, rank: songSearchScore(words, song.words, song.details) }))
      .filter(({ rank }) => rank >= 0)
      .sort((a, b) => b.rank - a.rank || a.song.title.localeCompare(b.song.title))
      .slice(0, 6)
    links = matches.map(({ song }, index) => {
      const item = document.createElement('li')
      item.setAttribute('role', 'presentation')
      const link = document.createElement('a')
      link.id = `${list.id}-${index}`
      link.href = `${english ? '/en' : ''}/partituras-para-violino/${song.slug}`
      link.setAttribute('role', 'option')
      link.setAttribute('aria-selected', 'false')
      link.tabIndex = -1
      link.textContent = song.title
      if (song.artist) {
        const artist = document.createElement('small')
        artist.textContent = song.artist
        link.append(artist)
      }
      item.append(link)
      return link
    })
    list.replaceChildren(...links.map((link) => link.parentElement!))
    list.hidden = !links.length
    input.setAttribute('aria-expanded', String(!list.hidden))
  }

  hide()
  if (document.activeElement === input) void update()
  list.addEventListener(
    'mousedown',
    (event) => {
      if (event.button === 0) event.preventDefault()
    },
    options,
  )
  input.addEventListener('input', () => void update(), options)
  input.addEventListener(
    'focus',
    () => {
      catalog ??= loadCatalog()
      void catalog.catch(() => {
        catalog = undefined
      })
      void update()
    },
    options,
  )
  form.addEventListener(
    'focusout',
    (event) => {
      if (!(event.relatedTarget instanceof Node) || !form.contains(event.relatedTarget)) hide()
    },
    options,
  )
  input.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && !list.hidden) {
        event.preventDefault()
        hide()
        return
      }
      if (list.hidden) return
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const next =
          event.key === 'ArrowDown' ? active + 1 : active < 0 ? links.length - 1 : active - 1
        highlight((next + links.length) % links.length)
      } else if (event.key === 'Enter' && active >= 0) {
        event.preventDefault()
        links[active].click()
      }
    },
    options,
  )
  return () => {
    events.abort()
    hide()
    list.remove()
  }
}
