const HANIMU_BASE = "https://hanimu.tv";
const HANIMU_CDN_BASE = "https://v.hanimu.tv";
const CATALOG_TTL_MS = 30 * 60 * 1000;
const ASSET_TTL_MS = 30 * 60 * 1000;
const STREAM_EXTENSIONS = new Set(["m3u8", "ts", "m4s", "mp4", "aac", "mp3", "vtt", "key", "jpg", "jpeg", "webp"]);
const PASSTHROUGH_HEADERS = ["Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified"];

const pageHeaders = {
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
};

let cachedCatalogPage = null;
let catalogPageFetchedAt = 0;
let catalogPageRequest = null;
const cachedAssets = new Map();

async function fetchUpstreamText(url, headers = pageHeaders) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);
    try {
        const response = await fetch(url, { headers, signal: controller.signal });
        if (!response.ok) throw new Error("Hanimu returned " + response.status);
        const text = await response.text();
        if (text.length > 5_000_000) throw new Error("Hanimu response was larger than expected.");
        return text;
    } finally {
        clearTimeout(timeout);
    }
}

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
}

async function buildCatalogPage() {
    const homepage = await fetchUpstreamText(HANIMU_BASE + "/");
    const catalogAssets = [...new Set(homepage.match(/\/assets\/hea-catalog-(?:head|\d+)-[A-Za-z0-9_-]+\.js/g) || [])];
    const virtualAsset = homepage.match(/\/assets\/_virtual_hea-catalog-[A-Za-z0-9_-]+\.js/)?.[0];
    const storiesAssets = [...new Set(homepage.match(/\/assets\/hea-stories-\d+-[A-Za-z0-9_-]+\.js/g) || [])];
    const virtualStoriesAsset = homepage.match(/\/assets\/_virtual_hea-stories-[A-Za-z0-9_-]+\.js/)?.[0] || "";
    if (!catalogAssets.some((asset) => /hea-catalog-head-/.test(asset)) ||
        !catalogAssets.some((asset) => /hea-catalog-0-/.test(asset)) ||
        !virtualAsset) {
        throw new Error("Could not locate Hanimu's catalog bundles.");
    }

    const localAssetUrl = (assetPath) => "/catalog-meta/hanimu/assets/" + encodeURIComponent(assetPath.split("/").pop());
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(18)), (value) => value.toString(16).padStart(2, "0")).join("");
    const scriptTags = catalogAssets.map((asset) => `<script src="${localAssetUrl(asset)}"></script>`).join("\n");
    const moduleUrl = localAssetUrl(virtualAsset);
    const document = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Hanimu catalog data</title></head><body>
