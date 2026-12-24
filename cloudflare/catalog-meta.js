import { getHanimuCatalogAsset, getHanimuCatalogPage, getHanimuCdnAsset, getHanimuCharacterPicture, getHanimuCharacters, getHanimuKey, getHanimuPicture, getHanimuStoriesPage, getHanimuStream, hanimuCatalogHeaders } from "./hanimu.mjs";

const ANIKOTO_BASE = "https://anikotoapi.site";
const REANIME_BASE = "https://reanime.cz";
const ANIKOTO_FRESH_MS = { recent: 30 * 60 * 1000, series: 6 * 60 * 60 * 1000 };
const ANIKOTO_MAX_STALE_MS = 30 * 24 * 60 * 60 * 1000;
const ANIKOTO_CACHE_RETENTION_SECONDS = Math.ceil(ANIKOTO_MAX_STALE_MS / 1000) + 24 * 60 * 60;
const anikotoRequestsInFlight = new Map();
const reanimeSlugCache = new Map();

function jsonResponse(status, value, headers = {}) {
    return new Response(JSON.stringify(value), {
        status,
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            ...headers
        }
    });
}

function anikotoResponse(status, value, cacheState = "", cacheAgeMs = 0) {
    return jsonResponse(status, value, {
        "X-Anime-Cosmic-Provider": "Anikoto",
        ...(cacheState ? { "X-Anime-Cosmic-Cache": cacheState } : {}),
        ...(cacheState === "STALE"
            ? { "X-Anime-Cosmic-Cache-Age": String(Math.floor(cacheAgeMs / 1000)) }
            : {})
    });
}

function anikotoCacheKey(request, upstreamUrl) {
    const keyUrl = new URL(request.url);
    keyUrl.pathname = "/__voidanime_cache/anikoto" + upstreamUrl.pathname;
    keyUrl.search = upstreamUrl.search;
    return new Request(keyUrl.href, { method: "GET" });
}

async function readAnikotoCache(cacheKey) {
    try {
        const response = await caches.default.match(cacheKey);
        if (!response) return null;
        const record = await response.json();
        if (!Number.isFinite(record.savedAt) || record.payload?.ok !== true) return null;
        return record;
    } catch {
        // The endpoint remains functional if the edge cache is unavailable.
        return null;
    }
}

async function writeAnikotoCache(cacheKey, payload) {
    try {
        const record = { savedAt: Date.now(), payload };
        const response = new Response(JSON.stringify(record), {
            headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": "public, max-age=0, s-maxage=" + ANIKOTO_CACHE_RETENTION_SECONDS
            }
        });
        await caches.default.put(cacheKey, response);
    } catch {
        // Cache writes are best-effort; upstream data is still returned to the visitor.
    }
}

async function requestAnikoto(upstreamUrl, cacheKey) {
    const pending = anikotoRequestsInFlight.get(cacheKey.url);
    if (pending) return pending;

    const request = (async () => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 12000);
        try {
            const response = await fetch(upstreamUrl, {
                headers: { Accept: "application/json" },
                signal: controller.signal
            });
            const body = await response.text();
            let payload;
            try { payload = JSON.parse(body); } catch { payload = null; }

            if (!response.ok || !payload || payload.ok === false) {
                return {
                    ok: false,
                    status: response.status || 502,
                    payload: payload || { ok: false, error: "Anikoto returned invalid JSON" }
                };
            }
            return { ok: true, status: response.status, payload };
        } finally {
            clearTimeout(timeout);
        }
    })();

    anikotoRequestsInFlight.set(cacheKey.url, request);
    try {
        return await request;
    } finally {
        if (anikotoRequestsInFlight.get(cacheKey.url) === request) {
            anikotoRequestsInFlight.delete(cacheKey.url);
        }
    }
}

async function serveAnikotoCache(record, age, state) {
    return anikotoResponse(200, record.payload, state, age);
}

async function refreshAnikoto(upstreamUrl, cacheKey) {
    try {
        const result = await requestAnikoto(upstreamUrl, cacheKey);
        if (result.ok) await writeAnikotoCache(cacheKey, result.payload);
    } catch {
        // Keep the stale cache available during upstream outages.
    }
}

