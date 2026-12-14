import { decodeOgText } from './decodeEntities'

export const OG_PAGE_MS = 3500

export type OgPreview = {
  url: string
  title: string
  description?: string
  image?: string
  siteName?: string
}

export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function metaContent(html: string, key: string): string | undefined {
  const pattern = new RegExp(`<meta\\b[^>]+(?:property|name)=(["'])${key}\\1[^>]+content=(["'])([\\s\\S]*?)\\2`, 'i')
  const swapped = new RegExp(`<meta\\b[^>]+content=(["'])([\\s\\S]*?)\\1[^>]+(?:property|name)=(["'])${key}\\3`, 'i')
  return html.match(pattern)?.[3] ?? html.match(swapped)?.[2]
}

function tagTitleContent(html: string): string | undefined {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  return m?.[1]?.trim() || undefined
}

const PLATFORM_TITLE = /^([\s\S]+?)\s+on\s+(Instagram|Threads|Facebook):\s*["']([\s\S]+?)["']\s*$/

const GENERIC_SOCIAL_TITLES = new Set([
  'facebook',
  'facebook.com',
  'm.facebook.com',
  'web.facebook.com',
  'fb.watch',
  'fb.com',
  'instagram',
  'instagram.com',
  'threads',
  'threads.net',
  'tiktok',
  'tiktok.com',
  'vt.tiktok.com',
  'vm.tiktok.com',
  'm.tiktok.com',
  'tiktok - make your day',
  'log in or sign up to view',
  'watch',
  'reels',
])

export function isGenericPreviewTitle(title: string | undefined, host: string, siteName?: string): boolean {
  const t = (title ?? '').trim().toLowerCase()
  if (!t) return true
  if (/^log ?in\b/.test(t) || /^sign ?up\b/.test(t)) return true
  if (GENERIC_SOCIAL_TITLES.has(t)) return true
  if (host && t === host.toLowerCase()) return true
  if (siteName && t === siteName.trim().toLowerCase()) return true
  return false
}

export function fieldsFromOEmbed(
  data: Record<string, unknown> | null,
  url: string,
  siteName: string,
): OgPreview | null {
  if (!data) return null
  const oembedTitle = decodeOgText(typeof data.title === 'string' ? data.title : undefined) ?? ''
  const author = decodeOgText(typeof data.author_name === 'string' ? data.author_name : undefined) ?? ''
  const image = decodeOgText(typeof data.thumbnail_url === 'string' ? data.thumbnail_url : undefined) ?? ''
  const split = oembedTitle.match(PLATFORM_TITLE)
  const caption = split?.[3]?.trim() || (oembedTitle && oembedTitle !== author && !split ? oembedTitle : '')
  const title = author || split?.[1]?.trim() || caption
  if (!title && !image) return null
  return {
    url,
    title: title || siteName,
    description: title && caption && caption !== title ? caption : undefined,
    image: image || undefined,
    siteName,
  }
}

function oEmbedTargets(url: string): { endpoint: string; siteName: string }[] {
  let host = ''
  try {
    host = new URL(url).hostname.toLowerCase()
  } catch {
    return []
  }
  if (host.includes('tiktok')) {
    return [{ endpoint: `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`, siteName: 'TikTok' }]
  }
  if (host.includes('instagram')) {
    return [{ endpoint: `https://api.instagram.com/oembed/?url=${encodeURIComponent(url)}`, siteName: 'Instagram' }]
  }
  if (host.includes('threads')) {
    return [{ endpoint: `https://www.threads.net/oembed?url=${encodeURIComponent(url)}`, siteName: 'Threads' }]
  }
  if (host.includes('facebook') || host.includes('fb.com') || host.includes('fb.watch')) {
    return [
      { endpoint: `https://www.facebook.com/plugins/post/oembed.json?url=${encodeURIComponent(url)}&omitscript=true`, siteName: 'Facebook' },
      { endpoint: `https://www.facebook.com/plugins/video/oembed.json?url=${encodeURIComponent(url)}&omitscript=true`, siteName: 'Facebook' },
    ]
  }
  return []
}

const SHORT_REDIRECT_HOSTS = new Set([
  'vt.tiktok.com',
  'vm.tiktok.com',
  'fb.watch',
  'share.google',
  'search.app',
  'g.co',
  'goo.gl',
  't.co',
  'bit.ly',
  'tinyurl.com',
  'amzn.to',
])

const WEB_BROWSER_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
const SOCIAL_CRAWLER_UA =
  'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'

function isSocialHost(host: string): boolean {
  return /facebook|fb\.com|fb\.watch|instagram|threads\.net|tiktok/.test(host)
}

async function resolveShortSocialUrl(url: string): Promise<string[]> {
  let host = ''
  try {
    host = new URL(url).hostname.replace(/^www\./, '').toLowerCase()
  } catch {
    return [url]
  }
  if (!SHORT_REDIRECT_HOSTS.has(host)) {
    return [url]
  }
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: {
        'User-Agent': isSocialHost(host) ? SOCIAL_CRAWLER_UA : WEB_BROWSER_UA,
        Accept: 'text/html',
      },
      signal: AbortSignal.timeout(3000),
    })
    if (res.url && res.url !== url) return [res.url, url]
  } catch {
    // keep original url
  }
  return [url]
}

