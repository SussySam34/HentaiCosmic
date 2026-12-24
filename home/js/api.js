// HentaiCosmic catalog adapter. Hanimu supplies the playable title catalog;
// AniList remains available for supporting metadata and directories.
const ANILIST_API_ENDPOINT = "https://graphql.anilist.co";
const ANILIST_CACHE_TTL = 10 * 60 * 1000;
const ANILIST_MAX_STALE = 30 * 24 * 60 * 60 * 1000;
const ANILIST_PAGE_SIZE = 24;
const ANILIST_RATE_LIMIT = 25;
const ANILIST_RATE_WINDOW = 60 * 1000;
const ANILIST_RATE_KEY = "voidanime:anilist-request-times:v1";
const ANILIST_CACHE_PREFIX = "voidanime:anilist-cache:v1:";
const anilistMemoryCache = new Map();
const anilistRequests = new Map();
const anilistRequestTimes = [];
const HANIMU_BASE = "https://hanimu.tv";
let hanimuCatalogPromise = null;
let hanimuCatalogCache = null;
let hanimuStoriesPromise = null;
let hanimuStoriesCache = null;
let hanimuTitleIndex = null;

function getHanimuEndpoint(path = "/catalog") {
    const endpoint = "/catalog-meta/hanimu" + path;
    if (window.location.protocol === "file:") return "http://127.0.0.1:8765" + endpoint;
    return new URL(endpoint, window.location.href).href;
}

const ANILIST_MEDIA_FIELDS = `
    id
    idMal
    title { romaji english native userPreferred }
    coverImage { extraLarge large medium color }
    bannerImage
    trailer { id site thumbnail }
    description
    averageScore
    isAdult
    popularity
    trending
    favourites
    episodes
    duration
    format
    status
    season
    seasonYear
    genres
    startDate { year month day }
    endDate { year month day }
    nextAiringEpisode { id airingAt timeUntilAiring episode }
    siteUrl
`;

function buildAniListPageQuery(variables, includeTags = false) {
    const declarations = ["$page: Int", "$perPage: Int", "$sort: [MediaSort]"];
    const argumentsList = ["type: ANIME", "sort: $sort"];

    // AniList currently returns HTTP 500 when empty catalog filters are sent as
    // explicit null arguments (notably format_in: null). Omit unused filters.
    if (variables.search) {
        declarations.push("$search: String");
        argumentsList.push("search: $search");
    }
    if (Array.isArray(variables.formats) && variables.formats.length > 0) {
        declarations.push("$formats: [MediaFormat]");
        argumentsList.push("format_in: $formats");
    }
    if (variables.status) {
        declarations.push("$status: MediaStatus");
        argumentsList.push("status: $status");
    }
    if (Number.isInteger(variables.startDateGreater)) {
        declarations.push("$startDateGreater: FuzzyDateInt");
        argumentsList.push("startDate_greater: $startDateGreater");
    }
    if (Number.isInteger(variables.startDateLesser)) {
        declarations.push("$startDateLesser: FuzzyDateInt");
        argumentsList.push("startDate_lesser: $startDateLesser");
    }
    if (Array.isArray(variables.genres) && variables.genres.length > 0) {
        declarations.push("$genres: [String]");
        argumentsList.push("genre_in: $genres");
    }
    if (variables.tag) {
        declarations.push("$tag: String");
        declarations.push("$minimumTagRank: Int");
        argumentsList.push("tag: $tag", "minimumTagRank: $minimumTagRank");
    }

    return `
        query AnimeCosmicCatalog(${declarations.join(", ")}) {
            Page(page: $page, perPage: $perPage) {
                pageInfo { currentPage hasNextPage perPage }
                media(${argumentsList.join(", ")}) {
                    ${ANILIST_MEDIA_FIELDS}
                    ${includeTags ? "tags { name category isAdult rank }" : ""}
                }
            }
        }
    `;
}

const ANILIST_MEDIA_BY_ID_QUERY = `
    query AnimeCosmicById($id: Int, $idMal: Int) {
        Media(id: $id, idMal: $idMal, type: ANIME) {
            ${ANILIST_MEDIA_FIELDS}
        }
    }
`;

const ANILIST_MEDIA_DETAIL_BY_ID_QUERY = `
    query AnimeCosmicDetailById($id: Int!) {
        Media(id: $id, type: ANIME) {
            ${ANILIST_MEDIA_FIELDS}
            streamingEpisodes { title thumbnail url site }
            studios(isMain: true) { nodes { name siteUrl } }
            characters(sort: ROLE, perPage: 6) {
                edges {
                    role
                    node { id name { full } image { medium } }
                    voiceActors(language: JAPANESE, sort: RELEVANCE) {
                        id name { full } image { medium }
                    }
                }
            }
            relations {
                edges {
                    relationType(version: 2)
                    node {
                        id
                        type
                        title { userPreferred }
                        coverImage { extraLarge large medium }
                        format
                    }
                }
            }
            recommendations(perPage: 6, sort: RATING_DESC) {
                nodes {
                    mediaRecommendation {
                        id
                        idMal
                        type
                        title { userPreferred english romaji native }
                        coverImage { extraLarge large medium }
                        format
                        averageScore
                        episodes
                        status
                        isAdult
                    }
                }
            }
            staff(perPage: 20, sort: RELEVANCE) {
                edges { role node { name { full } } }
            }
        }
    }
`;