async function handleAnikoto(context, upstreamUrl, cacheKind) {
    const cacheKey = anikotoCacheKey(context.request, upstreamUrl);
    const cached = await readAnikotoCache(cacheKey);
    const age = cached ? Math.max(0, Date.now() - cached.savedAt) : Infinity;
    const freshFor = ANIKOTO_FRESH_MS[cacheKind];

    if (cached && age <= freshFor) return serveAnikotoCache(cached, 0, "HIT");
    if (cached && age <= ANIKOTO_MAX_STALE_MS) {
        context.waitUntil(refreshAnikoto(upstreamUrl, cacheKey));
        return serveAnikotoCache(cached, age, "STALE");
    }

    try {
        const result = await requestAnikoto(upstreamUrl, cacheKey);
        if (result.ok) {
            context.waitUntil(writeAnikotoCache(cacheKey, result.payload));
            return anikotoResponse(200, result.payload, "MISS");
        }
        if (cached && age <= ANIKOTO_MAX_STALE_MS) return serveAnikotoCache(cached, age, "STALE");
        return anikotoResponse(result.status || 502, result.payload);
    } catch (error) {
        if (cached && age <= ANIKOTO_MAX_STALE_MS) return serveAnikotoCache(cached, age, "STALE");
        const timedOut = error?.name === "AbortError" || error?.name === "TimeoutError";
        return anikotoResponse(timedOut ? 504 : 502, {
            ok: false,
            error: timedOut ? "Anikoto request timed out" : "Anikoto is temporarily unavailable"
        });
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
            const segments = new URL(item.url, REANIME_BASE).pathname.split("/").filter(Boolean);
            const slug = segments.at(-1) || "";
            if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) return slug;
        } catch {
            // Ignore malformed search result URLs.
        }
    }
    return "";
}

async function fetchReanimeJson(url) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
        const response = await fetch(url, {
            headers: { Accept: "application/json", Referer: REANIME_BASE + "/" },
            signal: controller.signal
        });
        if (!response.ok) throw new Error("Re:ANIME returned HTTP " + response.status);
        return await response.json();
    } finally {
        clearTimeout(timeout);
    }
}

async function resolveReanimeSlug(anilistId, title) {
    const normalizedTitle = normalizeReanimeTitle(title);
    if (!normalizedTitle) return "";
    const cacheKey = String(anilistId || 0) + ":" + normalizedTitle;
    const cached = reanimeSlugCache.get(cacheKey);
    if (cached) return cached;

    const searchUrl = new URL("/api/search", REANIME_BASE);
    searchUrl.searchParams.set("q", title);
    const request = fetchReanimeJson(searchUrl).then((payload) => {
        const items = getReanimeSearchItems(payload);
        const exactId = anilistId ? items.find((item) => getReanimeAniListId(item) === anilistId) : null;
        const exactTitle = items.find((item) => {
            const itemId = getReanimeAniListId(item);
            return normalizeReanimeTitle(getReanimeResultTitle(item)) === normalizedTitle &&
                (!itemId || !anilistId || itemId === anilistId);
        });
        return getReanimeSlug(exactId || exactTitle);
    }).catch(() => "").then((slug) => {
        if (slug) reanimeSlugCache.set(cacheKey, Promise.resolve(slug));
        else reanimeSlugCache.delete(cacheKey);
        return slug;
    });
    reanimeSlugCache.set(cacheKey, request);
    return request;
}

function isSafeFlixCloudLink(value) {
    try {
        const url = new URL(String(value || ""));
        const allowedHost = url.hostname === "flixcloud.cc" || url.hostname.endsWith(".flixcloud.cc");
        return url.protocol === "https:" && allowedHost && url.pathname.startsWith("/e/") ? url.href : "";
    } catch {
        return "";
    }
}

async function handleReanime(context, match) {
    const requestUrl = new URL(context.request.url);
    const anilistId = Number(match[1]);
    const episode = Number(match[2]);
    const malId = requestUrl.searchParams.get("mal") || "";
    const tmdbId = requestUrl.searchParams.get("tmdb") || "";
    const season = requestUrl.searchParams.get("season") || "";
    const title = requestUrl.searchParams.get("title") || "";
    const hasMalId = /^\d+$/.test(malId);
    const hasTmdbId = /^\d+$/.test(tmdbId);

    const hasTitle = Boolean(title.trim());
    if (!Number.isSafeInteger(anilistId) || anilistId < 0 ||
        !Number.isSafeInteger(episode) || episode < 1 || episode > 10000 ||
        (anilistId < 1 && !hasMalId && !hasTmdbId && !hasTitle)) {
        return jsonResponse(400, { success: false, error: "Invalid anime or episode ID" });
    }

    try {
        let watchPayload = null;
        if (title) {
            const slug = await resolveReanimeSlug(anilistId, title);
            if (slug) {
                try {
                    watchPayload = await fetchReanimeJson(new URL("/api/watch/" + encodeURIComponent(slug) + "/" + episode, REANIME_BASE));
                } catch {
                    watchPayload = null;
                }
            }
        }

        let flixPayload = null;
        if (anilistId >= 1 || hasMalId || hasTmdbId) {
            const flixUrl = new URL("/api/flix/" + anilistId + "/" + episode, REANIME_BASE);
            if (hasMalId) flixUrl.searchParams.set("mal", malId);
            if (hasTmdbId) flixUrl.searchParams.set("tmdb", tmdbId);
            if (hasTmdbId && /^\d+$/.test(season)) flixUrl.searchParams.set("season", season);

            try {
                flixPayload = await fetchReanimeJson(flixUrl);
            } catch (error) {
                if (!watchPayload) throw error;
            }
        }

        const watchServers = Array.isArray(watchPayload?.episode_links) ? watchPayload.episode_links : [];
        const flixServers = flixPayload?.success === true && Array.isArray(flixPayload.servers) ? flixPayload.servers : [];
        const knownLinks = new Set();
        const knownIds = new Set();
        const servers = [];
        for (const server of [...watchServers, ...flixServers]) {
            const id = String(server?.$id || "");
            const rawLink = String(server?.dataLink || server?.data_link || "");
            if ((id && knownIds.has(id)) || (rawLink && knownLinks.has(rawLink))) continue;

            const dataLink = isSafeFlixCloudLink(rawLink);
            if (!dataLink) continue;
            if (id) knownIds.add(id);
            if (rawLink) knownLinks.add(rawLink);
            servers.push({
                serverName: String(server.serverName || "Server").slice(0, 40),
                dataType: String(server.dataType || server.data_type || "").trim().slice(0, 20),
                dataLink
            });
        }

        if (servers.length === 0) {
            return jsonResponse(502, { success: false, error: "Re:ANIME did not return playable server data" }, {
                "X-Anime-Cosmic-Provider": "Re:ANIME"
            });
        }
        return jsonResponse(200, { success: true, servers }, { "X-Anime-Cosmic-Provider": "Re:ANIME" });
    } catch (error) {
        const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
        return jsonResponse(timedOut ? 504 : 502, {
            success: false,
            error: timedOut ? "Re:ANIME lookup timed out" : "Re:ANIME is temporarily unavailable"
        }, { "X-Anime-Cosmic-Provider": "Re:ANIME" });
    }
}

