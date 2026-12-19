import { createHash, createHmac, randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from 'vitest'
import { catalog, violinOffers } from '../shared/products.js'
import { violinLaunch, violinPriceCents } from '../shared/violin-launch.js'
import { CheckoutService } from './service.js'
import { createApp } from './app.js'
import type { Config } from './config.js'
import type { Providers, RemoteOrder } from './providers.js'
import { confirmationEmail, freeAccessEmail } from './email.js'
import { personalLibraryLink } from './library-access.js'
import { MAX_SETLIST_SONGS, setlistSongId } from '../shared/custom-setlists.js'
import {
  createSetlistShareToken,
  createSnapshotShareToken,
  shareSnapshotKey,
} from './setlist-share.js'

const config = {
  CHECKOUT_ENABLED: true,
  MERCADO_PAGO_MODE: 'test',
  MERCADO_PAGO_SELLER_ID: '123456',
  MERCADO_PAGO_WEBHOOK_SECRET: 'test-webhook-secret-for-local-tests',
  EMAIL_LINK_ENCRYPTION_KEY: '1'.repeat(64),
  FRONTEND_URL: 'http://localhost:5173',
} as Config
const userId = '11111111-1111-4111-8111-111111111111'
const buyerEmail = 'buyer@example.test'
const providers: Providers = {
  createOrder: vi.fn(async ({ id }) => ({
    id: `ORDTST${id.replaceAll('-', '').toUpperCase()}`,
    checkoutUrl: 'https://www.mercadopago.com.br/checkout/v1/redirect?order_id=ORDTST123',
  })),
  getOrder: vi.fn(),
  createLogin: vi.fn(async (email) => ({
    userId,
    email,
    link: 'https://auth.example.test/verify?token=secret-local-test',
  })),
  sendConfirmation: vi.fn(async () => {}),
  sendLogin: vi.fn(async () => {}),
  authenticate: vi.fn(async () => ({ id: userId, email: buyerEmail })),
  signedDownload: vi.fn(async () => 'https://storage.example.test/signed'),
  signedView: vi.fn(async () => 'https://storage.example.test/inline'),
}
let db: PrismaClient
let service: CheckoutService
let app: ReturnType<typeof createApp>
beforeAll(async () => {
  db = new PrismaClient({ datasourceUrl: inject('databaseUrl') })
  service = new CheckoutService(db, providers, config)
  app = createApp(service, false)
  await app.ready()
})
beforeEach(async () => {
  vi.clearAllMocks()
  config.CHECKOUT_ENABLED = true
  await db.$executeRawUnsafe(
    'TRUNCATE entitlements, payments, orders, users, products, webhook_events, jobs, library_assets, library_song_previews CASCADE',
  )
  await db.product.createMany({
    data: catalog.map((p) => ({
      ...p,
      description: p.name,
      available: true,
      accessType: p.instrument ? 'INSTRUMENT' : 'COMPLETE',
    })),
  })
  await db.product.createMany({
    data: violinOffers.map((offer) => ({ ...offer, available: true })),
  })
})
afterAll(async () => {
  await app?.close()
  await db?.$disconnect()
})

async function checkout(
  productId = 'library-violin',
  key = randomUUID(),
  token = 'a'.repeat(64),
  email = buyerEmail,
) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/checkout',
    headers: { 'idempotency-key': key, 'x-checkout-token': token },
    payload: { productId, email },
  })
  return {
    response,
    key,
    token,
    order: await db.order.findUnique({ where: { idempotencyKey: key } }),
  }
}
function remote(
  order: NonNullable<Awaited<ReturnType<typeof checkout>>['order']>,
  status = 'processed',
  detail = 'accredited',
): RemoteOrder {
  return {
    id: order.providerOrderId!,
    type: 'online',
    processing_mode: 'manual',
    external_reference: order.id,
    user_id: '123456',
    currency: 'BRL',
    total_amount: (order.priceCents / 100).toFixed(2),
    total_paid_amount: (order.priceCents / 100).toFixed(2),
    status,
    status_detail: detail,
    last_updated_date: new Date().toISOString(),
    payer: { email: buyerEmail },
    items: [
      {
        external_code: order.productCode,
        quantity: 1,
        unit_price: (order.priceCents / 100).toFixed(2),
      },
    ],
    transactions: {
      payments: [
        {
          id: `PAY${order.id}`,
          amount: (order.priceCents / 100).toFixed(2),
          paid_amount: (order.priceCents / 100).toFixed(2),
          status,
          status_detail: detail,
        },
      ],
    },
  }
}
async function notify(resourceId: string, requestId = randomUUID(), invalid = false) {
  const ts = Date.now().toString()
  const digest = createHmac('sha256', config.MERCADO_PAGO_WEBHOOK_SECRET)
    .update(`id:${resourceId.toLowerCase()};request-id:${requestId};ts:${ts};`)
    .digest('hex')
  return app.inject({
    method: 'POST',
    url: `/api/webhooks/mercadopago?data.id=${resourceId}&type=order`,
    headers: {
      'x-signature': `ts=${ts},v1=${invalid ? '0'.repeat(64) : digest}`,
      'x-request-id': requestId,
    },
    payload: { type: 'order', data: { id: resourceId }, status: 'processed' },
  })
}

it('libera uma única música por navegador mesmo com escolhas concorrentes', async () => {
  await db.libraryAsset.createMany({
    data: [
      {
        title: 'Perfect',
        songTitle: 'Perfect',
        artist: 'Ed Sheeran',
        instrument: 'violin',
        kind: 'score',
        storageKey: 'perfect.pdf',
      },
      {
        title: 'Perfect',
        songTitle: 'Perfect',
        artist: 'Ed Sheeran',
        instrument: 'violin',
        kind: 'audio',
        storageKey: 'perfect.mp3',
      },
      {
        title: 'River Flows In You',
        songTitle: 'River Flows In You',
        artist: 'Yiruma',
        instrument: 'violin',
        kind: 'score',
        storageKey: 'river.pdf',
      },
    ],
  })
  const visitor = randomUUID()
  const open = (songId: string, browser = visitor) =>
    app.inject({
      method: 'POST',
      url: '/api/song-preview',
      payload: { songId, visitor: browser },
    })
  expect((await open('unknown--song')).statusCode).toBe(404)
  const ids = ['perfect--ed-sheeran', 'river-flows-in-you--yiruma']
  const attempts = await Promise.all(ids.map((id) => open(id)))
  expect(attempts.map(({ statusCode }) => statusCode).sort()).toEqual([200, 403])
  const winner = attempts.findIndex(({ statusCode }) => statusCode === 200)
  const locked = attempts[1 - winner]
  expect(locked.json()).toMatchObject({ code: 'PREVIEW_ALREADY_SELECTED' })
  expect(locked.json()).not.toHaveProperty('files')
  expect((await open(ids[winner])).statusCode).toBe(200)
  expect(await db.librarySongPreview.count()).toBe(1)

  const perfect = await open(ids[0], randomUUID())
  expect(perfect.json()).toEqual({
    files: [{ format: 'pdf', title: 'Perfect', url: 'https://storage.example.test/inline' }],
    playback: 'https://storage.example.test/inline',
  })
  expect(providers.signedView).toHaveBeenCalledWith('perfect.mp3')
})

it('compartilha só a partitura escolhida de um setlist da conta', async () => {
  await db.user.create({ data: { id: userId, email: buyerEmail } })
  const preview = await db.libraryPreviewAccess.create({
    data: { userId, instrument: 'violin', expiresAt: new Date(Date.now() + 60000) },
  })
  const one = { title: 'Sublime', artist: 'Fhop Music', instrument: 'violin' }
  const two = { title: 'Outra música', artist: '', instrument: 'violin' }
  await db.libraryAsset.createMany({
    data: [
      { ...one, songTitle: one.title, kind: 'score', storageKey: 'sublime.pdf' },
      { ...one, songTitle: one.title, kind: 'audio', storageKey: 'sublime.mp3' },
      { ...one, songTitle: one.title, kind: 'video', storageKey: 'sublime.mp4' },
      { ...two, songTitle: two.title, kind: 'score', storageKey: 'outra.pdf' },
    ],
  })
  const list = await db.customSetlist.create({
    data: { userId, title: 'Cerimônia', songs: [one, two] },
  })
  const issue = (songId: string, authorization = 'Bearer valid-test-session') =>
    app.inject({
      method: 'POST',
      url: `/api/library/setlists/${list.id}/score-share`,
      headers: { authorization },
      payload: { songId },
    })
  expect((await issue(setlistSongId({ ...one, artist: 'Outra versão' }))).statusCode).toBe(404)
  vi.mocked(providers.authenticate).mockResolvedValueOnce({
    id: randomUUID(),
    email: 'other@example.test',
  })
  expect((await issue(setlistSongId(one))).statusCode).toBe(404)
  const issued = await issue(setlistSongId(one))
  expect(issued.statusCode).toBe(200)
  const { token } = issued.json()
  const headers = { authorization: `Bearer ${token}` }
  const shared = await app.inject({ url: '/api/shared-setlist', headers })
  expect(shared.statusCode).toBe(200)
  expect(shared.json()).toEqual({
    title: 'Sublime',
    scoreOnly: true,
    tracks: [
      { id: expect.any(String), title: 'Sublime', artist: 'Fhop Music', playback: null, scores: 1 },
    ],
  })
  const track = shared.json().tracks[0].id
  const otherTrack = createHash('sha256').update(setlistSongId(two)).digest('hex')
  const route = '/api/shared-setlist/tracks/'
  expect((await app.inject({ url: route + track + '/materials', headers })).json()).toEqual({
    scores: [{ title: 'Sublime', format: 'pdf', url: 'https://storage.example.test/inline' }],
    guided: null,
  })
  expect(providers.signedView).toHaveBeenCalledExactlyOnceWith('sublime.pdf')
  expect((await app.inject({ url: route + track, headers })).statusCode).toBe(404)
  expect((await app.inject({ url: route + otherTrack + '/materials', headers })).statusCode).toBe(
    404,
  )
  await db.libraryPreviewAccess.update({
    where: { id: preview.id },
    data: { revokedAt: new Date() },
  })
  expect((await app.inject({ url: '/api/shared-setlist', headers })).statusCode).toBe(404)
})

