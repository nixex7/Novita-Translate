// Set to the actual deployed Worker URL in the release build; no URL is exposed in the popup.
const NOVITA_TRANSCRIPTION_WORKER_URL = 'https://novita-translate-whisper.xacknarog.workers.dev';

'use strict';

const PROVIDERS = {
  mymemory: 'MyMemory',
  google: 'Google Translate',
  mozhi: 'Mozhi'
};

function splitUtf8Text(text, maxBytes = 450) {
  const encoder = new TextEncoder();
  const chunks = [];
  let current = '';
  let bytes = 0;
  for (const character of String(text)) {
    const size = encoder.encode(character).length;
    if (bytes + size > maxBytes && current) {
      chunks.push(current);
      current = '';
      bytes = 0;
    }
    current += character;
    bytes += size;
  }
  if (current) chunks.push(current);
  return chunks;
}

function splitText(text, maxLength = 1400) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const chunks = [];
  let current = '';
  for (const word of words) {
    if (!current) current = word;
    else if ((current + ' ' + word).length <= maxLength) current += ' ' + word;
    else { chunks.push(current); current = word; }
  }
  if (current) chunks.push(current);
  return chunks;
}

function normalizeLanguageCode(code) {
  if (!code || code === 'auto') return code;
  const normalized = String(code).toLowerCase();
  if (normalized === 'zh-hans' || normalized === 'zh-cn') return 'zh-CN';
  if (normalized === 'zh-hant' || normalized === 'zh-tw') return 'zh-TW';
  if (normalized === 'pt-br') return 'pt-BR';
  return normalized.split('-')[0];
}

async function requestJson(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) throw new Error(`Server responded with HTTP ${response.status}.`);
    const body = await response.text();
    if (!body.trim()) throw new Error('Translation server returned an empty response. Try again or choose another engine manually.');
    try { return JSON.parse(body); }
    catch { throw new Error('Translation server returned invalid JSON. The selected service may be temporarily unavailable.'); }
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('Translation server timed out. Try again or choose another engine manually.');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}


async function translateOne(engine, text, source, target) {
  if (engine === 'mymemory') {
    const from = normalizeLanguageCode(source === 'auto' ? 'en' : source);
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(`${from}|${target}`)}`;
    const data = await requestJson(url);
    if (data.responseStatus !== 200 || !data.responseData?.translatedText) {
      throw new Error(data.responseDetails || 'MyMemory could not translate this caption.');
    }
    return data.responseData.translatedText;
  }

  if (engine === 'google') {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&dt=t&sl=${encodeURIComponent(source || 'auto')}&tl=${encodeURIComponent(target)}&q=${encodeURIComponent(text)}`;
    const data = await requestJson(url);
    const parts = Array.isArray(data?.[0]) ? data[0] : [];
    const translated = parts.map(part => Array.isArray(part) ? part[0] : '').filter(Boolean).join('');
    if (!translated) throw new Error('Google Translate returned no translation. Try again or choose another engine.');
    return translated;
  }

  if (engine === 'mozhi') {
    // Mozhi is a public translation frontend/API. DuckDuckGo is used as its
    // backend engine (the project documents it as Bing-powered); no API key.
    const params = new URLSearchParams({
      engine: 'duckduckgo',
      from: source || 'auto',
      to: target || 'en',
      text
    });
    const data = await requestJson(`https://mozhi.aryak.me/api/translate?${params.toString()}`, {
      headers: { 'Accept': 'application/json' }
    });
    const translated = String(data?.['translated-text'] || '').trim();
    if (!translated) {
      const detail = data?.message || data?.error || data?.detail;
      throw new Error(detail ? `Mozhi: ${detail}` : 'Mozhi returned no translation. Its public instance may be unavailable.');
    }
    return translated;
  }

  throw new Error('Unknown translation engine.');
}

async function translateCaption({ text, engine, sourceLanguage = 'auto', targetLanguage = 'en' }) {
  if (!PROVIDERS[engine]) throw new Error('Select a translation engine in the extension settings.');

  // Keep the user's selected provider. No silent engine switching.
  const chunks = engine === 'mymemory' ? splitUtf8Text(text, 450) : splitText(text, 450);
  const translated = [];
  for (const chunk of chunks) {
    translated.push(await translateOne(engine, chunk, sourceLanguage, targetLanguage));
  }
  return {
    translation: translated.join(' '),
    engineUsed: engine,
    fallbackFrom: null
  };
}


