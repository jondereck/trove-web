import { randomBytes } from 'node:crypto'
import { neonPool } from '@/lib/neon/pool'
import { generateMcpToken, hashMcpToken } from '@/lib/mcp/tokens'
import {
  buildRedirectWithParams,
  isValidCimdClientId,
  isValidRedirectUri,
  sanitizeClientName,
  verifyPkceS256,
} from '@/lib/mcp/oauthCore'

export type ResolvedOAuthClient = {
  clientId: string
  clientName: string
  redirectUris: string[]
}

export type PendingAuthorization = {
  id: string
  clientId: string
  clientName: string
  redirectUri: string
  scope: string
  state: string | null
  resource: string | null
}

let tablesReady: Promise<void> | null = null

export async function ensureOAuthTables(): Promise<void> {
  if (!tablesReady) {
    tablesReady = (async () => {
      const pool = neonPool()
      await pool.query(`
        create table if not exists public.mcp_oauth_clients (
          client_id text primary key,
          client_name text not null,
          redirect_uris text[] not null,
          created_at timestamptz not null default now()
        )
      `)
      await pool.query(`
        create table if not exists public.mcp_oauth_codes (
          id text primary key,
          client_id text not null,
          client_name text not null,
          redirect_uri text not null,
          scope text not null,
          state text,
          resource text,
          code_challenge text not null,
          code_challenge_method text not null default 'S256',
          user_id uuid,
          code_hash text unique,
          approved_at timestamptz,
          used_at timestamptz,
          expires_at timestamptz not null,
          created_at timestamptz not null default now()
        )
      `)
    })().catch((err) => {
      tablesReady = null
      throw err
    })
  }
  return tablesReady
}

export async function registerDynamicClient(input: {
  clientName?: unknown
  redirectUris?: unknown
}): Promise<{
  client_id: string
  client_name: string
  redirect_uris: string[]
  grant_types: string[]
  response_types: string[]
  token_endpoint_auth_method: string
}> {
  if (!Array.isArray(input.redirectUris) || input.redirectUris.length === 0 || input.redirectUris.length > 10) {
    throw new Error('redirect_uris must be an array of 1 to 10 URIs')
  }
  const uris: string[] = []
  for (const item of input.redirectUris) {
    if (typeof item !== 'string' || !isValidRedirectUri(item)) {
      throw new Error('One or more redirect_uris are invalid')
    }
    if (!uris.includes(item)) uris.push(item)
  }

  await ensureOAuthTables()
  const clientId = `trove_client_${randomBytes(16).toString('base64url')}`
  const clientName = sanitizeClientName(
    typeof input.clientName === 'string' ? input.clientName : null,
    'MCP Client',
  )
  await neonPool().query(
    `insert into public.mcp_oauth_clients (client_id, client_name, redirect_uris)
     values ($1, $2, $3::text[])`,
    [clientId, clientName, uris],
  )
  return {
    client_id: clientId,
    client_name: clientName,
    redirect_uris: uris,
    grant_types: ['authorization_code'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  }
}

async function readLimitedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new Error('Metadata document too large')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

export async function resolveOAuthClient(clientId: string): Promise<ResolvedOAuthClient | null> {
  if (!clientId || clientId.length > 2048) return null
  await ensureOAuthTables()
  const existing = await neonPool().query(
    `select client_id, client_name, redirect_uris
     from public.mcp_oauth_clients
     where client_id = $1
     limit 1`,
    [clientId],
  )
  const row = existing.rows[0] as
    | { client_id: string; client_name: string; redirect_uris: string[] }
    | undefined
  if (row) {
    return {
      clientId: row.client_id,
      clientName: row.client_name,
      redirectUris: row.redirect_uris ?? [],
    }
  }

  if (!isValidCimdClientId(clientId)) return null
  try {
    const response = await fetch(clientId, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: { Accept: 'application/json' },
    })
    if (!response.ok) return null
    const raw = await readLimitedText(response, 32 * 1024)
    const doc = JSON.parse(raw) as {
      client_id?: unknown
      client_name?: unknown
      redirect_uris?: unknown
    }
    if (!doc || typeof doc !== 'object' || doc.client_id !== clientId) return null
    if (!Array.isArray(doc.redirect_uris) || doc.redirect_uris.length === 0) return null
    const redirectUris: string[] = []
    for (const uri of doc.redirect_uris) {
      if (typeof uri !== 'string' || !isValidRedirectUri(uri)) return null
      redirectUris.push(uri)
    }
    const hostname = new URL(clientId).hostname
    return {
      clientId,
      clientName: sanitizeClientName(
        typeof doc.client_name === 'string' ? doc.client_name : null,
        hostname,
      ),
      redirectUris,
    }
  } catch {
    return null
  }
}