it('compartilha apenas os áudios do setlist com um link válido e temporário', async () => {
  await db.user.create({ data: { id: userId, email: buyerEmail } })
  const preview = await db.libraryPreviewAccess.create({
    data: { userId, instrument: 'violin', expiresAt: new Date(Date.now() + 60000) },
  })
  const song = (title: string) => ({ title, artist: '', instrument: 'violin' })
  await db.libraryAsset.createMany({
    data: [
      {
        ...song('Faixa selecionada'),
        songTitle: 'Faixa selecionada',
        kind: 'audio',
        storageKey: 'violin/selected.mp3',
      },
      {
        ...song('Faixa selecionada'),
        songTitle: 'Faixa selecionada',
        kind: 'score',
        storageKey: 'violin/selected.pdf',
      },
      {
        ...song('Faixa particular'),
        songTitle: 'Faixa particular',
        kind: 'audio',
        storageKey: 'violin/private.mp3',
      },
    ],
  })
  const first = await db.customSetlist.create({
    data: {
      userId,
      title: 'Cerimônia',
      songs: [song('Faixa selecionada'), song('A Whole New World')],
    },
  })
  const second = await db.customSetlist.create({
    data: { userId, title: 'Outro setlist', songs: [song('Faixa particular')] },
  })
  const access = (id: string, timestamp = Date.now() + 60000) => ({
    authorization:
      'Bearer ' +
      createSetlistShareToken(id, new Date(timestamp), config.EMAIL_LINK_ENCRYPTION_KEY),
  })
  const headers = access(first.id)
  const url = '/api/shared-setlist'
  const response = await app.inject({ url, headers })
  const tracks = response.json().tracks
  expect(response.statusCode).toBe(200)
  expect(response.headers['cache-control']).toBe('no-store')
  expect(tracks).toMatchObject([
    { title: 'Faixa selecionada', playback: { kind: 'library' } },
    { title: 'A Whole New World', playback: { kind: 'reference' } },
  ])
  expect(response.body).not.toContain('storageKey')
  const privateTrack = (await app.inject({ url, headers: access(second.id) })).json().tracks[0]
  expect((await app.inject({ url: `${url}/tracks/${privateTrack.id}`, headers })).statusCode).toBe(
    404,
  )
  expect((await app.inject({ url: `${url}/tracks/${tracks[0].id}`, headers })).json()).toEqual({
    url: 'https://storage.example.test/inline',
  })
  expect(providers.signedView).toHaveBeenCalledExactlyOnceWith('violin/selected.mp3')
  expect(
    (await app.inject({ url, headers: access(first.id, Date.now() - 60000) })).statusCode,
  ).toBe(404)
  expect(
    (
      await app.inject({
        url,
        headers: { authorization: headers.authorization.replace(first.id, second.id) },
      })
    ).statusCode,
  ).toBe(404)
  expect((await app.inject({ url })).statusCode).toBe(404)
  await db.libraryPreviewAccess.delete({ where: { id: preview.id } })
  expect((await app.inject({ url: `${url}/tracks/${tracks[0].id}`, headers })).statusCode).toBe(404)
  await db.customSetlist.update({ where: { id: first.id }, data: { status: 'draft' } })
  expect((await app.inject({ url, headers })).statusCode).toBe(404)
})

it('limita os materiais compartilhados ao repertório e ao prazo do link', async () => {
  const shareId = randomUUID()
  const otherShare = randomUUID()
  const signed = vi.mocked(providers.signedView)
  const files = {
    title: 'Recepção',
    tracks: [
      {
        title: 'Faixa selecionada',
        artist: '',
        audio: 'violin/selected.mp3',
        reference: null,
        scores: [{ title: 'Partitura', storageKey: 'violin/selected.pdf', format: 'pdf' }],
        guided: 'violin/selected.mp4',
      },
    ],
  }
  const fetchMock = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () => Response.json(files))
  const access = (id: string, timestamp = Date.now() + 60000) => ({
    authorization: `Bearer ${createSnapshotShareToken(id, new Date(timestamp), config.EMAIL_LINK_ENCRYPTION_KEY)}`,
  })
  try {
    const url = '/api/shared-setlist'
    const headers = access(shareId)
    const playlist = await app.inject({ url, headers })
    expect(playlist.statusCode).toBe(200)
    expect(playlist.body).not.toContain('violin/')
    const track = playlist.json().tracks[0]
    expect(track).toMatchObject({
      title: 'Faixa selecionada',
      scores: 1,
      guided: true,
      playback: { kind: 'library' },
    })
    expect(signed).toHaveBeenLastCalledWith(shareSnapshotKey(shareId))
    const materials = `${url}/tracks/${track.id}/materials`
    expect((await app.inject({ url: materials })).statusCode).toBe(404)
    expect((await app.inject({ url: materials, headers: access(otherShare) })).statusCode).toBe(404)
    expect(
      (await app.inject({ url: materials, headers: access(shareId, Date.now() - 1000) }))
        .statusCode,
    ).toBe(404)
    const response = await app.inject({ url: materials, headers })
    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual({
      scores: [{ title: 'Partitura', format: 'pdf', url: 'https://storage.example.test/inline' }],
      guided: 'https://storage.example.test/inline',
    })
    expect(signed).toHaveBeenCalledWith('violin/selected.pdf')
    expect(signed).toHaveBeenCalledWith('violin/selected.mp4')
  } finally {
    fetchMock.mockRestore()
  }
})

describe('biblioteca grátis com acesso limitado', () => {
  const headers = { authorization: 'Bearer valid-test-session' }
  let freeRequest = 0
  async function prepareFree() {
    const assets = []
    for (const [songTitle, artist, kind] of [
      ['A Thousand Years', 'Christina Perri', 'score'],
      ['A Thousand Years', 'Christina Perri', 'audio'],
      ['Perfect', 'Ed Sheeran', 'score'],
      ['Perfect', 'Ed Sheeran', 'audio'],
      ['My Way', 'Frank Sinatra', 'video'],
      ['Bondade de Deus', '', 'video'],
    ]) {
      const asset = await db.libraryAsset.create({
        data: {
          title: songTitle!,
          songTitle: songTitle!,
          artist,
          kind: kind!,
          style: 'Pop',
          instrument: 'violin',
          storageKey: `free/${randomUUID()}.${kind === 'video' ? 'mp4' : kind === 'audio' ? 'mp3' : 'pdf'}`,
        },
      })
      await db.libraryFreeSample.create({ data: { assetId: asset.id } })
      assets.push(asset)
    }
    const locked = await db.libraryAsset.create({
      data: {
        title: 'Partitura paga',
        songTitle: 'Partitura paga',
        instrument: 'violin',
        kind: 'score',
        storageKey: `paid/${randomUUID()}.pdf`,
      },
    })
    return { assets, locked }
  }
  async function signup(payload: unknown = { email: buyerEmail }) {
    return app.inject({
      method: 'POST',
      url: '/api/library/free',
      payload,
      remoteAddress: `203.0.113.${++freeRequest}`,
    })
  }
  it('cadastra sem pagamento, envia o link pessoal pela fila e libera só os seis arquivos selecionados', async () => {
    const { assets, locked } = await prepareFree()
    config.CHECKOUT_ENABLED = false
    const response = await signup({ email: ' Buyer@Example.Test ' })
    expect(response.statusCode).toBe(202)
    expect(response.json()).not.toHaveProperty('personalLink')
    expect(providers.sendLogin).not.toHaveBeenCalled()
    expect(await db.order.count()).toBe(0)
    expect(await db.entitlement.count()).toBe(0)
    expect(providers.createOrder).not.toHaveBeenCalled()
    await service.runJobs()
    const access = await db.libraryFreeAccess.findUniqueOrThrow({ where: { userId } })
    expect(access.emailSentAt).not.toBeNull()
    expect(providers.sendLogin).toHaveBeenCalledWith(
      buyerEmail,
      expect.stringContaining('/biblioteca#id='),
      `free-access/${access.id}`,
      true,
    )
    const library = (await app.inject({ url: '/api/library', headers })).json()
    expect(library).toMatchObject({
      freeAccess: true,
      accessMode: 'free',
      setlistLimit: 0,
      products: [],
    })
    expect(library.assets.map((asset: { id: string }) => asset.id).sort()).toEqual(
      assets.map((asset) => asset.id).sort(),
    )
    const params = new URLSearchParams(new URL(library.personalLink).hash.slice(1))
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/auth/access',
          headers,
          payload: { id: params.get('id'), token: params.get('acesso') },
        })
      ).json(),
    ).toEqual({ authenticated: true })
    for (const asset of assets) {
      expect(
        (await app.inject({ url: `/api/library/assets/${asset.id}/view`, headers })).statusCode,
      ).toBe(200)
      expect(
        (await app.inject({ url: `/api/library/assets/${asset.id}/download`, headers })).statusCode,
      ).toBe(200)
    }
    expect(
      (await app.inject({ url: `/api/library/assets/${locked.id}/view`, headers })).statusCode,
    ).toBe(403)
    expect(
      (await app.inject({ url: `/api/library/assets/${locked.id}/download`, headers })).statusCode,
    ).toBe(403)
    const duplicate = await db.libraryAsset.create({
      data: {
        ...locked,
        id: randomUUID(),
        title: 'Outra versão de Perfect',
        songTitle: 'Perfect',
        artist: 'Ed Sheeran',
        storageKey: `private/${randomUUID()}.pdf`,
      },
    })
    expect(
      (await app.inject({ url: `/api/library/assets/${duplicate.id}/view`, headers })).statusCode,
    ).toBe(403)
  })
  it('bloqueia todas as operações de setlist, inclusive rascunhos vazios', async () => {
    await prepareFree()
    await signup()
    for (const method of ['GET', 'POST', 'PUT', 'DELETE'] as const) {
      const response = await app.inject({
        method,
        url: `/api/library/setlists${method === 'PUT' || method === 'DELETE' ? `/${randomUUID()}` : ''}`,
        headers,
        ...(['POST', 'PUT'].includes(method)
          ? { payload: { title: '', songs: [], status: 'draft' } }
          : {}),
      })
      expect(response.statusCode).toBe(403)
      expect(response.json().code).toBe('SETLISTS_NOT_INCLUDED')
    }
    expect(await db.customSetlist.count()).toBe(0)
  })
  it('repete o cadastro sem duplicar acesso, fila ou link e permite reenviar pelo login', async () => {
    await prepareFree()
    await Promise.all([signup(), signup()])
    expect(await db.libraryFreeAccess.count()).toBe(1)
    expect(await db.libraryAccessLink.count()).toBe(1)
    expect(await db.job.count({ where: { kind: 'FREE_ACCESS_EMAIL' } })).toBe(1)
    await service.runJobs()
    const personal = (await app.inject({ url: '/api/library', headers })).json().personalLink
    await signup()
    expect(providers.sendLogin).toHaveBeenLastCalledWith(
      buyerEmail,
      personal,
      expect.stringContaining('free-resend/'),
      true,
    )
    expect(
      (await app.inject({ method: 'POST', url: '/api/auth/link', payload: { email: buyerEmail } }))
        .statusCode,
    ).toBe(202)
    expect(providers.sendLogin).toHaveBeenLastCalledWith(
      buyerEmail,
      personal,
      expect.stringContaining('login/'),
      true,
    )
  })
  it('preserva o acesso quando o envio falha e repete a entrega com a mesma chave', async () => {
    await prepareFree()
    await signup()
    vi.mocked(providers.sendLogin).mockRejectedValueOnce(new Error('Email unavailable'))
    await service.runJobs()
    const access = await db.libraryFreeAccess.findUniqueOrThrow({ where: { userId } })
    expect(access.emailSentAt).toBeNull()
    expect((await app.inject({ url: '/api/library', headers })).json().assets).toHaveLength(6)
    await db.job.updateMany({
      where: { kind: 'FREE_ACCESS_EMAIL' },
      data: { availableAt: new Date(0) },
    })
    await service.runJobs()
    expect(providers.sendLogin).toHaveBeenCalledTimes(2)
    expect(vi.mocked(providers.sendLogin).mock.calls[0]).toEqual(
      vi.mocked(providers.sendLogin).mock.calls[1],
    )
    expect(
      (await db.libraryFreeAccess.findUniqueOrThrow({ where: { userId } })).emailSentAt,
    ).not.toBeNull()
  })
  it('não amplia direitos de outra conta e não reativa o teste revogado', async () => {
    const { assets } = await prepareFree()
    await signup()
    const other = { id: randomUUID(), email: 'another@example.test' }
    await db.user.create({ data: other })
    vi.mocked(providers.authenticate).mockResolvedValueOnce(other)
    expect(
      (await app.inject({ url: `/api/library/assets/${assets[0]!.id}/view`, headers })).statusCode,
    ).toBe(403)
    const personal = (await app.inject({ url: '/api/library', headers })).json().personalLink
    await db.libraryFreeAccess.update({ where: { userId }, data: { revokedAt: new Date() } })
    await signup()
    await service.runJobs()
    expect(providers.sendLogin).not.toHaveBeenCalled()
    expect((await app.inject({ url: '/api/library', headers })).json().assets).toHaveLength(0)
    const params = new URLSearchParams(new URL(personal).hash.slice(1))
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/auth/access',
          payload: { id: params.get('id'), token: params.get('acesso') },
        })
      ).statusCode,
    ).toBe(403)
  })
  it('mantém os direitos de quem já possui um plano pago', async () => {
    const { locked } = await prepareFree()
    const { order } = await checkout('library-violin-scores')
    vi.mocked(providers.getOrder).mockResolvedValue(remote(order!))
    await service.reconcile(order!.providerOrderId!)
    await service.runJobs()
    await signup()
    await service.runJobs()
    const library = (await app.inject({ url: '/api/library', headers })).json()
    expect(library).toMatchObject({ freeAccess: false, accessMode: 'basic', setlistLimit: 10 })
    expect(library.assets.some((asset: { id: string }) => asset.id === locked.id)).toBe(true)
    expect((await app.inject({ url: '/api/library/setlists', headers })).statusCode).toBe(200)
  })
  it('recusa dados extras ou e-mail inválido e não promete um teste sem os materiais configurados', async () => {
    for (const payload of [
      { email: 'invalid' },
      { email: buyerEmail, productId: 'library-complete' },
      { email: buyerEmail, assets: [] },
    ])
      expect((await signup(payload)).statusCode).toBe(400)
    expect(await db.libraryFreeAccess.count()).toBe(0)
    expect((await signup()).statusCode).toBe(503)
    expect(await db.libraryFreeAccess.count()).toBe(0)
  })
  it('o e-mail do teste explica o limite sem informar uma compra ou cobrança', () => {
    const message = freeAccessEmail(
      'https://example.test/biblioteca#personal',
      'support@example.test',
    )
    expect(message.text).toContain('2 partituras com playback')
    expect(message.text).toContain('2 guiadas')
    expect(message.html).toContain('Seu acesso grátis está pronto.')
    expect(message.text).not.toMatch(/compra confirmada/i)
  })
})

