import { registerDynamicClient } from '@/lib/mcp/oauthServer'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
}

export async function POST(req: Request) {
  let body: { client_name?: unknown; redirect_uris?: unknown } | null = null
  try {
    body = (await req.json()) as { client_name?: unknown; redirect_uris?: unknown }
  } catch {
    return Response.json(
      { error: 'invalid_client_metadata', error_description: 'Request body must be valid JSON.' },
      { status: 400, headers: CORS_HEADERS },
    )
  }

  try {
    const client = await registerDynamicClient({
      clientName: body?.client_name,
      redirectUris: body?.redirect_uris,
    })
    return Response.json(client, { status: 201, headers: CORS_HEADERS })
  } catch (err) {
    return Response.json(
      {
        error: 'invalid_client_metadata',
        error_description: err instanceof Error ? err.message : 'Invalid client metadata.',
      },
      { status: 400, headers: CORS_HEADERS },
    )
  }
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS })
}