export async function createPendingAuthorization(input: {
  clientId: string
  clientName: string
  redirectUri: string
  scope: string
  state: string | null
  resource: string | null
  codeChallenge: string
  codeChallengeMethod: string
}): Promise<string> {
  await ensureOAuthTables()
  const id = randomBytes(24).toString('base64url')
  await neonPool().query(
    `insert into public.mcp_oauth_codes (
      id, client_id, client_name, redirect_uri, scope, state, resource,
      code_challenge, code_challenge_method, expires_at
    ) values (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, now() + interval '10 minutes'
    )`,
    [
      id,
      input.clientId,
      input.clientName,
      input.redirectUri,
      input.scope,
      input.state,
      input.resource,
      input.codeChallenge,
      input.codeChallengeMethod,
    ],
  )
  return id
}

export async function getPendingAuthorization(authorizationId: string): Promise<PendingAuthorization | null> {
  if (!authorizationId) return null
  await ensureOAuthTables()
  const result = await neonPool().query(
    `select id, client_id, client_name, redirect_uri, scope, state, resource
     from public.mcp_oauth_codes
     where id = $1
       and used_at is null
       and approved_at is null
       and expires_at > now()
     limit 1`,
    [authorizationId],
  )
  const row = result.rows[0] as
    | {
        id: string
        client_id: string
        client_name: string
        redirect_uri: string
        scope: string
        state: string | null
        resource: string | null
      }
    | undefined
  if (!row) return null
  return {
    id: row.id,
    clientId: row.client_id,
    clientName: row.client_name,
    redirectUri: row.redirect_uri,
    scope: row.scope,
    state: row.state,
    resource: row.resource,
  }
}

export async function approveAuthorization(
  authorizationId: string,
  userId: string,
): Promise<{ redirectUrl: string } | { error: string }> {
  await ensureOAuthTables()
  const code = randomBytes(32).toString('base64url')
  const codeHash = hashMcpToken(code)
  const result = await neonPool().query(
    `update public.mcp_oauth_codes
     set user_id = $2::uuid,
         code_hash = $3,
         approved_at = now(),
         expires_at = now() + interval '5 minutes'
     where id = $1
       and approved_at is null
       and used_at is null
       and expires_at > now()
     returning redirect_uri, state`,
    [authorizationId, userId, codeHash],
  )
  const row = result.rows[0] as { redirect_uri: string; state: string | null } | undefined
  if (!row) return { error: 'This authorization request has expired or was already used.' }
  return {
    redirectUrl: buildRedirectWithParams(row.redirect_uri, {
      code,
      state: row.state,
    }),
  }
}

export async function denyAuthorization(
  authorizationId: string,
): Promise<{ redirectUrl: string } | { error: string }> {
  await ensureOAuthTables()
  const result = await neonPool().query(
    `update public.mcp_oauth_codes
     set used_at = now()
     where id = $1
       and approved_at is null
       and used_at is null
       and expires_at > now()
     returning redirect_uri, state`,
    [authorizationId],
  )
  const row = result.rows[0] as { redirect_uri: string; state: string | null } | undefined
  if (!row) return { error: 'This authorization request has expired or was already used.' }
  return {
    redirectUrl: buildRedirectWithParams(row.redirect_uri, {
      error: 'access_denied',
      state: row.state,
    }),
  }
}

export async function exchangeAuthorizationCode(input: {
  code: string
  clientId: string
  redirectUri: string
  codeVerifier: string
}): Promise<
  | { access_token: string; token_type: 'Bearer'; scope: string }
  | { error: string; error_description: string }
> {
  if (!input.code || !input.clientId || !input.redirectUri || !input.codeVerifier) {
    return { error: 'invalid_request', error_description: 'Missing required token parameters.' }
  }
  await ensureOAuthTables()
  const pool = neonPool()
  const codeHash = hashMcpToken(input.code)
  const consumed = await pool.query(
    `update public.mcp_oauth_codes
     set used_at = now()
     where code_hash = $1
       and used_at is null
       and approved_at is not null
       and expires_at > now()
     returning client_id, client_name, redirect_uri, scope, code_challenge, user_id`,
    [codeHash],
  )
  const row = consumed.rows[0] as
    | {
        client_id: string
        client_name: string
        redirect_uri: string
        scope: string
        code_challenge: string
        user_id: string | null
      }
    | undefined
  if (!row || !row.user_id) {
    return { error: 'invalid_grant', error_description: 'Authorization code is invalid or expired.' }
  }
  if (row.client_id !== input.clientId || row.redirect_uri !== input.redirectUri) {
    return { error: 'invalid_grant', error_description: 'Client or redirect_uri mismatch.' }
  }
  if (!verifyPkceS256(input.codeVerifier, row.code_challenge)) {
    return { error: 'invalid_grant', error_description: 'PKCE verification failed.' }
  }

  const created = generateMcpToken()
  const label = `${row.client_name} (OAuth)`.slice(0, 60)
  const scopes = row.scope.split(/\s+/).filter(Boolean)
  await pool.query(
    `insert into public.trove_mcp_tokens (user_id, token_hash, token_prefix, label, scopes)
     values ($1::uuid, $2, $3, $4, $5::text[])`,
    [row.user_id, created.tokenHash, created.tokenPrefix, label, scopes],
  )
  return {
    access_token: created.token,
    token_type: 'Bearer',
    scope: scopes.join(' '),
  }
}