describe('checkout e persistência real em PostgreSQL', () => {
  it('exige e-mail de entrega válido antes de criar a cobrança', async () => {
    for (const email of [undefined, '', 'XXXXXXXXXXX']) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/checkout',
        headers: { 'idempotency-key': randomUUID(), 'x-checkout-token': 'a'.repeat(64) },
        payload: { productId: 'library-violin', email },
      })
      expect(response.statusCode).toBe(400)
    }
    expect(await db.order.count()).toBe(0)
    expect(providers.createOrder).not.toHaveBeenCalled()
  })
  it('preserva o destinatário na tentativa e impede trocar o e-mail de um pedido', async () => {
    const first = await checkout(
      'library-violin',
      randomUUID(),
      'a'.repeat(64),
      ' Buyer@Example.Test ',
    )
    expect(first.order?.deliveryEmail).toBe(buyerEmail)
    expect(providers.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ email: buyerEmail }),
    )
    const changed = await checkout('library-violin', first.key, first.token, 'other@example.test')
    expect(changed.response.statusCode).toBe(409)
    expect(
      (await db.order.findUniqueOrThrow({ where: { id: first.order!.id } })).deliveryEmail,
    ).toBe(buyerEmail)
  })
  it('libera compra Pix liquidada sem payer na Order usando o e-mail informado no checkout', async () => {
    const { order } = await checkout()
    const approved = remote(order!)
    delete approved.payer
    vi.mocked(providers.getOrder).mockResolvedValue(approved)
    await notify(order!.providerOrderId!)
    await service.runJobs()
    const updated = await db.order.findUniqueOrThrow({ where: { id: order!.id } })
    expect(updated.status).toBe('APPROVED')
    expect(updated.emailSentAt).not.toBeNull()
    expect(updated.buyerEmail).toBeNull()
    expect(providers.createLogin).toHaveBeenCalledWith(buyerEmail)
    expect(providers.sendConfirmation).toHaveBeenCalledWith(
      buyerEmail,
      order!.productName,
      expect.stringContaining('/biblioteca#id='),
      `purchase/${order!.id}`,
    )
    expect(await db.entitlement.count({ where: { orderId: order!.id } })).toBe(1)
    await service.reconcile(order!.providerOrderId!)
    await service.runJobs()
    expect(providers.sendConfirmation).toHaveBeenCalledTimes(1)
  })
  it('mantém confirmação financeira sem inventar destinatário em pedido antigo sem e-mail', async () => {
    const { order } = await checkout()
    await db.order.update({ where: { id: order!.id }, data: { deliveryEmail: null } })
    const approved = remote(order!)
    delete approved.payer
    vi.mocked(providers.getOrder).mockResolvedValue(approved)
    await service.reconcile(order!.providerOrderId!)
    await expect(service.fulfill(order!.id)).rejects.toThrow('BUYER_EMAIL_MISSING')
    expect((await db.order.findUniqueOrThrow({ where: { id: order!.id } })).status).toBe('APPROVED')
    expect(await db.entitlement.count()).toBe(0)
    expect(providers.sendConfirmation).not.toHaveBeenCalled()
  })
  it('usa preço do banco, cria um pedido e reaproveita a mesma tentativa concorrente', async () => {
    await db.product.update({ where: { id: 'library-violin' }, data: { priceCents: 1990 } })
    const key = randomUUID()
    const results = await Promise.all([
      checkout('library-violin', key),
      checkout('library-violin', key),
    ])
    expect(results.map((r) => r.response.statusCode)).toEqual([201, 201])
    expect(await db.order.count()).toBe(1)
    expect(providers.createOrder).toHaveBeenCalledTimes(1)
    expect(providers.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ priceCents: 1990 }),
    )
    expect(results[0].response.json().checkoutUrl).toMatch(
      /^https:\/\/www.mercadopago.com.br\/checkout\//,
    )
  })
  it('rejeita preço enviado pelo cliente e não cria pedido', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/checkout',
      payload: { productId: 'library-violin', price: 0.01 },
    })
    expect(res.statusCode).toBe(400)
    expect(await db.order.count()).toBe(0)
  })
  it('bloqueia produto indisponível e checkout desabilitado', async () => {
    await db.product.update({ where: { id: 'library-violin' }, data: { available: false } })
    expect((await checkout()).response.statusCode).toBe(409)
    config.CHECKOUT_ENABLED = false
    expect((await checkout('library-complete')).response.statusCode).toBe(503)
    expect(providers.createOrder).not.toHaveBeenCalled()
  })
  it('mantém pedido pendente se o provedor falha e permite repetir a mesma tentativa', async () => {
    vi.mocked(providers.createOrder).mockRejectedValueOnce(new Error('network error with secret'))
    const first = await checkout()
    expect(first.response.statusCode).toBe(503)
    expect(first.response.body).not.toContain('secret')
    expect(first.order?.status).toBe('PENDING')
    expect((await checkout('library-violin', first.key, first.token)).response.statusCode).toBe(201)
    expect(await db.order.count()).toBe(1)
  })
  it('não permite consultar pedido sem seu token e ignora status da URL', async () => {
    const { order } = await checkout()
    const denied = await app.inject({
      url: `/api/orders/${order!.id}`,
      headers: { 'x-checkout-token': 'b'.repeat(64) },
    })
    expect(denied.statusCode).toBe(404)
    const actual = await app.inject({
      url: `/api/orders/${order!.id}?status=approved`,
      headers: { 'x-checkout-token': 'a'.repeat(64) },
    })
    expect(actual.json()).toMatchObject({
      status: 'PENDING',
      accessReady: false,
      personalLink: null,
    })
    expect(actual.json()).toMatchObject({
      priceCents: 1790,
      checkoutUrl: expect.stringContaining('https://www.mercadopago.com.br/checkout/'),
    })
    expect(actual.body).not.toContain('buyerEmail')
  })
})