${scriptTags}
<script type="module" nonce="${nonce}">
try {
    const { t: catalog } = await import(${JSON.stringify(moduleUrl)});
    const getLadderHeights = (streamObj, fallbackHeight) => {
        const ladder = Array.isArray(streamObj?.ladder) && streamObj.ladder.length
            ? streamObj.ladder
            : [{ height: Number(fallbackHeight) || 0, upscale: false }];
        let officialHeight = 0;
        let upscaleHeight = 0;
        for (const rung of ladder) {
            const h = Number(rung?.height) || 0;
            if (rung?.upscale) {
                if (h > upscaleHeight) upscaleHeight = h;
            } else if (h > officialHeight) {
                officialHeight = h;
            }
        }
        return { officialHeight, upscaleHeight };
    };
    const videos = catalog.videos.map((video) => {
        const streamKey = video.stream || video.slug;
        const streamObj = catalog.streams?.[streamKey] || null;
        const height = Number(streamObj?.height) || 0;
        const { officialHeight, upscaleHeight } = getLadderHeights(streamObj, height);
        return {
            slug: video.slug,
            stream: streamKey,
            title: video.title,
            titles: video.titles || {},
            series: video.series || null,
            studio: video.studio || "",
            released: video.released || "",
            uploaded: video.uploaded || "",
            duration: Number(video.duration) || 0,
            views: Number(video.views) || 0,
            likes: Number(video.likes) || 0,
            censored: video.censored === true,
            pictures: Number(video.pictures) || 0,
            tags: Array.isArray(video.tags) ? video.tags : [],
            description: video.description || "",
            streamMeta: streamObj ? {
                height,
                officialHeight,
                upscaleHeight,
                hasCensored: Boolean(streamObj.censored),
                englishDub: Boolean(streamObj.englishDub),
                hardsub: streamObj.hardsub || "",
                dub: streamObj.dub || "",
                credits: streamObj.credits || null,
                durationSec: Number(streamObj.duration) || Number(video.duration) || 0
            } : null
        };
    });
    parent.postMessage({ type: "hanimu-catalog", success: true, videos }, location.origin);
} catch (error) {
    parent.postMessage({ type: "hanimu-catalog", success: false, error: error?.message || "Hanimu catalog could not be decoded." }, location.origin);
}
</script></body></html>`;

    let storiesHtml = "";
    let storiesNonce = "";
    if (virtualStoriesAsset && storiesAssets.length) {
        storiesNonce = Array.from(crypto.getRandomValues(new Uint8Array(18)), (value) => value.toString(16).padStart(2, "0")).join("");
        const imports = {
            "/catalog-meta/hanimu/assets/_virtual_hea-catalog.js": moduleUrl
        };
        for (const asset of storiesAssets) {
            const fileName = asset.split("/").pop();
            const unhashed = fileName.replace(/^(hea-stories-\d+)-[A-Za-z0-9_-]+\.js$/, "$1.js");
            imports["/catalog-meta/hanimu/assets/" + unhashed] = localAssetUrl(asset);
        }
        const storiesModuleUrl = localAssetUrl(virtualStoriesAsset);
        storiesHtml = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Hanimu stories data</title>
<script type="importmap" nonce="${storiesNonce}">${JSON.stringify({ imports })}</script>
</head><body>
${scriptTags}
<script type="module" nonce="${storiesNonce}">
try {
    const { default: stories } = await import(${JSON.stringify(storiesModuleUrl)});
    parent.postMessage({ type: "hanimu-stories", success: true, stories: stories || {} }, location.origin);
} catch (error) {
    parent.postMessage({ type: "hanimu-stories", success: false, error: error?.message || "Hanimu stories could not be decoded." }, location.origin);
}
</script></body></html>`;
    }

    return {
        html: document,
        nonce,
        storiesHtml,
        storiesNonce,
        catalogAssets: catalogAssets.map((asset) => asset.split("/").pop()),
        virtualAsset: virtualAsset.split("/").pop(),
        storiesAssets: storiesAssets.map((asset) => asset.split("/").pop()),
        virtualStoriesAsset: virtualStoriesAsset ? virtualStoriesAsset.split("/").pop() : ""
    };
}

export async function getHanimuStoriesPage() {
    const page = await getHanimuCatalogPage();
    if (!page.storiesHtml) {
        throw new Error("Could not locate Hanimu's stories bundles.");
    }
    return { html: page.storiesHtml, nonce: page.storiesNonce };
}

export async function getHanimuCatalogPage() {
    if (cachedCatalogPage && Date.now() - catalogPageFetchedAt < CATALOG_TTL_MS) return cachedCatalogPage;
    if (!catalogPageRequest) {
        catalogPageRequest = buildCatalogPage().then((page) => {
            cachedCatalogPage = page;
            catalogPageFetchedAt = Date.now();
            return page;
        }).finally(() => {
            catalogPageRequest = null;
        });
    }
    return catalogPageRequest;
}

export async function getHanimuCatalogAsset(assetName) {
    const safeName = String(assetName || "");
    if (!/^(?:hea-catalog-(?:head|\d+)-[A-Za-z0-9_-]+|_virtual_hea-catalog-[A-Za-z0-9_-]+|hea-stories-\d+-[A-Za-z0-9_-]+|_virtual_hea-stories-[A-Za-z0-9_-]+)\.js$/.test(safeName)) {
        throw new Error("Invalid Hanimu catalog asset.");
    }
    const cached = cachedAssets.get(safeName);
    if (cached && Date.now() - cached.savedAt < ASSET_TTL_MS) return cached.text;

    const text = await fetchUpstreamText(HANIMU_BASE + "/assets/" + encodeURIComponent(safeName), {
        Accept: "*/*",
        Referer: HANIMU_BASE + "/",
        "Sec-Fetch-Dest": "script",
        "Sec-Fetch-Mode": "no-cors",
        "Sec-Fetch-Site": "same-origin",
        "User-Agent": pageHeaders["User-Agent"]
    });
    cachedAssets.set(safeName, { text, savedAt: Date.now() });
    return text;
}