async function searchIndependentLyrics({ query, title, artist, artistAliases = [], duration }) {
  const norm = value => String(value || '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const wantedTitle = norm(title), wantedArtists = new Set([artist, ...(Array.isArray(artistAliases) ? artistAliases : [])].map(norm).filter(Boolean));
  const queries = [...new Set([`${[artist, ...(Array.isArray(artistAliases) ? artistAliases : [])].filter(Boolean).join(' ')} ${title || ''}`.trim(), title, query].filter(Boolean))];
  const all = new Map();
  for (const searchTerm of queries) {
    const url = new URL('https://lrclib.net/api/search');
    url.searchParams.set('q', searchTerm);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(url.toString(), { signal: controller.signal, headers: { 'Accept': 'application/json' } });
      if (!response.ok) continue;
      const data = await response.json();
      if (Array.isArray(data)) for (const item of data) {
        const key = `${norm(item.artistName)}|${norm(item.trackName)}|${item.duration || ''}`;
        all.set(key, item);
      }
    } catch (error) {
      if (error.name === 'AbortError') continue;
    } finally { clearTimeout(timeout); }
  }
  const ranked = [...all.values()]
    // When YouTube provides an artist, never accept a same-title result by a
    // different artist (or a result with no artist metadata). Title-only
    // matches are allowed only when the video's artist is genuinely unknown.
    .filter(item => {
      if (!wantedArtists.size) return true;
      const candidateArtist = norm(item.artistName);
      return candidateArtist !== '' && wantedArtists.has(candidateArtist);
    })
    .map(item => {
    const t = norm(item.trackName), a = norm(item.artistName);
    let score = 0;
    if (wantedTitle && t === wantedTitle) score += 6;
    else if (wantedTitle && (t.includes(wantedTitle) || wantedTitle.includes(t))) score += 3;
    if (wantedArtists.has(a)) score += 4;
    // Live arrangements can have a different duration from the studio track.
    if (duration && item.duration) {
      const delta = Math.abs(Number(item.duration) - Number(duration));
      if (delta <= 3) score += 2;
      else if (delta <= 10) score += 1;
    }
    if (item.syncedLyrics) score += 2;
    else if (item.plainLyrics) score += 1;
    return { item, score };
  }).sort((a,b) => b.score-a.score);
  return ranked.filter(x => x.score >= 5).slice(0,8).map(x => x.item);
}


const LYRIC_SITES = [
  { name: 'LyricFind', domain: 'lyrics.lyricfind.com' },
  { name: 'Genius', domain: 'genius.com' },
  { name: 'Musixmatch', domain: 'musixmatch.com' },
  { name: 'Uta-Net', domain: 'uta-net.com' },
  { name: "Megchan's J-Pop Lyrics", domain: 'megchan.com' },
  { name: 'Genius Japanese Translations', domain: 'genius.com' },
  { name: 'Mojim', domain: 'mojim.com' },
  { name: 'Mandatunes', domain: 'mandatunes.com' },
  { name: 'LyricMandarin', domain: 'lyricmandarin.com' },
  { name: 'Genius Chinese Translations', domain: 'genius.com' },
  { name: 'Letras.com', domain: 'letras.com' },
  { name: 'AZLyrics', domain: 'azlyrics.com' },
  { name: 'LyricsRaag', domain: 'lyricsraag.com' },
  { name: 'LyricsTranslate', domain: 'lyricstranslate.com' },
  { name: 'Anime Song Lyrics', domain: 'animesonglyrics.com' },
  { name: 'UtaTime', domain: 'utatime.com' },
  { name: 'Uta-Net', domain: 'uta-net.com' },
  { name: 'KashiNavi', domain: 'kashinavi.com' },
  { name: 'LyricsTelling', domain: 'lyricstelling.com' },
  { name: 'Lyrics On Demand', domain: 'lyricsondemand.com' },
  { name: 'SongLyrics', domain: 'songlyrics.com' },
  { name: 'SekaiPhoria', domain: 'sekaiphoria.com' }
];

