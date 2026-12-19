import { createError, defineEventHandler, getHeader, getQuery, getRequestIP } from 'h3'

const SECURITY_HEADERS = [
  'content-security-policy',
  'x-frame-options',
  'x-content-type-options',
  'referrer-policy',
  'strict-transport-security',
  'permissions-policy',
  'cross-origin-opener-policy',
  'cross-origin-resource-policy',
]

export default defineEventHandler(async (event) => {
  if (!import.meta.dev) {
    throw createError({ statusCode: 404, message: 'Not Found' })
  }

  const ip =
    getRequestIP(event, { xForwardedFor: false }) ||
    event.node?.req?.socket?.remoteAddress ||
    ''
  const isLoopbackIp =
    !ip || ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1'

  const host = (getHeader(event, 'host') || '').toLowerCase()
  const isLocalHost =
    host.startsWith('localhost') ||
    host.startsWith('127.0.0.1') ||
    host.startsWith('[::1]')

  if (!isLoopbackIp || !isLocalHost) {
    throw createError({ statusCode: 403, message: 'Local development only' })
  }

  const query = getQuery(event)
  const rawPath = String(query.path || '/').trim()
  const safePath = rawPath.startsWith('/') ? rawPath : '/'
  const proto = getHeader(event, 'x-forwarded-proto') || 'http'
  const targetUrl = `${proto}://${getHeader(event, 'host')}${safePath}`

  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      redirect: 'manual',
    })

    const headers: Record<string, string | null> = {}
    for (const name of SECURITY_HEADERS) {
      headers[name] = res.headers.get(name)
    }

    return { ok: true, status: res.status, headers }
  } catch (err: unknown) {
    throw createError({
      statusCode: 500,
      message: err instanceof Error ? err.message : 'Failed to inspect headers',
    })
  }
})