const ANILIST_MEDIA_DETAIL_BY_MAL_ID_QUERY = `
    query AnimeCosmicDetailByMalId($idMal: Int!) {
        Media(idMal: $idMal, type: ANIME) {
            ${ANILIST_MEDIA_FIELDS}
            streamingEpisodes { title thumbnail url site }
            studios(isMain: true) { nodes { name siteUrl } }
            characters(sort: ROLE, perPage: 6) {
                edges {
                    role
                    node { id name { full } image { medium } }
                    voiceActors(language: JAPANESE, sort: RELEVANCE) {
                        id name { full } image { medium }
                    }
                }
            }
            relations {
                edges {
                    relationType(version: 2)
                    node {
                        id
                        type
                        title { userPreferred }
                        coverImage { extraLarge large medium }
                        format
                    }
                }
            }
            recommendations(perPage: 6, sort: RATING_DESC) {
                nodes {
                    mediaRecommendation {
                        id
                        idMal
                        type
                        title { userPreferred english romaji native }
                        coverImage { extraLarge large medium }
                        format
                        averageScore
                        episodes
                        status
                        isAdult
                    }
                }
            }
            staff(perPage: 20, sort: RELEVANCE) {
                edges { role node { name { full } } }
            }
        }
    }
`;

const ANILIST_CHARACTER_DETAIL_QUERY = `
    query AnimeCosmicCharacterDetail($id: Int!, $mediaPage: Int!, $mediaPerPage: Int!) {
        Character(id: $id) {
            id
            name { full native alternative }
            image { large medium }
            description
            gender
            dateOfBirth { year month day }
            age
            bloodType
            favourites
            siteUrl
            media(type: ANIME, sort: [POPULARITY_DESC], page: $mediaPage, perPage: $mediaPerPage) {
                pageInfo { currentPage hasNextPage perPage }
                edges {
                    characterRole
                    node {
                        ${ANILIST_MEDIA_FIELDS}
                    }
                }
            }
        }
    }
`;

const ANILIST_AIRING_QUERY = `
    query AnimeCosmicAiring($page: Int, $from: Int, $to: Int) {
        Page(page: $page, perPage: 50) {
            pageInfo { currentPage hasNextPage perPage }
            airingSchedules(
                airingAt_greater: $from
                airingAt_lesser: $to
                sort: TIME
            ) {
                id
                airingAt
                timeUntilAiring
                episode
                media { ${ANILIST_MEDIA_FIELDS} }
            }
        }
    }
`;

const ANILIST_MEDIA_AIRING_QUERY = `
    query AnimeCosmicMediaAiring($mediaId: Int!, $from: Int!, $to: Int!) {
        Page(page: 1, perPage: 50) {
            pageInfo { currentPage hasNextPage perPage }
            airingSchedules(
                mediaId: $mediaId
                airingAt_greater: $from
                airingAt_lesser: $to
                sort: TIME
            ) {
                id
                airingAt
                timeUntilAiring
                episode
                media { ${ANILIST_MEDIA_FIELDS} }
            }
        }
    }
`;

console.log("HENTAICOSMIC: AniList GraphQL catalog loaded");

function readStoredAniListCache(key) {
    try {
        const record = JSON.parse(localStorage.getItem(key) || "null");
        return Number.isFinite(record?.savedAt) && record?.payload ? record : null;
    } catch {
        return null;
    }
}

function storeAniListCache(key, record) {
    try {
        localStorage.setItem(key, JSON.stringify(record));
    } catch (error) {
        console.warn("AniList cache could not be saved:", error.message);
    }
}

function reserveAniListRequest() {
    const now = Date.now();
    let recent = anilistRequestTimes.filter((time) => now - time < ANILIST_RATE_WINDOW);
    try {
        const stored = JSON.parse(localStorage.getItem(ANILIST_RATE_KEY) || "[]");
        if (Array.isArray(stored)) recent = [...new Set([...recent, ...stored.filter(Number.isFinite)])]
            .filter((time) => now - time < ANILIST_RATE_WINDOW)
            .sort((a, b) => a - b);
    } catch { /* The in-memory limit still applies when browser storage is disabled. */ }
    if (recent.length >= ANILIST_RATE_LIMIT) return false;
    recent.push(now);
    anilistRequestTimes.push(now);
    try { localStorage.setItem(ANILIST_RATE_KEY, JSON.stringify(recent)); } catch { /* Cache storage is optional. */ }
    return true;
}

function getGraphQLErrorMessage(payload) {
    return Array.isArray(payload?.errors)
        ? payload.errors.map((error) => error?.message).filter(Boolean).join(" ")
        : "";
}

function makeAniListError(message, status = 0) {
    const error = new Error(message);
    error.status = status;
    return error;
}

function waitForAniListRetry(milliseconds) {
    return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

async function requestAniList(query, variables = {}) {
    let transientRetries = 0;
    while (true) {
        if (!reserveAniListRequest()) {
            throw makeAniListError("AniList request limit reached in this browser; try again in a minute.", 429);
        }

        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 12000);
        try {
            const response = await fetch(ANILIST_API_ENDPOINT, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Accept: "application/json"
                },
                body: JSON.stringify({ query, variables }),
                cache: "no-store",
                signal: controller.signal
            });

            let payload;
            try { payload = await response.json(); } catch {
                throw makeAniListError(`AniList returned invalid JSON (HTTP ${response.status}).`, response.status);
            }

            const graphQLError = getGraphQLErrorMessage(payload);
            if (!response.ok) {
                const message = response.status === 403 && graphQLError
                    ? `AniList API is unavailable: ${graphQLError}`
                    : graphQLError || `AniList returned HTTP ${response.status}.`;
                throw makeAniListError(message, response.status);
            }
            if (graphQLError && !payload?.data) throw makeAniListError(graphQLError, response.status);
            return payload;
        } catch (error) {
            const retryable = error.name === "AbortError" || error instanceof TypeError || error.status >= 500;
            if (retryable && transientRetries < 1) {
                transientRetries += 1;
                await waitForAniListRetry(900);
                continue;
            }
            if (error.name === "AbortError") throw makeAniListError("AniList request timed out.");
            throw error;
        } finally {
            window.clearTimeout(timeout);
        }
    }
}

function getAniListCacheKey(operation, variables) {
    return ANILIST_CACHE_PREFIX + operation + ":" + JSON.stringify(variables);
}