function decodePathSafe(rawPath) {
    try {
        return decodeURIComponent(String(rawPath || ""));
    } catch {
        return "";
    }
}

function getFileExtension(pathValue) {
    const file = String(pathValue || "").split("/").pop() || "";
    const dot = file.lastIndexOf(".");
    return dot > 0 ? file.slice(dot + 1).toLowerCase() : "";
}

function encodeUpstreamSegments(safePath) {
    return safePath.split("/").map(encodeURIComponent).join("/");
}

function rewriteHanimuPlaylistUri(rawUri, upstreamPlaylistUrl) {
    const trimmed = String(rawUri || "").trim();
    if (!trimmed) return rawUri;
    let resolved;
    try {
        resolved = new URL(trimmed, upstreamPlaylistUrl);
    } catch {
        return rawUri;
    }
    if (resolved.origin === HANIMU_BASE) {
        if (resolved.pathname.startsWith("/stream/")) {
            return "/catalog-meta/hanimu/stream/" + resolved.pathname.slice("/stream/".length) + resolved.search;
        }
        if (resolved.pathname.startsWith("/api/k/")) {
            return "/catalog-meta/hanimu/key/" + resolved.pathname.slice("/api/k/".length) + resolved.search;
        }
    }
    if (resolved.origin === HANIMU_CDN_BASE) {
        return "/catalog-meta/hanimu/cdn/" + resolved.pathname.replace(/^\/+/, "") + resolved.search;
    }
    return rawUri;
}

function rewriteHanimuPlaylist(playlistText, upstreamPlaylistUrl) {
    return String(playlistText || "")
        .split(/\r?\n/)
        .map((line) => {
            const trimmed = line.trim();
            if (!trimmed) return line;
            if (trimmed.startsWith("#")) {
                return line.replace(/URI="([^"]+)"/g, (_match, uri) => `URI="${rewriteHanimuPlaylistUri(uri, upstreamPlaylistUrl)}"`);
            }
            return rewriteHanimuPlaylistUri(trimmed, upstreamPlaylistUrl);
        })
        .join("\n");
}

async function fetchHanimuUpstream(request, upstreamUrl, { sendOrigin = false, acceptOverride = "" } = {}) {
    const headers = new Headers({
        Accept: acceptOverride || request.headers.get("Accept") || "*/*",
        Referer: HANIMU_BASE + "/",
        "User-Agent": pageHeaders["User-Agent"]
    });
    if (sendOrigin) headers.set("Origin", HANIMU_BASE);
    const range = request.headers.get("Range");
    if (range) headers.set("Range", range);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);
    try {
        return await fetch(upstreamUrl, {
            method: request.method === "HEAD" ? "HEAD" : "GET",
            headers,
            signal: controller.signal
        });
    } finally {
        clearTimeout(timeout);
    }
}

function buildProxyHeaders(upstream, cacheControl, headerNames = PASSTHROUGH_HEADERS) {
    const responseHeaders = new Headers({
        "Cache-Control": cacheControl,
        "X-Content-Type-Options": "nosniff"
    });
    for (const name of headerNames) {
        const value = upstream.headers.get(name);
        if (value) responseHeaders.set(name, value);
    }
    return responseHeaders;
}

