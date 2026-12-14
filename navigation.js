// Generated from src/lib/navigation.ts; run node scripts/build-browser-extension.mjs after navigation policy changes.
export const knownWebsites = {
    google: 'https://www.google.com', youtube: 'https://www.youtube.com', gmail: 'https://mail.google.com', github: 'https://github.com', instagram: 'https://www.instagram.com', facebook: 'https://www.facebook.com', whatsapp: 'https://web.whatsapp.com', amazon: 'https://www.amazon.in', flipkart: 'https://www.flipkart.com', netflix: 'https://www.netflix.com', spotify: 'https://open.spotify.com', vercel: 'https://vercel.com/dashboard', groq: 'https://console.groq.com', gemini: 'https://gemini.google.com', chatgpt: 'https://chatgpt.com', wikipedia: 'https://www.wikipedia.org', linkedin: 'https://www.linkedin.com', maps: 'https://maps.google.com',
    reddit: 'https://www.reddit.com', discord: 'https://discord.com/app', twitter: 'https://x.com', outlook: 'https://outlook.live.com', pinterest: 'https://www.pinterest.com', twitch: 'https://www.twitch.tv'
};
const secretPattern = /\b(?:sk-|gsk_|AIza|AQ\.)[\w.-]{12,}|[\w-]{48,}|(?:api[_-]?key|access[_-]?token|auth[_-]?token|token|authorization|session[_-]?id|password|secret)\s*[=:]/i;
export function validateWebsiteUrl(input) {
    if (typeof input !== 'string')
        throw new Error('Invalid website address.');
    const value = input.trim();
    if (!value || value.length > 2048 || /[\s\\\x00-\x1f\x7f]/.test(value))
        throw new Error('Invalid website address.');
    let decoded = value;
    try {
        for (let i = 0; i < 4 && /%[0-9a-f]{2}/i.test(decoded); i++)
            decoded = decodeURIComponent(decoded);
    }
    catch {
        throw new Error('Invalid URL encoding.');
    }
    if (secretPattern.test(decoded))
        throw new Error('Do not put credentials or tokens in website addresses.');
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
    if (u.protocol !== 'https:')
        throw new Error('Only HTTPS websites can be opened.');
    if (u.username || u.password)
        throw new Error('URLs containing credentials are prohibited.');
    if (!u.hostname || (!u.hostname.startsWith('[') && u.hostname.replace(/\.$/, '').split('.').some(label => !label || label.length > 63 || !/^[a-z0-9][a-z0-9-]*$/i.test(label) || label.endsWith('-'))))
        throw new Error('A website hostname is required.');
    return u.href;
}
export function needsConfirmation(value) {
    // Risk classification also covers legacy HTTP links. Dispatch still rejects them.
    if (/^http:/i.test(value.trim()))
        return true;
    const u = new URL(validateWebsiteUrl(value)), h = u.hostname.toLowerCase().replace(/\.$/, '');
    let path = u.pathname;
    for (let i = 0; i < 4 && /%[0-9a-f]{2}/i.test(path); i++)
        path = decodeURIComponent(path);
    // All IP addresses, single-label/intranet names, IDNs and unusual ports require confirmation.
    return u.protocol !== 'https:' || !h.includes('.') || h.includes(':') || /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes('xn--') || /\.(local|localhost|internal|lan|home|test|invalid)$/.test(h) || !!u.port || /\.(?:exe|msi|dmg|pkg|apk|bat|cmd|ps1|sh|zip|7z|rar)(?:$|[?#])/i.test(path) || /(?:download|checkout|payment|delete-account|unsubscribe)(?:[/?#]|$)/i.test(path);
}
export function searchUrl(kind, query) {
    if (typeof query !== 'string' || !query.trim() || query.length > 500 || secretPattern.test(query))
        throw new Error('Use a short search without credentials.');
    const u = new URL(kind === 'searchYouTube' ? 'https://www.youtube.com/results' : kind === 'searchMaps' ? 'https://www.google.com/maps/search/' : 'https://www.google.com/search');
    if (kind === 'searchMaps')
        u.searchParams.set('api', '1');
    u.searchParams.set(kind === 'searchYouTube' ? 'search_query' : kind === 'searchMaps' ? 'query' : 'q', query.trim());
    return u.href;
}
export function resolveNavigation(tool, args, source = 'ai', id = crypto.randomUUID()) {
    if (!args || typeof args !== 'object' || Array.isArray(args))
        throw new Error('Invalid website command.');
    const data = args, field = tool === 'openWebsite' ? 'url' : tool === 'openKnownWebsite' ? 'name' : 'query';
    if (Object.keys(data).length !== 1 || typeof data[field] !== 'string')
        throw new Error('Invalid website command parameters.');
    let url;
    if (tool === 'openKnownWebsite') {
        const key = data.name.toLowerCase().trim();
        if (!Object.hasOwn(knownWebsites, key))
            throw new Error('Unknown website. Please give its address.');
        url = knownWebsites[key];
    }
    else if (tool === 'openWebsite')
        url = validateWebsiteUrl(data.url);
    else if (['searchGoogle', 'searchYouTube', 'searchMaps'].includes(tool))
        url = searchUrl(tool, data.query);
    else
        throw new Error('Unsupported browser command.');
    return { id, url: validateWebsiteUrl(url), tool, source, confirmation: needsConfirmation(url), status: 'ready' };
}
const aliases = {
    'you tube': 'youtube', yt: 'youtube', insta: 'instagram', ig: 'instagram', 'git hub': 'github',
    'g mail': 'gmail', 'google mail': 'gmail', 'g-mail': 'gmail', 'whats app': 'whatsapp',
    'whatsapp web': 'whatsapp', 'whats app web': 'whatsapp', fb: 'facebook', 'face book': 'facebook',
    'google maps': 'maps', 'groq console': 'groq', 'chat gpt': 'chatgpt', 'linked in': 'linkedin',
    'vercel dashboard': 'vercel', x: 'twitter', wiki: 'wikipedia'
};
function commandText(text) {
    return text.trim().replace(/\s+/g, ' ')
        .replace(/^elaina(?:[,:!.\s]+|$)/i, '')
        .replace(/^(?:(?:can|could|would) you |i (?:want|would like) to |i['’]d like to )?(?:please[ ,]+)?/i, '')
        .replace(/^(open|launch|visit|navigate to|go to|take me to|search),\s+/i, '$1 ')
        .replace(/[.!?]+$/, '').replace(/(?:,? (?:for me|please))+$/i, '').trim();
}
export function navigationIntent(text) {
    if (typeof text !== 'string' || text.length > 4000)
        return false;
    const s = commandText(text);
    if (!/^(?:(?:open|launch|visit|navigate to|go to|take me to) \S|search (?:on |for |google |youtube |maps )\S|find .+ (?:on|using) (?:youtube|google|maps)\b)/i.test(s))
        return false;
    if (/^open (?:settings|chat)$/i.test(s) || /^open (?:source|to|about|for discussion)\b/i.test(s))
        return false;
    const words = s.replace(/(?:https?:\/\/|[^\s/]+\.)\S+/gi, '');
    return !/\b(?:don['’]?t|do not|never|not|avoid|cancel|instead of)\b/i.test(words);
}
function targetOf(text) {
    return commandText(text).replace(/^(?:open|launch|visit|navigate to|go to|take me to) (?:my |the )?/i, '').trim();
}
export function directNavigation(text) {
    if (!navigationIntent(text))
        return null;
    const s = commandText(text);
    const search = s.match(/^search (?:on )?(google maps|maps|google|youtube)(?: for)? (.+)$/i);
    const find = s.match(/^(?:find|search for) (.+) (?:on|using) (youtube|google|google maps|maps)$/i);
    if (search || find) {
        const engine = search?.[1] ?? find[2], query = search?.[2] ?? find[1];
        return resolveNavigation(/maps/i.test(engine) ? 'searchMaps' : /youtube/i.test(engine) ? 'searchYouTube' : 'searchGoogle', { query }, 'local');
    }
    if (/^(search|find) /i.test(s))
        return null;
    const target = targetOf(text).replace(/^([a-z0-9-]+(?: dot [a-z0-9-]+)* dot [a-z]{2,})$/i, domain => domain.replace(/ dot /gi, '.'));
    const key = target.toLowerCase().replace(/ (?:website|homepage|site)$/, '').trim();
    const name = Object.hasOwn(aliases, key) ? aliases[key] : key;
    if (Object.hasOwn(knownWebsites, name))
        return resolveNavigation('openKnownWebsite', { name }, 'local');
    if (/^[a-z][a-z0-9+.-]*:/i.test(target) || /^[^\s]+\.[^\s]+$/.test(target))
        return resolveNavigation('openWebsite', { url: target }, 'local');
    return null;
}
// A model may interpret phrasing, but cannot choose an unrelated domain or invent a URL.
export function matchesRequest(text, action) {
    if (!navigationIntent(text))
        return false;
    const url = validateWebsiteUrl(action.url);
    const direct = directNavigation(text);
    if (direct)
        return direct.url === url;
    const target = targetOf(text).toLowerCase();
    if (/^(search|find) /i.test(commandText(text))) {
        if (!['searchGoogle', 'searchYouTube', 'searchMaps'].includes(action.tool))
            return false;
        const kind = action.tool;
        const q = new URL(url).searchParams.get(kind === 'searchMaps' ? 'query' : kind === 'searchGoogle' ? 'q' : 'search_query');
        return !!q && target.includes(q.toLowerCase()) && searchUrl(kind, q) === url &&
            (kind === 'searchYouTube' ? /\byoutube\b/.test(target) : kind === 'searchMaps' ? /\bmaps\b/.test(target) : !/\b(?:maps|youtube)\b/.test(target));
    }
    const addresses = targetOf(text).split(' ').filter(t => /^(?:[a-z][a-z0-9+.-]*:|[^\s/]+\.[^\s/]+)/i.test(t));
    if (addresses.length)
        return addresses.length === 1 && validateWebsiteUrl(addresses[0]) === url;
    const names = new Set();
    const words = ' ' + target.replace(/[^a-z0-9-]+/g, ' ') + ' ';
    for (const key of [...Object.keys(knownWebsites), ...Object.keys(aliases)]) {
        if (words.includes(' ' + key + ' '))
            names.add(aliases[key] ?? key);
    }
    if (names.size !== 1)
        return false;
    const key = [...names][0];
    return validateWebsiteUrl(knownWebsites[key]) === url;
}
export function searchOffer(text) {
    const target = targetOf(text);
    if (!navigationIntent(text) || !target || target.length > 200 || /[\/:@%?=&\\]|\.\w|[\r\n]/.test(target) || secretPattern.test(target) || /^(search|find) /i.test(commandText(text)))
        return null;
    try {
        return resolveNavigation('searchGoogle', { query: target }, 'local');
    }
    catch {
        return null;
    }
}
export const navigationTools = ['openWebsite', 'openKnownWebsite', 'searchGoogle', 'searchYouTube', 'searchMaps'].map(name => {
    const field = name === 'openWebsite' ? 'url' : name === 'openKnownWebsite' ? 'name' : 'query';
    return { type: 'function', function: { name, description: `Prepare one ${name} navigation explicitly requested in the current message. Never claim a page loaded.`, parameters: { type: 'object', additionalProperties: false, properties: { [field]: { type: 'string', ...(name === 'openKnownWebsite' ? { enum: Object.keys(knownWebsites) } : {}) } }, required: [field] } } };
});