async function getCachedAniListPayload(operation, query, variables) {
    const key = getAniListCacheKey(operation, variables);
    const memory = anilistMemoryCache.get(key);
    if (memory && Date.now() - memory.savedAt <= ANILIST_CACHE_TTL) return { payload: memory.payload, isStale: false };
    if (anilistRequests.has(key)) return anilistRequests.get(key);

    const stored = readStoredAniListCache(key);
    const storedAge = stored ? Date.now() - stored.savedAt : Infinity;
    if (stored && storedAge <= ANILIST_CACHE_TTL) {
        anilistMemoryCache.set(key, stored);
        return { payload: stored.payload, isStale: false };
    }

    const request = (async () => {
        try {
            const payload = await requestAniList(query, variables);
            if (!payload?.data) throw makeAniListError("AniList returned no data.");
            const record = { savedAt: Date.now(), payload };
            anilistMemoryCache.set(key, record);
            storeAniListCache(key, record);
            return { payload, isStale: false };
        } catch (error) {
            if (stored && storedAge <= ANILIST_MAX_STALE) {
                console.warn("AniList is unavailable; using saved catalog data:", error.message);
                anilistMemoryCache.set(key, stored);
                return { payload: stored.payload, isStale: true };
            }
            throw error;
        }
    })();

    anilistRequests.set(key, request);
    try {
        return await request;
    } finally {
        if (anilistRequests.get(key) === request) anilistRequests.delete(key);
    }
}

function normalizeAnimeStatus(value) {
    return String(value || "UNKNOWN").trim().toUpperCase().replace(/[\s-]+/g, "_");
}

function normalizeAnimeFormat(value) {
    const normalized = String(value || "ANIME").trim().toUpperCase().replace(/[\s-]+/g, "_");
    return ({ TV_SHORT: "TV", TV_SPECIAL: "SPECIAL" })[normalized] || normalized;
}

function normalizeAnime(row) {
    if (!row || !Number.isFinite(Number(row.id))) return null;
    const score = Number(row.averageScore);
    const year = Number(row.seasonYear || row.startDate?.year) || null;
    const nextAir = row.nextAiringEpisode || null;
    const poster = row.coverImage || {};

    return {
        id: Number(row.id),
        idMal: Number(row.idMal) || null,
        malId: Number(row.idMal) || null,
        idSource: "anilist",
        provider: "AniList",
        title: {
            romaji: row.title?.romaji || row.title?.userPreferred || row.title?.english || null,
            english: row.title?.english || row.title?.userPreferred || row.title?.romaji || null,
            native: row.title?.native || null,
            alternatives: []
        },
        coverImage: {
            extraLarge: poster.extraLarge || poster.large || poster.medium || "",
            large: poster.large || poster.extraLarge || poster.medium || "",
            medium: poster.medium || poster.large || poster.extraLarge || "",
            color: poster.color || null
        },
        bannerImage: row.bannerImage || "",
        trailer: row.trailer || null,
        description: row.description || "",
        averageScore: Number.isFinite(score) && score > 0 ? score : null,
        isAdult: row.isAdult === true,
        popularity: Number(row.popularity) || 0,
        trending: Number(row.trending) || 0,
        favourites: Number(row.favourites) || 0,
        episodes: Number(row.episodes) || null,
        duration: Number(row.duration) || null,
        format: normalizeAnimeFormat(row.format),
        status: normalizeAnimeStatus(row.status),
        season: row.season || null,
        seasonYear: year,
        genres: Array.isArray(row.genres) ? row.genres : [],
        tags: Array.isArray(row.tags) ? row.tags.map((tag) => ({
            name: tag?.name || "",
            category: tag?.category || "",
            isAdult: tag?.isAdult === true,
            rank: Number(tag?.rank) || 0
        })).filter((tag) => tag.name) : [],
        startDate: row.startDate || { year, month: null, day: null },
        endDate: row.endDate || null,
        nextAirTime: Number(nextAir?.airingAt) || null,
        nextAirEpisode: Number(nextAir?.episode) || null,
        siteUrl: row.siteUrl || `https://anilist.co/anime/${Number(row.id)}`,
        raw: row
    };
}

function getPagination(pageInfo, fallbackPage, fallbackPerPage) {
    return {
        currentPage: Number(pageInfo?.currentPage) || fallbackPage,
        hasNextPage: Boolean(pageInfo?.hasNextPage),
        lastPage: null,
        total: null,
        perPage: Number(pageInfo?.perPage) || fallbackPerPage
    };
}

function getFormatsForFilter(type) {
    const format = String(type || "").trim().toUpperCase().replace(/[\s-]+/g, "_");
    if (!format) return null;
    if (format === "TV") return ["TV", "TV_SHORT"];
    if (format === "OVA") return ["OVA"];
    if (format === "ONA") return ["ONA"];
    if (format === "MOVIE") return ["MOVIE"];
    if (format === "SPECIAL") return ["SPECIAL"];
    return [format];
}

function getSortForAniList(sort) {
    const sortValue = Array.isArray(sort) ? sort[0] : sort;
    if (sortValue === "EPISODE_COUNT_DESC") return ["EPISODES_DESC"];
    if (sortValue === "TRENDING_DESC") return ["TRENDING_DESC", "POPULARITY_DESC"];
    if (sortValue) return [sortValue];
    return ["TRENDING_DESC", "POPULARITY_DESC"];
}