async function proxyHanimuMedia(request, upstreamUrl, { extension = "", cacheControl = "public, max-age=3600", sendOrigin = false, unavailableMessage = "Hanimu stream is unavailable" } = {}) {
    let upstream;
    try {
        upstream = await fetchHanimuUpstream(request, upstreamUrl, { sendOrigin });
    } catch {
        return new Response(unavailableMessage, { status: 502 });
    }

    const isHead = request.method === "HEAD";
    const isPlaylist = extension === "m3u8" || /mpegurl/i.test(upstream.headers.get("Content-Type") || "");
    if (isPlaylist && upstream.ok && !isHead) {
        const playlistText = await upstream.text();
        const rewritten = rewriteHanimuPlaylist(playlistText, upstreamUrl.href);
        return new Response(rewritten, {
            status: upstream.status,
            headers: {
                "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8",
                "Cache-Control": "no-store",
                "X-Content-Type-Options": "nosniff"
            }
        });
    }

    const responseHeaders = buildProxyHeaders(upstream, isPlaylist ? "no-store" : cacheControl);
    return new Response(isHead ? null : upstream.body, { status: upstream.status, headers: responseHeaders });
}

export async function getHanimuStream(request, streamPath) {
    const safePath = decodePathSafe(streamPath);
    if (!/^[A-Za-z0-9_-]{1,180}\/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+$/.test(safePath) || safePath.includes("..")) {
        return new Response("Invalid Hanimu stream path", { status: 400 });
    }
    const extension = getFileExtension(safePath);
    if (!STREAM_EXTENSIONS.has(extension)) {
        return new Response("Unsupported Hanimu stream asset", { status: 400 });
    }
    const upstreamUrl = new URL("/stream/" + encodeUpstreamSegments(safePath), HANIMU_BASE);
    upstreamUrl.search = new URL(request.url).search;
    return proxyHanimuMedia(request, upstreamUrl, {
        extension,
        cacheControl: extension === "m3u8" ? "no-store" : "public, max-age=3600",
        sendOrigin: true
    });
}

export async function getHanimuKey(request, keyPath) {
    const safePath = decodePathSafe(keyPath);
    if (!/^[A-Za-z0-9_-]{1,180}(?:\/[A-Za-z0-9_.-]+)*$/.test(safePath) || safePath.includes("..")) {
        return new Response("Invalid Hanimu key path", { status: 400 });
    }
    const upstreamUrl = new URL("/api/k/" + encodeUpstreamSegments(safePath), HANIMU_BASE);
    upstreamUrl.search = new URL(request.url).search;
    return proxyHanimuMedia(request, upstreamUrl, {
        cacheControl: "public, max-age=3600",
        sendOrigin: true,
        unavailableMessage: "Hanimu stream key is unavailable"
    });
}

export async function getHanimuCdnAsset(request, cdnPath) {
    const safePath = decodePathSafe(cdnPath);
    if (!/^[A-Za-z0-9_-]{1,64}(?:\/[A-Za-z0-9_.-]{1,180})+$/.test(safePath) || safePath.includes("..")) {
        return new Response("Invalid Hanimu CDN path", { status: 400 });
    }
    const extension = getFileExtension(safePath);
    if (!STREAM_EXTENSIONS.has(extension)) {
        return new Response("Unsupported Hanimu CDN asset", { status: 400 });
    }
    const upstreamUrl = new URL("/" + encodeUpstreamSegments(safePath), HANIMU_CDN_BASE);
    upstreamUrl.search = new URL(request.url).search;
    return proxyHanimuMedia(request, upstreamUrl, {
        extension,
        cacheControl: extension === "m3u8" ? "no-store" : "public, max-age=3600",
        sendOrigin: true,
        unavailableMessage: "Hanimu media segment is unavailable"
    });
}

