import Fastify, { LogController } from 'fastify'
import { randomUUID } from 'node:crypto'
import cors from '@fastify/cors'
import rateLimit from '@fastify/rate-limit'
import { z, ZodError } from 'zod'
import {
  CheckoutService,
  checkoutSchema,
  tokenSchema,
  uuidSchema,
  deliveryEmailSchema,
} from './service.js'
import { AppError, checkToken, hashToken, validateSignature } from './security.js'
import { libraryFileFormat } from '../shared/library.js'
import { personalLibraryLink, storedPersonalLibraryLink } from './library-access.js'
import {
  libraryAssetAccess,
  librarySnapshot,
  personalAccessRecord,
  freeOnlySetlistAccess,
} from './library-queries.js'
import { requestFreeLibrary } from './free-library.js'
import { RequestTiming } from './timing.js'
import { SignedViewCache } from './signed-view-cache.js'
import { catalogUpdateOffer, catalogUpdatePriceCents, violinOffers } from '../shared/products.js'
import { violinPriceCents } from '../shared/violin-launch.js'
import { serializeSetlist, setlistNotFound, validateSetlist } from './custom-setlists.js'
import { createScoreShare, sharedSetlist, shareUnavailable } from './setlist-share.js'
import { openSongPreview } from './song-preview.js'

