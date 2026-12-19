import { createHmac, timingSafeEqual } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { isSetlistExpired, setlistSongId } from '../shared/custom-setlists.js'
import { libraryFileFormat } from '../shared/library.js'
import type { SetlistPlayback } from '../shared/setlist-share.js'
import { serializeSetlist } from './custom-setlists.js'
import { librarySnapshot } from './library-queries.js'
import type { Providers } from './providers.js'
import { AppError, hashToken } from './security.js'

const tokenPattern = /^([a-f0-9-]{36})\.(\d{10})\.([a-zA-Z0-9_-]{43})$/
const snapshotTokenPattern = /^s2\.([a-f0-9-]{36})\.(\d{10})\.([a-zA-Z0-9_-]{43})$/
const scoreTokenPattern = /^s3\.([a-f0-9-]{36})\.([a-f0-9]{64})\.(\d{10})\.([a-zA-Z0-9_-]{43})$/
const referenceTracks = new Map<string, SetlistPlayback>([
  [
    setlistSongId({ title: 'I See The Light', artist: 'Disney Music', instrument: 'violin' }),
    { kind: 'video', videoId: 'ILRs2r6lcHY' },
  ],
  [
    setlistSongId({ title: 'A Bela e Fera', artist: '', instrument: 'violin' }),
    { kind: 'reference', path: '/audio/beauty-and-the-beast.mp3' },
  ],
  [
    setlistSongId({ title: 'A Whole New World', artist: '', instrument: 'violin' }),
    { kind: 'reference', path: '/audio/a-whole-new-world.mp3' },
  ],
])

function signature(payload: string, key: string, version: 'v1' | 'v2' | 'v3' = 'v1') {
  return createHmac('sha256', Buffer.from(key, 'hex'))
    .update(`music-library:setlist-share:${version}\0`)
    .update(payload)
    .digest('base64url')
}

const storageKey = z.string().min(1).max(550)
export const shareSnapshotSchema = z.object({
  title: z.string().min(1).max(100),
  tracks: z
    .array(
      z.object({
        title: z.string().min(1).max(300),
        artist: z.string().max(300),
        audio: storageKey.nullable(),
        reference: z
          .union([
            z.object({
              kind: z.literal('reference'),
              path: z.string().regex(/^\/audio\/[a-z0-9-]+\.mp3$/),
            }),
            z.object({
              kind: z.literal('video'),
              videoId: z.string().regex(/^[a-zA-Z0-9_-]{11}$/),
            }),
          ])
          .nullable(),
        scores: z
          .array(
            z.object({ title: z.string().max(300), storageKey, format: z.enum(['pdf', 'png']) }),
          )
          .max(16),
        guided: storageKey.nullable(),
      }),
    )
    .min(1)
    .max(200),
})

export function shareSnapshotKey(id: string) {
  return `setlist-shares/${z.uuid().parse(id)}/playlist.json`
}

export function createSnapshotShareToken(id: string, expiresAt: Date, key: string) {
  const payload = `${z.uuid().parse(id)}.${Math.floor(expiresAt.getTime() / 1000)}`
  return `s2.${payload}.${signature(payload, key, 'v2')}`
}

export function createSetlistShareToken(id: string, expiresAt: Date, key: string) {
  const payload = `${z.uuid().parse(id)}.${Math.floor(expiresAt.getTime() / 1000)}`
  return `${payload}.${signature(payload, key)}`
}

export function shareUnavailable() {
  return new AppError(404, 'SETLIST_SHARE_UNAVAILABLE', 'Este link não está disponível ou expirou.')
}

async function loadSharedScore(
  db: PrismaClient,
  listId: string,
  songHash: string,
  ownerId?: string,
) {
  const record = await db.customSetlist.findFirst({
    where: { id: listId, status: 'ready', userId: ownerId },
  })
  if (!record) throw shareUnavailable()
  const list = serializeSetlist(record)
  if (ownerId && isSetlistExpired(list)) throw shareUnavailable()
  const song = list.songs.find((item) => hashToken(setlistSongId(item)) === songHash)
  if (!song) throw shareUnavailable()
  const identity = setlistSongId(song)
  const { assets } = await librarySnapshot(db, record.userId)
  const scoreFiles = assets.flatMap((asset) => {
    if (
      asset.kind !== 'score' ||
      setlistSongId({
        title: asset.songTitle || asset.title,
        artist: asset.artist,
        instrument: asset.instrument,
      }) !== identity
    )
      return []
    const format = libraryFileFormat(asset.storageKey)
    return format === 'pdf' || format === 'png'
      ? [{ title: asset.title, storageKey: asset.storageKey, format }]
      : []
  })
  if (!scoreFiles.length) throw shareUnavailable()
  return { song, scoreFiles }
}