describe('webhooks, confirmação e liberação', () => {
  it('deduplica a mesma entrega persistida antes e depois do processamento', async () => {
    const { order } = await checkout()
    vi.mocked(providers.getOrder).mockResolvedValue(remote(order!))
    await service.receiveWebhook(order!.providerOrderId!, 'same-signed-delivery')
    await service.receiveWebhook(order!.providerOrderId!, 'same-signed-delivery')
    await service.runJobs()
    await service.receiveWebhook(order!.providerOrderId!, 'same-signed-delivery')
    await service.runJobs()
    expect(await db.webhookEvent.count()).toBe(1)
    expect(await db.entitlement.count()).toBe(1)
    expect(providers.sendConfirmation).toHaveBeenCalledTimes(1)
  })
  it.each([
    ['created', '', 'PENDING'],
    ['processed', '', 'PENDING'],
    ['processing', 'in_process', 'PENDING'],
    ['failed', 'rejected_by_issuer', 'REJECTED'],
    ['canceled', 'canceled', 'CANCELED'],
  ])('processa %s sem conceder acesso', async (status, detail, expected) => {
    const { order } = await checkout()
    vi.mocked(providers.getOrder).mockResolvedValue(remote(order!, status, detail))
    expect((await notify(order!.providerOrderId!)).statusCode).toBe(200)
    await service.runJobs()
    expect((await db.order.findUniqueOrThrow({ where: { id: order!.id } })).status).toBe(expected)
    expect(await db.entitlement.count()).toBe(0)
    expect(providers.sendConfirmation).not.toHaveBeenCalled()
  })
  it('valida a assinatura antes de persistir ou consultar o provedor', async () => {
    const { order } = await checkout()
    expect((await notify(order!.providerOrderId!, randomUUID(), true)).statusCode).toBe(401)
    expect(await db.webhookEvent.count()).toBe(0)
    expect(providers.getOrder).not.toHaveBeenCalled()
  })
  it('rejeita troca do ID no corpo e usa exclusivamente o recurso assinado', async () => {
    const id = 'ORDTST123'
    const requestId = randomUUID(),
      ts = Date.now().toString()
    const digest = createHmac('sha256', config.MERCADO_PAGO_WEBHOOK_SECRET)
      .update(`id:${id.toLowerCase()};request-id:${requestId};ts:${ts};`)
      .digest('hex')
    const res = await app.inject({
      method: 'POST',
      url: `/api/webhooks/mercadopago?data.id=${id}`,
      headers: { 'x-request-id': requestId, 'x-signature': `ts=${ts},v1=${digest}` },
      payload: { type: 'order', data: { id: 'ORDTSTDIFFERENT' } },
    })
    expect(res.statusCode).toBe(400)
  })
  it('concede acesso e envia um único e-mail com notificações duplicadas e workers concorrentes', async () => {
    const { order } = await checkout()
    vi.mocked(providers.getOrder).mockResolvedValue(remote(order!))
    await Promise.all([notify(order!.providerOrderId!), notify(order!.providerOrderId!)])
    await Promise.all([service.runJobs(), service.runJobs()])
    await service.runJobs()
    expect(await db.entitlement.count()).toBe(1)
    expect(await db.payment.count()).toBe(1)
    expect(await db.user.count()).toBe(1)
    expect(providers.sendConfirmation).toHaveBeenCalledTimes(1)
    expect(providers.sendConfirmation).toHaveBeenCalledWith(
      buyerEmail,
      'Biblioteca de Violino',
      expect.stringContaining('/biblioteca#id='),
      `purchase/${order!.id}`,
    )
    const actual = await service.status(order!.id, 'a'.repeat(64))
    expect(actual).toMatchObject({ status: 'APPROVED', accessReady: true, emailSent: true })
    expect(actual.personalLink).toBe(vi.mocked(providers.sendConfirmation).mock.calls[0][2])
    const denied = await app.inject({
      url: `/api/orders/${order!.id}`,
      headers: { 'x-checkout-token': 'b'.repeat(64) },
    })
    expect(denied.statusCode).toBe(404)
    expect(denied.body).not.toContain('acesso=')
    expect(
      (await db.order.findUniqueOrThrow({ where: { id: order!.id } })).emailLinkCiphertext,
    ).toBeNull()
  })
  it.each(['amount', 'currency', 'product', 'seller', 'reference', 'paidAmount'])(
    'bloqueia confirmação incompatível: %s',
    async (field) => {
      const { order } = await checkout()
      const snapshot = remote(order!)
      if (field === 'amount') snapshot.total_amount = '0.01'
      if (field === 'currency') Object.assign(snapshot, { currency: 'USD' })
      if (field === 'product') snapshot.items[0].external_code = 'DIFFERENT'
      if (field === 'seller') snapshot.user_id = '999'
      if (field === 'reference') snapshot.external_reference = randomUUID()
      if (field === 'paidAmount') snapshot.total_paid_amount = '0.01'
      vi.mocked(providers.getOrder).mockResolvedValue(snapshot)
      await expect(service.reconcile(order!.providerOrderId!)).rejects.toThrow()
      expect(await db.entitlement.count()).toBe(0)
      expect((await db.order.findUniqueOrThrow({ where: { id: order!.id } })).status).toBe(
        'PENDING',
      )
    },
  )
  it('mantém acesso após falha de e-mail e faz nova tentativa com o mesmo link e chave', async () => {
    const { order } = await checkout()
    vi.mocked(providers.getOrder).mockResolvedValue(remote(order!))
    vi.mocked(providers.sendConfirmation).mockRejectedValueOnce(new Error('resend down'))
    await service.reconcile(order!.providerOrderId!)
    await service.runJobs()
    expect(await db.entitlement.count()).toBe(1)
    expect((await service.status(order!.id, 'a'.repeat(64))).emailSent).toBe(false)
    const pending = await db.order.findUniqueOrThrow({ where: { id: order!.id } })
    expect(pending.emailLinkCiphertext).not.toContain('verify?token=')
    await db.job.updateMany({ data: { availableAt: new Date(0) } })
    await service.runJobs()
    expect(providers.createLogin).toHaveBeenCalledTimes(1)
    expect(providers.sendConfirmation).toHaveBeenCalledTimes(2)
    expect(vi.mocked(providers.sendConfirmation).mock.calls[0]).toEqual(
      vi.mocked(providers.sendConfirmation).mock.calls[1],
    )
    expect((await service.status(order!.id, 'a'.repeat(64))).emailSent).toBe(true)
  })
  it('reutiliza conta existente para novos produtos', async () => {
    await db.user.create({ data: { id: userId, email: buyerEmail } })
    for (const product of ['library-violin', 'library-complete']) {
      const { order } = await checkout(product)
      vi.mocked(providers.getOrder).mockResolvedValue(remote(order!))
      await service.reconcile(order!.providerOrderId!)
      await service.runJobs()
    }
    expect(await db.user.count()).toBe(1)
    expect(await db.entitlement.count({ where: { userId } })).toBe(2)
    const purchaseLinks = vi.mocked(providers.sendConfirmation).mock.calls.map((call) => call[2])
    expect(purchaseLinks[0]).toBe(purchaseLinks[1])
    await app.inject({ method: 'POST', url: '/api/auth/link', payload: { email: buyerEmail } })
    expect(providers.sendLogin).toHaveBeenCalledWith(
      buyerEmail,
      purchaseLinks[0],
      expect.any(String),
    )
  })
  it.each([
    ['refunded', 'refunded'],
    ['processed', 'partially_refunded'],
    ['charged_back', 'charged_back'],
  ])('revoga o acesso após %s/%s e não reativa com evento antigo', async (status, detail) => {
    const { order } = await checkout()
    const approved = remote(order!)
    vi.mocked(providers.getOrder).mockResolvedValue(approved)
    await service.reconcile(order!.providerOrderId!)
    await service.runJobs()
    const refund = {
      ...remote(order!, status, detail),
      last_updated_date: new Date(Date.now() + 1000).toISOString(),
    }
    vi.mocked(providers.getOrder).mockResolvedValue(refund)
    await service.reconcile(order!.providerOrderId!)
    expect((await db.entitlement.findFirstOrThrow()).revokedAt).not.toBeNull()
    vi.mocked(providers.getOrder).mockResolvedValue(approved)
    await service.reconcile(order!.providerOrderId!)
    expect((await service.status(order!.id, 'a'.repeat(64))).accessReady).toBe(false)
    expect((await service.status(order!.id, 'a'.repeat(64))).personalLink).toBeNull()
    const library = await app.inject({
      url: '/api/library',
      headers: { authorization: 'Bearer valid-test-session' },
    })
    expect(library.json().products).toEqual([])
  })
  it('protege download e visualização, filtra materiais e aplica revogação', async () => {
    const { order } = await checkout()
    vi.mocked(providers.getOrder).mockResolvedValue(remote(order!))
    await service.reconcile(order!.providerOrderId!)
    await service.runJobs()
    const violin = await db.libraryAsset.create({
      data: {
        title: 'Partitura',
        songTitle: 'Fix You',
        artist: 'Coldplay',
        style: 'Pop internacional',
        instrument: 'violin',
        kind: 'score',
        storageKey: 'violin/test.pdf',
      },
    })
    const cello = await db.libraryAsset.create({
      data: {
        title: 'Outra partitura',
        instrument: 'cello',
        kind: 'score',
        storageKey: 'cello/test.pdf',
      },
    })
    const headers = { authorization: 'Bearer valid-test-session' }
    expect((await app.inject({ url: '/api/library' })).statusCode).toBe(401)
    const library = await app.inject({ url: '/api/library', headers })
    expect(library.json().assets).toEqual([
      {
        id: violin.id,
        title: 'Partitura',
        songTitle: 'Fix You',
        artist: 'Coldplay',
        style: 'Pop internacional',
        instrument: 'violin',
        kind: 'score',
        format: 'pdf',
      },
    ])
    expect(library.body).not.toContain('storageKey')
    for (const action of ['download', 'view']) {
      expect(
        (await app.inject({ url: `/api/library/assets/${violin.id}/${action}` })).statusCode,
      ).toBe(401)
      expect(
        (await app.inject({ url: `/api/library/assets/${cello.id}/${action}`, headers }))
          .statusCode,
      ).toBe(403)
      expect(
        (await app.inject({ url: `/api/library/assets/${violin.id}/${action}`, headers }))
          .statusCode,
      ).toBe(200)
    }
    expect(providers.signedView).toHaveBeenCalledWith('violin/test.pdf')
    expect(
      (await app.inject({ url: `/api/library/assets/${violin.id}/view`, headers })).statusCode,
    ).toBe(200)
    expect(providers.signedView).toHaveBeenCalledTimes(1)
    expect(
      (await app.inject({ url: `/api/library/assets/${violin.id}/view?refresh=1`, headers }))
        .statusCode,
    ).toBe(200)
    expect(providers.signedView).toHaveBeenCalledTimes(2)
    vi.mocked(providers.getOrder).mockResolvedValue(remote(order!, 'refunded', 'refunded'))
    await service.reconcile(order!.providerOrderId!)
    expect(
      (await app.inject({ url: `/api/library/assets/${violin.id}/download`, headers })).statusCode,
    ).toBe(403)
    expect(
      (await app.inject({ url: `/api/library/assets/${violin.id}/view`, headers })).statusCode,
    ).toBe(403)
    expect(providers.signedView).toHaveBeenCalledTimes(2)
  })
  it('não regride um aprovado para pendente com notificação fora de ordem', async () => {
    const { order } = await checkout()
    vi.mocked(providers.getOrder).mockResolvedValue(remote(order!))
    await service.reconcile(order!.providerOrderId!)
    vi.mocked(providers.getOrder).mockResolvedValue({
      ...remote(order!, 'processing', 'in_process'),
      last_updated_date: new Date(Date.now() + 1000).toISOString(),
    })
    await service.reconcile(order!.providerOrderId!)
    expect((await service.status(order!.id, 'a'.repeat(64))).status).toBe('APPROVED')
  })
  it('retorna a mesma resposta de login para e-mail desconhecido', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/link',
      payload: { email: 'unknown@example.test' },
    })
    expect(res.statusCode).toBe(202)
    expect(providers.createLogin).not.toHaveBeenCalled()
  })
  it('mantém um link fixo por pessoa, separa os segredos e aceita visitas repetidas', async () => {
    await db.user.create({ data: { id: userId, email: buyerEmail } })
    await db.libraryPreviewAccess.create({
      data: { userId, instrument: 'violin', expiresAt: new Date(Date.now() + 3600000) },
    })
    const links = await Promise.all(
      Array.from({ length: 4 }, () =>
        personalLibraryLink(db, userId, config.FRONTEND_URL, config.EMAIL_LINK_ENCRYPTION_KEY),
      ),
    )
    expect(new Set(links).size).toBe(1)
    const params = new URLSearchParams(new URL(links[0]).hash.slice(1))
    const id = params.get('id')!,
      token = params.get('acesso')!
    expect(token).toMatch(/^[a-f0-9]{64}$/)
    expect(id).not.toBe(userId)
    const stored = await db.libraryAccessLink.findUniqueOrThrow({ where: { userId } })
    expect(stored.secretHash).not.toBe(token)
    expect(stored.secretCiphertext).not.toContain(token)
    const other = await db.user.create({ data: { id: randomUUID(), email: 'other@example.test' } })
    const otherLink = await personalLibraryLink(
      db,
      other.id,
      config.FRONTEND_URL,
      config.EMAIL_LINK_ENCRYPTION_KEY,
    )
    const otherParams = new URLSearchParams(new URL(otherLink).hash.slice(1))
    expect(otherParams.get('id')).not.toBe(id)
    expect(otherParams.get('acesso')).not.toBe(token)
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/auth/access',
          payload: { id, token: otherParams.get('acesso') },
        })
      ).statusCode,
    ).toBe(403)
    expect(
      (await app.inject({ method: 'POST', url: '/api/auth/access', payload: { id } })).statusCode,
    ).toBe(400)
    expect(providers.createLogin).not.toHaveBeenCalled()
    for (let visit = 0; visit < 2; visit++) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/auth/access',
        payload: { id, token },
      })
      expect(response.statusCode).toBe(200)
      expect(response.json()).toEqual({
        url: 'https://auth.example.test/verify?token=secret-local-test',
      })
      expect(response.headers['cache-control']).toBe('no-store')
    }
    const created = vi.mocked(providers.createLogin).mock.calls.length
    const headers = { authorization: 'Bearer valid-test-session' }
    const reused = await app.inject({
      method: 'POST',
      url: '/api/auth/access',
      payload: { id, token },
      headers,
    })
    expect(reused.json()).toEqual({ authenticated: true })
    expect(providers.createLogin).toHaveBeenCalledTimes(created)
    vi.mocked(providers.authenticate).mockResolvedValueOnce({ id: other.id, email: other.email })
    const switched = await app.inject({
      method: 'POST',
      url: '/api/auth/access',
      payload: { id, token },
      headers,
    })
    expect(switched.json()).toHaveProperty('url')
    expect(switched.json()).not.toHaveProperty('authenticated')
    expect(providers.createLogin).toHaveBeenCalledTimes(created + 1)
    expect(await db.order.count()).toBe(0)
    expect(providers.sendLogin).not.toHaveBeenCalled()
    const rotated = await personalLibraryLink(
      db,
      userId,
      config.FRONTEND_URL,
      config.EMAIL_LINK_ENCRYPTION_KEY,
      true,
    )
    const rotatedParams = new URLSearchParams(new URL(rotated).hash.slice(1))
    expect(rotatedParams.get('id')).toBe(id)
    expect(rotatedParams.get('acesso')).not.toBe(token)
    expect(
      (await app.inject({ method: 'POST', url: '/api/auth/access', payload: { id, token } }))
        .statusCode,
    ).toBe(403)
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/auth/access',
          payload: { id, token: rotatedParams.get('acesso') },
          headers,
        })
      ).statusCode,
    ).toBe(200)
    await db.libraryPreviewAccess.updateMany({ where: { userId }, data: { revokedAt: new Date() } })
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/auth/access',
          payload: { id, token: rotatedParams.get('acesso') },
          headers,
        })
      ).statusCode,
    ).toBe(403)
  })
  it('permite acesso de teste somente à pessoa e ao instrumento liberados, sem compras', async () => {
    await db.user.create({ data: { id: userId, email: buyerEmail } })
    await db.libraryPreviewAccess.create({
      data: {
        userId,
        instrument: 'violin',
        expiresAt: new Date(Date.now() + 3600000),
      },
    })
    const own = await db.libraryAsset.create({
      data: {
        title: 'Fix You',
        instrument: 'violin',
        kind: 'score',
        storageKey: 'violin/fix-you.png',
      },
    })
    const other = await db.libraryAsset.create({
      data: {
        title: 'Outra partitura',
        instrument: 'cello',
        kind: 'score',
        storageKey: 'cello/test.pdf',
      },
    })
    const headers = { authorization: 'Bearer valid-test-session' }
    const library = await app.inject({ url: '/api/library', headers })
    expect(library.statusCode).toBe(200)
    expect(library.json().assets.map((asset: { id: string }) => asset.id)).toEqual([own.id])
    expect(library.json().previewAccess).toEqual([
      { instrument: 'violin', expiresAt: expect.any(String) },
    ])
    expect(library.json().products).toEqual([])
    for (const action of ['view', 'download']) {
      expect(
        (await app.inject({ url: `/api/library/assets/${own.id}/${action}`, headers })).statusCode,
      ).toBe(200)
      expect(
        (await app.inject({ url: `/api/library/assets/${other.id}/${action}`, headers }))
          .statusCode,
      ).toBe(403)
      expect(
        (await app.inject({ url: `/api/library/assets/${own.id}/${action}` })).statusCode,
      ).toBe(401)
    }
    vi.mocked(providers.authenticate).mockResolvedValueOnce({
      id: randomUUID(),
      email: 'someone@example.test',
    })
    expect(
      (await app.inject({ url: `/api/library/assets/${own.id}/view`, headers })).statusCode,
    ).toBe(403)
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/link',
      payload: { email: buyerEmail },
    })
    expect(login.statusCode).toBe(202)
    expect(providers.sendLogin).toHaveBeenCalledWith(
      buyerEmail,
      expect.any(String),
      expect.stringMatching(/^login\//),
    )
    expect(await db.order.count()).toBe(0)
    expect(await db.entitlement.count()).toBe(0)
    expect(providers.sendConfirmation).not.toHaveBeenCalled()
  })
  it.each(['expired', 'revoked'])(
    'nega biblioteca, arquivos e envio de link após acesso de teste %s',
    async (state) => {
      await db.user.create({ data: { id: userId, email: buyerEmail } })
      await db.libraryPreviewAccess.create({
        data: {
          userId,
          instrument: 'violin',
          createdAt: new Date(Date.now() - 7200000),
          expiresAt: new Date(Date.now() + (state === 'expired' ? -60000 : 3600000)),
          revokedAt: state === 'revoked' ? new Date() : null,
        },
      })
      const asset = await db.libraryAsset.create({
        data: {
          title: 'Teste',
          instrument: 'violin',
          kind: 'score',
          storageKey: 'violin/test.png',
        },
      })
      const headers = { authorization: 'Bearer valid-test-session' }
      const library = await app.inject({ url: '/api/library', headers })
      expect(library.json().assets).toEqual([])
      expect(library.json().previewAccess).toEqual([])
      expect(
        (await app.inject({ url: `/api/library/assets/${asset.id}/view`, headers })).statusCode,
      ).toBe(403)
      expect(
        (await app.inject({ url: `/api/library/assets/${asset.id}/download`, headers })).statusCode,
      ).toBe(403)
      await app.inject({ method: 'POST', url: '/api/auth/link', payload: { email: buyerEmail } })
      expect(providers.createLogin).not.toHaveBeenCalled()
      expect(providers.signedView).not.toHaveBeenCalled()
      expect(providers.signedDownload).not.toHaveBeenCalled()
    },
  )
  it('isola acessos combinados e revalida expiração e pagamento em cada consulta', async () => {
    const otherId = randomUUID()
    await db.user.createMany({
      data: [
        { id: userId, email: buyerEmail },
        { id: otherId, email: 'other@example.test' },
      ],
    })
    async function grant(accountId: string, productId: string) {
      const product = await db.product.findUniqueOrThrow({ where: { id: productId } })
      return db.order.create({
        data: {
          idempotencyKey: randomUUID(),
          statusTokenHash: 'unused-test-token',
          userId: accountId,
          productId,
          productCode: product.code,
          productName: product.name,
          priceCents: product.priceCents,
          currency: product.currency,
          status: 'APPROVED',
          entitlement: { create: { userId: accountId, productId } },
        },
      })
    }
    const [first, duplicate] = await Promise.all([
      grant(userId, 'library-violin-scores'),
      grant(userId, 'library-violin-scores'),
      grant(otherId, 'library-complete'),
    ])
    await db.libraryPreviewAccess.create({
      data: {
        userId,
        instrument: 'cello',
        createdAt: new Date(Date.now() - 3600000),
        expiresAt: new Date(Date.now() + 3600000),
      },
    })
    const score = await db.libraryAsset.create({
      data: { title: 'Z score', instrument: 'violin', kind: 'score', storageKey: 'violin/z.pdf' },
    })
    const preview = await db.libraryAsset.create({
      data: { title: 'A preview', instrument: 'cello', kind: 'audio', storageKey: 'cello/a.mp3' },
    })
    const excluded = await db.libraryAsset.create({
      data: { title: 'Video', instrument: 'violin', kind: 'video', storageKey: 'violin/v.mp4' },
    })
    const headers = { authorization: 'Bearer valid-test-session' }
    const response = await app.inject({ url: '/api/library', headers })
    expect(response.headers['server-timing']).toMatch(/^auth;dur=\d+\.\d, database;dur=\d+\.\d/)
    const library = response.json()
    expect(library.assets.map((asset: { id: string }) => asset.id)).toEqual([preview.id, score.id])
    expect(library.products).toEqual([
      { id: 'library-violin-scores', name: 'Violino · Partituras' },
    ])
    expect(library.setlistLimit).toBe(42)
    expect(JSON.stringify(library)).not.toMatch(/storageKey|secretCiphertext|secretHash|accessType/)
    const link = new URLSearchParams(new URL(library.personalLink).hash.slice(1))
    const payload = { id: link.get('id'), token: link.get('acesso') }
    expect(
      (await app.inject({ method: 'POST', url: '/api/auth/access', payload, headers })).statusCode,
    ).toBe(200)
    expect(
      (await app.inject({ url: `/api/library/assets/${preview.id}/view`, headers })).statusCode,
    ).toBe(200)
    for (const action of ['view', 'download']) {
      expect(
        (await app.inject({ url: `/api/library/assets/${excluded.id}/${action}`, headers }))
          .statusCode,
      ).toBe(403)
      expect(
        (await app.inject({ url: `/api/library/assets/${randomUUID()}/${action}`, headers }))
          .statusCode,
      ).toBe(404)
    }
    await db.libraryPreviewAccess.updateMany({
      where: { userId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    })
    const basic = (await app.inject({ url: '/api/library', headers })).json()
    expect(basic.assets.map((asset: { id: string }) => asset.id)).toEqual([score.id])
    expect(basic.setlistLimit).toBe(10)
    expect(basic.personalLink).toBe(library.personalLink)
    expect(
      (await app.inject({ url: `/api/library/assets/${preview.id}/view`, headers })).statusCode,
    ).toBe(403)
    // Payment state must be checked even if an entitlement has not been revoked yet.
    await db.order.updateMany({
      where: { id: { in: [first.id, duplicate.id] } },
      data: { status: 'REFUNDED' },
    })
    const empty = (await app.inject({ url: '/api/library', headers })).json()
    expect(empty.assets).toEqual([])
    expect(empty.products).toEqual([])
    expect(empty.personalLink).toBeNull()
    expect(
      (await app.inject({ method: 'POST', url: '/api/auth/access', payload, headers })).statusCode,
    ).toBe(403)
    expect(
      (await app.inject({ url: `/api/library/assets/${score.id}/view`, headers })).statusCode,
    ).toBe(403)
  })
  it('escapa conteúdo no template de confirmação', () => {
    const email = confirmationEmail(
      '<img src=x onerror=alert(1)>',
      'https://auth.example.test/?a=1&b=2',
      'support@example.test',
    )
    expect(email.html).not.toContain('<img')
    expect(email.html).toContain('Acessar minha biblioteca')
    expect(email.text).toContain('https://auth.example.test/')
  })
})