export async function getHanimuPicture(request, picturePath) {
    const safePath = decodePathSafe(picturePath);
    const match = safePath.match(/^([A-Za-z0-9_-]{1,180})\/(cover|thumb|still)\.(webp|jpg)$/);
    if (!match) {
        return new Response("Invalid Hanimu picture path", { status: 400 });
    }
    const [, streamId, kind, ext] = match;
    const requestSearch = new URL(request.url).searchParams;
    const upstreamUrl = new URL(`/api/pictures/${encodeURIComponent(streamId)}/${kind}.${ext}`, HANIMU_BASE);
    const width = requestSearch.get("w");
    const version = requestSearch.get("v");
    if (width && /^\d{2,4}$/.test(width)) upstreamUrl.searchParams.set("w", width);
    if (version && /^\d{1,16}$/.test(version)) upstreamUrl.searchParams.set("v", version);

    let upstream;
    try {
        upstream = await fetchHanimuUpstream(request, upstreamUrl, {
            acceptOverride: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8"
        });
        if (upstream.status === 404 && ext === "webp") {
            const fallbackUrl = new URL(`/stream/${encodeURIComponent(streamId)}/media/${kind}.jpg`, HANIMU_BASE);
            if (version && /^\d{1,16}$/.test(version)) fallbackUrl.searchParams.set("v", version);
            upstream = await fetchHanimuUpstream(request, fallbackUrl, {
                acceptOverride: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8"
            });
        }
    } catch {
        return new Response("Hanimu image is unavailable", { status: 502 });
    }

    const responseHeaders = buildProxyHeaders(upstream, "public, max-age=14400", ["Content-Type", "Content-Length", "ETag", "Last-Modified"]);
    return new Response(request.method === "HEAD" ? null : upstream.body, { status: upstream.status, headers: responseHeaders });
}

export async function getHanimuCharacters(request) {
    const requestUrl = new URL(request.url);
    const series = String(requestUrl.searchParams.get("series") || "").trim();
    const video = String(requestUrl.searchParams.get("video") || "").trim();
    const validSlug = (value) => /^[A-Za-z0-9_-]{1,180}$/.test(value);
    if ((!series && !video) || (series && !validSlug(series)) || (video && !validSlug(video))) {
        return new Response(JSON.stringify({ characters: [] }), {
            status: 400,
            headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
        });
    }
    const upstreamUrl = new URL("/api/characters", HANIMU_BASE);
    if (series) upstreamUrl.searchParams.set("series", series);
    else upstreamUrl.searchParams.set("video", video);

    try {
        const upstream = await fetchHanimuUpstream(request, upstreamUrl, { acceptOverride: "application/json" });
        if (!upstream.ok) {
            return new Response(JSON.stringify({ characters: [] }), {
                status: upstream.status,
                headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
            });
        }
        const payload = await upstream.json();
        const characters = (Array.isArray(payload?.characters) ? payload.characters : []).map((char) => {
            const pic = String(char?.picture || "");
            const match = pic.match(/^\/character-pictures\/([A-Za-z0-9_.-]{1,120}\.(?:webp|jpg|png))$/);
            return {
                key: String(char?.key || ""),
                words: String(char?.words || ""),
                name: String(char?.name || ""),
                role: String(char?.role || ""),
                picture: match ? "/catalog-meta/hanimu/character-picture/" + encodeURIComponent(match[1]) : ""
            };
        }).filter((char) => char.name);
        return new Response(JSON.stringify({ characters }), {
            status: 200,
            headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": "public, max-age=3600",
                "X-Content-Type-Options": "nosniff"
            }
        });
    } catch {
        return new Response(JSON.stringify({ characters: [] }), {
            status: 502,
            headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
        });
    }
}

export async function getHanimuCharacterPicture(request, fileName) {
    const safeFile = decodePathSafe(fileName);
    if (!/^[A-Za-z0-9_.-]{1,120}\.(?:webp|jpg|png)$/.test(safeFile) || safeFile.includes("..")) {
        return new Response("Invalid character picture", { status: 400 });
    }
    const upstreamUrl = new URL("/character-pictures/" + encodeURIComponent(safeFile), HANIMU_BASE);
    return proxyHanimuMedia(request, upstreamUrl, {
        cacheControl: "public, max-age=86400",
        unavailableMessage: "Character image is unavailable"
    });
}

export function hanimuCatalogHeaders(nonce) {
    return {
        "Cache-Control": "public, max-age=300, s-maxage=1800",
        "Content-Security-Policy": `default-src 'none'; script-src 'self' 'nonce-${escapeHtml(nonce)}'; connect-src 'none'; img-src 'none'; style-src 'none'; base-uri 'none'; frame-ancestors 'self'`,
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer"
    };
}