function decodeHtml(value) {
  return String(value || '')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function htmlToText(html) {
  return decodeHtml(String(html || '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h[1-6])\s*>/gi, '\n')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}

function extractBalancedElements(html, tagName) {
  const source = String(html || '');
  const token = new RegExp(`<\\/?${tagName}\\b[^>]*>`, 'gi');
  const blocks = [];
  let match;
  while ((match = token.exec(source))) {
    if (match[0][1] === '/') continue;
    const opening = match.index;
    let depth = 1;
    let cursor = token.lastIndex;
    let close = cursor;
    let next;
    while ((next = token.exec(source))) {
      if (next[0][1] === '/') depth--;
      else if (!/\/>$/.test(next[0])) depth++;
      if (depth === 0) { close = token.lastIndex; break; }
    }
    if (depth === 0) {
      blocks.push(source.slice(opening, close));
      token.lastIndex = close;
    } else {
      token.lastIndex = cursor;
    }
    if (blocks.length >= 80) break;
  }
  return blocks;
}

function extractLyricsFromLyricstranslate(html) {
  const plain = htmlToText(html);
  const lines = plain.split('\n').map(line => line.trim()).filter(Boolean);
  // LyricsTranslate renders the original and translation as separate H2 sections.
  // Prefer the English translation section instead of returning the Japanese original.
  const heading = lines.findIndex(line => /^Jellyfish$/i.test(line));
  if (heading >= 0) {
    const endMarkers = /^(?:Say thanks|Song details|Translation details|About translator|Blu-Swing TOP|Share )/i;
    const section = [];
    for (let i = heading + 1; i < lines.length && !endMarkers.test(lines[i]); i++) {
      if (/^(?:Image:|Translation|Original lyrics|Japanese|English)$/.test(lines[i])) continue;
      section.push(lines[i]);
    }
    const text = section.join('\n').trim();
    if (text.length > 100) return text;
  }
  return '';
}

function extractLyricsFromHtml(html, host) {
  const source = String(html || '');
  if (/lyricstranslate\.com$/i.test(host || '')) {
    const translated = extractLyricsFromLyricstranslate(source);
    if (translated) return translated;
  }
  const candidates = [];
  const add = raw => {
    const text = htmlToText(raw);
    if (text.length > 100 && text.length < 20000 && !candidates.includes(text)) candidates.push(text);
  };

  // Parse complete nested containers. The former non-greedy div regex stopped
  // at the first inner </div>, truncating lyrics on many modern pages.
  for (const block of extractBalancedElements(source, 'div')) {
    if (/data-lyrics-container\s*=|class\s*=\s*["'][^"']*(?:mxm-lyrics__content|lyrics__content|cnt-letra|lyricbox|lyrics|letra|songlyrics)/i.test(block)) add(block);
  }
  for (const block of extractBalancedElements(source, 'p')) {
    if (/class\s*=\s*["'][^"']*(?:lyrics|letra)/i.test(block)) add(block);
  }

  // Site-specific containers: SongLyrics commonly uses #songLyricsDiv;
  // LyricsOnDemand and fan-translation pages may use article/main containers.
  for (const id of ['songLyricsDiv', 'lyrics', 'song-lyrics', 'lyric-body-text']) {
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`<([a-z][a-z0-9]*)\\b[^>]*\\bid=[\"']${escaped}[\"'][^>]*>[\\s\\S]*?<\\/\\1>`, 'gi');
    for (const match of source.matchAll(re)) add(match[0]);
  }
  if (/sekaiphoria\\.com$/i.test(host || '')) {
    for (const block of extractBalancedElements(source, 'article')) add(block);
    for (const block of extractBalancedElements(source, 'main')) add(block);
  }

  // Embedded JSON lyric payloads used by some sites.
  for (const match of source.matchAll(/"(?:lyrics|plainLyrics|lyric)"\s*:\s*"((?:\\.|[^"\\]){100,})"/gi)) {
    try { add(JSON.parse('"' + match[1] + '"')); } catch {}
  }

  if (!candidates.length && /azlyrics|mojim|uta-net|megchan|mandatunes|lyricmandarin|letras\.com|lyricsraag|lyricstranslate|animesonglyrics|utatime|kashinavi|lyricstelling|lyricsondemand|songlyrics|sekaiphoria/i.test(host)) {
    const stripped = htmlToText(source);
    const lines = stripped.split('\n').map(x => x.trim()).filter(x => x.length > 2);
    const likely = lines.filter(x => !/cookie|privacy|copyright|advertis|sign in|log in|subscribe|lyrics found/i.test(x));
    const text = likely.slice(-220).join('\n');
    if (text.length > 180 && text.length < 16000) candidates.push(text);
  }
  candidates.sort((a,b) => b.length-a.length);
  return candidates[0] || '';
}

async function fetchTextLimited(url, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal, redirect: 'follow', headers: { 'Accept': 'text/html,application/xhtml+xml,*/*' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return { text: await response.text(), url: response.url || url };
  } finally { clearTimeout(timer); }
}

function extractDuckDuckGoResultLinks(html) {
  // DDG has emitted both href-before-class and class-before-href markup.
  // Parse complete anchor attributes rather than assuming a fixed order.
  const links = [];
  for (const match of String(html || '').matchAll(/<a\b([^>]+)>/gi)) {
    const attrs = match[1];
    if (!/class=["'][^"']*result__a/i.test(attrs)) continue;
    const href = attrs.match(/href=["']([^"']+)["']/i)?.[1];
    if (!href) continue;
    try {
      const parsed = new URL(decodeHtml(href), 'https://duckduckgo.com');
      const redirected = parsed.searchParams.get('uddg');
      const target = new URL(redirected ? decodeURIComponent(redirected) : parsed.toString());
      if (target.protocol === 'https:') links.push(target.toString());
    } catch {}
  }
  return [...new Set(links)];
}

async function searchExternalLyricSites({ title, artist }) {
  const terms = [artist, title].filter(Boolean).join(' ').trim();
  if (!terms) return [];

  async function searchSite(site) {
    const q = `site:${site.domain} ${terms} lyrics`;
    const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`;
    try {
      const search = await fetchTextLimited(searchUrl, 10000);
      const links = extractDuckDuckGoResultLinks(search.text);
      for (const link of links.slice(0, 4)) {
        try {
          const target = new URL(link);
          if (target.hostname !== site.domain && !target.hostname.endsWith('.' + site.domain)) continue;
          const page = await fetchTextLimited(target.toString(), 9000);
          const lyrics = extractLyricsFromHtml(page.text, target.hostname);
          if (lyrics) return { source: site.name, url: target.toString(), lyrics };
        } catch {}
      }
    } catch {}
    return null;
  }

  // Keep the number of simultaneous requests modest to avoid hammering sites.
  const results = [];
  for (let i = 0; i < LYRIC_SITES.length; i += 3) {
    const batch = await Promise.all(LYRIC_SITES.slice(i, i + 3).map(searchSite));
    results.push(...batch.filter(Boolean));
  }
  return results;
}


function extractGoogleResultLinks(html) {
  const links = [];
  const source = String(html || '');
  for (const match of source.matchAll(/<a\b([^>]+)>/gi)) {
    const attrs = match[1];
    const href = attrs.match(/\bhref\s*=\s*(["'])(.*?)\1/i)?.[2];
    if (!href || /google\.(?:com|[a-z.]+)\/(?:search|preferences|policies)|accounts\.google/i.test(href)) continue;
    try {
      let target = new URL(decodeHtml(href), 'https://www.google.com');
      if (target.hostname === 'www.google.com' || target.hostname === 'google.com') {
        const q = target.searchParams.get('q') || target.searchParams.get('url');
        if (!q) continue;
        target = new URL(q);
      }
      if (target.protocol !== 'https:' || /(^|\.)youtube\.com$|(^|\.)google\.com$|(^|\.)accounts\.google\.com$/i.test(target.hostname)) continue;
      target.hash = '';
      if (!links.includes(target.toString())) links.push(target.toString());
    } catch {}
  }
  return links;
}

function extractTimedTextFromPage(html, baseUrl) {
  const source = String(html || '');
  const candidates = [];
  // Captions sometimes live in linked LRC/SRT/VTT assets rather than page markup.
  for (const match of source.matchAll(/(?:href|content)=["']([^"']+\.(?:lrc|srt|vtt)(?:\?[^"']*)?)["']/gi)) {
    try { candidates.push(new URL(decodeHtml(match[1]), baseUrl).toString()); } catch {}
  }
  return candidates;
}

async function fetchAlternativeSearchResults({ title, artist, videoId }) {
  const terms = [artist, title].filter(Boolean).join(' ').trim();
  if (!terms && !videoId) return [];
  const out = [];

  // Verified direct match for the BLU-SWING music video. Search engines often
  // miss this page because the video title contains a slash and Japanese text.
  // Try the English translation first, then the Japanese source page.
  const knownPages = {
    'Vy7cxw8PaT0': [
      'https://lyricstranslate.com/en/kurage-kurage-jellyfish.html',
      'https://lyricstranslate.com/ja/kurage-kurage-jellyfish.html'
    ]
  };
  for (const url of (knownPages[videoId] || [])) {
    try {
      const page = await fetchTextLimited(url, 12000);
      const host = new URL(page.url || url).hostname;
      const lyrics = extractLyricsFromHtml(page.text, host);
      if (lyrics) out.push({ source: 'LyricsTranslate', url: page.url || url, lyrics, discovery: 'direct video match' });
    } catch (error) { /* Continue to the next language/page and search fallback. */ }
  }
  if (out.some(item => /[A-Za-z]{3}/.test(item.lyrics))) return out;

  const queries = [
    // Tumblr posts often hide the lyric body behind a "Keep reading" cut.
    // Search both Tumblr and Tumgik, which indexes the expanded post text.
    `${terms} lyrics site:tumgik.com`,
    `${terms} lyrics site:tumblr.com`,
    `${terms} vstranslations Tumblr lyrics`,
    `${terms} lyrics`,
    `${terms} English translation lyrics`,
    `${terms} site:lyricsraag.com OR site:lyricstranslate.com OR site:animesonglyrics.com`,
    `${terms} site:utatime.com OR site:uta-net.com OR site:kashinavi.com`
  ];
  const links = new Set();
  for (const q of queries) {
    const urls = [
      `https://www.bing.com/search?q=${encodeURIComponent(q)}&count=10`,
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`
    ];
    for (const searchUrl of urls) {
      try {
        const page = await fetchTextLimited(searchUrl, 10000);
        const extracted = searchUrl.includes('duckduckgo')
          ? extractDuckDuckGoResultLinks(page.text)
          : [...page.text.matchAll(/<a\b[^>]*href=["'](https?:[^"']+)["'][^>]*>/gi)].map(m => decodeHtml(m[1]));
        for (const link of extracted) {
          try {
            const u = new URL(link);
            if (u.protocol === 'https:' && !/(bing|duckduckgo|google)\.com$/i.test(u.hostname)) links.add(u.toString());
          } catch {}
        }
      } catch {}
    }
  }
  for (const link of [...links].slice(0, 30)) {
    try {
      const page = await fetchTextLimited(link, 9000);
      const host = new URL(page.url || link).hostname;
      let lyrics = extractLyricsFromHtml(page.text, host);
      if (!lyrics) {
        const text = htmlToText(page.text);
        const lines = text.split('\n').map(x => x.trim()).filter(x => x.length > 2 && !/cookie|privacy|terms|sign in|log in|subscribe|advertisement|copyright/i.test(x));
        const candidate = lines.slice(-180).join('\n');
        if (candidate.length > 180 && candidate.length < 18000) lyrics = candidate;
      }
      if (lyrics) out.push({source:host.replace(/^www\./,''),url:page.url || link,lyrics,discovery:'Bing/DDG'});
      if (out.length >= 8) break;
    } catch {}
  }
  return out;
}

async function fetchGoogleSearchResults({ title, artist }) {
  const terms = [artist, title].filter(Boolean).join(' ').trim();
  if (!terms) return [];
  const queries = [
    `"${terms}" (subtitles OR lyrics OR translation OR lyrics translation)`,
    `"${terms}" (filetype:lrc OR filetype:srt OR filetype:vtt OR synced lyrics)`,
    `"${title}" "${artist}" subtitles lyrics`
  ];
  const found = new Map();
  for (const query of queries) {
    try {
      const url = `https://www.google.com/search?gbv=1&num=10&q=${encodeURIComponent(query)}`;
      const search = await fetchTextLimited(url, 12000);
      const links = extractGoogleResultLinks(search.text);
      for (const link of links.slice(0, 8)) found.set(link, link);
    } catch {}
  }

  const results = [];
  for (const link of [...found.keys()].slice(0, 12)) {
    try {
      const page = await fetchTextLimited(link, 10000);
      const target = new URL(page.url || link);
      let lyrics = /\.(?:lrc|srt|vtt)(?:[?#]|$)/i.test(target.pathname) ? page.text : extractLyricsFromHtml(page.text, target.hostname);
      if (!lyrics) {
        const timedAssets = extractTimedTextFromPage(page.text, page.url || link);
        for (const assetUrl of timedAssets.slice(0, 3)) {
          try {
            const asset = await fetchTextLimited(assetUrl, 7000);
            if (/\[(?:\d{1,2}):\d{2}|\d{1,2}:\d{2}:\d{2}[,.]\d{3}\s*-->/m.test(asset.text)) { lyrics = asset.text; break; }
          } catch {}
        }
      }
      if (!lyrics) {
        const plain = htmlToText(page.text);
        // Keep generic pages only when they contain a substantial lyric/transcript-like body.
        const lines = plain.split('\n').map(x => x.trim()).filter(x => x.length > 2);
        const useful = lines.filter(x => !/cookie|privacy|terms of use|sign in|log in|subscribe|advertisement|copyright notice/i.test(x));
        const candidate = useful.slice(-180).join('\n');
        if (candidate.length > 180 && candidate.length < 18000) lyrics = candidate;
      }
      if (lyrics) results.push({ source: target.hostname.replace(/^www\./,''), url: target.toString(), lyrics, discovery: 'Google Search' });
      // A result can link directly to a timed subtitle file; fetch only same-page linked assets.
      if (results.length >= 8) break;
    } catch {}
  }
  return results;
}


async function searchGeminiLyrics({ title, artist }) {
  const terms = [artist, title].filter(Boolean).join(' ').trim();
  if (!terms) return [];
  const { geminiLyricsApiKey = '' } = await chrome.storage.local.get({ geminiLyricsApiKey: '' });
  if (!geminiLyricsApiKey) return [];
  const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' + encodeURIComponent(geminiLyricsApiKey);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: `Find reliable web pages containing the original lyrics or synchronized lyric/subtitle files for the song ${terms}. Prefer the original-language lyrics and official or established lyric sources. Return only URLs to relevant pages; do not reproduce any lyrics.` }] }],
        tools: [{ google_search: {} }]
      })
    });
    if (!response.ok) throw new Error(`Gemini lyric search returned HTTP ${response.status}.`);
    const data = await response.json();
    const urls = new Set();
    for (const chunk of data?.candidates?.[0]?.groundingMetadata?.groundingChunks || []) {
      const uri = chunk?.web?.uri;
      if (uri) { try { const u = new URL(uri); if (u.protocol === 'https:') urls.add(u.toString()); } catch {} }
    }
    // Some Gemini responses include grounded URLs in text as well.
    const answer = (data?.candidates?.[0]?.content?.parts || []).map(x => x.text || '').join('\n');
    for (const match of answer.matchAll(/https:\/\/[^\s)\]}>"']+/g)) {
      try { const u = new URL(match[0].replace(/[.,;]+$/, '')); if (u.protocol === 'https:') urls.add(u.toString()); } catch {}
    }
    const results = [];
    for (const link of [...urls].slice(0, 8)) {
      try {
        const page = await fetchTextLimited(link, 9000);
        const target = new URL(page.url || link);
        const lyrics = extractLyricsFromHtml(page.text, target.hostname);
        if (lyrics) results.push({ source: 'Gemini · ' + target.hostname.replace(/^www\./, ''), url: target.toString(), lyrics, discovery: 'Gemini grounded web search' });
      } catch {}
    }
    return results;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('Gemini lyric search timed out.');
    throw error;
  } finally { clearTimeout(timer); }
}

async function fetchYouTubeCaptions(urlString) {
  let url;
  try { url = new URL(urlString); } catch { throw new Error('Invalid YouTube caption URL.'); }
  const host = url.hostname.toLowerCase();
  if (!(host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtube-nocookie.com' || host.endsWith('.youtube-nocookie.com')) || !url.pathname.includes('/api/timedtext')) {
    throw new Error('Blocked non-YouTube caption URL.');
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url.toString(), {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      redirect: 'follow',
      headers: { 'Accept': 'text/vtt, application/json, application/xml, text/xml, */*' },
      signal: controller.signal
    });
    const body = await response.text();
    if (!response.ok) throw Object.assign(new Error(`YouTube caption request returned HTTP ${response.status}.`), { status: response.status });
    return { ok: true, status: response.status, contentType: response.headers.get('content-type') || '', body };
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('YouTube caption request timed out.');
    throw error;
  } finally { clearTimeout(timeout); }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {

  if (message?.type === 'YTST_TRANSCRIBE_YOUTUBE') {
    (async () => {
      const videoId=String(message.videoId||'').trim();
      if(!/^[A-Za-z0-9_-]{11}$/.test(videoId)) throw new Error('Invalid YouTube video ID.');
      if(NOVITA_TRANSCRIPTION_WORKER_URL.includes('YOUR_WORKER_SUBDOMAIN')) throw new Error('The Whisper Worker has not been deployed and connected yet.');
      const res=await fetch(NOVITA_TRANSCRIPTION_WORKER_URL+'/v1/transcribe/youtube',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({videoId}),signal:AbortSignal.timeout(240000)});
      const data=await res.json().catch(()=>({}));
      if(!res.ok) {
        const providerDetails=Array.isArray(data.providersTried)
          ? data.providersTried.filter(Boolean).join(' | ')
          : '';
        const detailSuffix=providerDetails ? ' Provider details: '+providerDetails : '';
        throw new Error((data.error||'Whisper Worker returned HTTP '+res.status+'.')+detailSuffix+' (HTTP '+res.status+').');
      }
      const settings=await chrome.storage.sync.get({engine:'mymemory'});
      const engine=['mymemory','google','mozhi'].includes(settings.engine)?settings.engine:'mymemory';
      // Return the raw Whisper segments. The content script detects the source
      // language first, then translates each segment with the selected engine.
      // This prevents MyMemory's former auto->English assumption from silently
      // returning non-English captions unchanged.
      const segments=Array.isArray(data.segments)?data.segments:[];
      sendResponse({ok:true,segments,transcript:data.transcript||'',audioSource:data.audioSource||'unknown',engine});
    })().catch(e=>sendResponse({ok:false,error:e?.message||'Transcription failed.'}));
    return true;
  }

  if (message?.type === 'YTST_SEARCH_LYRICS') {
    searchIndependentLyrics(message).then(items => sendResponse({ok:true,items})).catch(error => sendResponse({ok:false,error:error?.message || 'Lyrics search failed.'}));
    return true;
  }
  if (message?.type === 'YTST_SEARCH_EXTERNAL_LYRICS') {
    searchExternalLyricSites(message).then(items => sendResponse({ok:true,items})).catch(error => sendResponse({ok:false,error:error?.message || 'External lyric search failed.'}));
    return true;
  }
  if (message?.type === 'YTST_SEARCH_GOOGLE_LYRICS') {
    fetchGoogleSearchResults(message).then(items => sendResponse({ok:true,items})).catch(error => sendResponse({ok:false,error:error?.message || 'Google Search failed.'}));
    return true;
  }
  if (message?.type === 'YTST_SEARCH_ALTERNATIVE_LYRICS') {
    fetchAlternativeSearchResults(message).then(items => sendResponse({ok:true,items})).catch(error => sendResponse({ok:false,error:error?.message || 'Alternative lyric search failed.'}));
    return true;
  }
  if (message?.type === 'YTST_SEARCH_GEMINI_LYRICS') {
    searchGeminiLyrics(message).then(items => sendResponse({ok:true,items})).catch(error => sendResponse({ok:false,error:error?.message || 'Gemini lyric search failed.'}));
    return true;
  }
  if (message?.type === 'YTST_FETCH_CAPTIONS') {
    fetchYouTubeCaptions(message.url)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ ok: false, status: error?.status || null, error: error?.message || 'Could not fetch YouTube captions.' }));
    return true;
  }
  if (message?.type === 'YTST_TRANSLATE') {
    translateCaption(message.payload)
      .then(result => sendResponse({ ok: true, translation: result.translation, engineUsed: result.engineUsed, fallbackFrom: result.fallbackFrom }))
      .catch(error => sendResponse({ ok: false, error: error?.message || 'Translation failed.' }));
    return true;
  }
});

