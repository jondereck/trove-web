import { getPublicOrigin, metadataCorsOptionsRequestHandler } from 'mcp-handler'
import { buildAuthServerMetadata } from '@/lib/mcp/oauthCore'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Cache-Control': 'public, max-age=3600',
}

export function GET(req: Request) {
  const origin = getPublicOrigin(req).replace(/\/$/, '')
  return Response.json(buildAuthServerMetadata(origin), {
    headers: CORS_HEADERS,
  })
}

export function OPTIONS() {
  return metadataCorsOptionsRequestHandler()()
}
