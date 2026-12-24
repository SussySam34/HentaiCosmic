// Adds released episode and content-rating badges to anime poster cards.
(function () {
    const catalogEndpoint = "/catalog-meta/anikoto/recent-anime?page=1&per_page=100";
    const metadataByMalId = new Map();
    const metadataByTitle = new Map();
    let catalogRequest = null;
    let catalogLoaded = false;

    function normalizeTitle(value) {
        return String(value || "").normalize("NFKD")
            .replace(/\p{M}/gu, "")
            .toLowerCase()
            .replace(/[^\p{L}\p{N}]/gu, "");
    }

    function collectStrings(value) {
        if (typeof value === "string") return [value];
        if (Array.isArray(value)) return value.flatMap(collectStrings);
        if (value && typeof value === "object") return Object.values(value).flatMap(collectStrings);
        return [];
    }

    function indexCatalogRows(rows) {
        rows.forEach((row) => {
            if (!row || typeof row !== "object") return;
            const malId = String(row.mal_id || row.malId || "").trim();
            if (malId) metadataByMalId.set(malId, row);
            [row.title, row.alternative, row.titles, row.native].flatMap(collectStrings)
                .map(normalizeTitle)
                .filter(Boolean)
                .forEach((title) => metadataByTitle.set(title, row));
        });
    }

    function getEndpointCandidates() {
        const candidates = window.location.protocol === "file:"
            ? ["http://127.0.0.1:8765" + catalogEndpoint]
            : [new URL(catalogEndpoint, window.location.href).href];
        const isLocalHost = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname.toLowerCase());
        if (window.location.protocol !== "file:" && isLocalHost && window.location.port !== "8765") {
            candidates.push("http://127.0.0.1:8765" + catalogEndpoint);
        }
        return [...new Set(candidates)];
    }

    async function requestCatalogPage(baseUrl, page) {
        const url = new URL(baseUrl);
        url.searchParams.set("page", String(page));
        url.searchParams.set("per_page", "100");
        const response = await fetch(url.href, {
            headers: { Accept: "application/json" },
            signal: AbortSignal.timeout(8000)
        });
        if (!response.ok) throw new Error("Episode metadata returned " + response.status);
        const payload = await response.json();
        if (payload?.ok === false || !Array.isArray(payload?.data)) {
            throw new Error("Episode metadata returned invalid data");
        }
        return payload;
    }

    async function loadCatalog() {
        if (catalogLoaded) return;
        if (!catalogRequest) {
            catalogRequest = (async () => {
                let lastError = new Error("Episode metadata is unavailable");
                for (const url of getEndpointCandidates()) {
                    try {
                        const firstPage = await requestCatalogPage(url, 1);
                        indexCatalogRows(firstPage.data);

                        // A few recent pages cover more titles without querying the full catalog.
                        const pageCount = Math.min(10, Math.max(1, Number(firstPage.pagination?.total_pages) || 1));
                        const remainingPages = Array.from({ length: pageCount - 1 }, (_, index) => index + 2);
                        const remainingResults = await Promise.allSettled(
                            remainingPages.map((page) => requestCatalogPage(url, page))
                        );
                        remainingResults.forEach((result) => {
                            if (result.status === "fulfilled") indexCatalogRows(result.value.data);
                        });

                        catalogLoaded = true;
                        return;
                    } catch (error) {
                        lastError = error;
                    }
                }
                throw lastError;
            })().finally(() => {
                catalogRequest = null;
            });
        }
        try {
            await catalogRequest;
        } catch (error) {
            console.warn("Anime card episode badges are using catalog fallback data:", error.message);
        }
    }

    function matchCatalogRow(anime) {
        const malId = String(anime?.idMal || anime?.malId || anime?.raw?.idMal || "").trim();
        if (malId && metadataByMalId.has(malId)) return metadataByMalId.get(malId);

        const titles = [anime?.title, anime?.title?.alternatives]
            .flatMap(collectStrings)
            .map(normalizeTitle)
            .filter(Boolean);
        for (const title of titles) {
            if (metadataByTitle.has(title)) return metadataByTitle.get(title);
        }
        return null;
    }

    function countValue(value) {
        if (value === null || value === undefined || value === "") return null;
        if (typeof value === "boolean") return value ? true : null;
        const normalized = String(value).trim().toLowerCase();
        if (["true", "yes", "available"].includes(normalized)) return true;
        if (["false", "no", "unavailable"].includes(normalized)) return null;
        const count = Number(normalized);
        return Number.isFinite(count) && count > 0 ? Math.floor(count) : null;
    }

    function countLabel(value, shortLabel) {
        const count = countValue(value);
        if (count === null) return "";
        if (count === true) return shortLabel;
        return `${shortLabel} ${count}`;
    }

    function is18Plus(anime, catalogRow) {
        if (anime?.isAdult === true || anime?.is_adult === true || catalogRow?.is_adult === true) return true;
        const rating = String(catalogRow?.rating || anime?.rating || "").toUpperCase().replace(/[\s_-]/g, "");
        return ["18+", "R+", "R18", "R18+", "RX"].includes(rating);
    }

    function prepareAnime(anime) {
        const catalogRow = matchCatalogRow(anime);
        const sub = catalogRow?.is_sub ?? anime?.is_sub;
        const dub = catalogRow?.is_dub ?? anime?.is_dub;
        const trackCounts = [countValue(sub), countValue(dub)].filter((value) => typeof value === "number");
        let episodeCount = trackCounts.length ? Math.max(...trackCounts) : Number(anime?.availableEpisodeCount) || 0;

        if (!episodeCount && anime?.status === "FINISHED") episodeCount = Number(anime.episodes) || 0;
        if (!episodeCount && anime?.status === "RELEASING" && Number(anime.nextAirEpisode) > 1) {
            episodeCount = Number(anime.nextAirEpisode) - 1;
        }

        return {
            ...anime,
            is_sub: sub,
            is_dub: dub,
            rating: catalogRow?.rating || anime?.rating || "",
            adultRated18Plus: is18Plus(anime, catalogRow),
            availableEpisodeCount: episodeCount > 0 ? Math.floor(episodeCount) : null
        };
    }

    async function enrichMany(animeList) {
        await loadCatalog();
        return (Array.isArray(animeList) ? animeList : []).map(prepareAnime);
    }

    function renderImageBadges(anime, { compact = false } = {}) {
        const episodeCount = Number(anime?.availableEpisodeCount) || 0;
        const episodeText = episodeCount ? (compact ? `EP${episodeCount}` : `EP ${episodeCount}`) : "";
        const subText = countLabel(anime?.is_sub, compact ? "S" : "SUB");
        const dubText = countLabel(anime?.is_dub, compact ? "D" : "DUB");
        const contentBadges = [
            episodeText ? `<span class="image-info-badge image-info-episode">${episodeText}</span>` : "",
            subText ? `<span class="image-info-badge image-info-sub">${subText}</span>` : "",
            dubText ? `<span class="image-info-badge image-info-dub">${dubText}</span>` : ""
        ].filter(Boolean).join("");
        const adultBadge = anime?.adultRated18Plus || is18Plus(anime, null)
            ? '<span class="adult-rating-badge" aria-label="Rated 18 plus">18+</span>'
            : "";

        return `${adultBadge}${contentBadges ? `<span class="image-info-badges${compact ? " is-compact" : ""}">${contentBadges}</span>` : ""}`;
    }

    window.AnimeCosmicCardMetadata = { enrichMany, prepareAnime, renderImageBadges };
})();
