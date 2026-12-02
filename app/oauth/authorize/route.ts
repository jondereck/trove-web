import { getPublicOrigin } from 'mcp-handler'
import { buildRedirectWithParams, normalizeRequestedScopes } from '@/lib/mcp/oauthCore'
import { createPendingAuthorization, resolveOAuthClient } from '@/lib/mcp/oauthServer'

export async function GET(req: Request) {
  const url = new URL(req.url)
  const clientId = url.searchParams.get('client_id')?.trim() ?? ''
  const redirectUri = url.searchParams.get('redirect_uri')?.trim() ?? ''
  const responseType = url.searchParams.get('response_type')?.trim() ?? ''
  const scope = url.searchParams.get('scope')
  const state = url.searchParams.get('state')
  const resource = url.searchParams.get('resource')
  const codeChallenge = url.searchParams.get('code_challenge')?.trim() ?? ''
  const codeChallengeMethod = url.searchParams.get('code_challenge_method')?.trim() ?? ''

  // Always verify client_id + redirect_uri before any redirect to prevent open redirects.
  const client = await resolveOAuthClient(clientId)
  if (!client || !redirectUri || !client.redirectUris.includes(redirectUri)) {
    return Response.json(
      { error: 'invalid_client', error_description: 'Unknown client_id or unregistered redirect_uri.' },
      { status: 400 },
    )
  }

  if (responseType !== 'code') {
    return Response.redirect(
      buildRedirectWithParams(redirectUri, {
        error: 'unsupported_response_type',
        error_description: 'Only response_type=code is supported.',
        state,
      }),
      302,
    )
  }

  if (codeChallengeMethod !== 'S256' || !codeChallenge) {
    return Response.redirect(
      buildRedirectWithParams(redirectUri, {
        error: 'invalid_request',
        error_description: 'PKCE with code_challenge_method=S256 is required.',
        state,
      }),
      302,
    )
  }

  const scopes = normalizeRequestedScopes(scope)
  const authorizationId = await createPendingAuthorization({
    clientId: client.clientId,
    clientName: client.clientName,
    redirectUri,
    scope: scopes.join(' '),
    state,
    resource,
    codeChallenge,
    codeChallengeMethod: 'S256',
  })

  const origin = getPublicOrigin(req).replace(/\/$/, '')
  return Response.redirect(
    `${origin}/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}`,
    302,
  )
}
