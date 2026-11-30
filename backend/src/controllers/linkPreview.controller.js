import dns from 'dns/promises'
import dnsCallback from 'dns'
import net from 'net'
import http from 'http'
import https from 'https'
import axios from 'axios'

const FETCH_TIMEOUT_MS = 5000
const MAX_BYTES = 2 * 1024 * 1024
const USER_AGENT = 'Mozilla/5.0 (compatible; PulseLinkPreview/1.0; +https://pulse.affiliateroulette.com)'

// In-memory cache — link previews are cheap to re-derive but expensive (a real network round
// trip) to fetch, and the same URL is commonly shared/forwarded by multiple users/messages.
const cache = new Map() // url -> { data, expires }
const CACHE_TTL_MS = 60 * 60 * 1000

export function isPrivateIp(ip) {
  ip = String(ip || '').toLowerCase()
  // An IPv4 address written as IPv6 (::ffff:127.0.0.1) is still that IPv4 address.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip)
  if (mapped) ip = mapped[1]
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number)
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||  // carrier-grade NAT
      (a === 169 && b === 254) ||            // link-local, cloud metadata
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) || // benchmarking
      a >= 224                               // multicast and reserved
    )
  }
  // IPv6 unspecified, loopback, link-local, unique-local, multicast
  return ip === '::' || ip === '::1' || ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('ff')
}

// Every connection the preview makes, including each redirect, resolves the name through this
// and refuses a private address at connect time. Checking only the first URL would let a public
// page redirect to an internal one (or a name that answers differently a second later, "DNS
// rebinding") and have our server fetch it.
function safeLookup(hostname, options, callback) {
  dnsCallback.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err)
    if (!addresses.length || addresses.some((a) => isPrivateIp(a.address))) return callback(new Error('URL not allowed'))
    if (options?.all) return callback(null, addresses)
    callback(null, addresses[0].address, addresses[0].family)
  })
}
export { safeLookup }

// A redirect to a bare IP address skips the name lookup, so redirects are also checked here.
export function refuseInternalRedirect(options) {
  const host = String(options?.hostname || '').replace(/^\[|\]$/g, '')
  if (host === 'localhost' || (net.isIP(host) && isPrivateIp(host))) throw new Error('URL not allowed')
}

const httpAgent = new http.Agent({ lookup: safeLookup })
const httpsAgent = new https.Agent({ lookup: safeLookup })

// Fetching an arbitrary user-supplied URL server-side is a classic SSRF vector (probing internal
// services, cloud metadata endpoints, etc.) — resolve the hostname ourselves and refuse anything
// that lands on a private/loopback/link-local address instead of trusting axios to just fetch it.
async function assertPublicUrl(url) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('Invalid URL')
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Only http/https URLs are supported')
  const hostname = parsed.hostname
  if (hostname === 'localhost') throw new Error('URL not allowed')
  const records = await dns.lookup(hostname, { all: true })
  if (records.some((r) => isPrivateIp(r.address))) throw new Error('URL not allowed')
  return parsed
}

// Reads <meta> tags with a plain left to right scan. The old patterns (two [^>]+ around a fixed
// word) took 38 seconds on a crafted 500 KB page, and Node does one thing at a time: a member
// sharing such a link would have frozen Pulse for everyone. This is linear in the page size.
const META_SCAN_BYTES = 256 * 1024 // meta tags live in <head>
const ATTR_RE = /([a-zA-Z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

export function readMetaTags(html) {
  const tags = []
  const text = html.slice(0, META_SCAN_BYTES)
  const lower = text.toLowerCase()
  let at = 0
  while (tags.length < 300) {
    const start = lower.indexOf('<meta', at)
    if (start === -1) break
    const end = lower.indexOf('>', start)
    if (end === -1) break
    const attrs = {}
    for (const m of text.slice(start + 5, end).matchAll(ATTR_RE)) attrs[m[1].toLowerCase()] = m[2] ?? m[3]
    tags.push(attrs)
    at = end + 1
  }
  return tags
}

export function extractMeta(tags, attrs) {
  for (const attr of attrs) {
    const want = attr.toLowerCase()
    const tag = tags.find((t) => (t.property || t.name || '').toLowerCase() === want && t.content !== undefined)
    if (tag) return tag.content
  }
  return null
}

function decodeEntities(str) {
  if (!str) return str
  return str
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
}

function resolveUrl(maybeRelative, base) {
  if (!maybeRelative) return null
  try {
    return new URL(maybeRelative, base).toString()
  } catch {
    return null
  }
}

export async function getLinkPreview(req, res, next) {
  try {
    const { url } = req.query
    if (!url) return res.status(400).json({ error: 'url required' })

    const cached = cache.get(url)
    if (cached && cached.expires > Date.now()) return res.json(cached.data)
    if (cache.size > 1000) cache.clear() // crude bound on unbounded growth

    const parsed = await assertPublicUrl(url)

    const response = await axios.get(parsed.toString(), {
      timeout: FETCH_TIMEOUT_MS,
      maxContentLength: MAX_BYTES,
      maxRedirects: 5,
      httpAgent,
      httpsAgent,
      beforeRedirect: refuseInternalRedirect,
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
      responseType: 'text',
      validateStatus: (s) => s >= 200 && s < 300,
    })

    const contentType = response.headers['content-type'] || ''
    if (!contentType.includes('text/html')) {
      const data = null
      cache.set(url, { data, expires: Date.now() + CACHE_TTL_MS })
      return res.json(data)
    }

    const html = String(response.data || '')
    const finalUrl = response.request?.res?.responseUrl || parsed.toString()
    const tags = readMetaTags(html)
    const titleTagMatch = html.slice(0, META_SCAN_BYTES).match(/<title[^>]*>([^<]*)<\/title>/i)

    const data = {
      url: finalUrl,
      title: decodeEntities(extractMeta(tags, ['og:title', 'twitter:title']) || titleTagMatch?.[1]?.trim() || null),
      description: decodeEntities(extractMeta(tags, ['og:description', 'twitter:description', 'description'])),
      image: resolveUrl(extractMeta(tags, ['og:image', 'twitter:image']), finalUrl),
      siteName: decodeEntities(extractMeta(tags, ['og:site_name'])) || new URL(finalUrl).hostname,
    }

    if (!data.title && !data.description && !data.image) {
      cache.set(url, { data: null, expires: Date.now() + CACHE_TTL_MS })
      return res.json(null)
    }

    cache.set(url, { data, expires: Date.now() + CACHE_TTL_MS })
    res.json(data)
  } catch {
    // Any failure (unreachable host, blocked by SSRF guard, timeout, non-2xx, etc.) just means
    // no preview — the message itself still renders fine as plain linkified text.
    res.json(null)
  }
}