export async function createScoreShare(
  db: PrismaClient,
  userId: string,
  listId: string,
  songId: string,
  key: string,
) {
  const songHash = hashToken(songId)
  await loadSharedScore(db, listId, songHash, userId)
  const expiry = Math.floor(Date.now() / 1000) + 24 * 60 * 60
  const payload = `${listId}.${songHash}.${expiry}`
  return { token: `s3.${payload}.${signature(payload, key, 'v3')}` }
}

export async function sharedSetlist(
  db: PrismaClient,
  providers: Pick<Providers, 'signedView'>,
  header: string | undefined,
  key: string,
) {
  const token = header?.startsWith('Bearer ') ? header.slice(7) : ''
  const scoreMatch = scoreTokenPattern.exec(token)
  if (scoreMatch) {
    const [, id, songHash, seconds, provided] = scoreMatch
    const expected = signature(`${id}.${songHash}.${seconds}`, key, 'v3')
    if (
      !timingSafeEqual(Buffer.from(expected), Buffer.from(provided)) ||
      Number(seconds) * 1000 <= Date.now()
    )
      throw shareUnavailable()
    const { song, scoreFiles } = await loadSharedScore(db, id, songHash)
    return {
      title: song.title,
      scoreOnly: true as const,
      tracks: [
        {
          id: songHash,
          title: song.title,
          artist: song.artist,
          playback: null,
          storageKey: undefined,
          scoreFiles,
          guidedFile: null,
        },
      ],
    }
  }
  const snapshotMatch = snapshotTokenPattern.exec(token)
  const match = snapshotMatch ?? tokenPattern.exec(token)
  if (!match) throw shareUnavailable()
  const [, id, seconds, provided] = match
  const expected = signature(`${id}.${seconds}`, key, snapshotMatch ? 'v2' : 'v1')
  if (
    !timingSafeEqual(Buffer.from(expected), Buffer.from(provided)) ||
    Number(seconds) * 1000 <= Date.now()
  )
    throw shareUnavailable()

  if (snapshotMatch) {
    try {
      const url = await providers.signedView(shareSnapshotKey(id))
      const response = await fetch(url, { signal: AbortSignal.timeout(8000) })
      if (!response.ok) throw shareUnavailable()
      const snapshot = shareSnapshotSchema.parse(await response.json())
      return {
        title: snapshot.title,
        tracks: snapshot.tracks.map((song, index) => ({
          id: hashToken(`${id}:${index}`),
          title: song.title,
          artist: song.artist,
          playback: song.audio ? ({ kind: 'library' } as const) : song.reference,
          storageKey: song.audio ?? undefined,
          scoreFiles: song.scores,
          guidedFile: song.guided,
        })),
      }
    } catch {
      throw shareUnavailable()
    }
  }

  const record = await db.customSetlist.findUnique({ where: { id } })
  if (!record || record.status !== 'ready') throw shareUnavailable()
  const list = serializeSetlist(record)
  const { assets } = await librarySnapshot(db, record.userId)
  const audio = new Map<string, string>()
  for (const asset of assets) {
    if (asset.kind !== 'audio') continue
    const identity = setlistSongId({
      title: asset.songTitle || asset.title,
      artist: asset.artist,
      instrument: asset.instrument,
    })
    if (!audio.has(identity)) audio.set(identity, asset.storageKey)
  }

  return {
    title: list.title,
    tracks: list.songs.map((song) => {
      const identity = setlistSongId(song)
      const storageKey = audio.get(identity)
      const playback: SetlistPlayback | null = storageKey
        ? { kind: 'library' }
        : (referenceTracks.get(identity) ?? null)
      return {
        id: hashToken(identity),
        title: song.title,
        artist: song.artist,
        playback,
        storageKey,
        scoreFiles: [],
        guidedFile: null,
      }
    }),
  }
}
