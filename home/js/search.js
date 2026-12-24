const searchForm = document.getElementById("directorySearchForm");
const queryRow = document.querySelector(".search-query-row");
const queryInput = document.getElementById("directoryQuery");
const animeFilters = document.getElementById("animeFilters");
const genreFilter = document.getElementById("searchGenre");
const formatFilter = document.getElementById("searchFormat");
const statusFilter = document.getElementById("searchStatus");
const yearFilter = document.getElementById("searchYear");
const sortFilter = document.getElementById("searchSort");
const resetFiltersButton = document.getElementById("resetSearchFilters");
const resultsGrid = document.getElementById("searchResultsGrid");
const emptyState = document.getElementById("searchEmpty");
const pageLabel = document.getElementById("searchPageLabel");
const previousPageButton = document.getElementById("searchPrevious");
const nextPageButton = document.getElementById("searchNext");
const modeButtons = [...document.querySelectorAll("[data-search-mode]")];

const anilistGenres = new Set(["Action","Adventure","Comedy","Drama","Ecchi","Fantasy","Horror","Mahou Shoujo","Mecha","Music","Mystery","Psychological","Romance","Sci-Fi","Slice of Life","Sports","Supernatural","Thriller"]);

const searchParams = new URLSearchParams(window.location.search);
const validModes = new Set(["anime", "studios", "characters"]);
const requestedGenre = searchParams.get("genre") || "";
const searchState = {
    mode: validModes.has(searchParams.get("mode")) ? searchParams.get("mode") : "anime",
    query: searchParams.get("search") || "",
    page: 1,
    genre: requestedGenre.trim().toLowerCase() === "hentai" ? "" : requestedGenre,
    format: searchParams.get("format") || "",
    status: searchParams.get("status") || "",
    year: searchParams.get("year") || "",
    sort: searchParams.get("sort") || "POPULARITY_DESC"
};

let searchTimer = 0;
let requestSequence = 0;

queryInput.value = searchState.query;
genreFilter.value = searchState.genre;
formatFilter.value = searchState.format;
statusFilter.value = searchState.status;
sortFilter.value = searchState.sort;

const currentYear = new Date().getFullYear();
for (let year = currentYear; year >= 1960; year -= 1) {
    const option = document.createElement("option");
    option.value = String(year);
    option.textContent = String(year);
    yearFilter.appendChild(option);
}
yearFilter.value = searchState.year;

function formatCount(value) {
    return new Intl.NumberFormat().format(Number(value) || 0);
}

function getSearchTitle(anime) {
    return anime?.title?.english || anime?.title?.userPreferred || anime?.title?.romaji || anime?.title?.native || "Unknown hentai";
}

function isExcludedAnime(anime) {
    if (anime?.idSource === "hanimu") return false;
    const hasHentaiGenre = Array.isArray(anime?.genres)
        && anime.genres.some((genre) => String(genre).trim().toLowerCase() === "hentai");
    return hasHentaiGenre;
}

function makeAnimeDetailsUrl(anime) {
    const url = new URL("anime.html", window.location.href);
    url.searchParams.set("id", String(anime.id));
    url.searchParams.set("source", String(anime.idSource || "anilist").toLowerCase());
    if (anime.idMal) url.searchParams.set("mal", String(anime.idMal));
    url.searchParams.set("title", getSearchTitle(anime));
    return url.href;
}

function makeAnimeCard(anime) {
    const link = document.createElement("a");
    link.className = "search-anime-card";
    link.href = makeAnimeDetailsUrl(anime);
    link.setAttribute("aria-label", `${getSearchTitle(anime)}, ${anime.format || "Hentai"}, ${anime.seasonYear || "year unknown"}`);

    const art = document.createElement("div");
    art.className = "search-anime-art";
    const poster = anime.coverImage?.extraLarge || anime.coverImage?.large || anime.coverImage?.medium;
    if (poster) {
        const image = document.createElement("img");
        image.src = poster;
        image.alt = getSearchTitle(anime);
        image.loading = "lazy";
        art.appendChild(image);
    } else {
        const placeholder = document.createElement("span");
        placeholder.className = "search-directory-art";
        placeholder.innerHTML = '<i class="fa-regular fa-image" aria-hidden="true"></i>';
        art.appendChild(placeholder);
    }

    if (anime.averageScore) {
        const score = document.createElement("span");
        score.className = "search-anime-score";
        score.textContent = `★ ${(anime.averageScore / 10).toFixed(1)}`;
        art.appendChild(score);
    }

    const badges = document.createElement("span");
    badges.className = "search-anime-badges";
    [anime.format, anime.seasonYear || anime.startDate?.year].filter(Boolean).forEach((value) => {
        const badge = document.createElement("span");
        badge.textContent = String(value);
        badges.appendChild(badge);
    });
    art.appendChild(badges);

    const title = document.createElement("span");
    title.className = "search-anime-name";
    title.textContent = getSearchTitle(anime);
    const meta = document.createElement("span");
    meta.className = "search-anime-meta";
    meta.textContent = anime.episodes ? `${anime.episodes} episodes` : anime.status || "Hentai";
    link.append(art, title, meta);
    return link;
}