export function createApp(service: CheckoutService, logging = true) {
  const signedViews = new SignedViewCache()
  const app = Fastify({
    bodyLimit: 32768,
    logController: new LogController({ disableRequestLogging: true }),
    // Do not serialize requests, query strings, tokens, provider errors or buyer data.
    logger: logging
      ? {
          level: 'info',
          serializers: {
            req: () => ({}),
            res: () => ({}),
            err: () => ({ type: 'Error', message: 'Request failed', stack: '' }),
          },
        }
      : false,
  })
  app.register(cors, {
    origin: service.config.FRONTEND_URL,
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Checkout-Token'],
  })
  app.register(rateLimit, { max: 120, timeWindow: '1 minute' })
  app.addHook('onSend', async (_req, reply, payload) => {
    reply
      .header('Cache-Control', 'no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Referrer-Policy', 'no-referrer')
    return payload
  })
  app.setErrorHandler((error: Error, request, reply) => {
    if (error instanceof ZodError)
      return reply
        .code(400)
        .send({ code: 'INVALID_INPUT', message: 'Verifique os dados e tente novamente.' })
    if (error instanceof AppError)
      return reply.code(error.statusCode).send({ code: error.code, message: error.message })
    const code =
      'statusCode' in error && typeof error.statusCode === 'number' ? error.statusCode : 503
    if (code >= 500)
      app.log.error(
        { requestId: request.id, code: 'REQUEST_FAILED' },
        'Falha ao processar solicitação',
      )
    return reply.code(code).send({
      code: code === 429 ? 'RATE_LIMITED' : 'SERVICE_UNAVAILABLE',
      message:
        code === 429
          ? 'Aguarde um momento antes de tentar novamente.'
          : 'Serviço indisponível no momento. Tente novamente em instantes.',
    })
  })

  app.get('/api/health', async () => {
    await service.db.$queryRaw`SELECT 1`
    return { ok: true }
  })
  app.post(
    '/api/song-preview',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request) => {
      const { visitor, songId } = z
        .object({
          visitor: z.uuidv4(),
          songId: z.string().min(1).max(300),
        })
        .parse(request.body)
      return openSongPreview(service.db, service.providers, visitor, songId)
    },
  )
  app.get('/api/products', async (request) => {
    const { campaign } = z
      .object({ campaign: z.literal(catalogUpdateOffer.code).optional() })
      .parse(request.query)
    const products = await service.db.product.findMany({
      where: { id: { in: violinOffers.map((offer) => offer.id) } },
      select: {
        id: true,
        name: true,
        description: true,
        priceCents: true,
        currency: true,
        available: true,
        accessType: true,
        instrument: true,
      },
    })
    return {
      checkoutEnabled: service.config.CHECKOUT_ENABLED,
      products: products.map((product) => ({
        ...product,
        priceCents:
          (campaign ? catalogUpdatePriceCents(product.id) : undefined) ??
          violinPriceCents(product.id, product.priceCents),
      })),
    }
  })
  app.post(
    '/api/checkout',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const { productId, email, expectedPriceCents, campaign } = checkoutSchema.parse(request.body)
      const key = uuidSchema.parse(request.headers['idempotency-key'])
      const token = tokenSchema.parse(request.headers['x-checkout-token'])
      return reply
        .code(201)
        .send(
          await service.checkout(
            productId,
            key,
            token,
            email,
            expectedPriceCents,
            undefined,
            campaign,
          ),
        )
    },
  )
  app.get('/api/orders/:id', async (request) => {
    const { id } = z.object({ id: uuidSchema }).parse(request.params)
    const token = tokenSchema.parse(request.headers['x-checkout-token'])
    return service.status(id, token)
  })
  app.post(
    '/api/webhooks/mercadopago',
    { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } },
    async (request) => {
      const query = z
        .object({
          'data.id': z.string().regex(/^ORD[A-Z0-9]+$/i),
          type: z.literal('order').optional(),
        })
        .parse(request.query)
      const signature = z.string().parse(request.headers['x-signature'])
      const requestId = z.string().parse(request.headers['x-request-id'])
      const resourceId = query['data.id'].toUpperCase()
      validateSignature(
        signature,
        requestId,
        query['data.id'],
        service.config.MERCADO_PAGO_WEBHOOK_SECRET,
      )
      const body = z
        .object({ type: z.literal('order'), data: z.object({ id: z.string() }) })
        .parse(request.body)
      if (body.data.id.toUpperCase() !== resourceId)
        throw new AppError(400, 'RESOURCE_MISMATCH', 'Recurso inválido.')
      await service.receiveWebhook(resourceId, hashToken(`${requestId}:${signature}:${resourceId}`))
      return { received: true }
    },
  )

  async function authenticate(header: string | undefined) {
    if (!header?.startsWith('Bearer '))
      throw new AppError(401, 'LOGIN_REQUIRED', 'Entre para acessar sua biblioteca.')
    const user = await service.providers.authenticate(header.slice(7))
    if (!user) throw new AppError(401, 'LOGIN_REQUIRED', 'Sua sessão expirou. Entre novamente.')
    return user
  }
  app.get('/api/library/upgrade', async (request) => {
    const user = await authenticate(request.headers.authorization)
    return service.upgradeQuote(user)
  })
  app.post(
    '/api/library/upgrade',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const user = await authenticate(request.headers.authorization)
      const { expectedPriceCents } = z
        .object({ expectedPriceCents: z.number().int().positive() })
        .strict()
        .parse(request.body)
      const key = uuidSchema.parse(request.headers['idempotency-key'])
      const token = tokenSchema.parse(request.headers['x-checkout-token'])
      return reply.code(201).send(await service.upgrade(user, key, token, expectedPriceCents))
    },
  )
  app.post(
    '/api/library/free',
    { config: { rateLimit: { max: 3, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const { email } = z.object({ email: deliveryEmailSchema }).strict().parse(request.body)
      await requestFreeLibrary(service, email)
      return reply.code(202).send({
        message:
          'Solicitação recebida! Confira sua caixa de entrada e a pasta de spam para acessar a versão grátis.',
      })
    },
  )
  app.post(
    '/api/auth/link',
    { config: { rateLimit: { max: 3, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const { email } = z
        .object({ email: z.email().transform((s) => s.trim().toLowerCase()) })
        .strict()
        .parse(request.body)
      const user = await service.db.user.findUnique({
        where: { email },
        include: {
          entitlements: { where: { revokedAt: null, order: { status: 'APPROVED' } }, take: 1 },
          previewAccess: { where: { revokedAt: null, expiresAt: { gt: new Date() } }, take: 1 },
          freeAccess: true,
        },
      })
      if (
        user &&
        (user.entitlements.length ||
          user.previewAccess.length ||
          (user.freeAccess && !user.freeAccess.revokedAt))
      ) {
        const link = await personalLibraryLink(
          service.db,
          user.id,
          service.config.FRONTEND_URL,
          service.config.EMAIL_LINK_ENCRYPTION_KEY,
        )
        if (
          user.freeAccess &&
          !user.freeAccess.revokedAt &&
          !user.entitlements.length &&
          !user.previewAccess.length
        )
          await service.providers.sendLogin(email, link, `login/${randomUUID()}`, true)
        else await service.providers.sendLogin(email, link, `login/${randomUUID()}`)
      }
      return reply.code(202).send({
        message: 'Se houver acesso liberado para este e-mail, você receberá um link de acesso.',
      })
    },
  )
  app.post(
    '/api/auth/access',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const timing = new RequestTiming(reply)
      const { id, token } = z
        .object({ id: uuidSchema, token: tokenSchema })
        .strict()
        .parse(request.body)
      const link = await timing.measure('database', () => personalAccessRecord(service.db, id))
      if (!link || !checkToken(token, link.secretHash) || !link.hasAccess)
        throw new AppError(
          403,
          'ACCESS_LINK_UNAVAILABLE',
          'Este link não está disponível. Solicite seu link novamente ou entre em contato com o suporte.',
        )
      const header = request.headers.authorization
      if (header?.startsWith('Bearer ')) {
        const current = await timing.measure('auth', () =>
          service.providers.authenticate(header.slice(7)),
        )
        if (current?.id === link.userId && current.email === link.email)
          return { authenticated: true as const }
      }
      const login = await timing.measure('login', () => service.providers.createLogin(link.email))
      if (login.userId !== link.userId || login.email !== link.email)
        throw new Error('AUTH_USER_MISMATCH')
      return { url: login.link }
    },
  )
  app.get('/api/library', async (request, reply) => {
    const timing = new RequestTiming(reply)
    const user = await timing.measure('auth', () => authenticate(request.headers.authorization))
    const snapshot = await timing.measure('database', () => librarySnapshot(service.db, user.id))
    const { products, previews, assets, link } = snapshot
    const freeAccess = snapshot.freeAccess && !products.length && !previews.length
    const complete = products.some((product) => product.accessType === 'COMPLETE')
    const instruments = [
      ...new Set([
        ...products.flatMap((product) => (product.instrument ? [product.instrument] : [])),
        ...previews.map((preview) => preview.instrument),
      ]),
    ]
    const personalLink =
      complete || instruments.length || freeAccess
        ? link
          ? storedPersonalLibraryLink(
              link,
              service.config.FRONTEND_URL,
              service.config.EMAIL_LINK_ENCRYPTION_KEY,
            )
          : await timing.measure('database', () =>
              personalLibraryLink(
                service.db,
                user.id,
                service.config.FRONTEND_URL,
                service.config.EMAIL_LINK_ENCRYPTION_KEY,
              ),
            )
        : null
    return {
      accessMode: freeAccess
        ? 'free'
        : products.some((product) => product.accessType !== 'SCORES') || previews.length
          ? 'complete'
          : 'basic',
      setlistLimit: freeAccess
        ? 0
        : products.some((product) => product.accessType !== 'SCORES') || previews.length
          ? 42
          : 10,
      freeAccess,
      products: products.map(({ id, name }) => ({ id, name })),
      assets: assets.map(({ storageKey, ...asset }) => ({
        ...asset,
        format: libraryFileFormat(storageKey),
      })),
      previewAccess: previews.map((preview) => ({
        ...preview,
        expiresAt: new Date(preview.expiresAt).toISOString(),
      })),
      personalLink,
    }
  })
  async function requireSetlists(userId: string) {
    if (await freeOnlySetlistAccess(service.db, userId))
      throw new AppError(403, 'SETLISTS_NOT_INCLUDED', 'A versão grátis não inclui setlists.')
  }
  app.get('/api/library/setlists', async (request) => {
    const user = await authenticate(request.headers.authorization)
    await requireSetlists(user.id)
    const records = await service.db.customSetlist.findMany({
      where: { userId: user.id },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    })
    return { setlists: records.map(serializeSetlist) }
  })
  app.post('/api/library/setlists', { bodyLimit: 262144 }, async (request, reply) => {
    const user = await authenticate(request.headers.authorization)
    await requireSetlists(user.id)
    const data = await validateSetlist(service.db, user.id, request.body)
    // A client UUID makes automatic-save retries safe after a lost response.
    const { id } = z.object({ id: uuidSchema.optional() }).parse(request.body)
    if (id) {
      const existing = await service.db.customSetlist.findUnique({ where: { id } })
      if (existing && existing.userId !== user.id) throw setlistNotFound()
    }
    const record = id
      ? await service.db.customSetlist.upsert({
          where: { id, userId: user.id },
          create: { id, ...data, userId: user.id },
          update: data,
        })
      : await service.db.customSetlist.create({ data: { ...data, userId: user.id } })
    return reply.code(201).send(serializeSetlist(record))
  })
  app.put('/api/library/setlists/:id', { bodyLimit: 262144 }, async (request) => {
    const user = await authenticate(request.headers.authorization)
    await requireSetlists(user.id)
    const { id } = z.object({ id: uuidSchema }).parse(request.params)
    const existing = await service.db.customSetlist.findFirst({ where: { id, userId: user.id } })
    if (!existing) throw setlistNotFound()
    const data = await validateSetlist(service.db, user.id, request.body)
    const result = await service.db.customSetlist.updateMany({
      where: { id, userId: user.id },
      data,
    })
    if (!result.count) throw setlistNotFound()
    return { id, ...data }
  })
  app.delete('/api/library/setlists/:id', async (request) => {
    const user = await authenticate(request.headers.authorization)
    await requireSetlists(user.id)
    const { id } = z.object({ id: uuidSchema }).parse(request.params)
    const result = await service.db.customSetlist.deleteMany({ where: { id, userId: user.id } })
    if (!result.count) throw setlistNotFound()
    return { deleted: true }
  })
  app.post(
    '/api/library/setlists/:id/score-share',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const user = await authenticate(request.headers.authorization)
      await requireSetlists(user.id)
      const { id } = z.object({ id: uuidSchema }).parse(request.params)
      const { songId } = z
        .object({ songId: z.string().min(1).max(4200) })
        .strict()
        .parse(request.body)
      const result = await createScoreShare(
        service.db,
        user.id,
        id,
        songId,
        service.config.EMAIL_LINK_ENCRYPTION_KEY,
      )
      return reply.header('Cache-Control', 'private, no-store').send(result)
    },
  )
  app.get('/api/shared-setlist', async (request) => {
    const playlist = await sharedSetlist(
      service.db,
      service.providers,
      request.headers.authorization,
      service.config.EMAIL_LINK_ENCRYPTION_KEY,
    )
    return {
      title: playlist.title,
      ...('scoreOnly' in playlist && playlist.scoreOnly ? { scoreOnly: true } : {}),
      tracks: playlist.tracks.map(({ id, title, artist, playback, scoreFiles, guidedFile }) => ({
        id,
        title,
        artist,
        playback,
        ...(scoreFiles.length ? { scores: scoreFiles.length } : {}),
        ...(guidedFile ? { guided: true } : {}),
      })),
    }
  })
  app.get('/api/shared-setlist/tracks/:id', async (request) => {
    const { id } = z.object({ id: z.string().regex(/^[a-f0-9]{64}$/) }).parse(request.params)
    const playlist = await sharedSetlist(
      service.db,
      service.providers,
      request.headers.authorization,
      service.config.EMAIL_LINK_ENCRYPTION_KEY,
    )
    const track = playlist.tracks.find((item) => item.id === id)
    if (!track?.storageKey) throw shareUnavailable()
    return { url: await service.providers.signedView(track.storageKey) }
  })
  app.get('/api/shared-setlist/tracks/:id/materials', async (request) => {
    const { id } = z.object({ id: z.string().regex(/^[a-f0-9]{64}$/) }).parse(request.params)
    const playlist = await sharedSetlist(
      service.db,
      service.providers,
      request.headers.authorization,
      service.config.EMAIL_LINK_ENCRYPTION_KEY,
    )
    const track = playlist.tracks.find((item) => item.id === id)
    if (!track || (!track.scoreFiles.length && !track.guidedFile)) throw shareUnavailable()
    const [scores, guided] = await Promise.all([
      Promise.all(
        track.scoreFiles.map(async ({ storageKey, title, format }) => ({
          title,
          format,
          url: await service.providers.signedView(storageKey),
        })),
      ),
      track.guidedFile ? service.providers.signedView(track.guidedFile) : null,
    ])
    return { scores, guided }
  })
  async function authorizedAsset(
    header: string | undefined,
    params: unknown,
    timing: RequestTiming,
  ) {
    const user = await timing.measure('auth', () => authenticate(header))
    const { id } = z.object({ id: uuidSchema }).parse(params)
    const asset = await timing.measure('database', () =>
      libraryAssetAccess(service.db, user.id, id),
    )
    if (!asset) throw new AppError(404, 'NOT_FOUND', 'Arquivo não encontrado.')
    if (!asset.allowed)
      throw new AppError(403, 'ACCESS_DENIED', 'Este material não faz parte dos seus acessos.')
    return { ...asset, userId: user.id }
  }
  app.get('/api/library/assets/:id/download', async (request, reply) => {
    const timing = new RequestTiming(reply)
    const asset = await authorizedAsset(request.headers.authorization, request.params, timing)
    return {
      url: await timing.measure('storage', () =>
        service.providers.signedDownload(asset.storageKey),
      ),
    }
  })
  app.get('/api/library/assets/:id/view', async (request, reply) => {
    const timing = new RequestTiming(reply)
    const asset = await authorizedAsset(request.headers.authorization, request.params, timing)
    const { refresh } = z.object({ refresh: z.literal('1').optional() }).parse(request.query)
    return {
      url: await timing.measure('storage', () =>
        signedViews.get(
          asset.userId,
          asset.storageKey,
          () => service.providers.signedView(asset.storageKey),
          refresh === '1',
        ),
      ),
    }
  })
  return app
}
