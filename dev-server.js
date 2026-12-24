const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const root = path.resolve(__dirname);
const anikotoCacheDirectory = path.join(root, ".voidanime-cache", "anikoto");
const host = "127.0.0.1";
const port = Number(process.env.PORT) || 8765;
const anikotoBase = "https://anikotoapi.site";
const reanimeBase = "https://reanime.cz";
const anikotoCache = new Map();
const anikotoRequestsInFlight = new Map();
const reanimeSlugCache = new Map();
const hanimuModule = import("./cloudflare/hanimu.mjs");
const anikotoFreshMs = { recent: 30 * 60 * 1000, series: 6 * 60 * 60 * 1000 };
const anikotoMaxStaleMs = 30 * 24 * 60 * 60 * 1000;
const anikotoRequestWindowMs = 120 * 1000;
const anikotoRequestLimit = 50;
let anikotoRequestTimes = [];
const mimeTypes = {
    ".css": "text/css; charset=utf-8",
    ".gif": "image/gif",
    ".html": "text/html; charset=utf-8",
    ".ico": "image/x-icon",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".webp": "image/webp"
};

async function loadLocalDevVars() {
    let content;
    try {
        content = await fs.readFile(path.join(root, ".dev.vars"), "utf8");
    } catch (error) {
        if (error.code === "ENOENT") return;
        throw error;
    }

    for (const line of content.split(/\r?\n/)) {
        const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
        if (!match || Object.prototype.hasOwnProperty.call(process.env, match[1])) continue;

        let value = match[2];
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
            value = value.slice(1, -1);
        } else {
            value = value.replace(/\s+#.*$/, "").trim();
        }
        process.env[match[1]] = value;
    }
}

function send(res, status, body, contentType = "application/json; charset=utf-8", headers = {}) {
    res.writeHead(status, {
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
        ...headers
    });
    res.end(body);
}

function sendJson(res, status, value, headers = {}) {
    send(res, status, JSON.stringify(value), "application/json; charset=utf-8", headers);
}

function getAnikotoCorsOrigin(origin) {
    if (!origin || origin === "null") return "null";
    try {
        const parsed = new URL(origin);
        if (parsed.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)) {
            return origin;
        }
    } catch {}
    return "null";
}

function sendAnikotoJson(res, status, value, cacheState, cacheAgeMs = 0, origin = "null") {
    sendJson(res, status, value, {
        "Access-Control-Allow-Origin": getAnikotoCorsOrigin(origin),
        "Access-Control-Expose-Headers": "X-Anime-Cosmic-Cache, X-Anime-Cosmic-Cache-Age, X-Anime-Cosmic-Provider",
        "Vary": "Origin",
        "X-Anime-Cosmic-Provider": "Anikoto",
        ...(cacheState ? { "X-Anime-Cosmic-Cache": cacheState } : {}),
        ...(cacheState === "STALE" ? { "X-Anime-Cosmic-Cache-Age": String(Math.floor(cacheAgeMs / 1000)) } : {})
    });
}

