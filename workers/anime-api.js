// Optional Cloudflare Worker for live on-demand Anime search & mirror extraction
// Supports: animenosub.to, anitaku.io, animegg.org
// Endpoints:
//   GET /?action=search&q=one+piece
//   GET /?action=latest
//   GET /?action=episode&url=https://animenosub.to/...

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8'
};

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

const ALLOWED_BASES = [
  'https://animenosub.to',
  'https://anitaku.io',
  'https://www.animegg.org'
];

function decodeHtml(str = '') {
  return str
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/<[^>]+>/g, '')
    .trim();
}

function extractMirrorsFromHtml(html, defaultLabel = 'HD Server') {
  const mirrors = [];
  const seen = new Set();
  const selectMatch = html.match(/<select[^>]*class="[^"]*mirror[^"]*"[^>]*>([\s\S]*?)<\/select>/i);
  if (selectMatch) {
    const optRe = /<option\b([^>]*)>([\s\S]*?)<\/option>/gi;
    let m;
    while ((m = optRe.exec(selectMatch[1])) !== null) {
      const attrs = m[1];
      const label = decodeHtml(m[2]) || defaultLabel;
      const valMatch = attrs.match(/value="([^"]+)"/i);
      if (!valMatch || label.includes('Select Video Server')) continue;
      const rawVal = valMatch[1].trim();
      let embedHtml = '';
      if (rawVal.startsWith('http://') || rawVal.startsWith('https://')) {
        embedHtml = `<iframe src="${rawVal}" width="100%" height="100%" frameborder="0" allowfullscreen></iframe>`;
      } else {
        try {
          embedHtml = atob(rawVal);
        } catch { continue; }
      }
      const srcMatch = embedHtml.match(/<iframe[^>]+src=["']([^"']+)["']/i);
      if (!srcMatch) continue;
      let embedUrl = srcMatch[1].trim();
      if (embedUrl.startsWith('//')) embedUrl = 'https:' + embedUrl;
      if (!embedUrl || seen.has(embedUrl)) continue;
      seen.add(embedUrl);
      mirrors.push({ index: mirrors.length + 1, label, embedHtml, embedUrl });
    }
  }
  return mirrors;
}

async function searchSource(base, sourceName, query) {
  const url = `${base}/wp-json/wp/v2/posts?search=${encodeURIComponent(query)}&per_page=20`;
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!r.ok) return [];
    const posts = await r.json();
    return (Array.isArray(posts) ? posts : []).map(p => ({
      title: decodeHtml(p?.title?.rendered || ''),
      link: p.link,
      pubDate: p.date_gmt || p.date || '',
      source: sourceName
    }));
  } catch {
    return [];
  }
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: CORS_HEADERS });
    }
    const url = new URL(request.url);
    const action = url.searchParams.get('action') || 'latest';

    if (action === 'search') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) return new Response(JSON.stringify({ results: [] }), { headers: CORS_HEADERS });
      const [a, b] = await Promise.all([
        searchSource('https://animenosub.to', 'animenosub', q),
        searchSource('https://anitaku.io', 'anitaku', q)
      ]);
      return new Response(JSON.stringify({ results: [...a, ...b] }), { headers: CORS_HEADERS });
    }

    if (action === 'episode') {
      const targetUrl = url.searchParams.get('url') || '';
      if (!ALLOWED_BASES.some(b => targetUrl.startsWith(b))) {
        return new Response(JSON.stringify({ error: 'Unsupported source URL' }), { status: 400, headers: CORS_HEADERS });
      }
      const res = await fetch(targetUrl, { headers: { 'User-Agent': UA } });
      const html = await res.text();
      const mirrors = extractMirrorsFromHtml(html, targetUrl.includes('anitaku.io') ? 'Anitaku HD (Sub)' : 'SUB - Server 1');
      const thumbMatch = html.match(/<meta property="og:image" content="([^"]+)"/i);
      const descMatch = html.match(/<meta property="og:description" content="([^"]+)"/i);
      return new Response(JSON.stringify({
        link: targetUrl,
        thumbnail: thumbMatch ? thumbMatch[1] : '',
        description: descMatch ? decodeHtml(descMatch[1]) : '',
        mirrors
      }), { headers: CORS_HEADERS });
    }

    return new Response(JSON.stringify({ ok: true, endpoints: ['search', 'episode'] }), { headers: CORS_HEADERS });
  }
};