async function getAniListPage({ page = 1, perPage = ANILIST_PAGE_SIZE, search = "", type = "", status = "", genre = "", genres = [], year = "", tag = "", sort = "TRENDING_DESC", includeTags = false } = {}) {
    const safePage = Math.max(1, Math.floor(Number(page) || 1));
    const safePerPage = Math.max(1, Math.min(50, Math.floor(Number(perPage) || ANILIST_PAGE_SIZE)));
    const variables = {
        page: safePage,
        perPage: safePerPage,
        sort: getSortForAniList(sort)
    };
    const normalizedSearch = String(search || "").trim();
    const formats = getFormatsForFilter(type);
    const normalizedStatus = status ? normalizeAnimeStatus(status) : "";
    const normalizedYear = Number(year);
    const normalizedGenres = Array.isArray(genres) && genres.length
        ? genres.map((item) => String(item || "").trim()).filter(Boolean)
        : genre ? [String(genre)] : [];
    const normalizedTag = String(tag || "").trim();
    if (normalizedSearch) variables.search = normalizedSearch;
    if (formats?.length) variables.formats = formats;
    if (normalizedStatus) variables.status = normalizedStatus;
    if (Number.isInteger(normalizedYear) && normalizedYear >= 1900 && normalizedYear <= 2200) {
        variables.startDateGreater = normalizedYear * 10000;
        variables.startDateLesser = (normalizedYear + 1) * 10000;
    }
    if (normalizedGenres.length) variables.genres = normalizedGenres;
    if (normalizedTag) {
        variables.tag = normalizedTag;
        variables.minimumTagRank = 0;
    }

    const cacheBucket = includeTags ? "catalog-with-tags" : "catalog";
    const result = await getCachedAniListPayload(cacheBucket, buildAniListPageQuery(variables, includeTags), variables);
    const pageData = result.payload?.data?.Page;
    if (!pageData) throw makeAniListError("AniList returned an empty catalog page.");
    return {
        media: (Array.isArray(pageData.media) ? pageData.media : []).map(normalizeAnime).filter(Boolean),
        pageInfo: getPagination(pageData.pageInfo, safePage, safePerPage),
        provider: "AniList",
        isStale: result.isStale
    };
}

function loadHanimuIframeData(path, messageType, title, timeoutMs = 45000) {
    return new Promise((resolve, reject) => {
        const frame = document.createElement("iframe");
        frame.hidden = true;
        frame.title = title;
        frame.referrerPolicy = "no-referrer";
        let settled = false;
        const cleanup = () => {
            window.removeEventListener("message", onMessage);
            clearTimeout(timeout);
            frame.remove();
        };
        const finish = (error, data) => {
            if (settled) return;
            settled = true;
            cleanup();
            if (error) reject(error);
            else resolve(data);
        };
        const onMessage = (event) => {
            if (event.origin !== window.location.origin || event.source !== frame.contentWindow || event.data?.type !== messageType) return;
            if (event.data.success !== true) {
                finish(new Error(event.data?.error || "Hanimu data could not be loaded."));
                return;
            }
            finish(null, event.data);
        };
        const timeout = setTimeout(() => finish(new Error(`${title} timed out while loading.`)), timeoutMs);
        window.addEventListener("message", onMessage);
        frame.src = getHanimuEndpoint(path);
        document.body.appendChild(frame);
    });
}

async function loadHanimuCatalog() {
    if (hanimuCatalogCache) return hanimuCatalogCache;
    if (!hanimuCatalogPromise) {
        hanimuCatalogPromise = loadHanimuIframeData("/catalog", "hanimu-catalog", "Hanimu catalog loader", 45000)
            .then((data) => {
                if (!Array.isArray(data.videos) || !data.videos.length) {
                    throw new Error("Hanimu returned an empty catalog.");
                }
                hanimuCatalogCache = { videos: data.videos };
                hanimuTitleIndex = null;
                return hanimuCatalogCache;
            })
            .finally(() => {
                hanimuCatalogPromise = null;
            });
    }
    return hanimuCatalogPromise;
}

async function loadHanimuStories() {
    if (hanimuStoriesCache) return hanimuStoriesCache;
    if (!hanimuStoriesPromise) {
        hanimuStoriesPromise = loadHanimuIframeData("/stories", "hanimu-stories", "Hanimu stories loader", 45000)
            .then((data) => {
                hanimuStoriesCache = data?.stories && typeof data.stories === "object" ? data.stories : {};
                try { window.dispatchEvent(new CustomEvent("hanimu:stories-loaded")); } catch {}
                return hanimuStoriesCache;
            })
            .catch(() => ({}))
            .finally(() => {
                hanimuStoriesPromise = null;
            });
    }
    return hanimuStoriesPromise;
}

async function getHanimuCharacters(anime) {
    const series = String(anime?.hanimuSeriesSlug || "").trim();
    const video = String(anime?.hanimuSlug || anime?.id || "").trim();
    const url = new URL(getHanimuEndpoint("/characters"));
    if (series && !series.startsWith("video:")) url.searchParams.set("series", series);
    else if (video) url.searchParams.set("video", video);
    else return [];
    try {
        const res = await fetch(url.href, { headers: { Accept: "application/json" } });
        if (!res.ok) return [];
        const data = await res.json();
        return Array.isArray(data?.characters) ? data.characters : [];
    } catch {
        return [];
    }
}

