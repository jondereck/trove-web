import { createHash, timingSafeEqual } from 'node:crypto'

export const ALLOWED_SCOPES = ['trove:read', 'trove:write'] as const
export type AllowedMcpScope = (typeof ALLOWED_SCOPES)[number]

const ALLOWED_SCOPE_SET = new Set<string>(ALLOWED_SCOPES)
const PKCE_VERIFIER_RE = /^[A-Za-z0-9\-._~]{43,128}$/
const CUSTOM_SCHEME_RE = /^[a-z][a-z0-9+.-]*:$/
const BLOCKED_SCHEMES = new Set(['javascript:', 'data:', 'file:', 'blob:', 'vbscript:'])
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/** Build RFC 8414 OAuth 2.0 Authorization Server metadata for Trove Web. */
export function buildAuthServerMetadata(rawOrigin: string) {
  const origin = rawOrigin.replace(/\/+$/, '')
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [...ALLOWED_SCOPES],
    client_id_metadata_document_supported: true,
  }
}

/** Keep allowed MCP scopes; default to trove:read when omitted or foreign (e.g. openid). */
export function normalizeRequestedScopes(raw: string | null | undefined): AllowedMcpScope[] {
  const seen = new Set<AllowedMcpScope>()
  if (raw) {
    for (const part of raw.split(/\s+/)) {
      const trimmed = part.trim()
      if (ALLOWED_SCOPE_SET.has(trimmed)) {
        seen.add(trimmed as AllowedMcpScope)
      }
    }
  }
  if (seen.size === 0) seen.add('trove:read')
  return [...seen]
}

export function computeS256Challenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url')
}

export function verifyPkceS256(verifier: string, expectedChallenge: string): boolean {
  if (!PKCE_VERIFIER_RE.test(verifier) || !expectedChallenge) return false
  const actual = Buffer.from(computeS256Challenge(verifier), 'utf8')
  const expected = Buffer.from(expectedChallenge, 'utf8')
  if (actual.length !== expected.length) return false
  return timingSafeEqual(actual, expected)
}

export function isValidRedirectUri(raw: string): boolean {
  if (!raw || raw.length > 2048) return false
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  if (url.hash) return false
  const protocol = url.protocol.toLowerCase()
  if (BLOCKED_SCHEMES.has(protocol)) return false
  if (protocol === 'https:') {
    return Boolean(url.hostname)
  }
  if (protocol === 'http:') {
    return LOOPBACK_HOSTS.has(url.hostname.toLowerCase())
  }
  return CUSTOM_SCHEME_RE.test(protocol)
}

function isPrivateOrDisallowedHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '')
  if (!host) return true
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return true
  if (host === '::1' || host === '::' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
    return true
  }
  if (host.includes(':')) return true
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return true

  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!ipv4) return false
  const octets = ipv4.slice(1).map(Number)
  if (octets.some((n) => n < 0 || n > 255)) return true
  const [a, b] = octets
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 192 && b === 168) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  return false
}

/** Validate an HTTPS Client ID Metadata Document URL against SSRF rules. */
export function isValidCimdClientId(raw: string): boolean {
  if (!raw || raw.length > 2048) return false
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  if (url.protocol.toLowerCase() !== 'https:') return false
  if (url.username || url.password || url.hash) return false
  if (!url.pathname || url.pathname === '/') return false
  return !isPrivateOrDisallowedHost(url.hostname)
}

export function buildRedirectWithParams(
  redirectUri: string,
  params: Record<string, string | null | undefined>,
): string {
  const url = new URL(redirectUri)
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') {
      url.searchParams.set(key, value)
    }
  }
  return url.toString()
}

export function sanitizeClientName(name: string | null | undefined, fallback = 'MCP Client'): string {
  const cleaned = (name ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
  if (cleaned) return cleaned
  const cleanFallback = fallback
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
  return cleanFallback || 'MCP Client'
}
