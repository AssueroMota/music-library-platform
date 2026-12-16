import { guidedScores } from './guided-scores.js'
import { publicRepertoire } from './public-repertoire.js'
import { normalizeSearch } from './normalize-search.js'

type CatalogSong = {
  title: string
  artist: string
  legacyCatalogArtist?: string
  style: string
  hasScore: boolean
  hasPlayback: boolean
  hasGuide: boolean
}

function catalogSongs() {
  const groups = new Map<string, CatalogSong[]>()
  function add(song: CatalogSong) {
    const versions = groups.get(song.title) ?? []
    versions.push(song)
    groups.set(song.title, versions)
  }

  for (const [title, artist, style, hasPlayback, legacyCatalogArtist] of publicRepertoire) {
    add({ title, artist, legacyCatalogArtist, style, hasScore: true, hasPlayback, hasGuide: false })
  }
  for (const [title, artist, style] of guidedScores) {
    const versions = groups.get(title) ?? []
    const match =
      versions.find((song) => song.artist === artist) ??
      (versions.length === 1 && !versions[0].artist ? versions[0] : undefined)
    if (match) {
      match.hasGuide = true
      match.artist ||= artist
    } else {
      add({ title, artist, style, hasScore: false, hasPlayback: false, hasGuide: true })
    }
  }
  return [...groups.values()].flat()
}

export function catalogSongKey(value: string) {
  return normalizeSearch(value)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

export const violinCatalog = catalogSongs().map(({ legacyCatalogArtist, ...song }) => ({
  ...song,
  id: [song.title, legacyCatalogArtist ?? song.artist].map(catalogSongKey).join('--'),
}))