function normalizeHanimuText(value) {
    return String(value || "").normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

function getHanimuPoster(row, width = 480) {
    const streamId = String(row?.stream || row?.slug || "");
    if (!/^[A-Za-z0-9_-]{1,180}$/.test(streamId)) return "";
    const version = Number(row.pictures) || 0;
    return getHanimuEndpoint(`/picture/${encodeURIComponent(streamId)}/cover.webp?w=${width}${version ? `&v=${version}` : ""}`);
}

function isHanimuReleased(rawDate) {
    const value = String(rawDate || "").trim();
    if (!value) return true;
    const match = value.match(/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/);
    if (!match) return true;
    const year = Number(match[1]);
    const month = match[2] ? Number(match[2]) : 1;
    const day = match[3] ? Number(match[3]) : 1;
    const releaseTs = Date.UTC(year, month - 1, day);
    if (!Number.isFinite(releaseTs)) return true;
    return releaseTs <= Date.now();
}

function isHanimuRowPlayable(row) {
    if (!row || typeof row !== "object") return false;
    const stream = String(row.stream || "").trim();
    if (!stream) return false;
    if (!isHanimuReleased(row.released)) return false;
    const meta = row.streamMeta;
    if (!meta || typeof meta !== "object") return false;
    return Boolean(
        Number(meta.durationSec) > 0 ||
        Number(meta.height) > 0 ||
        Number(meta.officialHeight) > 0 ||
        Number(meta.upscaleHeight) > 0
    );
}

function getHanimuIndexes(catalog) {
    if (hanimuTitleIndex?.catalog === catalog) return hanimuTitleIndex;
    const rows = (Array.isArray(catalog.videos) ? catalog.videos : []).filter((row) =>
        row && typeof row.slug === "string" && /^[A-Za-z0-9_-]{1,180}$/.test(row.slug) && isHanimuRowPlayable(row)
    );
    const groups = new Map();
    const bySlug = new Map();
    const byTitle = new Map();

    rows.forEach((row) => {
        bySlug.set(row.slug, row);
        const groupKey = row.series?.slug || `video:${row.slug}`;
        if (!groups.has(groupKey)) groups.set(groupKey, []);
        groups.get(groupKey).push(row);
    });
    groups.forEach((groupRows) => groupRows.sort((a, b) =>
        (Number(a.series?.episode) || 0) - (Number(b.series?.episode) || 0) ||
        String(a.slug).localeCompare(String(b.slug))
    ));
    groups.forEach((groupRows, groupKey) => {
        const anime = mapHanimuGroup(groupRows, groupKey, rows.length);
        if (!anime) return;
        const aliases = [
            anime.title?.english, anime.title?.romaji, anime.title?.native, anime.title?.userPreferred,
            ...groupRows.flatMap((row) => [row.title, row.titles?.english, row.titles?.native])
        ];
        aliases.forEach((alias) => {
            const key = normalizeHanimuText(alias);
            if (key && !byTitle.has(key)) byTitle.set(key, groupKey);
        });
    });

    hanimuTitleIndex = { catalog, rows, groups, bySlug, byTitle };
    return hanimuTitleIndex;
}

function mapHanimuGroup(rows, groupKey, catalogCount = rows.length) {
    const episodesRows = Array.isArray(rows) ? rows : [];
    if (!episodesRows.length) return null;
    const first = episodesRows.find((row) => Number(row.series?.episode) === 1) || episodesRows[0];
    const seriesName = first.series?.name || "";
    const title = seriesName || String(first.titles?.english || first.title || "Untitled").replace(/\s+\d{1,3}$/, "");
    const englishTitle = first.titles?.english || title;
    const nativeTitle = first.titles?.native || "";
    const dateMatch = String(first.released || "").match(/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/);
    const year = dateMatch ? Number(dateMatch[1]) : null;
    const month = dateMatch?.[2] ? Number(dateMatch[2]) : null;
    const day = dateMatch?.[3] ? Number(dateMatch[3]) : null;
    const studio = String(first.studio || "");
    const genres = [...new Set(episodesRows.flatMap((row) => Array.isArray(row.tags) ? row.tags : []).filter(Boolean))];
    const maxViews = Math.max(...episodesRows.map((row) => Number(row.views) || 0));
    const streamingEpisodes = episodesRows.map((row, index) => {
        const number = Number(row.series?.episode) || index + 1;
        return {
            title: "Episode " + number,
            thumbnail: getHanimuPoster(row),
            url: `${HANIMU_BASE}/hentai/${encodeURIComponent(row.slug)}`,
            number,
            slug: row.slug,
            stream: row.stream || row.slug
        };
    });
    const poster = getHanimuPoster(first, 720);
    const rawStory = episodesRows.map((row) => hanimuStoriesCache?.[row.slug] || row.description).find(Boolean) || "";
    const summary = String(rawStory).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    const streamMeta = first.streamMeta || {};
    const durationSec = Number(streamMeta.durationSec) || Number(first.duration) || 0;
    const startDate = { year, month, day };

    const hasPlayback = episodesRows.some((row) => isHanimuRowPlayable(row));

    return {
        id: first.slug,
        idSource: "hanimu",
        hanimuSlug: first.slug,
        hanimuStream: first.stream || first.slug,
        hanimuSeriesSlug: first.series?.slug || groupKey,
        sourceUrl: `${HANIMU_BASE}/hentai/${encodeURIComponent(first.slug)}`,
        title: { english: title, romaji: title, native: nativeTitle, userPreferred: title },
        coverImage: { extraLarge: poster, large: poster, medium: poster, color: "" },
        bannerImage: poster,
        description: summary,
        averageScore: null,
        isAdult: true,
        popularity: maxViews,
        trending: maxViews,
        episodes: streamingEpisodes.length,
        duration: durationSec ? Math.round(durationSec / 60) : null,
        durationSeconds: durationSec,
        format: streamingEpisodes.length > 1 ? "TV" : "OVA",
        status: "FINISHED",
        season: null,
        seasonYear: year,
        genres,
        startDate,
        endDate: null,
        studios: studio ? [studio] : [],
        availableEpisodeCount: streamingEpisodes.length,
        hasPlayback,
        hanimuInfo: {
            released: first.released || "",
            views: maxViews,
            durationSec,
            officialHeight: Number(streamMeta.officialHeight) || 0,
            upscaleHeight: Number(streamMeta.upscaleHeight) || 0,
            height: Number(streamMeta.height) || 0,
            censored: first.censored === true,
            hasCensored: Boolean(streamMeta.hasCensored),
            englishDub: Boolean(streamMeta.englishDub),
            hardsub: streamMeta.hardsub || "",
            dub: streamMeta.dub || "",
            credits: streamMeta.credits || null
        },
        raw: {
            title: { native: nativeTitle },
            startDate,
            studios: { nodes: studio ? [{ name: studio }] : [] },
            staff: { edges: [] },
            streamingEpisodes,
            recommendations: { nodes: [] },
            relations: { edges: [] },
            catalogCount
        }
    };
}

function getHanimuAnimeForGroup(groupKey, catalog) {
    const indexes = getHanimuIndexes(catalog);
    const rows = indexes.groups.get(groupKey);
    return rows ? mapHanimuGroup(rows, groupKey, indexes.rows.length) : null;
}

async function getHanimuAnimeBySlug(slug) {
    const catalog = await loadHanimuCatalog();
    const indexes = getHanimuIndexes(catalog);
    const row = indexes.bySlug.get(String(slug || ""));
    if (!row) return null;
    return getHanimuAnimeForGroup(row.series?.slug || `video:${row.slug}`, catalog);
}

async function getHanimuAnimeDetail(slug) {
    const [anime] = await Promise.all([
        getHanimuAnimeBySlug(slug),
        loadHanimuStories()
    ]);
    if (!anime) return null;
    if (!anime.description && hanimuStoriesCache) {
        return getHanimuAnimeBySlug(slug);
    }
    return anime;
}

function findHanimuAnimeMatch(media, catalog) {
    if (!media || !catalog) return null;
    const indexes = getHanimuIndexes(catalog);
    const titles = [media.title?.english, media.title?.romaji, media.title?.native, media.title?.userPreferred, media.title];
    for (const title of titles) {
        const groupKey = indexes.byTitle.get(normalizeHanimuText(title));
        if (groupKey) return getHanimuAnimeForGroup(groupKey, catalog);
    }
    return null;
}

async function findHanimuAnimeForMedia(media) {
    return findHanimuAnimeMatch(media, await loadHanimuCatalog());
}

async function getHanimuPage({ page = 1, perPage = ANILIST_PAGE_SIZE, search = "", type = "", status = "", genre = "", genres = [], year = "", tag = "", sort = "TRENDING_DESC" } = {}) {
    const catalog = await loadHanimuCatalog();
    void loadHanimuStories();
    const indexes = getHanimuIndexes(catalog);
    const safePage = Math.max(1, Math.floor(Number(page) || 1));
    const safePerPage = Math.max(1, Math.min(50, Math.floor(Number(perPage) || ANILIST_PAGE_SIZE)));
    const query = String(search || "").trim().toLocaleLowerCase();
    const requestedType = String(type || "").trim().toUpperCase();
    const requestedStatus = String(status || "").trim().toUpperCase();
    const requestedYear = Number(year);
    const requestedGenres = (Array.isArray(genres) && genres.length ? genres : [genre, tag])
        .map((value) => String(value || "").trim().toLocaleLowerCase()).filter(Boolean);
    const items = [...indexes.groups.entries()].map(([groupKey, rows]) => ({
        groupKey,
        rows,
        anime: mapHanimuGroup(rows, groupKey, indexes.rows.length)
    })).filter(({ anime }) => {
        if (!anime) return false;
        if (!anime.availableEpisodeCount || !anime.hanimuStream) return false;
        if (requestedType && anime.format !== requestedType) return false;
        if (requestedStatus && anime.status !== requestedStatus) return false;
        if (Number.isInteger(requestedYear) && requestedYear > 0 && Number(anime.seasonYear) !== requestedYear) return false;
        const rowGenres = anime.genres.map((value) => String(value).toLocaleLowerCase());
        if (requestedGenres.some((value) => !rowGenres.includes(value))) return false;
        if (query) {
            const searchText = [anime.title?.english, anime.title?.native, anime.description, anime.studios.join(" "), ...anime.genres]
                .join(" ").toLocaleLowerCase();
            if (!query.split(/\s+/).filter(Boolean).every((word) => searchText.includes(word))) return false;
        }
        return true;
    });

    const visibleItems = items.filter(({ anime }) => anime.hasPlayback);

    const sortValue = Array.isArray(sort) ? sort[0] : sort;
    visibleItems.sort((a, b) => {
        if (sortValue === "VIEWS_DESC") return (Number(b.anime.hanimuInfo?.views) || 0) - (Number(a.anime.hanimuInfo?.views) || 0);
        if (sortValue === "WEEKLY_BEST") {
            const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
            const timeA = Math.max(Date.parse(a.rows[0]?.uploaded || "") || 0, Date.parse(a.anime.hanimuInfo?.released || "") || 0);
            const timeB = Math.max(Date.parse(b.rows[0]?.uploaded || "") || 0, Date.parse(b.anime.hanimuInfo?.released || "") || 0);
            const inWeekA = timeA >= weekAgo ? 1 : 0;
            const inWeekB = timeB >= weekAgo ? 1 : 0;
            if (inWeekA !== inWeekB) return inWeekB - inWeekA;
            const viewsDiff = (Number(b.anime.hanimuInfo?.views) || 0) - (Number(a.anime.hanimuInfo?.views) || 0);
            if (viewsDiff) return viewsDiff;
            return b.anime.popularity - a.anime.popularity || timeB - timeA;
        }
        if (sortValue === "RELEASE_DATE_DESC") {
            const releaseA = Date.parse(a.anime.hanimuInfo?.released || "") || 0;
            const releaseB = Date.parse(b.anime.hanimuInfo?.released || "") || 0;
            return releaseB - releaseA || b.anime.popularity - a.anime.popularity;
        }
        if (sortValue === "START_DATE_DESC" || sortValue === "YEAR_DESC") return (Number(b.anime.seasonYear) || 0) - (Number(a.anime.seasonYear) || 0);
        if (sortValue === "START_DATE" || sortValue === "YEAR_ASC") return (Number(a.anime.seasonYear) || 9999) - (Number(b.anime.seasonYear) || 9999);
        if (sortValue === "EPISODE_COUNT_DESC" || sortValue === "EPISODES_DESC") return b.anime.episodes - a.anime.episodes;
        if (sortValue === "TITLE") return String(a.anime.title?.english || "").localeCompare(String(b.anime.title?.english || ""));
        if (sortValue === "SCORE_DESC" || sortValue === "QUALITY_DESC") return b.anime.popularity - a.anime.popularity;
        const dateA = Date.parse(a.rows[0]?.uploaded || "") || 0;
        const dateB = Date.parse(b.rows[0]?.uploaded || "") || 0;
        if (sortValue === "START_DATE_DESC" || sortValue === "UPLOADS_DESC") return dateB - dateA;
        return b.anime.popularity - a.anime.popularity || dateB - dateA;
    });

    const offset = (safePage - 1) * safePerPage;
    return {
        media: visibleItems.slice(offset, offset + safePerPage).map((item) => item.anime),
        pageInfo: { currentPage: safePage, hasNextPage: offset + safePerPage < visibleItems.length, lastPage: Math.ceil(visibleItems.length / safePerPage), total: visibleItems.length, perPage: safePerPage },
        provider: "Hanimu",
        isStale: false
    };
}

async function getAnime({ page = 1, perPage = ANILIST_PAGE_SIZE, search = "", type = "", status = "", sort = "TRENDING_DESC", genre = "", genres = [], year = "", tag = "", includeTags = false } = {}) {
    return getHanimuPage({ page, perPage, search, type, status, sort, genre, genres, year, tag });
}

async function searchAnime(search, page = 1) {
    const query = String(search || "").trim();
    if (!query) return {
        media: [],
        pageInfo: { currentPage: 1, hasNextPage: false, lastPage: null, total: null, perPage: ANILIST_PAGE_SIZE },
        provider: "Hanimu",
        isStale: false
    };
    return getHanimuPage({ page, perPage: ANILIST_PAGE_SIZE, search: query, sort: "TRENDING_DESC" });
}

async function getAniListDirectoryPage(kind, { page = 1, perPage = 24, search = "" } = {}) {
    const directory = {
        studios: {
            selection: "id name isAnimationStudio favourites siteUrl",
            normalize: (row) => ({
                id: Number(row.id),
                name: row.name || "Unknown studio",
                isAnimationStudio: row.isAnimationStudio === true,
                favourites: Number(row.favourites) || 0,
                siteUrl: row.siteUrl || `https://anilist.co/studio/${Number(row.id)}`
            })
        },
        characters: {
            selection: "id name { full native alternative } image { large medium } favourites siteUrl",
            normalize: (row) => ({
                id: Number(row.id),
                name: row.name || {},
                image: row.image || {},
                favourites: Number(row.favourites) || 0,
                siteUrl: row.siteUrl || `https://anilist.co/character/${Number(row.id)}`
            })
        }
    }[kind];

    if (!directory) throw new TypeError("Unsupported AniList directory type.");
    const safePage = Math.max(1, Math.floor(Number(page) || 1));
    const safePerPage = Math.max(1, Math.min(25, Math.floor(Number(perPage) || 24)));
    const normalizedSearch = String(search || "").trim();
    const variables = { page: safePage, perPage: safePerPage };
    const declarations = ["$page: Int", "$perPage: Int"];
    const argumentsList = ["sort: [FAVOURITES_DESC]"];
    if (normalizedSearch) {
        declarations.push("$search: String");
        argumentsList.push("search: $search");
        variables.search = normalizedSearch;
    }

    const query = `
        query HentaiCosmic${kind === "studios" ? "Studios" : "Characters"}(${declarations.join(", ")}) {
            Page(page: $page, perPage: $perPage) {
                pageInfo { currentPage hasNextPage perPage }
                ${kind}(${argumentsList.join(", ")}) { ${directory.selection} }
            }
        }
    `;
    const result = await getCachedAniListPayload(`directory-${kind}`, query, variables);
    const pageData = result.payload?.data?.Page;
    if (!pageData) throw makeAniListError(`AniList returned an empty ${kind} page.`);
    return {
        items: (Array.isArray(pageData[kind]) ? pageData[kind] : []).map(directory.normalize).filter((item) => Number.isFinite(item.id) && item.id > 0),
        pageInfo: getPagination(pageData.pageInfo, safePage, safePerPage),
        provider: "AniList",
        isStale: result.isStale
    };
}

async function searchAniListStudios(search = "", page = 1) {
    return getAniListDirectoryPage("studios", { search, page, perPage: 24 });
}

async function searchAniListCharacters(search = "", page = 1) {
    return getAniListDirectoryPage("characters", { search, page, perPage: 24 });
}

async function getAniListCharacterDetails(id, mediaPage = 1, mediaPerPage = 24) {
    const characterId = Number(id);
    if (!Number.isInteger(characterId) || characterId <= 0) return null;
    const safePage = Math.max(1, Math.floor(Number(mediaPage) || 1));
    const safePerPage = Math.max(1, Math.min(25, Math.floor(Number(mediaPerPage) || 24)));
    const variables = { id: characterId, mediaPage: safePage, mediaPerPage: safePerPage };
    const result = await getCachedAniListPayload("character-detail", ANILIST_CHARACTER_DETAIL_QUERY, variables);
    const row = result.payload?.data?.Character;
    if (!row) return null;

    const connection = row.media || {};
    const catalog = await loadHanimuCatalog();
    const appearances = (Array.isArray(connection.edges) ? connection.edges : []).map((edge) => {
        const anime = findHanimuAnimeMatch(normalizeAnime(edge?.node), catalog);
        return anime ? { role: edge?.characterRole || "", anime } : null;
    }).filter(Boolean);

    return {
        character: {
            id: Number(row.id),
            name: row.name || {},
            image: row.image || {},
            description: row.description || "",
            gender: row.gender || "",
            dateOfBirth: row.dateOfBirth || {},
            age: row.age || "",
            bloodType: row.bloodType || "",
            favourites: Number(row.favourites) || 0,
            siteUrl: row.siteUrl || `https://anilist.co/character/${Number(row.id)}`
        },
        appearances,
        pageInfo: getPagination(connection.pageInfo, safePage, safePerPage),
        provider: "Hanimu",
        isStale: result.isStale
    };
}

async function getTrendingAnime(page = 1) {
    return getHanimuPage({ page, perPage: 50, sort: "TRENDING_DESC" });
}

async function getLatestAnime(page = 1) {
    return getHanimuPage({ page, perPage: 20, sort: "UPLOADS_DESC" });
}

async function getPopularAnime(page = 1) {
    return getHanimuPage({ page, perPage: 20, sort: "TRENDING_DESC" });
}

async function filterAnime(filters = {}, page = 1) {
    return getAnime({
        page,
        perPage: ANILIST_PAGE_SIZE,
        type: filters.type || "",
        status: filters.status || "",
        genre: filters.genre || "",
        sort: filters.sort || "TRENDING_DESC"
    });
}

async function getAnimeById(id) {
    const hanimuAnime = await getHanimuAnimeBySlug(id).catch(() => null);
    if (hanimuAnime) return hanimuAnime;
    const numericId = Number(id);
    if (!Number.isInteger(numericId) || numericId <= 0) return null;
    const variables = { id: numericId, idMal: null };
    const result = await getCachedAniListPayload("media", ANILIST_MEDIA_BY_ID_QUERY, variables);
    const media = normalizeAnime(result.payload?.data?.Media);
    if (!media) return null;
    const catalog = await loadHanimuCatalog().catch(() => null);
    return findHanimuAnimeMatch(media, catalog);
}

async function getAnimeDetailById(id) {
    if (!/^\d+$/.test(String(id || ""))) return getHanimuAnimeDetail(id);
    const numericId = Number(id);
    if (!Number.isInteger(numericId) || numericId <= 0) return null;
    const variables = { id: numericId };
    const result = await getCachedAniListPayload("media-detail", ANILIST_MEDIA_DETAIL_BY_ID_QUERY, variables);
    const media = normalizeAnime(result.payload?.data?.Media);
    if (!media) return null;
    const catalog = await loadHanimuCatalog().catch(() => null);
    return findHanimuAnimeMatch(media, catalog);
}

async function getAnimeDetailByMalId(malId) {
    const numericId = Number(malId);
    if (!Number.isInteger(numericId) || numericId <= 0) return null;
    const variables = { idMal: numericId };
    const result = await getCachedAniListPayload("media-detail-mal", ANILIST_MEDIA_DETAIL_BY_MAL_ID_QUERY, variables);
    const media = normalizeAnime(result.payload?.data?.Media);
    if (!media) return null;
    const catalog = await loadHanimuCatalog().catch(() => null);
    return findHanimuAnimeMatch(media, catalog);
}

async function getAnimeByMalId(malId) {
    const numericId = Number(malId);
    if (!Number.isInteger(numericId) || numericId <= 0) return null;
    const variables = { id: null, idMal: numericId };
    const result = await getCachedAniListPayload("media", ANILIST_MEDIA_BY_ID_QUERY, variables);
    const media = normalizeAnime(result.payload?.data?.Media);
    if (!media) return null;
    const catalog = await loadHanimuCatalog().catch(() => null);
    return findHanimuAnimeMatch(media, catalog);
}

async function getAiringSchedulePage(airingAtGreater, airingAtLesser, page = 1) {
    const safePage = Math.max(1, Math.floor(Number(page) || 1));
    const from = Math.max(0, Math.floor(Number(airingAtGreater) || 0));
    const to = Math.max(from, Math.floor(Number(airingAtLesser) || from));
    const variables = { page: safePage, from, to };
    const result = await getCachedAniListPayload("airing", ANILIST_AIRING_QUERY, variables);
    const pageData = result.payload?.data?.Page;
    if (!pageData) throw makeAniListError("AniList returned an empty airing schedule.");
    const catalog = await loadHanimuCatalog();
    const airingSchedules = (Array.isArray(pageData.airingSchedules) ? pageData.airingSchedules : []).map((item) => {
        const matchedAnime = findHanimuAnimeMatch(normalizeAnime(item.media), catalog);
        if (!matchedAnime || !Number.isFinite(Number(item.airingAt))) return null;
        return {
            id: String(item.id),
            airingAt: Number(item.airingAt),
            timeUntilAiring: Number(item.timeUntilAiring),
            episode: Number(item.episode),
            media: matchedAnime
        };
    }).filter(Boolean);
    return {
        pageInfo: getPagination(pageData.pageInfo, safePage, 50),
        airingSchedules,
        media: [...new Map(airingSchedules.map((item) => [item.media.id, item.media])).values()],
        provider: "Hanimu",
        isStale: result.isStale
    };
}

async function getAnimeAiringSchedule(id, airingAtGreater = Math.floor(Date.now() / 1000), airingAtLesser = airingAtGreater + 30 * 24 * 60 * 60) {
    const mediaId = Number(id);
    if (!Number.isInteger(mediaId) || mediaId <= 0) return { airingSchedules: [], provider: "AniList", isStale: false };
    const from = Math.max(0, Math.floor(Number(airingAtGreater) || 0));
    const to = Math.max(from, Math.floor(Number(airingAtLesser) || from));
    const variables = { mediaId, from, to };
    const result = await getCachedAniListPayload("media-airing", ANILIST_MEDIA_AIRING_QUERY, variables);
    const pageData = result.payload?.data?.Page;
    if (!pageData) throw makeAniListError("AniList returned an empty anime airing schedule.");
    const airingSchedules = (Array.isArray(pageData.airingSchedules) ? pageData.airingSchedules : []).map((item) => ({
        id: String(item.id),
        airingAt: Number(item.airingAt),
        timeUntilAiring: Number(item.timeUntilAiring),
        episode: Number(item.episode),
        media: normalizeAnime(item.media)
    })).filter((item) => item.media && Number.isFinite(item.airingAt));
    return { airingSchedules, provider: "AniList", isStale: result.isStale };
}

async function testAniListCatalog() {
    try {
        const result = await getPopularAnime(1);
        if (result?.media?.length) {
            console.log("HENTAICOSMIC: Hanimu catalog connection successful", result.media[0]);
            return true;
        }
        console.warn("HENTAICOSMIC: Hanimu returned no anime");
        return false;
    } catch (error) {
        console.error("HENTAICOSMIC: Hanimu catalog connection failed", error);
        return false;
    }
}

console.log("HENTAICOSMIC: Hanimu catalog adapter ready");
