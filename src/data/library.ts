import { tracks } from './content'
import type { LibraryFile, LibraryFileKind } from '../types'

export { normalizeSearch } from '../lib/normalize-search'

export const fileTypes: Record<LibraryFileKind, string> = {
  score: 'Partitura · prévia',
  audio: 'Áudio WAV',
}

export const libraryFiles: LibraryFile[] = tracks.flatMap((track) => [
  { id: `${track.id}-score`, name: track.title, kind: 'score', track },
  { id: `${track.id}-audio`, name: `${track.title}.wav`, kind: 'audio', track },
])

export function artistCountsByStyle(
  items: readonly { artist?: string; style?: string }[],
  style: string,
) {
  const counts = new Map<string, number>()
  for (const item of items) {
    if (!item.artist || (style && item.style !== style)) continue
    counts.set(item.artist, (counts.get(item.artist) ?? 0) + 1)
  }
  return new Map([...counts].sort(([first], [second]) => first.localeCompare(second, 'pt-BR')))
}
