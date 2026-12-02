import { exchangeAuthorizationCode } from '@/lib/mcp/oauthServer'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
  'Cache-Control': 'no-store',
  Pragma: 'no-cache',
}

async function parseTokenBody(req: Request): Promise<Record<string, string> | null> {
  const contentType = (req.headers.get('content-type') ?? '').toLowerCase()
  const raw = await req.text()
  if (!raw) return null
  if (contentType.includes('application/json')) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      const out: Record<string, string> = {}
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string') out[k] = v
      }
      return out
    } catch {
      return null
    }
  }
  const params = new URLSearchParams(raw)
  const out: Record<string, string> = {}
  params.forEach((value, key) => {
    out[key] = value
  })
  return out
}

export async function POST(req: Request) {
  const body = await parseTokenBody(req)
  if (!body) {
    return Response.json(
      { error: 'invalid_request', error_description: 'Missing or invalid token request body.' },
      { status: 400, headers: CORS_HEADERS },
    )
  }

  const grantType = body.grant_type ?? ''
  if (grantType !== 'authorization_code') {
    return Response.json(
      { error: 'unsupported_grant_type', error_description: 'Only grant_type=authorization_code is supported.' },
      { status: 400, headers: CORS_HEADERS },
    )
  }

  const result = await exchangeAuthorizationCode({
    code: body.code ?? '',
    clientId: body.client_id ?? '',
    redirectUri: body.redirect_uri ?? '',
    codeVerifier: body.code_verifier ?? '',
  })

  if ('error' in result) {
    return Response.json(result, { status: 400, headers: CORS_HEADERS })
  }
  return Response.json(result, { status: 200, headers: CORS_HEADERS })
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS })
}
