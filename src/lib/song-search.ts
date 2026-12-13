import { normalizeSearch } from './normalize-search'

const formatWords = new Set([
  'partitura',
  'partituras',
  'violino',
  'violin',
  'violins',
  'sheet',
  'music',
  'score',
  'scores',
  'playback',
  'playbacks',
  'backing',
  'track',
  'acompanhamento',
  'pdf',
  'para',
  'for',
  'com',
  'with',
  'de',
  'do',
  'da',
  'musica',
  'musicas',
])

export const songWords = (text: string) => normalizeSearch(text).match(/[a-z0-9]+/g) ?? []
export const queryWords = (text: string) => songWords(text).filter((word) => !formatWords.has(word))

const phonetic = (word: string) => word.replace(/ph/g, 'f').replace(/y/g, 'i')

function distance(a: string, b: string) {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  let beforePrevious = previous
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        next[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + Number(a[i - 1] !== b[j - 1]),
      )
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        next[j] = Math.min(next[j], beforePrevious[j - 2] + 1)
      }
    }
    beforePrevious = previous
    previous = next
  }
  return previous[b.length]
}

export function songSearchScore(words: string[], title: string[], details: string[]) {
  let score = title.join(' ') === words.join(' ') ? 20 : 0
  for (const word of words) {
    if (title.includes(word)) score += 8
    else if (title.some((term) => term.startsWith(word))) score += 6
    else if (details.includes(word)) score += 5
    else if (details.some((term) => term.startsWith(word))) score += 3
    else if (
      word.length >= 4 &&
      [...title, ...details].some((term) => {
        const limit = word.length >= 7 ? 2 : 1
        const expected = phonetic(word)
        const actual = phonetic(term)
        return (
          actual.length >= 4 &&
          Math.abs(actual.length - expected.length) <= limit &&
          distance(actual, expected) <= limit
        )
      })
    )
      score += 1
    else return -1
  }
  return score
}
