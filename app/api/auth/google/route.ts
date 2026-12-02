import { NextResponse } from 'next/server'
import { safeNextPath } from '@/lib/auth/safeNext'
import { authOrigin, openGoogleNonce, startNeonGoogle } from '@/lib/neon/accounts'

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const from = params.get('from')
  const next = safeNextPath(params.get('next'))
  const nonce = await openGoogleNonce()
  const callback = new URL(`${authOrigin()}/auth/neon`)
  callback.searchParams.set('nonce', nonce)
  if (from === 'mobile') callback.searchParams.set('from', 'mobile')
  if (next) callback.searchParams.set('next', next)
  const result = await startNeonGoogle(callback.toString())
  if (!result.url) {
    return NextResponse.json({ error: result.error ?? 'Could not start Google sign-in.' }, { status: 400 })
  }
  return NextResponse.json({ url: result.url })
}