function wait(milliseconds) {
    return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function hashCacheKey(value) {
    return crypto.createHash("sha256").update(value).digest("hex");
}

async function readAnikotoCache(cacheKey) {
    const inMemory = anikotoCache.get(cacheKey);
    if (inMemory) return inMemory;

    try {
        const filePath = path.join(anikotoCacheDirectory, cacheKey + ".json");
        const record = JSON.parse(await fs.readFile(filePath, "utf8"));
        if (!Number.isFinite(record.savedAt) || !record.payload?.ok) return null;
        anikotoCache.set(cacheKey, record);
        return record;
    } catch {
        return null;
    }
}

async function writeAnikotoCache(cacheKey, payload) {
    const record = { savedAt: Date.now(), payload };
    anikotoCache.set(cacheKey, record);
    const filePath = path.join(anikotoCacheDirectory, cacheKey + ".json");
    const temporaryPath = filePath + "." + process.pid + "." + crypto.randomUUID() + ".tmp";

    try {
        await fs.mkdir(anikotoCacheDirectory, { recursive: true });
        await fs.writeFile(temporaryPath, JSON.stringify(record), "utf8");
        await fs.rename(temporaryPath, filePath);
    } catch (error) {
        console.warn("Anikoto cache could not be saved:", error.message);
        await fs.rm(temporaryPath, { force: true }).catch(() => {});
    }
}

function reserveAnikotoRequest() {
    const now = Date.now();
    anikotoRequestTimes = anikotoRequestTimes.filter((time) => now - time < anikotoRequestWindowMs);
    if (anikotoRequestTimes.length >= anikotoRequestLimit) return false;
    anikotoRequestTimes.push(now);
    return true;
}

async function serveAnikotoStale(res, cached, cacheAge, origin) {
    if (!cached || cacheAge > anikotoMaxStaleMs) return false;
    sendAnikotoJson(res, 200, cached.payload, "STALE", cacheAge, origin);
    return true;
}

function refreshAnikotoInBackground(upstreamUrl, cacheKey) {
    if (anikotoRequestsInFlight.has(cacheKey) || !reserveAnikotoRequest()) return;
    requestAnikoto(upstreamUrl, cacheKey)
        .then((result) => result.ok ? writeAnikotoCache(cacheKey, result.payload) : null)
        .catch((error) => console.warn("Anikoto background refresh failed:", error.message));
}

async function requestAnikoto(upstreamUrl, cacheKey) {
    const existing = anikotoRequestsInFlight.get(cacheKey);
    if (existing) return existing;

    const request = (async () => {
        const upstream = await fetch(upstreamUrl, {
            headers: { Accept: "application/json" },
            signal: AbortSignal.timeout(12000)
        });
        const body = await upstream.text();
        let payload;
        try {
            payload = JSON.parse(body);
        } catch {
            payload = null;
        }

        if (!upstream.ok || !payload || payload.ok === false) {
            return {
                ok: false,
                status: upstream.status || 502,
                payload: payload || { ok: false, error: "Anikoto returned invalid JSON" }
            };
        }

        return { ok: true, status: upstream.status, payload };
    })();

    anikotoRequestsInFlight.set(cacheKey, request);
    try {
        return await request;
    } finally {
        if (anikotoRequestsInFlight.get(cacheKey) === request) {
            anikotoRequestsInFlight.delete(cacheKey);
        }
    }
}

async function proxyAnikoto(res, requestUrl, origin) {
    const apiPath = requestUrl.pathname.slice("/catalog-meta/anikoto".length) || "/";
    let upstreamUrl;
    let cacheKind;

    if (apiPath === "/recent-anime") {
        const page = Math.max(1, Math.min(10000, Number.parseInt(requestUrl.searchParams.get("page") || "1", 10) || 1));
        const perPage = Math.max(1, Math.min(100, Number.parseInt(requestUrl.searchParams.get("per_page") || "24", 10) || 24));
        upstreamUrl = new URL("/recent-anime", anikotoBase);
        upstreamUrl.searchParams.set("page", String(page));
        upstreamUrl.searchParams.set("per_page", String(perPage));
        cacheKind = "recent";
    } else if (/^\/series\/\d+$/.test(apiPath)) {
        upstreamUrl = new URL(apiPath, anikotoBase);
        cacheKind = "series";
    } else {
        sendAnikotoJson(res, 404, { ok: false, error: "Unknown catalog endpoint" }, null, 0, origin);
        return;
    }

    const cacheKey = hashCacheKey(upstreamUrl.href);
    const ttl = anikotoFreshMs[cacheKind];
    const cached = await readAnikotoCache(cacheKey);
    const cacheAge = cached ? Date.now() - cached.savedAt : Infinity;
    if (cached && cacheAge <= ttl) {
        sendAnikotoJson(res, 200, cached.payload, "HIT", 0, origin);
        return;
    }

    if (cached && cacheAge <= anikotoMaxStaleMs) {
        // Keep the page responsive during an upstream outage; refresh the saved copy out of band.
        await serveAnikotoStale(res, cached, cacheAge, origin);
        refreshAnikotoInBackground(upstreamUrl, cacheKey);
        return;
    }

    if (!anikotoRequestsInFlight.has(cacheKey) && !reserveAnikotoRequest()) {
        sendAnikotoJson(res, 429, { ok: false, error: "Anikoto request limit reached; try again shortly" }, null, 0, origin);
        return;
    }

    try {
        const result = await requestAnikoto(upstreamUrl, cacheKey);
        if (result.ok) {
            await writeAnikotoCache(cacheKey, result.payload);
            sendAnikotoJson(res, 200, result.payload, "MISS", 0, origin);
            return;
        }

        if (await serveAnikotoStale(res, cached, cacheAge, origin)) return;
        sendAnikotoJson(res, result.status || 502, result.payload, null, 0, origin);
    } catch (error) {
        console.error("Anikoto proxy request failed:", error.message);
        if (await serveAnikotoStale(res, cached, cacheAge, origin)) return;
        sendAnikotoJson(res, 502, { ok: false, error: "Anikoto is temporarily unavailable" }, null, 0, origin);
    }
}

function getReanimeSearchItems(payload) {
    if (Array.isArray(payload)) return payload;
    for (const key of ["results", "data", "animes", "anime"]) {
        if (Array.isArray(payload?.[key])) return payload[key];
    }
    return [];
}

function getReanimeAniListId(anime) {
    const direct = Number(anime?.anilist || anime?.anilist_id || anime?.anilistId || anime?.aniListId);
    if (Number.isSafeInteger(direct) && direct > 0) return direct;
    const cover = anime?.cover_image || anime?.coverImage || {};
    for (const value of [typeof cover === "string" ? cover : "", cover.extra_large, cover.large, cover.medium, cover.url, anime?.image]) {
        const match = String(value || "").match(/\/bx(\d+)-/i);
        if (match) return Number(match[1]);
    }
    return 0;
}

function normalizeReanimeTitle(value) {
    return String(value || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function getReanimeResultTitle(item) {
    const title = item?.title;
    if (typeof title === "string") return title;
    return title?.english || title?.en || title?.romaji || title?.jp || title?.native || item?.name || "";
}

function getReanimeSlug(item) {
    const possibleSlug = item?.slug || item?.anime_slug || item?.animeSlug || item?.id;
    if (typeof possibleSlug === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(possibleSlug)) return possibleSlug;
    if (typeof item?.url === "string") {
        try {
            const segments = new URL(item.url, reanimeBase).pathname.split("/").filter(Boolean);
            const slug = segments.at(-1) || "";
            if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) return slug;
        } catch { /* Ignore malformed search result URLs. */ }
    }
    return "";
}

async function resolveReanimeSlug(anilistId, title) {
    const normalizedTitle = normalizeReanimeTitle(title);
    if (!normalizedTitle) return "";
    const cacheKey = String(anilistId || 0) + ":" + normalizedTitle;
    const cached = reanimeSlugCache.get(cacheKey);
    if (cached) return cached;

    const lookup = (async () => {
        const searchUrl = new URL("/api/search", reanimeBase);
        searchUrl.searchParams.set("q", title);
        const response = await fetch(searchUrl, {
            headers: { Accept: "application/json", Referer: reanimeBase + "/" },
            signal: AbortSignal.timeout(12000)
        });
        if (!response.ok) return "";
        const items = getReanimeSearchItems(await response.json());
        const exactId = anilistId
            ? items.find((item) => getReanimeAniListId(item) === anilistId)
            : null;
        const exactTitle = items.find((item) => {
            const itemId = getReanimeAniListId(item);
            return normalizeReanimeTitle(getReanimeResultTitle(item)) === normalizedTitle && (!itemId || !anilistId || itemId === anilistId);
        });
        return getReanimeSlug(exactId || exactTitle);
    })();
    const request = lookup.then((slug) => {
        if (slug) reanimeSlugCache.set(cacheKey, slug);
        else reanimeSlugCache.delete(cacheKey);
        return slug;
    }).catch((error) => {
        console.warn("Could not resolve Re:ANIME title:", error.message);
        reanimeSlugCache.delete(cacheKey);
        return "";
    });

    reanimeSlugCache.set(cacheKey, request);
    return request;
}

async function fetchReanimeJson(url) {
    const response = await fetch(url, {
        headers: { Accept: "application/json", Referer: reanimeBase + "/" },
        signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error("Re:ANIME returned HTTP " + response.status);
    return response.json();
}

async function proxyReanime(res, requestUrl) {
    const match = requestUrl.pathname.match(/^\/catalog-meta\/reanime\/flix\/(\d+)\/(\d+)$/);
    if (!match) {
        sendJson(res, 404, { success: false, error: "Unknown Re:ANIME endpoint" });
        return;
    }

    const anilistId = Number(match[1]);
    const episode = Number(match[2]);
    const malId = requestUrl.searchParams.get("mal");
    const tmdbId = requestUrl.searchParams.get("tmdb");
    const season = requestUrl.searchParams.get("season");
    const title = requestUrl.searchParams.get("title") || "";
    const hasMalId = Boolean(malId && /^\d+$/.test(malId));
    const hasTmdbId = Boolean(tmdbId && /^\d+$/.test(tmdbId));
    const hasTitle = Boolean(title.trim());
    if (!Number.isSafeInteger(anilistId) || anilistId < 0 ||
        !Number.isSafeInteger(episode) || episode < 1 || episode > 10000 ||
        (anilistId < 1 && !hasMalId && !hasTmdbId && !hasTitle)) {
        sendJson(res, 400, { success: false, error: "Invalid anime or episode ID" });
        return;
    }

    try {
        let watchPayload = null;
        if (title) {
            const slug = await resolveReanimeSlug(anilistId, title);
            if (slug) {
                try {
                    watchPayload = await fetchReanimeJson(new URL("/api/watch/" + encodeURIComponent(slug) + "/" + episode, reanimeBase));
                } catch (error) {
                    console.warn("Could not load Re:ANIME episode servers:", error.message);
                }
            }
        }

        let flixPayload = null;
        if (anilistId >= 1 || hasMalId || hasTmdbId) {
            const upstreamUrl = new URL("/api/flix/" + anilistId + "/" + episode, reanimeBase);
            if (hasMalId) upstreamUrl.searchParams.set("mal", malId);
            if (hasTmdbId) upstreamUrl.searchParams.set("tmdb", tmdbId);
            if (hasTmdbId && season && /^\d+$/.test(season)) upstreamUrl.searchParams.set("season", season);
            try {
                flixPayload = await fetchReanimeJson(upstreamUrl);
            } catch (error) {
                if (!watchPayload) throw error;
            }
        }

        // Re:ANIME's watch route carries the original sub/dub classification; /flix adds servers.
        const watchServers = Array.isArray(watchPayload?.episode_links) ? watchPayload.episode_links : [];
        const flixServers = flixPayload?.success === true && Array.isArray(flixPayload.servers) ? flixPayload.servers : [];
        const knownLinks = new Set();
        const knownIds = new Set();
        const servers = [];
        for (const server of [...watchServers, ...flixServers]) {
            const id = String(server?.$id || "");
            const link = String(server?.dataLink || server?.data_link || "");
            if ((id && knownIds.has(id)) || (link && knownLinks.has(link))) continue;

            let dataLink = "";
            try {
                const url = new URL(link);
                const allowedHost = url.hostname === "flixcloud.cc" || url.hostname.endsWith(".flixcloud.cc");
                if (url.protocol === "https:" && allowedHost && url.pathname.startsWith("/e/")) dataLink = url.href;
            } catch {
                // Ignore malformed server links from the upstream response.
            }
            if (!dataLink) continue;
            if (id) knownIds.add(id);
            if (link) knownLinks.add(link);
            servers.push({
                serverName: String(server.serverName || "Server").slice(0, 40),
                dataType: String(server.dataType || server.data_type || "").trim().slice(0, 20),
                dataLink
            });
        }

        if (servers.length === 0) {
            sendJson(res, 502, {
                success: false,
                error: "Re:ANIME did not return playable server data"
            }, {
                "Access-Control-Allow-Origin": "null",
                "Vary": "Origin",
                "X-Anime-Cosmic-Provider": "Re:ANIME"
            });
            return;
        }
        sendJson(res, 200, { success: true, servers }, {
            "Access-Control-Allow-Origin": "null",
            "Vary": "Origin",
            "X-Anime-Cosmic-Provider": "Re:ANIME"
        });
    } catch (error) {
        const timedOut = error.name === "TimeoutError" || error.name === "AbortError";
        sendJson(res, timedOut ? 504 : 502, {
            success: false,
            error: timedOut ? "Re:ANIME lookup timed out" : "Re:ANIME is temporarily unavailable"
        }, {
            "Access-Control-Allow-Origin": "null",
            "Vary": "Origin",
            "X-Anime-Cosmic-Provider": "Re:ANIME"
        });
    }
}

async function serveStatic(res, requestUrl) {
    let pathname;
    try {
        pathname = decodeURIComponent(requestUrl.pathname);
    } catch {
        send(res, 400, "Bad request", "text/plain; charset=utf-8");
        return;
    }

    // Cloudflare Pages applies this rewrite from _redirects. Mirror it in the
    // lightweight local server so /watch/... links load the player page too.
    if (pathname === "/watch" || pathname.startsWith("/watch/") || pathname === "/watch.html") {
        pathname = "/dist/watch.html";
    }

    if (pathname === "/.voidanime-cache" || pathname.startsWith("/.voidanime-cache/") ||
        pathname === "/.git" || pathname.startsWith("/.git/") ||
        pathname === "/.env" || pathname.startsWith("/.env.") ||
        pathname === "/.dev.vars" || pathname.startsWith("/.dev.vars.")) {
        send(res, 404, "Not found", "text/plain; charset=utf-8");
        return;
    }

    const filePath = path.resolve(root, "." + pathname);
    if (filePath !== root && !filePath.startsWith(root + path.sep)) {
        send(res, 403, "Forbidden", "text/plain; charset=utf-8");
        return;
    }

    try {
        const data = await fs.readFile(filePath);
        const type = mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream";
        send(res, 200, data, type, { "X-Anime-Cosmic-Local-Version": "hanimu-v2" });
    } catch {
        send(res, 404, "Not found", "text/plain; charset=utf-8");
    }
}

const server = http.createServer(async (req, res) => {
    const requestUrl = new URL(req.url, "http://" + host + ":" + port);

    if (requestUrl.pathname === "/catalog-meta/hanimu/catalog" || requestUrl.pathname === "/catalog-meta/hanimu/stories" || requestUrl.pathname.startsWith("/catalog-meta/hanimu/assets/")) {
        if (req.method !== "GET") {
            sendJson(res, 405, { success: false, provider: "Hanimu", error: "Method not allowed" }, { Allow: "GET" });
            return;
        }
        try {
            const hanimu = await hanimuModule;
            if (requestUrl.pathname === "/catalog-meta/hanimu/catalog" || requestUrl.pathname === "/catalog-meta/hanimu/stories") {
                const page = requestUrl.pathname.endsWith("/stories")
                    ? await hanimu.getHanimuStoriesPage()
                    : await hanimu.getHanimuCatalogPage();
                send(res, 200, page.html, "text/html; charset=utf-8", hanimu.hanimuCatalogHeaders(page.nonce));
                return;
            }
            const assetMatch = requestUrl.pathname.match(/^\/catalog-meta\/hanimu\/assets\/([A-Za-z0-9_.-]{1,180})$/);
            if (!assetMatch) {
                sendJson(res, 400, { success: false, provider: "Hanimu", error: "Invalid Hanimu catalog asset." });
                return;
            }
            const script = await hanimu.getHanimuCatalogAsset(assetMatch[1]);
            send(res, 200, script, "text/javascript; charset=utf-8", {
                "Cache-Control": "public, max-age=1800, s-maxage=1800",
                "X-Content-Type-Options": "nosniff"
            });
        } catch (error) {
            sendJson(res, 502, { success: false, provider: "Hanimu", error: error.message || "Hanimu is unavailable." });
        }
        return;
    }

    if (requestUrl.pathname === "/catalog-meta/hanimu/characters") {
        if (req.method !== "GET") {
            sendJson(res, 405, { characters: [] }, { Allow: "GET" });
            return;
        }
        try {
            const hanimu = await hanimuModule;
            const upstreamResponse = await hanimu.getHanimuCharacters(new Request(requestUrl.href, { method: "GET" }));
            const body = await upstreamResponse.text();
            res.writeHead(upstreamResponse.status, Object.fromEntries(upstreamResponse.headers.entries()));
            res.end(body);
        } catch (error) {
            sendJson(res, 502, { characters: [], error: error.message || "Hanimu characters unavailable." });
        }
        return;
    }

    const hanimuMediaRoutes = [
        [/^\/catalog-meta\/hanimu\/stream\/(.+)$/, "getHanimuStream"],
        [/^\/catalog-meta\/hanimu\/key\/(.+)$/, "getHanimuKey"],
        [/^\/catalog-meta\/hanimu\/cdn\/(.+)$/, "getHanimuCdnAsset"],
        [/^\/catalog-meta\/hanimu\/picture\/(.+)$/, "getHanimuPicture"],
        [/^\/catalog-meta\/hanimu\/character-picture\/(.+)$/, "getHanimuCharacterPicture"]
    ];
    for (const [pattern, handlerName] of hanimuMediaRoutes) {
        const mediaMatch = requestUrl.pathname.match(pattern);
        if (!mediaMatch) continue;
        if (req.method !== "GET" && req.method !== "HEAD") {
            send(res, 405, "Method not allowed", "text/plain; charset=utf-8", { Allow: "GET, HEAD" });
            return;
        }
        try {
            const hanimu = await hanimuModule;
            const upstreamResponse = await hanimu[handlerName](new Request(requestUrl.href, {
                method: req.method,
                headers: { Accept: req.headers.accept || "*/*", ...(req.headers.range ? { Range: req.headers.range } : {}) }
            }), mediaMatch[1]);
            const responseHeaders = Object.fromEntries(upstreamResponse.headers.entries());
            res.writeHead(upstreamResponse.status, responseHeaders);
            if (req.method === "HEAD" || !upstreamResponse.body) {
                res.end();
                return;
            }
            require("node:stream").Readable.fromWeb(upstreamResponse.body).pipe(res);
        } catch (error) {
            send(res, 502, error.message || "Hanimu stream is unavailable.", "text/plain; charset=utf-8");
        }
        return;
    }

    if (requestUrl.pathname.startsWith("/catalog-meta/anikoto/")) {
        if (req.method !== "GET" && req.method !== "HEAD") {
            sendAnikotoJson(res, 405, { ok: false, error: "Method not allowed" }, null, 0, req.headers.origin);
            return;
        }
        if (req.method === "HEAD") {
            send(res, 405, "Method not allowed", "text/plain; charset=utf-8", { Allow: "GET" });
            return;
        }
        await proxyAnikoto(res, requestUrl, req.headers.origin);
        return;
    }

    if (requestUrl.pathname.startsWith("/catalog-meta/reanime/")) {
        if (req.method !== "GET") {
            sendJson(res, 405, { success: false, error: "Method not allowed" }, { Allow: "GET" });
            return;
        }
        await proxyReanime(res, requestUrl);
        return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
        send(res, 405, "Method not allowed", "text/plain; charset=utf-8");
        return;
    }

    if (requestUrl.pathname === "/") {
        res.writeHead(302, { Location: "/home/index.html", "Cache-Control": "no-store" });
        res.end();
        return;
    }

    await serveStatic(res, requestUrl);
});

loadLocalDevVars().then(() => {
    server.listen(port, host, () => {
        console.log("HentaiCosmic local server running at http://" + host + ":" + port);
    });
}).catch((error) => {
    console.error("Could not load local development settings:", error.message);
    process.exitCode = 1;
});