describe('oferta exclusiva de violino', () => {
  it.each([
    { productId: 'library-violin-scores', priceCents: 1290, phase: 'launch' },
    { productId: violinLaunch.productId, priceCents: 2790, phase: 'launch' },
    { productId: violinLaunch.productId, priceCents: 4990, phase: 'regular' },
  ])(
    'envia $priceCents centavos ao pagamento para $productId na fase $phase',
    async ({ productId, priceCents, phase }) => {
      // Keep app/database clocks aligned for order expiry; vary the campaign window.
      const originalWindow = { startsAt: violinLaunch.startsAt, endsAt: violinLaunch.endsAt }
      const now = Date.now()
      Object.assign(violinLaunch, {
        startsAt: new Date(now - 86400000).toISOString(),
        endsAt: new Date(now + (phase === 'launch' ? 86400000 : -1000)).toISOString(),
      })
      try {
        const key = randomUUID()
        const response = await app.inject({
          method: 'POST',
          url: '/api/checkout',
          headers: { 'idempotency-key': key, 'x-checkout-token': 'a'.repeat(64) },
          payload: { productId, email: buyerEmail, expectedPriceCents: priceCents },
        })
        expect(response.statusCode).toBe(201)
        expect(await db.order.findUnique({ where: { idempotencyKey: key } })).toMatchObject({
          productId,
          priceCents,
        })
        expect(providers.createOrder).toHaveBeenCalledWith(
          expect.objectContaining({ priceCents, email: buyerEmail }),
        )
      } finally {
        Object.assign(violinLaunch, originalWindow)
      }
    },
  )

  it('publica somente os dois planos atuais com seus preços e permissões', async () => {
    const result = await app.inject({ url: '/api/products' })
    expect(result.statusCode).toBe(200)
    expect(result.json().products).toHaveLength(2)
    for (const offer of violinOffers) {
      expect(result.json().products).toContainEqual(
        expect.objectContaining({
          id: offer.id,
          priceCents: violinPriceCents(offer.id, offer.priceCents),
          instrument: 'violin',
          accessType: offer.accessType,
        }),
      )
    }
  })

  it.each(violinOffers)(
    'respeita a permissão de $name na listagem, visualização e download',
    async (offer) => {
      const { order } = await checkout(offer.id)
      expect(order?.priceCents).toBe(violinPriceCents(offer.id, offer.priceCents))
      vi.mocked(providers.getOrder).mockResolvedValue(remote(order!))
      await service.reconcile(order!.providerOrderId!)
      await service.runJobs()
      const score = await db.libraryAsset.create({
        data: {
          title: 'Partitura violino',
          instrument: 'violin',
          kind: 'score',
          storageKey: 'violin/piece.pdf',
        },
      })
      const audio = await db.libraryAsset.create({
        data: {
          title: 'Playback violino',
          instrument: 'violin',
          kind: 'audio',
          storageKey: 'violin/piece.mp3',
        },
      })
      const video = await db.libraryAsset.create({
        data: {
          title: 'Partitura guiada violino',
          instrument: 'violin',
          kind: 'video',
          storageKey: 'violin/guided-scores/piece.mp4',
        },
      })
      const other = await db.libraryAsset.create({
        data: {
          title: 'Partitura cello',
          instrument: 'cello',
          kind: 'score',
          storageKey: 'cello/piece.pdf',
        },
      })
      const headers = { authorization: 'Bearer valid-test-session' }
      const library = await app.inject({ url: '/api/library', headers })
      const ids = library.json().assets.map((asset: { id: string }) => asset.id)
      expect(library.json().setlistLimit).toBe(offer.accessType === 'SCORES' ? 10 : 42)
      expect(ids).toContain(score.id)
      expect(ids.includes(video.id)).toBe(offer.accessType === 'INSTRUMENT')
      if (offer.accessType === 'INSTRUMENT')
        expect(
          library.json().assets.find((asset: { id: string }) => asset.id === video.id).format,
        ).toBe('mp4')
      expect(ids).not.toContain(other.id)
      expect(ids.includes(audio.id)).toBe(offer.accessType === 'INSTRUMENT')
      for (const action of ['view', 'download']) {
        expect(
          (await app.inject({ url: `/api/library/assets/${video.id}/${action}`, headers }))
            .statusCode,
        ).toBe(offer.accessType === 'SCORES' ? 403 : 200)
        expect(
          (await app.inject({ url: `/api/library/assets/${score.id}/${action}`, headers }))
            .statusCode,
        ).toBe(200)
        expect(
          (await app.inject({ url: `/api/library/assets/${audio.id}/${action}`, headers }))
            .statusCode,
        ).toBe(offer.accessType === 'SCORES' ? 403 : 200)
        expect(
          (await app.inject({ url: `/api/library/assets/${other.id}/${action}`, headers }))
            .statusCode,
        ).toBe(403)
      }
    },
  )
})