function makeStudioCard(studio) {
    const link = document.createElement("a");
    link.className = "search-directory-card";
    link.href = studio.siteUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.setAttribute("aria-label", `${studio.name}, ${studio.isAnimationStudio ? "animation studio" : "production company"}`);

    const art = document.createElement("span");
    art.className = "search-directory-art";
    art.innerHTML = '<i class="fa-solid fa-building" aria-hidden="true"></i>';
    const copy = document.createElement("span");
    copy.className = "search-directory-copy";
    const name = document.createElement("strong");
    name.textContent = studio.name;
    const kind = document.createElement("span");
    kind.textContent = studio.isAnimationStudio ? "Animation studio" : "Production company";
    const favourites = document.createElement("span");
    favourites.className = "search-directory-faves";
    favourites.textContent = `♡ ${formatCount(studio.favourites)}`;
    copy.append(name, kind, favourites);
    link.append(art, copy);
    return link;
}

function makeCharacterCard(character) {
    const fullName = character.name?.full || character.name?.alternative?.[0] || "Unknown character";
    const link = document.createElement("a");
    link.className = "search-directory-card";
    const detailsUrl = new URL("character.html", window.location.href);
    detailsUrl.searchParams.set("id", String(character.id));
    link.href = detailsUrl.href;
    link.setAttribute("aria-label", `${fullName}, character profile`);

    const art = document.createElement("span");
    art.className = "search-directory-art";
    const portrait = character.image?.large || character.image?.medium;
    if (portrait) {
        const image = document.createElement("img");
        image.src = portrait;
        image.alt = "";
        image.loading = "lazy";
        art.appendChild(image);
    } else {
        art.innerHTML = '<i class="fa-regular fa-user" aria-hidden="true"></i>';
    }

    const copy = document.createElement("span");
    copy.className = "search-directory-copy";
    const name = document.createElement("strong");
    name.textContent = fullName;
    copy.appendChild(name);
    if (character.name?.native) {
        const native = document.createElement("span");
        native.textContent = character.name.native;
        copy.appendChild(native);
    }
    const favourites = document.createElement("span");
    favourites.className = "search-directory-faves";
    favourites.textContent = `♡ ${formatCount(character.favourites)}`;
    copy.appendChild(favourites);
    link.append(art, copy);
    return link;
}

function makeLoadingState() {
    const loader = document.createElement("div");
    loader.className = "search-loading";
    loader.setAttribute("role", "status");
    loader.setAttribute("aria-label", "Loading search results");
    loader.innerHTML = '<span class="schedule-spinner" aria-hidden="true"><span></span><span></span><span></span></span>';
    return loader;
}

function updateModeUI() {
    modeButtons.forEach((button) => {
        const active = button.dataset.searchMode === searchState.mode;
        button.setAttribute("aria-pressed", String(active));
    });
    animeFilters.hidden = searchState.mode !== "anime";
    queryRow.hidden = searchState.mode === "anime";
    resultsGrid.className = `search-results-grid ${searchState.mode === "anime" ? "anime-results-grid" : "directory-results-grid"}`;
    queryInput.placeholder = `Search ${searchState.mode} by name...`;
}

function syncSearchUrl() {
    const url = new URL(window.location.href);
    url.search = "";
    url.searchParams.set("mode", searchState.mode);
    if (searchState.query) url.searchParams.set("search", searchState.query);
    if (searchState.mode === "anime") {
        if (searchState.genre) url.searchParams.set("genre", searchState.genre);
        if (searchState.format) url.searchParams.set("format", searchState.format);
        if (searchState.status) url.searchParams.set("status", searchState.status);
        if (searchState.year) url.searchParams.set("year", searchState.year);
        if (searchState.sort !== "POPULARITY_DESC") url.searchParams.set("sort", searchState.sort);
    }
    window.history.replaceState({}, "", url);
}