async function readOEmbed(endpoint: string, url: string, siteName: string): Promise<OgPreview | null> {
  try {
    const res = await fetch(endpoint, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(2500),
    })
    if (!res.ok) return null
    const data = await res.json() as Record<string, unknown>
    return fieldsFromOEmbed(data, url, siteName)
  } catch {
    return null
  }
}

function useful(preview: OgPreview | null, host: string): preview is OgPreview {
  if (!preview?.title) return false
  return !isGenericPreviewTitle(preview.title, host, preview.siteName)
}

export function parseHtmlPreview(
  html: string,
  url: string,
  host: string,
  fallback?: OgPreview | null,
): OgPreview {
  const siteName =
    decodeOgText(metaContent(html, 'og:site_name'))
    ?? fallback?.siteName
    ?? host
  const rawHtmlTitle = decodeOgText(
    metaContent(html, 'og:title')
    ?? metaContent(html, 'twitter:title')
    ?? tagTitleContent(html),
  )
  const rawHtmlDesc = decodeOgText(
    metaContent(html, 'og:description')
    ?? metaContent(html, 'twitter:description')
    ?? metaContent(html, 'description'),
  )
  const rawHtmlImage = decodeOgText(
    metaContent(html, 'og:image')
    ?? metaContent(html, 'og:image:secure_url')
    ?? metaContent(html, 'twitter:image'),
  )

  let htmlTitle = rawHtmlTitle
  let htmlDesc = rawHtmlDesc
  if (htmlTitle) {
    const split = htmlTitle.match(PLATFORM_TITLE)
    if (split) {
      htmlTitle = split[1]?.trim() || htmlTitle
      const quoted = split[3]?.trim()
      if (quoted && !htmlDesc) htmlDesc = quoted
    }
  }

  const htmlTitleUsable = !!htmlTitle && !isGenericPreviewTitle(htmlTitle, host, siteName)
  const fallbackTitleUsable = useful(fallback ?? null, host)
  const title = htmlTitleUsable
    ? htmlTitle!
    : fallbackTitleUsable
      ? fallback!.title
      : (htmlTitle || fallback?.title || host)
  const rawDesc = (htmlDesc && !isGenericPreviewTitle(htmlDesc, host, siteName) ? htmlDesc : undefined)
    ?? fallback?.description
  const description = rawDesc && rawDesc.trim() !== title.trim() ? rawDesc.trim() : undefined

  return {
    url,
    title,
    description,
    image: rawHtmlImage ?? fallback?.image,
    siteName,
  }
}

/** oEmbed in parallel, then one short HTML scrape. Never waits on a stalled Facebook socket. */
export async function fetchLinkPreview(url: string): Promise<OgPreview> {
  const host = hostnameOf(url)
  const candidates = await resolveShortSocialUrl(url)
  const resolvedUrl = candidates[0] ?? url
  const targets = oEmbedTargets(resolvedUrl)
  const oembeds = await Promise.all(targets.map(target => readOEmbed(target.endpoint, url, target.siteName)))
  const fromOembed = oembeds.find(item => useful(item, host)) ?? oembeds.find(item => item?.title || item?.image) ?? null
  if (fromOembed && useful(fromOembed, host) && fromOembed.image) return fromOembed

  const resolvedHost = hostnameOf(resolvedUrl)
  try {
    const response = await fetch(resolvedUrl, {
      headers: {
        'User-Agent': isSocialHost(resolvedHost) ? SOCIAL_CRAWLER_UA : WEB_BROWSER_UA,
        Accept: 'text/html',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(OG_PAGE_MS),
    })
    const finalUrl = response.url || resolvedUrl
    const finalHost = hostnameOf(finalUrl)
    const html = await response.text()
    return parseHtmlPreview(html, finalUrl, finalHost, fromOembed)
  } catch {
    return fromOembed ?? { url: resolvedUrl, title: resolvedHost, siteName: resolvedHost }
  }
}