describe('upgrade autenticado da biblioteca', () => {
  const headers = { authorization: 'Bearer valid-test-session' }
  async function basicPurchase() {
    const { order } = await checkout('library-violin-scores')
    vi.mocked(providers.getOrder).mockResolvedValue(remote(order!))
    await service.reconcile(order!.providerOrderId!)
    await service.runJobs()
    return order!
  }
  async function requestUpgrade(
    price: number,
    key = randomUUID(),
    token = 'b'.repeat(64),
    extra = {},
  ) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/library/upgrade',
      headers: { ...headers, 'idempotency-key': key, 'x-checkout-token': token },
      payload: { expectedPriceCents: price, ...extra },
    })
    return {
      response,
      key,
      token,
      order: await db.order.findUnique({ where: { idempotencyKey: key } }),
    }
  }
  it('calcula a diferença no servidor e libera o Completo no mesmo link após pagamento', async () => {
    const basic = await basicPurchase()
    const audio = await db.libraryAsset.create({
      data: {
        title: 'Playback de teste',
        songTitle: 'Fix You',
        instrument: 'violin',
        kind: 'audio',
        storageKey: 'violin/upgrade-test.mp3',
      },
    })
    expect(
      (await app.inject({ url: `/api/library/assets/${audio.id}/view`, headers })).statusCode,
    ).toBe(403)
    const before = (await app.inject({ url: '/api/library', headers })).json()
    const quote = await app.inject({ url: '/api/library/upgrade', headers })
    const price = violinPriceCents('library-violin-playbacks', 2790)
    expect(quote.json()).toMatchObject({
      alreadyComplete: false,
      completePriceCents: price,
      creditCents: basic.priceCents,
      priceCents: price - basic.priceCents,
      email: buyerEmail,
    })
    const upgrade = await requestUpgrade(price - basic.priceCents)
    expect(upgrade.response.statusCode).toBe(201)
    expect(upgrade.order).toMatchObject({
      userId,
      deliveryEmail: buyerEmail,
      upgradeFromOrderId: basic.id,
      priceCents: price - basic.priceCents,
      productId: 'library-violin-playbacks',
    })
    expect((await app.inject({ url: '/api/library', headers })).json().setlistLimit).toBe(10)
    const pending = (await app.inject({ url: '/api/library/upgrade', headers })).json()
    expect(pending.pendingCheckoutUrl).toBe(upgrade.order!.checkoutUrl)
    vi.mocked(providers.getOrder).mockResolvedValue(remote(upgrade.order!))
    await service.reconcile(upgrade.order!.providerOrderId!)
    expect((await app.inject({ url: '/api/library/upgrade', headers })).json().code).toBe(
      'UPGRADE_PROCESSING',
    )
    await service.runJobs()
    const after = (await app.inject({ url: '/api/library', headers })).json()
    expect(after.setlistLimit).toBe(42)
    expect(after.assets).toContainEqual(expect.objectContaining({ id: audio.id, kind: 'audio' }))
    expect(
      (await app.inject({ url: `/api/library/assets/${audio.id}/view`, headers })).statusCode,
    ).toBe(200)
    expect(after.personalLink).toBe(before.personalLink)
    expect(providers.sendConfirmation).toHaveBeenLastCalledWith(
      buyerEmail,
      expect.any(String),
      before.personalLink,
      expect.any(String),
    )
    expect((await app.inject({ url: '/api/library/upgrade', headers })).json()).toEqual({
      alreadyComplete: true,
    })
    expect((await requestUpgrade(price - basic.priceCents)).response.json().code).toBe(
      'ALREADY_COMPLETE',
    )
    vi.mocked(providers.getOrder).mockResolvedValue(remote(upgrade.order!, 'refunded', 'refunded'))
    await service.reconcile(upgrade.order!.providerOrderId!)
    const reverted = (await app.inject({ url: '/api/library', headers })).json()
    expect(reverted.setlistLimit).toBe(10)
    expect(
      (await app.inject({ url: `/api/library/assets/${audio.id}/view`, headers })).statusCode,
    ).toBe(403)
    expect(reverted.personalLink).toBe(before.personalLink)
    expect(
      (await db.entitlement.findUniqueOrThrow({ where: { orderId: basic.id } })).revokedAt,
    ).toBeNull()
  })
  it('não aceita crédito ou e-mail enviados pelo navegador nem valor desatualizado', async () => {
    const basic = await basicPurchase()
    const price = violinPriceCents('library-violin-playbacks', 2790) - basic.priceCents
    expect((await requestUpgrade(1)).response.json().code).toBe('PRODUCT_PRICE_CHANGED')
    expect(
      (await requestUpgrade(price, randomUUID(), 'b'.repeat(64), { email: 'other@example.test' }))
        .response.statusCode,
    ).toBe(400)
    expect(
      (await requestUpgrade(price, randomUUID(), 'b'.repeat(64), { creditCents: 4990 })).response
        .statusCode,
    ).toBe(400)
    expect(await db.order.count()).toBe(1)
  })
  it('desconta o valor histórico realmente pago e preserva a cotação de um upgrade iniciado', async () => {
    const basic = await basicPurchase()
    await db.order.update({ where: { id: basic.id }, data: { priceCents: 120 } })
    // Keep the simulated deadline near database time so a newly created
    // payment attempt does not appear older than its 23-hour lifetime.
    const originalWindow = { startsAt: violinLaunch.startsAt, endsAt: violinLaunch.endsAt }
    const boundary = Date.now() + 60000
    Object.assign(violinLaunch, {
      startsAt: new Date(boundary - 86400000).toISOString(),
      endsAt: new Date(boundary).toISOString(),
    })
    const clock = vi.spyOn(Date, 'now')
    try {
      clock.mockReturnValue(Date.parse(violinLaunch.endsAt) - 60000)
      const quote = (await app.inject({ url: '/api/library/upgrade', headers })).json()
      expect(quote).toMatchObject({ completePriceCents: 2790, creditCents: 120, priceCents: 2670 })
      const upgrade = await requestUpgrade(2670)
      expect(upgrade.response.statusCode).toBe(201)
      clock.mockReturnValue(Date.parse(violinLaunch.endsAt) + 60000)
      const pending = (await app.inject({ url: '/api/library/upgrade', headers })).json()
      expect(pending).toMatchObject({
        completePriceCents: 2790,
        creditCents: 120,
        priceCents: 2670,
      })
    } finally {
      clock.mockRestore()
      Object.assign(violinLaunch, originalWindow)
    }
  })
  it('reutiliza a tentativa e bloqueia upgrades concorrentes em outros dispositivos', async () => {
    const basic = await basicPurchase()
    const price = violinPriceCents('library-violin-playbacks', 2790) - basic.priceCents
    const requests = await Promise.all([requestUpgrade(price), requestUpgrade(price)])
    expect(requests.map((r) => r.response.statusCode).sort()).toEqual([201, 409])
    const first = requests.find((r) => r.response.statusCode === 201)!
    const replay = await requestUpgrade(price, first.key, first.token)
    expect(replay.response.json()).toEqual(first.response.json())
    expect(await db.order.count({ where: { upgradeFromOrderId: basic.id } })).toBe(1)
    const normal = await app.inject({
      method: 'POST',
      url: '/api/checkout',
      headers: { 'idempotency-key': first.key, 'x-checkout-token': first.token },
      payload: { productId: 'library-violin-playbacks', email: buyerEmail },
    })
    expect(normal.json().code).toBe('CHECKOUT_CONFLICT')
  })
  it('recusa sessão ausente, conta sem Básico, de outra pessoa, ou compra estornada', async () => {
    expect((await app.inject({ url: '/api/library/upgrade' })).statusCode).toBe(401)
    expect((await app.inject({ url: '/api/library/upgrade', headers })).statusCode).toBe(403)
    const basic = await basicPurchase()
    vi.mocked(providers.authenticate).mockResolvedValueOnce({
      id: randomUUID(),
      email: 'other@example.test',
    })
    expect((await app.inject({ url: '/api/library/upgrade', headers })).statusCode).toBe(403)
    vi.mocked(providers.getOrder).mockResolvedValue(remote(basic, 'refunded', 'refunded'))
    await service.reconcile(basic.providerOrderId!)
    expect((await app.inject({ url: '/api/library/upgrade', headers })).statusCode).toBe(403)
  })
  it('suspende o desconto e o acesso se a compra básica for estornada após o upgrade', async () => {
    const basic = await basicPurchase()
    const upgrade = await requestUpgrade(
      violinPriceCents('library-violin-playbacks', 2790) - basic.priceCents,
    )
    vi.mocked(providers.getOrder).mockResolvedValue(remote(upgrade.order!))
    await service.reconcile(upgrade.order!.providerOrderId!)
    await service.runJobs()
    vi.mocked(providers.getOrder).mockResolvedValue(remote(basic, 'refunded', 'refunded'))
    await service.reconcile(basic.providerOrderId!)
    expect(
      (await db.entitlement.findUniqueOrThrow({ where: { orderId: upgrade.order!.id } })).revokedAt,
    ).not.toBeNull()
    expect((await app.inject({ url: '/api/library', headers })).json().assets).toEqual([])
    expect((await app.inject({ url: '/api/library', headers })).json().products).toEqual([])
  })
  it('não libera upgrade se o Básico perder validade antes da liberação', async () => {
    const basic = await basicPurchase()
    const upgrade = await requestUpgrade(
      violinPriceCents('library-violin-playbacks', 2790) - basic.priceCents,
    )
    vi.mocked(providers.getOrder).mockResolvedValue(remote(upgrade.order!))
    await service.reconcile(upgrade.order!.providerOrderId!)
    vi.mocked(providers.getOrder).mockResolvedValue(remote(basic, 'refunded', 'refunded'))
    await service.reconcile(basic.providerOrderId!)
    await service.runJobs()
    expect(await db.entitlement.findUnique({ where: { orderId: upgrade.order!.id } })).toBeNull()
  })
})