export async function onRequest(context) {
    if (context.request.method !== "GET" && context.request.method !== "HEAD") {
        return jsonResponse(405, { success: false, error: "Method not allowed" }, { Allow: "GET" });
    }

    const url = new URL(context.request.url);
    if (url.pathname === "/catalog-meta/hanimu/catalog" || url.pathname === "/catalog-meta/hanimu/stories") {
        try {
            const page = url.pathname.endsWith("/stories")
                ? await getHanimuStoriesPage()
                : await getHanimuCatalogPage();
            return new Response(page.html, {
                status: 200,
                headers: {
                    "Content-Type": "text/html; charset=utf-8",
                    ...hanimuCatalogHeaders(page.nonce)
                }
            });
        } catch (error) {
            return jsonResponse(502, { success: false, provider: "Hanimu", error: error.message || "Hanimu catalog is unavailable." });
        }
    }
    if (url.pathname === "/catalog-meta/hanimu/characters") {
        return getHanimuCharacters(context.request);
    }
    const hanimuMediaRoutes = [
        [/^\/catalog-meta\/hanimu\/stream\/(.+)$/, getHanimuStream],
        [/^\/catalog-meta\/hanimu\/key\/(.+)$/, getHanimuKey],
        [/^\/catalog-meta\/hanimu\/cdn\/(.+)$/, getHanimuCdnAsset],
        [/^\/catalog-meta\/hanimu\/picture\/(.+)$/, getHanimuPicture],
        [/^\/catalog-meta\/hanimu\/character-picture\/(.+)$/, getHanimuCharacterPicture]
    ];
    for (const [pattern, handler] of hanimuMediaRoutes) {
        const match = url.pathname.match(pattern);
        if (match) return handler(context.request, match[1]);
    }
    const hanimuAssetMatch = url.pathname.match(/^\/catalog-meta\/hanimu\/assets\/([A-Za-z0-9_.-]{1,180})$/);
    if (hanimuAssetMatch) {
        try {
            const script = await getHanimuCatalogAsset(hanimuAssetMatch[1]);
            return new Response(script, {
                status: 200,
                headers: {
                    "Content-Type": "text/javascript; charset=utf-8",
                    "Cache-Control": "public, max-age=1800, s-maxage=1800",
                    "X-Content-Type-Options": "nosniff"
                }
            });
        } catch (error) {
            return jsonResponse(502, { success: false, provider: "Hanimu", error: error.message || "Hanimu catalog asset is unavailable." });
        }
    }
    if (url.pathname === "/catalog-meta/anikoto/recent-anime") {
        const page = Math.max(1, Math.min(10000, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1));
        const perPage = Math.max(1, Math.min(100, Number.parseInt(url.searchParams.get("per_page") || "24", 10) || 24));
        const upstreamUrl = new URL("/recent-anime", ANIKOTO_BASE);
        upstreamUrl.searchParams.set("page", String(page));
        upstreamUrl.searchParams.set("per_page", String(perPage));
        return handleAnikoto(context, upstreamUrl, "recent");
    }

    const seriesMatch = url.pathname.match(/^\/catalog-meta\/anikoto\/series\/(\d+)$/);
    if (seriesMatch) {
        const upstreamUrl = new URL("/series/" + seriesMatch[1], ANIKOTO_BASE);
        return handleAnikoto(context, upstreamUrl, "series");
    }

    const reanimeMatch = url.pathname.match(/^\/catalog-meta\/reanime\/flix\/(\d+)\/(\d+)$/);
    if (reanimeMatch) return handleReanime(context, reanimeMatch);

    return jsonResponse(404, { success: false, error: "Unknown catalog endpoint" });
}
