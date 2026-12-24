const catalogMode = document.body.dataset.catalogMode || "trending";
const isMoviePage = catalogMode === "movies";
const isUpcomingPage = catalogMode === "upcoming";
const pageSize = 24;

const catalogGrid = document.getElementById("catalogGrid");
const catalogStatus = document.getElementById("catalogStatus");
const typeFilter = document.getElementById("typeFilter");
const genreFilter = document.getElementById("genreFilter");
const statusFilter = document.getElementById("statusFilter");
const sortFilter = document.getElementById("sortFilter");
const applyFiltersButton = document.getElementById("applyFilters");
const previousPageButton = document.getElementById("previousPage");
const nextPageButton = document.getElementById("nextPage");
const pageNumber = document.getElementById("pageNumber");

let currentPage = 1;
let currentRequestId = 0;
const newestUpcomingIds = new Set();
let newestUpcomingMedia = [];

if (isMoviePage && typeFilter) {
    typeFilter.value = "MOVIE";
}

function escapeHTML(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function getListingTitle(anime) {
    return anime?.title?.english || anime?.title?.romaji || anime?.title?.native || "Unknown Hentai";
}

function makeAnimeDetailsUrl(anime) {
    const url = new URL("anime.html", window.location.href);
    url.searchParams.set("id", String(anime.id || ""));
    url.searchParams.set("source", String(anime.idSource || "anilist").toLowerCase());
    if (anime.idMal) url.searchParams.set("mal", String(anime.idMal));
    url.searchParams.set("title", getListingTitle(anime));
    return url.toString();
}

function cleanCatalogDescription(value) {
    const template = document.createElement("template");
    template.innerHTML = String(value || "");
    return template.content.textContent.replace(/\s+/g, " ").trim().slice(0, 360);
}

function getHanimuSlugs(anime) {
    if (anime?.idSource !== "hanimu") return [];
    const episodeSlugs = Array.isArray(anime?.raw?.streamingEpisodes)
        ? anime.raw.streamingEpisodes.map((ep) => ep?.slug)
        : [];
    return [...new Set([anime?.hanimuSlug, anime?.id, ...episodeSlugs].map((slug) => String(slug || "").trim()).filter(Boolean))];
}

function getHanimuStoryFromCache(slugs) {
    if (typeof hanimuStoriesCache !== "object" || !hanimuStoriesCache) return "";
    for (const slug of slugs) {
        if (hanimuStoriesCache[slug]) return hanimuStoriesCache[slug];
    }
    return "";
}

function updateCatalogCardDescriptions() {
    if (!catalogGrid || typeof hanimuStoriesCache !== "object" || !hanimuStoriesCache) return;
    catalogGrid.querySelectorAll(".catalog-listing-card[data-hanimu-slugs]").forEach((card) => {
        let slugs = [];
        try {
            slugs = JSON.parse(card.dataset.hanimuSlugs || "[]");
        } catch {
            slugs = [];
        }
        const description = cleanCatalogDescription(getHanimuStoryFromCache(slugs));
        if (!description) return;
        const infoEl = card.querySelector(".card-info");
        if (!infoEl) return;
        let descEl = infoEl.querySelector(".catalog-card-description");
        if (!descEl) {
            descEl = document.createElement("div");
            descEl.className = "catalog-card-description";
            infoEl.appendChild(descEl);
        }
        descEl.textContent = description;
    });
}

function createCatalogCard(anime) {
    const title = getListingTitle(anime);
    const poster = anime.coverImage?.extraLarge || anime.coverImage?.large || anime.coverImage?.medium || "";
    const score = anime.averageScore || "N/A";
    const format = anime.format || "N/A";
    const year = anime.seasonYear || "N/A";
    const imageBadges = window.AnimeCosmicCardMetadata?.renderImageBadges(anime, {
        compact: window.matchMedia("(max-width: 600px)").matches
    }) || "";
    const hanimuSlugs = getHanimuSlugs(anime);
    const description = cleanCatalogDescription(anime.description || getHanimuStoryFromCache(hanimuSlugs));
    const card = document.createElement("a");

    card.className = "anime-card catalog-listing-card";
    card.href = makeAnimeDetailsUrl(anime);
    if (hanimuSlugs.length) {
        card.dataset.hanimuSlugs = JSON.stringify(hanimuSlugs);
    }
    card.setAttribute("aria-label", `${title}, ${format}, ${year}`);
    card.innerHTML = `
        <div class="card-image">
            ${poster ? `<img src="${escapeHTML(poster)}" alt="${escapeHTML(title)}" loading="lazy">` : ""}
            <div class="card-score">⭐ ${escapeHTML(score)}</div>
            ${imageBadges}
            <span class="card-format-badge">${escapeHTML(format)}</span>
        </div>
        <div class="card-info">
            <div class="card-title">${escapeHTML(title)}</div>
            <div class="card-meta"><span>${escapeHTML(format)}</span><span>•</span><span>${escapeHTML(year)}</span></div>
            ${description ? `<div class="catalog-card-description">${escapeHTML(description)}</div>` : ""}
        </div>
    `;

    return card;
}

async function loadHomepageUpcoming() {
    if (!isUpcomingPage) return [];

    newestUpcomingIds.clear();
    newestUpcomingMedia = [];

    try {
        const result = await getLatestAnime(1);
        const selectedType = typeFilter?.value || "";
        const selectedGenre = genreFilter?.value || "";
        const latestUnreleased = (Array.isArray(result?.media) ? result.media : [])
            .slice(0, 18)
            .filter((anime) => anime.status === "NOT_YET_RELEASED")
            .filter((anime) => !selectedType || anime.format === selectedType)
            .filter((anime) => !selectedGenre || anime.genres?.includes(selectedGenre));

        newestUpcomingMedia = latestUnreleased;
        latestUnreleased.forEach((anime) => newestUpcomingIds.add(Number(anime.id)));
        return latestUnreleased;
    } catch (error) {
        console.error("Newest upcoming anime error:", error);
        return [];
    }
}

function getAnimeStartDate(anime) {
    const year = Number(anime.startDate?.year || anime.seasonYear);
    if (!year) return null;
    const month = Number(anime.startDate?.month) || 1;
    const day = Number(anime.startDate?.day) || 1;
    return new Date(year, month - 1, day).getTime();
}

function sortCatalogMedia(media, sortValue) {
    const startDate = (anime) => getAnimeStartDate(anime) ?? (sortValue === "START_DATE" ? Infinity : -Infinity);
    const sorted = [...media];

    if (sortValue === "START_DATE") {
        sorted.sort((a, b) => startDate(a) - startDate(b));
    } else if (sortValue === "START_DATE_DESC") {
        sorted.sort((a, b) => startDate(b) - startDate(a));
    } else if (sortValue === "POPULARITY_DESC") {
        sorted.sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
    } else if (sortValue === "SCORE_DESC") {
        sorted.sort((a, b) => (b.averageScore || 0) - (a.averageScore || 0));
    } else {
        sorted.sort((a, b) => (b.trending || 0) - (a.trending || 0));
    }

    return sorted;
}

async function loadCatalogPage(page = 1) {
    const requestId = ++currentRequestId;
    const selectedType = isMoviePage ? "MOVIE" : (typeFilter?.value || "");
    const selectedSort = sortFilter?.value || (isMoviePage ? "POPULARITY_DESC" : "TRENDING_DESC");

    if (catalogGrid) catalogGrid.setAttribute("aria-busy", "true");
    if (catalogStatus) {
        catalogStatus.textContent = isMoviePage
            ? "Loading movies…"
            : isUpcomingPage ? "Loading upcoming hentai…" : "Loading hentai…";
    }

    try {
        const result = await getAnime({
            page,
            perPage: pageSize,
            type: selectedType,
            genre: genreFilter?.value || "",
            status: isUpcomingPage ? "NOT_YET_RELEASED" : (statusFilter?.value || ""),
            sort: selectedSort
        });

        if (requestId !== currentRequestId) return;

        const media = Array.isArray(result?.media) ? result.media : [];
        let displayedMedia = media;
        if (isUpcomingPage) {
            const combinedMedia = page === 1
                ? [...newestUpcomingMedia, ...media]
                : media.filter((anime) => !newestUpcomingIds.has(Number(anime.id)));
            const uniqueMedia = new Map();
            combinedMedia.forEach((anime) => uniqueMedia.set(Number(anime.id), anime));
            displayedMedia = sortCatalogMedia([...uniqueMedia.values()], selectedSort);
        }
        catalogGrid?.replaceChildren(...displayedMedia.map(createCatalogCard));
        if (displayedMedia.some((anime) => anime?.idSource === "hanimu" && !anime.description) && typeof loadHanimuStories === "function") {
            void loadHanimuStories().then(() => {
                if (requestId === currentRequestId) updateCatalogCardDescriptions();
            });
        }
        if (displayedMedia.length && window.AnimeCosmicCardMetadata) {
            window.AnimeCosmicCardMetadata.enrichMany(displayedMedia).then((enrichedMedia) => {
                if (requestId === currentRequestId) {
                    catalogGrid?.replaceChildren(...enrichedMedia.map(createCatalogCard));
                    updateCatalogCardDescriptions();
                }
            }).catch((error) => console.warn("Catalog episode badges could not be enriched:", error));
        }
        currentPage = Number(result?.pageInfo?.currentPage) || page;

        if (catalogGrid) catalogGrid.setAttribute("aria-busy", "false");
        if (pageNumber) pageNumber.textContent = `Page ${currentPage}`;
        if (previousPageButton) previousPageButton.disabled = currentPage <= 1;
        if (nextPageButton) nextPageButton.disabled = !result?.pageInfo?.hasNextPage;

        if (catalogStatus) {
            catalogStatus.textContent = displayedMedia.length
                ? `${displayedMedia.length} ${displayedMedia.length === 1 ? "title" : "titles"} on this page`
                : "No titles found. Try different filters.";
        }

        if (displayedMedia.length === 0 && catalogGrid) {
            catalogGrid.innerHTML = '<p class="listing-empty-state">Try adjusting the filters to see more titles.</p>';
        }
    } catch (error) {
        if (requestId !== currentRequestId) return;
        console.error("Catalog listing error:", error);
        if (catalogGrid) {
            catalogGrid.innerHTML = '<p class="listing-empty-state">Unable to load titles. Please try again.</p>';
            catalogGrid.setAttribute("aria-busy", "false");
        }
        if (catalogStatus) catalogStatus.textContent = "Catalog unavailable";
        if (previousPageButton) previousPageButton.disabled = currentPage <= 1;
        if (nextPageButton) nextPageButton.disabled = true;
    }
}

window.addEventListener("hanimu:stories-loaded", updateCatalogCardDescriptions);

applyFiltersButton?.addEventListener("click", () => {
    currentPage = 1;
    if (isUpcomingPage) {
        loadHomepageUpcoming().then(() => loadCatalogPage(1));
    } else {
        loadCatalogPage(1);
    }
});

previousPageButton?.addEventListener("click", () => {
    if (currentPage > 1) loadCatalogPage(currentPage - 1);
});

nextPageButton?.addEventListener("click", () => {
    if (!nextPageButton.disabled) loadCatalogPage(currentPage + 1);
});

if (isUpcomingPage) {
    loadHomepageUpcoming().then(() => loadCatalogPage(1));
} else {
    loadCatalogPage(1);
}