it('aplica a virada de preço no catálogo público mesmo com o valor antigo salvo no banco', async () => {
  const clock = vi.spyOn(Date, 'now')
  try {
    clock.mockReturnValue(Date.parse(violinLaunch.endsAt) - 1)
    const before = await app.inject({ url: '/api/products' })
    expect(
      before
        .json()
        .products.find((product: { id: string }) => product.id === violinLaunch.productId)
        .priceCents,
    ).toBe(2790)
    clock.mockReturnValue(Date.parse(violinLaunch.endsAt))
    const after = await app.inject({ url: '/api/products' })
    expect(
      after.json().products.find((product: { id: string }) => product.id === violinLaunch.productId)
        .priceCents,
    ).toBe(4990)
    expect(
      after
        .json()
        .products.find((product: { id: string }) => product.id === 'library-violin-scores')
        .priceCents,
    ).toBe(1290)
  } finally {
    clock.mockRestore()
  }
})

it.each([
  ['library-violin-scores', 1000, 'SCORES'],
  ['library-violin-playbacks', 2990, 'INSTRUMENT'],
])(
  'cobra e entrega o plano da oferta de novidades %s',
  async (productId, priceCents, accessType) => {
    const quoted = await app.inject({ url: '/api/products?campaign=novidades' })
    expect(quoted.json().products).toContainEqual(
      expect.objectContaining({ id: productId, priceCents }),
    )
    const key = randomUUID()
    const request = {
      method: 'POST' as const,
      url: '/api/checkout',
      headers: { 'idempotency-key': key, 'x-checkout-token': 'a'.repeat(64) },
    }
    const input = { productId, email: buyerEmail, expectedPriceCents: priceCents }
    expect((await app.inject({ ...request, payload: input })).json().code).toBe(
      'PRODUCT_PRICE_CHANGED',
    )

    const response = await app.inject({ ...request, payload: { ...input, campaign: 'novidades' } })
    expect(response.statusCode).toBe(201)
    const order = await db.order.findUniqueOrThrow({ where: { idempotencyKey: key } })
    expect(order).toMatchObject({ productId, priceCents })
    expect(providers.createOrder).toHaveBeenCalledWith(expect.objectContaining({ priceCents }))

    vi.mocked(providers.getOrder).mockResolvedValue(remote(order))
    await service.reconcile(order.providerOrderId!)
    await service.runJobs()
    const entitlement = await db.entitlement.findUniqueOrThrow({
      where: { orderId: order.id },
      include: { product: true },
    })
    expect(entitlement.product).toMatchObject({ id: productId, accessType, instrument: 'violin' })
    expect(providers.sendConfirmation).toHaveBeenCalledWith(
      buyerEmail,
      expect.any(String),
      expect.stringContaining('/biblioteca#'),
      expect.any(String),
    )
  },
)

