import type { PrismaClient } from '@prisma/client'
import { catalogSongKey, violinCatalog } from '../shared/catalog-songs.js'
import { libraryFileFormat } from '../shared/library.js'
import type { SongPreview } from '../shared/song-preview.js'
import type { Providers } from './providers.js'
import { AppError, hashToken } from './security.js'

export async function openSongPreview(
  db: PrismaClient,
  providers: Pick<Providers, 'signedView'>,
  visitor: string,
  songId: string,
): Promise<SongPreview> {
  const visitorHash = hashToken(visitor)
  const selection = () => db.librarySongPreview.findUnique({ where: { visitorHash } })
  const checkSelection = (record: Awaited<ReturnType<typeof selection>>) => {
    if (record && record.songId !== songId) {
      throw new AppError(403, 'PREVIEW_ALREADY_SELECTED', 'Você já escolheu sua música grátis.')
    }
  }
  const existing = await selection()
  checkSelection(existing)

  const song = violinCatalog.find(({ id }) => id === songId)
  if (!song) throw new AppError(404, 'SONG_UNAVAILABLE', 'Música indisponível.')
  const title = catalogSongKey(song.title)
  const artist = catalogSongKey(song.artist)
  const onlyVersion = !violinCatalog.some(
    (item) => item.id !== songId && catalogSongKey(item.title) === title,
  )
  const assets = await db.libraryAsset.findMany({
    where: { ownerId: null, instrument: 'violin', kind: { in: ['score', 'audio', 'video'] } },
    select: { title: true, songTitle: true, artist: true, kind: true, storageKey: true },
    orderBy: [{ title: 'asc' }, { id: 'asc' }],
  })
  const matching = assets.filter((asset) => {
    if (catalogSongKey(asset.songTitle || asset.title) !== title) return false
    const assetArtist = catalogSongKey(asset.artist)
    return assetArtist === artist || (onlyVersion && (!artist || !assetArtist))
  })
  const files = matching.flatMap<{
    title: string
    key: string
    format: SongPreview['files'][number]['format']
  }>((asset) => {
    const format = libraryFileFormat(asset.storageKey)
    if (
      (song.hasScore && asset.kind === 'score' && (format === 'pdf' || format === 'png')) ||
      (song.hasGuide && asset.kind === 'video' && format === 'mp4')
    )
      return [{ title: asset.title, key: asset.storageKey, format }]
    return []
  })
  files.sort((a, b) => Number(a.format === 'mp4') - Number(b.format === 'mp4'))
  const playback = song.hasPlayback ? matching.find((asset) => asset.kind === 'audio') : undefined
  if (!files.length) throw new AppError(404, 'SONG_UNAVAILABLE', 'Música indisponível.')

  if (!existing) {
    await db.$executeRaw`
      INSERT INTO "library_song_previews" ("visitorHash", "songId") VALUES (${visitorHash}, ${songId})
      ON CONFLICT ("visitorHash") DO NOTHING
    `
    checkSelection(await selection())
  }

  const [signedFiles, signedPlayback] = await Promise.all([
    Promise.all(
      files.map(async ({ title, key, format }) => ({
        title,
        format,
        url: await providers.signedView(key),
      })),
    ),
    playback ? providers.signedView(playback.storageKey) : null,
  ])
  return { files: signedFiles, playback: signedPlayback }
}