async function loadSearchResults(page = 1) {
    const requestId = ++requestSequence;
    searchState.page = Math.max(1, page);
    const modeName = searchState.mode[0].toUpperCase() + searchState.mode.slice(1);
    pageLabel.textContent = `${modeName} · Page ${searchState.page}`;
    previousPageButton.disabled = searchState.page <= 1;
    nextPageButton.disabled = true;
    emptyState.hidden = true;
    resultsGrid.setAttribute("aria-busy", "true");
    resultsGrid.replaceChildren(makeLoadingState());
    syncSearchUrl();

    try {
        let items = [];
        let pageInfo;
        if (searchState.mode === "anime") {
            const result = await getAnime({
                page: searchState.page,
                perPage: 24,
                search: searchState.query,
                type: searchState.format,
                status: searchState.status,
                genre: anilistGenres.has(searchState.genre) ? searchState.genre : "",
                tag: searchState.genre && !anilistGenres.has(searchState.genre) ? searchState.genre : "",
                year: searchState.year,
                sort: searchState.sort
            });
            items = (result?.media || []).filter((anime) => !isExcludedAnime(anime));
            pageInfo = result?.pageInfo;
        } else if (searchState.mode === "studios") {
            const result = await searchAniListStudios(searchState.query, searchState.page);
            items = result?.items || [];
            pageInfo = result?.pageInfo;
        } else {
            const result = await searchAniListCharacters(searchState.query, searchState.page);
            items = result?.items || [];
            pageInfo = result?.pageInfo;
        }

        if (requestId !== requestSequence) return;
        const cardFactory = searchState.mode === "anime"
            ? makeAnimeCard
            : searchState.mode === "studios" ? makeStudioCard : makeCharacterCard;
        resultsGrid.replaceChildren(...items.map(cardFactory));
        resultsGrid.setAttribute("aria-busy", "false");
        nextPageButton.disabled = !pageInfo?.hasNextPage;
        emptyState.hidden = items.length > 0;
        if (!items.length) {
            emptyState.textContent = searchState.query
                ? `No ${searchState.mode} found for “${searchState.query}”.`
                : `No ${searchState.mode} found.`;
        }
    } catch (error) {
        if (requestId !== requestSequence) return;
        console.warn(`Search ${searchState.mode} failed:`, error);
        resultsGrid.replaceChildren();
        resultsGrid.setAttribute("aria-busy", "false");
        emptyState.hidden = false;
        emptyState.textContent = "Search is temporarily unavailable. Please try again.";
    }
}

modeButtons.forEach((button) => {
    button.addEventListener("click", () => {
        const mode = button.dataset.searchMode;
        if (!validModes.has(mode) || mode === searchState.mode) return;
        searchState.mode = mode;
        updateModeUI();
        loadSearchResults(1);
    });
});

searchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    window.clearTimeout(searchTimer);
    searchState.query = queryInput.value.trim();
    loadSearchResults(1);
});

queryInput.addEventListener("input", () => {
    window.clearTimeout(searchTimer);
    searchState.query = queryInput.value.trim();
    searchTimer = window.setTimeout(() => loadSearchResults(1), 300);
});

[genreFilter, formatFilter, statusFilter, yearFilter, sortFilter].forEach((filter) => {
    filter.addEventListener("change", () => {
        searchState.genre = genreFilter.value;
        searchState.format = formatFilter.value;
        searchState.status = statusFilter.value;
        searchState.year = yearFilter.value;
        searchState.sort = sortFilter.value;
        loadSearchResults(1);
    });
});

resetFiltersButton.addEventListener("click", () => {
    queryInput.value = "";
    genreFilter.value = "";
    formatFilter.value = "";
    statusFilter.value = "";
    yearFilter.value = "";
    sortFilter.value = "POPULARITY_DESC";
    searchState.query = "";
    searchState.genre = "";
    searchState.format = "";
    searchState.status = "";
    searchState.year = "";
    searchState.sort = "POPULARITY_DESC";
    loadSearchResults(1);
});

previousPageButton.addEventListener("click", () => {
    if (searchState.page > 1) loadSearchResults(searchState.page - 1);
});
nextPageButton.addEventListener("click", () => {
    if (!nextPageButton.disabled) loadSearchResults(searchState.page + 1);
});

updateModeUI();
loadSearchResults(1);