it('recusa total desatualizado sem criar pedido nem chamar o pagamento', async () => {
  const expected = violinPriceCents(violinLaunch.productId, 2790)
  const result = await app.inject({
    method: 'POST',
    url: '/api/checkout',
    headers: { 'idempotency-key': randomUUID(), 'x-checkout-token': 'a'.repeat(64) },
    payload: {
      productId: violinLaunch.productId,
      email: buyerEmail,
      expectedPriceCents: expected + 1,
    },
  })
  expect(result.statusCode).toBe(409)
  expect(result.json().code).toBe('PRODUCT_PRICE_CHANGED')
  expect(await db.order.count()).toBe(0)
  expect(providers.createOrder).not.toHaveBeenCalled()
})

describe('setlists personalizados', () => {
  const headers = { authorization: 'Bearer valid-test-session' }
  const john = { title: 'All of Me', artist: 'John Legend', instrument: 'violin' }
  const frank = { title: 'All of Me', artist: 'Frank Sinatra', instrument: 'violin' }
  const payload = { title: '  Meu show  ', songs: [frank, john] }

  async function prepare() {
    await db.user.create({ data: { id: userId, email: buyerEmail } })
    const product = await db.product.findUniqueOrThrow({ where: { id: 'library-violin-scores' } })
    const order = await db.order.create({
      data: {
        idempotencyKey: randomUUID(),
        statusTokenHash: 'unused',
        userId,
        productId: product.id,
        productCode: product.code,
        productName: product.name,
        priceCents: product.priceCents,
        currency: product.currency,
        status: 'APPROVED',
        entitlement: { create: { userId, productId: product.id } },
      },
    })
    await db.libraryAsset.createMany({
      data: [
        ...[john, frank].map((song, index) => ({
          ...song,
          title: `${song.title} - PDF`,
          songTitle: song.title,
          kind: 'score',
          storageKey: `violin/${index}.pdf`,
        })),
        {
          title: 'Vídeo exclusivo',
          instrument: 'violin',
          kind: 'video',
          storageKey: 'violin/video.mp4',
        },
        {
          title: 'Somente áudio',
          instrument: 'violin',
          kind: 'audio',
          storageKey: 'violin/audio.mp3',
        },
        {
          title: 'Outro instrumento',
          instrument: 'cello',
          kind: 'score',
          storageKey: 'cello/score.pdf',
        },
      ],
    })
    return order
  }
  it('salva evento com data sem músicas e permite montar o setlist posteriormente', async () => {
    await prepare()
    const event = { title: 'Show de sábado', type: 'show', eventDate: '2027-01-16' }
    const created = await app.inject({
      method: 'POST',
      url: '/api/library/setlists',
      headers,
      payload: { ...event, songs: [] },
    })
    expect(created.statusCode).toBe(201)
    expect(created.json()).toMatchObject({ ...event, songs: [], status: 'ready' })
    const updated = await app.inject({
      method: 'PUT',
      url: `/api/library/setlists/${created.json().id}`,
      headers,
      payload: { ...event, songs: [john] },
    })
    expect(updated.statusCode).toBe(200)
    expect(updated.json()).toMatchObject({ ...event, songs: [john], status: 'ready' })
  })

  it('persiste nome, versões e ordem, permite editar e exclui somente o setlist', async () => {
    await prepare()
    const created = await app.inject({
      method: 'POST',
      url: '/api/library/setlists',
      headers,
      payload,
    })
    expect(created.statusCode).toBe(201)
    const saved = created.json()
    expect(saved).toEqual({
      id: expect.any(String),
      title: 'Meu show',
      songs: [frank, john],
      type: 'personal',
      eventDate: null,
      status: 'ready',
    })
    expect((await app.inject({ url: '/api/library/setlists', headers })).json()).toEqual({
      setlists: [saved],
    })
    const updated = await app.inject({
      method: 'PUT',
      url: `/api/library/setlists/${saved.id}`,
      headers,
      payload: { title: 'Casamento', songs: [john] },
    })
    expect(updated.statusCode).toBe(200)
    expect((await app.inject({ url: '/api/library/setlists', headers })).json().setlists).toEqual([
      {
        id: saved.id,
        title: 'Casamento',
        songs: [john],
        type: 'personal',
        eventDate: null,
        status: 'ready',
      },
    ])
    expect(
      (await app.inject({ method: 'DELETE', url: `/api/library/setlists/${saved.id}`, headers }))
        .statusCode,
    ).toBe(200)
    expect((await app.inject({ url: '/api/library/setlists', headers })).json()).toEqual({
      setlists: [],
    })
    expect(await db.libraryAsset.count()).toBe(5)
  })
  it('isola os setlists por conta e exige autenticação em todas as operações', async () => {
    await prepare()
    const saved = (
      await app.inject({ method: 'POST', url: '/api/library/setlists', headers, payload })
    ).json()
    for (const method of ['GET', 'POST', 'PUT', 'DELETE'] as const) {
      const url = `/api/library/setlists${method === 'PUT' || method === 'DELETE' ? `/${saved.id}` : ''}`
      expect(
        (
          await app.inject({
            method,
            url,
            ...(method === 'POST' || method === 'PUT' ? { payload } : {}),
          })
        ).statusCode,
      ).toBe(401)
    }
    const other = { id: randomUUID(), email: 'setlist-other@example.test' }
    await db.user.create({ data: other })
    for (const method of ['GET', 'PUT', 'DELETE'] as const) {
      vi.mocked(providers.authenticate).mockResolvedValueOnce(other)
      const response = await app.inject({
        method,
        headers,
        url: `/api/library/setlists${method === 'GET' ? '' : `/${saved.id}`}`,
        ...(method === 'PUT' ? { payload } : {}),
      })
      if (method === 'GET') expect(response.json()).toEqual({ setlists: [] })
      else expect(response.statusCode).toBe(404)
    }
    expect((await db.customSetlist.findUniqueOrThrow({ where: { id: saved.id } })).title).toBe(
      'Meu show',
    )
  })
  it('valida nomes, limites, duplicatas e músicas fora do plano inclusive após revogação', async () => {
    const order = await prepare()
    for (const invalid of [
      { title: '  ', songs: [john] },
      { title: 'x'.repeat(101), songs: [john] },
      { title: 'Vazio', songs: [] },
      { title: 'Duplicado', songs: [john, { ...john, title: 'ALL OF ME' }] },
      { title: 'Extenso', songs: Array.from({ length: MAX_SETLIST_SONGS + 1 }, () => john) },
    ]) {
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/library/setlists',
            headers,
            payload: invalid,
          })
        ).statusCode,
      ).toBe(400)
    }
    for (const song of [
      { title: 'Vídeo exclusivo', artist: '', instrument: 'violin' },
      { title: 'Somente áudio', artist: '', instrument: 'violin' },
      { title: 'Outro instrumento', artist: '', instrument: 'cello' },
      { ...john, artist: 'Artista inventado' },
    ]) {
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/library/setlists',
            headers,
            payload: { title: 'Fora do plano', songs: [song] },
          })
        ).statusCode,
      ).toBe(403)
    }
    const saved = (
      await app.inject({ method: 'POST', url: '/api/library/setlists', headers, payload })
    ).json()
    await db.order.update({ where: { id: order.id }, data: { status: 'REFUNDED' } })
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: `/api/library/setlists/${saved.id}`,
          headers,
          payload,
        })
      ).statusCode,
    ).toBe(403)
    expect(
      (await app.inject({ method: 'POST', url: '/api/library/setlists', headers, payload }))
        .statusCode,
    ).toBe(403)
    expect(
      (await app.inject({ url: '/api/library/setlists', headers })).json().setlists,
    ).toHaveLength(1)
    expect(providers.signedView).not.toHaveBeenCalled()
    expect(providers.signedDownload).not.toHaveBeenCalled()
  })
  it('autoriza edição e exclusão por CORS na origem do frontend', async () => {
    for (const method of ['PUT', 'DELETE']) {
      const response = await app.inject({
        method: 'OPTIONS',
        url: `/api/library/setlists/${randomUUID()}`,
        headers: {
          origin: config.FRONTEND_URL,
          'access-control-request-method': method,
          'access-control-request-headers': 'authorization,content-type',
        },
      })
      expect(response.statusCode).toBe(204)
      expect(response.headers['access-control-allow-methods']).toContain(method)
    }
  })
  it('salva rascunhos incompletos, repete criação sem duplicar e valida datas de eventos', async () => {
    await prepare()
    const id = randomUUID()
    const draft = { id, title: '', songs: [], type: 'wedding', eventDate: null, status: 'draft' }
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/library/setlists',
        headers,
        payload: draft,
      })
      expect(response.statusCode).toBe(201)
      expect(response.json()).toMatchObject(draft)
    }
    expect(await db.customSetlist.count()).toBe(1)
    for (const invalid of [
      { ...draft, title: 'Casamento', songs: [john], status: 'ready' },
      { ...draft, eventDate: '2026-02-30' },
      { ...draft, eventDate: '12/12/2026' },
      { ...draft, type: 'personal', eventDate: '2026-12-12' },
      { ...draft, type: 'invalid' },
    ]) {
      expect(
        (
          await app.inject({
            method: 'PUT',
            url: `/api/library/setlists/${id}`,
            headers,
            payload: invalid,
          })
        ).statusCode,
      ).toBe(400)
    }
    const ready = {
      ...draft,
      title: 'Casamento',
      songs: [john],
      status: 'ready',
      eventDate: '2026-12-12',
    }
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: `/api/library/setlists/${id}`,
          headers,
          payload: ready,
        })
      ).json(),
    ).toEqual(ready)
    expect((await app.inject({ url: '/api/library/setlists', headers })).json().setlists).toEqual([
      ready,
    ])
    const other = { id: randomUUID(), email: 'draft-other@example.test' }
    await db.user.create({ data: other })
    vi.mocked(providers.authenticate).mockResolvedValueOnce(other)
    expect(
      (await app.inject({ method: 'POST', url: '/api/library/setlists', headers, payload: draft }))
        .statusCode,
    ).toBe(404)
    expect((await db.customSetlist.findUniqueOrThrow({ where: { id } })).title).toBe('Casamento')
  })
})
