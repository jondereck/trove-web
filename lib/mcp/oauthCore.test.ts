import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildAuthServerMetadata,
  buildRedirectWithParams,
  computeS256Challenge,
  isValidCimdClientId,
  isValidRedirectUri,
  normalizeRequestedScopes,
  sanitizeClientName,
  verifyPkceS256,
} from './oauthCore'

describe('buildAuthServerMetadata', () => {
  it('normalizes trailing slashes and exposes OAuth 2.1 + CIMD metadata', () => {
    const meta = buildAuthServerMetadata('https://web-trove.vercel.app/')
    assert.equal(meta.issuer, 'https://web-trove.vercel.app')
    assert.equal(meta.authorization_endpoint, 'https://web-trove.vercel.app/oauth/authorize')
    assert.equal(meta.token_endpoint, 'https://web-trove.vercel.app/api/oauth/token')
    assert.equal(meta.registration_endpoint, 'https://web-trove.vercel.app/api/oauth/register')
    assert.deepEqual(meta.code_challenge_methods_supported, ['S256'])
    assert.deepEqual(meta.token_endpoint_auth_methods_supported, ['none'])
    assert.equal(meta.client_id_metadata_document_supported, true)
  })
})

describe('normalizeRequestedScopes', () => {
  it('keeps allowed scopes and falls back to trove:read when empty or unknown', () => {
    assert.deepEqual(normalizeRequestedScopes(null), ['trove:read'])
    assert.deepEqual(normalizeRequestedScopes('openid profile email'), ['trove:read'])
    assert.deepEqual(normalizeRequestedScopes('openid trove:write trove:read'), ['trove:write', 'trove:read'])
    assert.deepEqual(normalizeRequestedScopes('trove:write'), ['trove:write'])
  })
})

describe('PKCE S256', () => {
  const validVerifier = 'a'.repeat(43)
  const challenge = computeS256Challenge(validVerifier)

  it('verifies matching verifier and rejects mismatches or invalid lengths', () => {
    assert.equal(verifyPkceS256(validVerifier, challenge), true)
    assert.equal(verifyPkceS256('b'.repeat(43), challenge), false)
    assert.equal(verifyPkceS256('short', computeS256Challenge('short')), false)
    assert.equal(verifyPkceS256('a'.repeat(129), computeS256Challenge('a'.repeat(129))), false)
    assert.equal(verifyPkceS256(`${'a'.repeat(42)}!`, computeS256Challenge(`${'a'.repeat(42)}!`)), false)
  })
})

describe('isValidRedirectUri', () => {
  it('allows https, loopback http, and custom app schemes without fragments', () => {
    assert.equal(isValidRedirectUri('https://chatgpt.com/connector_platform_oauth_redirect'), true)
    assert.equal(isValidRedirectUri('http://127.0.0.1:54321/callback'), true)
    assert.equal(isValidRedirectUri('http://localhost:3000/cb'), true)
    assert.equal(isValidRedirectUri('http://[::1]:8080/cb'), true)
    assert.equal(isValidRedirectUri('cursor://anysphere.cursor-mcp/oauth/callback'), true)
  })

  it('blocks non-loopback http, dangerous schemes, and fragments', () => {
    assert.equal(isValidRedirectUri('http://evil.example.com/cb'), false)
    assert.equal(isValidRedirectUri('javascript:alert(1)'), false)
    assert.equal(isValidRedirectUri('data:text/html,hi'), false)
    assert.equal(isValidRedirectUri('file:///etc/passwd'), false)
    assert.equal(isValidRedirectUri('https://example.com/cb#frag'), false)
  })
})

describe('isValidCimdClientId', () => {
  it('accepts valid public https metadata URLs with non-root path', () => {
    assert.equal(isValidCimdClientId('https://cursor.com/oauth/mcp-client.json'), true)
  })

  it('rejects root paths, http, credentials, fragments, and private/loopback hosts', () => {
    assert.equal(isValidCimdClientId('https://cursor.com/'), false)
    assert.equal(isValidCimdClientId('http://cursor.com/oauth/mcp-client.json'), false)
    assert.equal(isValidCimdClientId('https://user:pass@cursor.com/oauth/client.json'), false)
    assert.equal(isValidCimdClientId('https://cursor.com/oauth/client.json#x'), false)
    assert.equal(isValidCimdClientId('https://localhost/client.json'), false)
    assert.equal(isValidCimdClientId('https://127.0.0.1/client.json'), false)
    assert.equal(isValidCimdClientId('https://169.254.169.254/latest/meta-data'), false)
    assert.equal(isValidCimdClientId('https://10.0.0.1/client.json'), false)
    assert.equal(isValidCimdClientId('https://192.168.1.10/client.json'), false)
    assert.equal(isValidCimdClientId('https://172.16.0.5/client.json'), false)
    assert.equal(isValidCimdClientId('https://[::1]/client.json'), false)
  })
})

describe('buildRedirectWithParams & sanitizeClientName', () => {
  it('appends non-empty params cleanly to existing query params', () => {
    const out = buildRedirectWithParams('cursor://callback?foo=1', { code: 'abc', state: null, empty: '' })
    assert.equal(out, 'cursor://callback?foo=1&code=abc')
  })

  it('strips control chars and enforces fallback', () => {
    assert.equal(sanitizeClientName('  Cursor\n\tApp  '), 'Cursor App')
    assert.equal(sanitizeClientName('   ', 'cursor.com'), 'cursor.com')
  })
})
