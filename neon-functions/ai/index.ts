const DEFAULT_CHAT_MODEL = 'gpt-5-4-mini'

const ALLOWED_GATEWAY_MODELS = new Set([
  'gpt-5-4-mini',
  'gpt-5-4-nano',
  'gpt-5-4',
  'gemini-3-flash',
  'gemini-3-5-flash',
  'gemini-3-1-flash-lite',
  'claude-haiku-4-5',
  'claude-haiku-5-5',
  'claude-sonnet-4-6',
  'claude-sonnet-5-5',
])

type ChatMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content?: string | null
  tool_call_id?: string
  name?: string
  tool_calls?: Array<{
    id: string
    type: 'function'
    function: { name: string; arguments: string }
  }>
}

function resolveChatConfig(requestedModel?: string): {
  url: string
  apiKey: string
  model: string
  via: 'neon-gateway' | 'openai'
} | null {
  const envModel = (process.env.AI_CHAT_MODEL ?? '').trim()
  const baseModel =
    envModel && envModel !== 'gpt-5-mini' ? envModel : DEFAULT_CHAT_MODEL
  const pickedModel =
    requestedModel && ALLOWED_GATEWAY_MODELS.has(requestedModel.trim())
      ? requestedModel.trim()
      : baseModel
  const gwBase = (process.env.NEON_AI_GATEWAY_BASE_URL ?? '').replace(/\/$/, '')
  const gwToken = process.env.NEON_AI_GATEWAY_TOKEN ?? ''
  if (gwBase && gwToken) {
    return {
      url: `${gwBase}/v1/chat/completions`,
      apiKey: gwToken,
      model: pickedModel,
      via: 'neon-gateway',
    }
  }
  const openaiKey = process.env.OPENAI_API_KEY ?? ''
  if (openaiKey) {
    return {
      url: 'https://api.openai.com/v1/chat/completions',
      apiKey: openaiKey,
      model: process.env.AI_CHAT_MODEL?.trim() || 'gpt-4o-mini',
      via: 'openai',
    }
  }
  return null
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST') {
      return Response.json({ error: 'POST only' }, { status: 405 })
    }
    const body = (await request.json().catch(() => null)) as {
      system?: string
      user?: string
      messages?: ChatMessage[]
      tools?: unknown[]
      tool_choice?: unknown
      model?: string
      max_tokens?: number
      user_id?: string | null
      install_id?: string | null
      action?: string
    } | null
    const cfg = resolveChatConfig(body?.model)
    if (!cfg) {
      return Response.json(
        { error: 'NEON_AI_GATEWAY_TOKEN / OPENAI_API_KEY not configured' },
        { status: 500 },
      )
    }
    const hasMessages = Array.isArray(body?.messages) && body.messages.length > 0
    if (!hasMessages && !body?.user) {
      return Response.json({ error: 'Missing "user" prompt or "messages"' }, { status: 400 })
    }
    if (!body?.user_id && !body?.install_id) {
      return Response.json({ error: 'Missing client id' }, { status: 400 })
    }
    const requested = body.max_tokens ?? (hasMessages ? 1024 : 512)
    const maxOut = /^gpt-5/i.test(cfg.model) ? Math.max(requested, 256) : requested
    const tokenField = /^gpt-5/i.test(cfg.model)
      ? { max_completion_tokens: maxOut }
      : { max_tokens: maxOut }

    const messages: ChatMessage[] = hasMessages
      ? [
          ...(body.system && body.messages?.[0]?.role !== 'system'
            ? [{ role: 'system' as const, content: body.system }]
            : []),
          ...(body.messages ?? []),
        ]
      : [
          ...(body.system ? [{ role: 'system' as const, content: body.system }] : []),
          { role: 'user' as const, content: body.user! },
        ]

    const payload: Record<string, unknown> = {
      model: cfg.model,
      ...tokenField,
      messages,
    }
    if (Array.isArray(body.tools) && body.tools.length > 0) {
      payload.tools = body.tools
      payload.tool_choice = body.tool_choice ?? 'auto'
    }

    const response = await fetch(cfg.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify(payload),
    })
    if (!response.ok) {
      const label = cfg.via === 'neon-gateway' ? 'AI Gateway' : 'OpenAI'
      const detail = await response.text().catch(() => '')
      return Response.json(
        {
          error: `${label} ${response.status}`,
          model: cfg.model,
          via: cfg.via,
          detail: detail.slice(0, 400),
        },
        { status: 502 },
      )
    }
    const data = (await response.json()) as {
      choices?: Array<{
        message?: {
          role?: string
          content?: string | null
          tool_calls?: Array<{
            id: string
            type: 'function'
            function: { name: string; arguments: string }
          }>
        }
        finish_reason?: string
      }>
    }
    const msg = data.choices?.[0]?.message
    return Response.json({
      content: msg?.content ?? '',
      tool_calls: msg?.tool_calls ?? [],
      message: msg ?? null,
      model: cfg.model,
      via: cfg.via,
    })
  },
}
