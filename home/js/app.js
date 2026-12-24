// ======================================================
// HENTAICOSMIC
// app.js
// Uses the AniList catalog through api.js
// ======================================================

console.log("HENTAICOSMIC: app.js loaded");


// ======================================================
// STATE
// ======================================================

let currentFilters = {
    type: "",
    status: "",
    genre: "",
    sort: "TRENDING_DESC"
};

let currentHeroAnime = null;

let spotlightAnime = [];

let currentSpotlightIndex = 0;

let spotlightAutoplayTimer = null;
let spotlightInteractionPaused = false;

let searchTimeout = null;
let searchRequestSequence = 0;
const animeRenderVersions = new WeakMap();

let latestEpisodeRows = [];
let latestEpisodeFilter = "all";
let latestEpisodePage = 1;
let latestEpisodeRandomRows = [];
let latestCardRenderVersion = 0;
const latestEpisodePageSize = 12;
let latestEpisodeRequest = null;


// ======================================================
// DOM ELEMENTS
// ======================================================

const latestGrid =
    document.getElementById("latestGrid");

const filteredAnimeGrid =
    document.getElementById("filteredAnimeGrid");

const filterResultsSection =
    document.getElementById("filterResultsSection");

const popularGrid =
    document.getElementById("popularGrid");

const movieRankingList = document.getElementById("movieRankingList");
const movieRankingStatus = document.getElementById("movieRankingStatus");

const loading =
    document.getElementById("loading");

const searchInput =
    document.getElementById("searchInput");

const searchResults =
    document.getElementById("searchResults");

const clearSearch =
    document.getElementById("clearSearch");

const typeFilter =
    document.getElementById("typeFilter");

const statusFilter =
    document.getElementById("statusFilter");

const sortFilter =
    document.getElementById("sortFilter");


// ======================================================
// LOADING
// ======================================================

function showLoading() {

    if (loading) {
        loading.classList.add("show");
    }

}


function hideLoading() {

    if (loading) {
        loading.classList.remove("show");
    }

}


// ======================================================
// ANIME TITLE
// ======================================================

function getAnimeTitle(anime) {

    if (!anime || !anime.title) {
        return "Unknown Hentai";
    }

    return (
        anime.title.english ||
        anime.title.romaji ||
        anime.title.native ||
        "Unknown Hentai"
    );

}


// ======================================================
// DESCRIPTION CLEANER
// ======================================================

function cleanDescription(description) {

    if (!description) {
        return "No description available.";
    }

    const template =
        document.createElement("template");

    template.innerHTML = String(description);

    return (template.content.textContent || "")
        .replace(/\s+/g, " ")
        .trim();

}


// ======================================================
// IMAGE HELPERS
// ======================================================

function getPoster(anime) {

    return (
        anime?.coverImage?.extraLarge ||
        anime?.coverImage?.large ||
        anime?.coverImage?.medium ||
        ""
    );

}


function getBanner(anime) {

    return anime?.bannerImage || "";

}



function preloadSpotlightBanner(animeOrUrl) {

    const banner = typeof animeOrUrl === "string" ? animeOrUrl : getBanner(animeOrUrl);
    if (!banner) {
        return Promise.resolve(false);
    }

    return new Promise((resolve) => {
        const image = new Image();
        let settled = false;

        const finish = (isUsable) => {
            if (settled) {
                return;
            }

            settled = true;
            clearTimeout(timeoutId);
            resolve(isUsable);
        };

        const timeoutId = setTimeout(() => finish(false), 5000);

        image.onload = () => {
            const aspectRatio = image.naturalWidth / image.naturalHeight;
            finish(image.naturalWidth >= 1000 && aspectRatio >= 1.55);
        };
        image.onerror = () => finish(false);
        image.src = banner;
    });

}


async function getUsableSpotlightBanners(animeList, seenIds) {

    const candidates = animeList.filter((anime) => {
        if (!anime?.id || !getBanner(anime) || seenIds.has(anime.id)) {
            return false;
        }

        seenIds.add(anime.id);
        return true;
    });

    const usable = [];
    for (let offset = 0; offset < candidates.length && usable.length < 15; offset += 10) {
        const batch = candidates.slice(offset, offset + 10);
        const availability = await Promise.all(batch.map((anime) => preloadSpotlightBanner(anime)));
        batch.forEach((anime, index) => {
            if (availability[index] && usable.length < 15) usable.push(anime);
        });
    }

    return usable;

}


function setHeroArtwork(anime) {

    const hero = document.getElementById("hero");
    const heroBackground = document.getElementById("heroBackground");
    if (!hero || !heroBackground) {
        return;
    }

    const banner = getBanner(anime);
    const poster = getPoster(anime);
    const bgUrl = banner || poster;
    heroBackground.style.backgroundImage = bgUrl ? `url("${bgUrl}")` : "none";
    heroBackground.classList.toggle("poster-art", !banner && Boolean(poster));
    hero.classList.toggle("poster-spotlight", !banner && Boolean(poster));

    const heroPoster = document.getElementById("heroPoster");
    if (heroPoster) {
        const posterUrl = poster || banner;
        heroPoster.style.backgroundImage = posterUrl ? `url("${posterUrl}")` : "none";
    }

}


// ======================================================
// ESCAPE HTML
// ======================================================

function escapeHTML(value) {

    if (value === null || value === undefined) {
        return "";
    }

    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");

}


// ======================================================
// CREATE ANIME CARD
// ======================================================

function formatHanimuCardDate(startDate) {
    const year = Number(startDate?.year);
    if (!year) return "";
    const month = Number(startDate?.month);
    const day = Number(startDate?.day);
    if (!month) return String(year);
    return new Date(year, month - 1, day || 1).toLocaleDateString(undefined, day
        ? { month: "short", day: "numeric", year: "numeric" }
        : { month: "short", year: "numeric" });
}

function formatHanimuDurationClock(seconds) {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    if (!total) return "";
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function getHanimuCardSummaryText(anime) {
    if (!anime) return "";
    if (typeof hanimuStoriesCache === "object" && hanimuStoriesCache) {
        const slug = anime.hanimuSlug || anime.id;
        if (slug && hanimuStoriesCache[slug]) {
            return String(hanimuStoriesCache[slug]).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
        }
    }
    return String(anime.description || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function buildCardHoverInfoHtml(anime) {
    const info = anime.hanimuInfo;
    const summary = getHanimuCardSummaryText(anime);
    if (!info && !summary) return "";

    const facts = [];
    const released = formatHanimuCardDate(anime.startDate) || (anime.seasonYear ? String(anime.seasonYear) : "");
    if (released) facts.push(["Released", released]);
    const length = formatHanimuDurationClock(info?.durationSec || (anime.duration ? anime.duration * 60 : 0));
    if (length) facts.push(["Length", length]);
    if (info?.officialHeight) facts.push(["Official", `${info.officialHeight}p`]);
    else if (info?.upscaleHeight) facts.push(["Upscale", `${info.upscaleHeight}p`]);
    else if (info?.height) facts.push(["Quality", `${info.height}p`]);
    if (anime.episodes) facts.push(["Episodes", anime.episodes > 1 ? `${anime.episodes} eps` : "One-shot"]);
    if (info) facts.push(["Version", info.censored ? "Censored" : "Uncensored"]);

    const tags = Array.isArray(anime.genres) ? anime.genres.slice(0, 4) : [];
    const factsHtml = facts.map(([label, value]) =>
        `<span class="card-hover-fact"><span class="card-hover-term">${escapeHTML(label)}</span><span class="card-hover-value">${escapeHTML(value)}</span></span>`
    ).join("");
    const tagsHtml = tags.length
        ? `<div class="card-hover-tags">${tags.map((tag) => `<span class="card-hover-tag">${escapeHTML(tag)}</span>`).join("")}</div>`
        : "";
    const summaryHtml = `<p class="card-hover-summary"${summary ? "" : " hidden"}>${escapeHTML(summary)}</p>`;
    return `<div class="card-hover-info" aria-hidden="true">${factsHtml ? `<div class="card-hover-facts">${factsHtml}</div>` : ""}${tagsHtml}${summaryHtml}</div>`;
}

function createAnimeCard(anime) {

    const card =
        document.createElement("div");

    card.className = "anime-card";
    if (anime?.idSource === "hanimu" && (anime.hanimuSlug || anime.id)) {
        card.dataset.hanimuSlug = String(anime.hanimuSlug || anime.id);
    }

    const title =
        getAnimeTitle(anime);

    const poster =
        getPoster(anime);

    const score =
        anime.averageScore || "N/A";

    const format =
        anime.format || "N/A";

    const year =
        anime.seasonYear || "N/A";

    const compactBadges = window.matchMedia("(max-width: 600px)").matches;
    const imageBadges =
        window.AnimeCosmicCardMetadata?.renderImageBadges(anime, { compact: compactBadges }) || "";
    const hoverInfoHtml = buildCardHoverInfoHtml(anime);


    card.innerHTML = `

        <div class="card-image">

            <img
                src="${escapeHTML(poster)}"
                alt="${escapeHTML(title)}"
                loading="lazy"
            >

            <div class="card-score">
                ⭐ ${score}
            </div>

            ${imageBadges}

            <span class="card-format-badge">${escapeHTML(format)}</span>
            ${hoverInfoHtml}

        </div>

        <div class="card-info">

            <div class="card-title">
                ${escapeHTML(title)}
            </div>

            <div class="card-meta">

                <span>
                    ${escapeHTML(format)}
                </span>

                <span>•</span>

                <span>
                    ${year}
                </span>

            </div>

        </div>

    `;


    card.addEventListener(
        "click",
        () => openAnimeDetails(anime)
    );


    return card;

}


// ======================================================
// WATCH PAGE
// ======================================================

function openWatchPage(anime) {

    if (!anime) {
        return;
    }

    const id = encodeURIComponent(String(anime.id || ""));
    const requestedSource = String(anime.idSource || "anilist").toLowerCase();
    const normalizedSource = requestedSource === "hentaidb" ? "hanimu" : requestedSource;
    const source = ["mal", "anikoto", "hanimu"].includes(normalizedSource) ? normalizedSource : "anilist";
    const sourcePath = source === "anilist" ? "" : `/${encodeURIComponent(source)}`;
    const watchUrl = new URL(`/watch${sourcePath}/${id}/1`, window.location.origin);
    watchUrl.searchParams.set("id", id);
    watchUrl.searchParams.set("episode", "1");
    if (source !== "anilist") watchUrl.searchParams.set("idSource", source);
    if (anime.idMal) {
        watchUrl.searchParams.set("mal", String(anime.idMal));
        if (source === "anilist") watchUrl.searchParams.set("idSource", "anilist");
    }
    window.location.href = watchUrl.toString();

}


// ======================================================
// RENDER ANIME
// ======================================================

function renderAnime(container, animeList) {

    if (!container) {
        return;
    }

    const animeItems = Array.isArray(animeList) ? animeList : [];
    const renderVersion = (animeRenderVersions.get(container) || 0) + 1;
    animeRenderVersions.set(container, renderVersion);


    function renderCards(items) {
        if (animeRenderVersions.get(container) !== renderVersion) return;
        container.innerHTML = "";

        if (!items.length) {
            container.innerHTML = `
                <p style="color:#8994a5;grid-column:1/-1;padding:20px 0;">
                    No anime found.
                </p>
            `;
            return;
        }

        items.forEach((anime) => container.appendChild(createAnimeCard(anime)));
    }

    renderCards(animeItems);

    if (animeItems.length && window.AnimeCosmicCardMetadata) {
        window.AnimeCosmicCardMetadata.enrichMany(animeItems)
            .then((enrichedItems) => renderCards(enrichedItems))
            .catch((error) => console.warn("Anime card metadata could not be loaded:", error));
    }

}


// ======================================================
// HERO
// ======================================================

function updateSpotlightControls(activeIndex) {
    const controls = document.getElementById("heroSpotlightControls");
    if (!controls) return;

    const canNavigate = spotlightAnime.length > 1;
    ["heroPrevious", "heroNext"].forEach((id) => {
        const button = document.getElementById(id);
        if (button) button.disabled = !canNavigate;
    });

    controls.replaceChildren(...spotlightAnime.map((anime, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "hero-spotlight-dot";
        button.dataset.spotlightIndex = String(index);
        button.setAttribute("aria-label", `Show spotlight ${index + 1}: ${getAnimeTitle(anime)}`);
        button.setAttribute("aria-current", String(index === activeIndex));
        button.title = `Spotlight ${index + 1}`;
        return button;
    }));
}

function updateHeroListButton(anime) {
    const button = document.getElementById("heroAddToList");
    if (!button || !anime) return;

    const title = getAnimeTitle(anime);
    const saved = (() => {
        try {
            const list = JSON.parse(localStorage.getItem("voidanime-watch-list") || "[]");
            return Array.isArray(list) && list.some((item) => {
                if (item?.id && anime.id) {
                    return String(item.id) === String(anime.id)
                        && String(item.idSource || "anilist").toLowerCase() === String(anime.idSource || "anilist").toLowerCase();
                }
                return String(item?.title || "").toLowerCase() === title.toLowerCase();
            });
        } catch {
            return false;
        }
    })();

    button.classList.toggle("is-saved", saved);
    button.setAttribute("aria-pressed", String(saved));
    button.setAttribute("aria-label", saved ? "Remove from watch list" : "Add to watch list");
    button.title = saved ? "Remove from watch list" : "Add to watch list";
    button.innerHTML = saved
        ? '<i class="fa-solid fa-check" aria-hidden="true"></i>'
        : '<i class="fa-solid fa-plus" aria-hidden="true"></i>';
}

function updateHeroActionTargets(anime) {
    if (!anime?.id) return;

    const id = String(anime.id);
    const source = String(anime.idSource || "anilist").toLowerCase();
    ["heroWatch", "heroDetails", "heroAddToList"].forEach((buttonId) => {
        const button = document.getElementById(buttonId);
        if (!button) return;
        button.dataset.animeId = id;
        button.dataset.animeSource = source;
    });
}

function getHeroActionAnime(button) {
    if (!button?.dataset?.animeId) return null;

    const id = button.dataset.animeId;
    const source = button.dataset.animeSource || "anilist";
    return spotlightAnime.find((anime) =>
        String(anime.id) === id
        && String(anime.idSource || "anilist").toLowerCase() === source
    ) || (
        String(currentHeroAnime?.id) === id
        && String(currentHeroAnime?.idSource || "anilist").toLowerCase() === source
            ? currentHeroAnime
            : null
    );
}

function renderHero(anime, spotlightIndex = 0, direction = "next") {

    if (!anime) {
        return;
    }

    const hasPreviousSpotlight = Boolean(currentHeroAnime);
    currentHeroAnime = anime;
    updateHeroActionTargets(anime);

    const title =
        getAnimeTitle(anime);


    const heroTitle =
        document.getElementById("heroTitle");

    const heroYear =
        document.getElementById("heroYear");

    const heroEpisodes =
        document.getElementById("heroEpisodes");

    const heroGenrePrimary =
        document.getElementById("heroGenrePrimary");

    const heroGenreSecondary =
        document.getElementById("heroGenreSecondary");

    const heroDescription =
        document.getElementById("heroDescription");

    const heroSpotlightLabel =
        document.getElementById("heroSpotlightLabel");


    if (heroSpotlightLabel) {
        heroSpotlightLabel.textContent = `#${spotlightIndex + 1} ${anime.idSource === "hanimu" ? "HANIMU" : "ANILIST"}`;
    }


    if (heroTitle) {

        heroTitle.textContent =
            title;

    }


    if (heroYear) {
        const year = anime.seasonYear || anime.startDate?.year;
        heroYear.textContent = year ? String(year) : "";
        heroYear.hidden = !year;
    }

    if (heroEpisodes) {
        const episodes = Number(anime.episodes);
        heroEpisodes.textContent = episodes ? `${episodes} Episodes` : (anime.format || "");
        heroEpisodes.hidden = !episodes && !anime.format;
    }

    const genres = Array.isArray(anime.genres) ? anime.genres.slice(0, 2) : [];
    if (heroGenrePrimary) {
        heroGenrePrimary.textContent = genres[0] || "";
        heroGenrePrimary.hidden = !genres[0];
    }
    if (heroGenreSecondary) {
        heroGenreSecondary.textContent = genres[1] || "";
        heroGenreSecondary.hidden = !genres[1];
    }


    if (heroDescription) {

        heroDescription.textContent =
            cleanDescription(
                anime.description
            );

    }


    setHeroArtwork(anime);
    updateSpotlightControls(spotlightIndex);
    updateHeroListButton(anime);
    const heroListStatus = document.getElementById("heroListStatus");
    if (heroListStatus) heroListStatus.textContent = "";

    if (hasPreviousSpotlight) {
        const hero = document.getElementById("hero");
        if (hero) {
            hero.classList.remove("spotlight-slide-next", "spotlight-slide-previous");
            void hero.offsetWidth;
            hero.classList.add(
                direction === "previous" ? "spotlight-slide-previous" : "spotlight-slide-next"
            );
        }
    }

}


function showSpotlight(index, direction = "next") {

    if (spotlightAnime.length === 0) {
        return;
    }

    currentSpotlightIndex = (index + spotlightAnime.length) % spotlightAnime.length;
    renderHero(spotlightAnime[currentSpotlightIndex], currentSpotlightIndex, direction);

}

function startSpotlightAutoplay() {

    if (spotlightAutoplayTimer !== null) {
        clearInterval(spotlightAutoplayTimer);
        spotlightAutoplayTimer = null;
    }

    if (spotlightAnime.length < 2 || spotlightInteractionPaused) {
        return;
    }

    spotlightAutoplayTimer = setInterval(() => {
        showSpotlight(currentSpotlightIndex + 1);
    }, 5000);

}

function pauseSpotlightAutoplay() {
    spotlightInteractionPaused = true;
    if (spotlightAutoplayTimer !== null) {
        clearInterval(spotlightAutoplayTimer);
        spotlightAutoplayTimer = null;
    }
}

function resumeSpotlightAutoplay() {
    const hero = document.getElementById("hero");
    if (hero?.matches(":hover") || hero?.contains(document.activeElement)) return;
    spotlightInteractionPaused = false;
    startSpotlightAutoplay();
}

const spotlightInteractionRegion = document.getElementById("hero");
spotlightInteractionRegion?.addEventListener("pointerenter", pauseSpotlightAutoplay);
spotlightInteractionRegion?.addEventListener("pointerleave", resumeSpotlightAutoplay);
spotlightInteractionRegion?.addEventListener("focusin", pauseSpotlightAutoplay);
spotlightInteractionRegion?.addEventListener("focusout", resumeSpotlightAutoplay);


// ======================================================
// ANIME DETAILS PAGE
// ======================================================

function openAnimeDetails(anime) {
    if (!anime?.id) return;

    const detailsUrl = new URL("anime.html", window.location.href);
    const idSource = String(anime.idSource || "anilist").toLowerCase();
    detailsUrl.searchParams.set("source", idSource);
    if (idSource === "anikoto") {
        detailsUrl.searchParams.set("sourceId", anime.id);
        detailsUrl.searchParams.set("poster", getPoster(anime));
        detailsUrl.searchParams.set("description", cleanDescription(anime.description));
        detailsUrl.searchParams.set("format", anime.format || "Hentai");
        detailsUrl.searchParams.set("year", anime.seasonYear || "");
        detailsUrl.searchParams.set("episodes", anime.episodes || "");
        detailsUrl.searchParams.set("score", anime.averageScore || "");
        detailsUrl.searchParams.set("genres", (anime.genres || []).join(","));
        detailsUrl.searchParams.set("adult", String(
            anime.isAdult === true || anime.adultRated18Plus === true || /^(18\+|R\+|R18\+?|RX)$/i.test(anime.rating || "")
        ));
    } else {
        detailsUrl.searchParams.set("id", anime.id);
    }
    if (anime.idMal) detailsUrl.searchParams.set("mal", anime.idMal);
    detailsUrl.searchParams.set("title", getAnimeTitle(anime));
    window.location.href = detailsUrl.toString();
}

// ======================================================
// TRENDING
// ======================================================

async function loadSpotlight() {

    console.log(
        "Loading spotlight hentai..."
    );


    try {

        const result = typeof getHanimuPage === "function"
            ? await getHanimuPage({ page: 1, perPage: 50, sort: "WEEKLY_BEST" })
            : await getTrendingAnime(1);


        if (
            result &&
            result.media
        ) {

            const spotlightCandidates = result.media;
            spotlightAnime = spotlightCandidates.slice(0, 15);

            if (spotlightAnime.length > 0) {
                const firstBannerIndex = spotlightAnime.findIndex((anime) => Boolean(getBanner(anime)));
                showSpotlight(firstBannerIndex >= 0 ? firstBannerIndex : 0);

                getUsableSpotlightBanners(spotlightCandidates, new Set())
                    .then((usableBanners) => {
                        if (usableBanners.length > 0) {
                            const currentAnimeId = currentHeroAnime?.id;
                            spotlightAnime = usableBanners;
                            const currentIndex = spotlightAnime.findIndex((anime) => anime.id === currentAnimeId);
                            showSpotlight(currentIndex >= 0 ? currentIndex : 0);
                        }
                        startSpotlightAutoplay();
                    })
                    .catch(() => startSpotlightAutoplay());
            }

        }


    } catch (error) {

        console.error("Spotlight error:", error);

    }

}


// ======================================================
// LATEST
// ======================================================

function getAnimeReleaseTimestamp(anime) {
    const rawDate = anime?.hanimuInfo?.released || anime?.released || anime?.releaseDate || "";
    const parsed = Date.parse(rawDate);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
    if (anime?.startDate?.year) {
        const year = Number(anime.startDate.year);
        const month = Math.max(0, (Number(anime.startDate.month) || 1) - 1);
        const day = Math.max(1, Number(anime.startDate.day) || 1);
        return Date.UTC(year, month, day);
    }
    const year = Number(anime?.seasonYear || anime?.year);
    return Number.isFinite(year) && year > 0 ? Date.UTC(year, 0, 1) : 0;
}

async function loadLatest() {
    if (!latestGrid) return;

    if (latestEpisodeRows.length) {
        renderLatestEpisodePage();
        return;
    }

    if (!latestEpisodeRequest) {
        latestGrid.innerHTML = '<p class="latest-episode-status">Loading latest releases…</p>';
        latestEpisodeRequest = (async () => {
            try {
                const result = await getAnime({ page: 1, perPage: 50, sort: "RELEASE_DATE_DESC" });
                latestEpisodeRows = (result?.media || [])
                    .filter((anime) => anime && anime.id && getPoster(anime))
                    .map((anime) => ({
                        ...anime,
                        latestFallback: false,
                        latestEpisodeNum: 0
                    }));
                if (!latestEpisodeRows.length) throw new Error("No released titles returned");
                setLatestEpisodeNotice("");
                setLatestEpisodeFallbackControls(false);
            } catch (error) {
                console.error("Latest releases could not load:", error);
                latestGrid.innerHTML = '<p class="latest-episode-status">Couldn’t load latest releases. Check your connection and try again.</p>';
                setLatestEpisodeNotice("");
                setLatestEpisodeFallbackControls(false);
                updateLatestEpisodeArrows(0);
                return;
            }

            latestEpisodeRows.sort((a, b) => {
                const releaseA = getAnimeReleaseTimestamp(a);
                const releaseB = getAnimeReleaseTimestamp(b);
                return releaseB - releaseA || (Number(b.popularity) || 0) - (Number(a.popularity) || 0);
            });
            latestEpisodePage = 1;
            if (latestEpisodeFilter === "random") {
                latestEpisodeRandomRows = [...latestEpisodeRows].sort(() => Math.random() - 0.5);
            }
            renderLatestEpisodePage();
        })().finally(() => {
            latestEpisodeRequest = null;
        });
    }

    await latestEpisodeRequest;
}

async function fetchLatestEpisodeFeed() {
    const endpoint = "/catalog-meta/anikoto/recent-anime?page=1&per_page=100";
    const candidates = window.location.protocol === "file:"
        ? ["http://127.0.0.1:8765" + endpoint]
        : [new URL(endpoint, window.location.href).href];
    const isLocalHost = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname.toLowerCase());
    if (window.location.protocol !== "file:" && isLocalHost && window.location.port !== "8765") {
        candidates.push("http://127.0.0.1:8765" + endpoint);
    }

    let lastError = new Error("No episode feed endpoint responded");
    for (const url of [...new Set(candidates)]) {
        try {
            const response = await fetch(url, {
                headers: { Accept: "application/json" },
                signal: AbortSignal.timeout(10000)
            });
            if (!response.ok) throw new Error("Recent episode feed returned " + response.status);
            const payload = await response.json();
            if (payload?.ok === false) throw new Error(payload.error || "Recent episode feed is unavailable");
            if (!Array.isArray(payload?.data)) throw new Error("Recent episode feed returned invalid data");
            return payload;
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError;
}

function setLatestEpisodeNotice(message) {
    const notice = document.getElementById("latestEpisodeNotice");
    if (!notice) return;
    notice.textContent = message;
    notice.hidden = !message;
}

function setLatestEpisodeFallbackControls(enabled) {
    document.querySelectorAll('[data-latest-filter="sub"], [data-latest-filter="dub"]').forEach((button) => {
        button.disabled = enabled;
        button.setAttribute("aria-disabled", String(enabled));
        button.title = enabled ? "Track counts are unavailable while using the AniList fallback." : "";
    });

    if (enabled && (latestEpisodeFilter === "sub" || latestEpisodeFilter === "dub")) {
        latestEpisodeFilter = "all";
        document.querySelectorAll("[data-latest-filter]").forEach((tab) => {
            const selected = tab.dataset.latestFilter === "all";
            tab.classList.toggle("is-active", selected);
            tab.setAttribute("aria-selected", String(selected));
        });
    }
}

function normalizeLatestEpisode(row) {
    const findTitle = (value) => {
        if (typeof value === "string") return value.trim();
        if (Array.isArray(value)) return value.map(findTitle).find(Boolean) || "";
        if (value && typeof value === "object") {
            for (const key of ["english", "romaji", "userPreferred", "native", "title", "name"]) {
                const preferred = findTitle(value[key]);
                if (preferred) return preferred;
            }
            return Object.values(value).map(findTitle).find(Boolean) || "";
        }
        return "";
    };
    const title = [row?.title, row?.titles, row?.alternative, row?.native, row?.name]
        .map(findTitle)
        .find(Boolean) || "";

    const posterValue = row?.poster || row?.coverImage?.extraLarge || row?.coverImage?.large || row?.coverImage?.medium || "";
    const poster = typeof posterValue === "string" ? posterValue : posterValue?.url || posterValue?.original || posterValue?.large || posterValue?.medium || "";
    const typeValue = row?.type || row?.format || row?.terms_by_type?.type?.[0] || "TV";
    const score = Number(row?.score) || 0;

    return {
        id: row?.id || row?.anikoto_id || "",
        idSource: "anikoto",
        idMal: row?.mal_id || row?.malId || "",
        title: { english: title, romaji: title, native: typeof row?.native === "string" ? row.native : "" },
        coverImage: { extraLarge: poster, large: poster, medium: poster },
        description: row?.description || "",
        averageScore: score > 0 && score <= 10 ? Math.round(score * 10) : score,
        popularity: Number(row?.popularity) || 0,
        trending: Number(row?.trending) || 0,
        seasonYear: row?.year || "",
        format: String(typeValue).toUpperCase(),
        episodes: row?.episodes || "",
        genres: [],
        is_sub: row?.is_sub,
        is_dub: row?.is_dub,
        rating: row?.rating || "",
        isAdult: row?.isAdult === true || row?.is_adult === true
    };
}

function latestEpisodeTrackCount(value) {
    if (value === null || value === undefined || value === "") return "";
    if (typeof value === "boolean") return value ? "Available" : "";
    const normalized = String(value).trim().toLowerCase();
    if (["true", "yes", "available"].includes(normalized)) return "Available";
    if (["false", "no", "unavailable"].includes(normalized)) return "";
    const count = Number(normalized);
    return Number.isFinite(count) && count > 0 ? String(Math.floor(count)) : "";
}

function hasLatestEpisodeTrack(value) {
    return latestEpisodeTrackCount(value) !== "";
}

function createLatestEpisodeCard(anime) {
    const card = document.createElement("article");
    card.className = "anime-card latest-episode-card";

    const title = getAnimeTitle(anime);
    const poster = getPoster(anime);
    const displayAnime = window.AnimeCosmicCardMetadata?.prepareAnime(anime) || anime;
    const imageBadges = window.AnimeCosmicCardMetadata?.renderImageBadges(displayAnime, {
        compact: window.matchMedia("(max-width: 600px)").matches
    }) || "";

    card.innerHTML = `
        <div class="card-image latest-episode-poster">
            <img src="${escapeHTML(poster)}" alt="${escapeHTML(title)}" loading="lazy">
            ${imageBadges}
            <span class="latest-episode-format">${escapeHTML(anime.format || "TV")}</span>
        </div>
        <div class="card-info latest-episode-info">
            <div class="card-title latest-episode-title" title="${escapeHTML(title)}">${escapeHTML(title)}</div>
        </div>
    `;

    card.tabIndex = 0;
    card.setAttribute("role", "link");
    card.setAttribute("aria-label", `View details for ${title}`);
    const open = () => openAnimeDetails(anime);
    card.addEventListener("click", open);
    card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            open();
        }
    });
    return card;
}

function getLatestEpisodeFilteredRows() {
    let rows = latestEpisodeRows;
    if (latestEpisodeFilter === "sub") rows = rows.filter((anime) => hasLatestEpisodeTrack(anime.is_sub));
    if (latestEpisodeFilter === "dub") rows = rows.filter((anime) => hasLatestEpisodeTrack(anime.is_dub));
    if (latestEpisodeFilter === "trending") {
        const trendingRanks = new Map(spotlightAnime
            .filter((anime) => anime.idMal)
            .map((anime, index) => [String(anime.idMal), index]));
        rows = [...rows].sort((a, b) => {
            const rankA = trendingRanks.get(String(a.idMal));
            const rankB = trendingRanks.get(String(b.idMal));
            if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
            if (rankA !== undefined) return -1;
            if (rankB !== undefined) return 1;
            return (Number(b.trending) || Number(b.popularity) || Number(b.averageScore) || 0) -
                (Number(a.trending) || Number(a.popularity) || Number(a.averageScore) || 0);
        });
    }
    if (latestEpisodeFilter === "random") rows = latestEpisodeRandomRows;
    return rows;
}

function updateLatestEpisodeArrows(totalPages) {
    const previous = document.getElementById("latestPrevPage");
    const next = document.getElementById("latestNextPage");
    if (previous) previous.disabled = latestEpisodePage <= 1 || totalPages <= 1;
    if (next) next.disabled = latestEpisodePage >= totalPages || totalPages <= 1;
}

function renderLatestEpisodePage() {
    if (!latestGrid) return;
    const renderVersion = ++latestCardRenderVersion;
    const rows = getLatestEpisodeFilteredRows();
    const totalPages = Math.ceil(rows.length / latestEpisodePageSize);
    if (!rows.length) {
        latestGrid.innerHTML = '<p class="latest-episode-status">No anime found for this filter.</p>';
        updateLatestEpisodeArrows(0);
        return;
    }

    latestEpisodePage = Math.min(Math.max(1, latestEpisodePage), totalPages);
    const start = (latestEpisodePage - 1) * latestEpisodePageSize;
    const pageRows = rows.slice(start, start + latestEpisodePageSize);
    latestGrid.replaceChildren(...pageRows.map(createLatestEpisodeCard));
    updateLatestEpisodeArrows(totalPages);

    if (window.AnimeCosmicCardMetadata?.enrichMany) {
        window.AnimeCosmicCardMetadata.enrichMany(pageRows)
            .then((enrichedRows) => {
                if (renderVersion !== latestCardRenderVersion || !latestGrid.isConnected) return;
                latestGrid.replaceChildren(...enrichedRows.map(createLatestEpisodeCard));
            })
            .catch((error) => console.warn("Latest episode track badges could not be enriched:", error));
    }
}

document.querySelectorAll("[data-latest-filter]").forEach((button) => {
    button.addEventListener("click", () => {
        latestEpisodeFilter = button.dataset.latestFilter || "all";
        latestEpisodePage = 1;
        if (latestEpisodeFilter === "random") {
            latestEpisodeRandomRows = [...latestEpisodeRows].sort(() => Math.random() - 0.5);
        }
        document.querySelectorAll("[data-latest-filter]").forEach((tab) => {
            const selected = tab === button;
            tab.classList.toggle("is-active", selected);
            tab.setAttribute("aria-selected", String(selected));
        });
        renderLatestEpisodePage();
    });
});

document.getElementById("latestPrevPage")?.addEventListener("click", () => {
    if (latestEpisodePage > 1) {
        latestEpisodePage -= 1;
        renderLatestEpisodePage();
    }
});

document.getElementById("latestNextPage")?.addEventListener("click", () => {
    const totalPages = Math.ceil(getLatestEpisodeFilteredRows().length / latestEpisodePageSize);
    if (latestEpisodePage < totalPages) {
        latestEpisodePage += 1;
        renderLatestEpisodePage();
    }
});


// ======================================================
// TOP MOVIES
// ======================================================

function setMovieRankingStatus(message) {
    if (!movieRankingStatus) return;
    movieRankingStatus.textContent = message;
    movieRankingStatus.hidden = !message;
}

function renderMovieRankingRows(movies) {
    if (!movieRankingList) return;

    const rows = Array.isArray(movies) ? movies.slice(0, 10) : [];
    if (!rows.length) {
        movieRankingList.replaceChildren();
        movieRankingList.setAttribute("aria-busy", "false");
        setMovieRankingStatus("No titles are available for this ranking yet.");
        return;
    }

    movieRankingList.replaceChildren(...rows.map((movie, index) => {
        const title = getAnimeTitle(movie);
        const item = document.createElement("li");
        item.className = "movie-ranking-item";

        const button = document.createElement("button");
        button.type = "button";
        button.className = "movie-ranking-button";
        button.setAttribute("aria-label", `View details for ${title}`);
        button.addEventListener("click", () => openAnimeDetails(movie));

        const rank = document.createElement("span");
        rank.className = "movie-ranking-position";
        rank.textContent = String(index + 1);

        const poster = document.createElement("img");
        poster.className = "movie-ranking-poster";
        poster.src = getPoster(movie);
        poster.alt = "";
        poster.loading = "lazy";
        poster.decoding = "async";

        const copy = document.createElement("span");
        copy.className = "movie-ranking-copy";

        const titleNode = document.createElement("span");
        titleNode.className = "movie-ranking-title";
        titleNode.textContent = title;
        titleNode.title = title;

        const metadata = document.createElement("span");
        metadata.className = "movie-ranking-meta";

        const views = Number(movie.hanimuInfo?.views ?? movie.popularity) || 0;
        const scoreLabel = document.createElement("span");
        scoreLabel.className = "movie-ranking-score";
        scoreLabel.textContent = `${new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(views)} views`;
        metadata.appendChild(scoreLabel);

        const year = Number(movie.seasonYear || movie.startDate?.year);
        const runtime = Number(movie.duration);
        const details = [
            Number.isFinite(runtime) && runtime > 0 ? `${runtime}m` : "",
            Number.isFinite(year) && year > 0 ? String(year) : ""
        ].filter(Boolean);
        if (details.length) {
            const detailNode = document.createElement("span");
            detailNode.className = "movie-ranking-runtime";
            detailNode.textContent = details.join(" · ");
            metadata.appendChild(detailNode);
        }

        copy.append(titleNode, metadata);
        button.append(rank, poster, copy);
        item.appendChild(button);
        return item;
    }));

    movieRankingList.setAttribute("aria-busy", "false");
    setMovieRankingStatus("");
}

async function loadMovieRankings() {
    if (!movieRankingList) return;

    movieRankingList.setAttribute("aria-busy", "true");
    setMovieRankingStatus("Loading most viewed titles…");
    try {
        const result = await getAnime({ page: 1, perPage: 10, sort: "VIEWS_DESC" });
        renderMovieRankingRows((result?.media || []).filter((anime) => getPoster(anime)));
    } catch (error) {
        console.error("Most viewed titles could not be loaded:", error);
        movieRankingList.replaceChildren();
        movieRankingList.setAttribute("aria-busy", "false");
        setMovieRankingStatus("Unable to load most viewed titles right now.");
    }
}


// ======================================================
// POPULAR
// ======================================================

async function loadPopular() {

    console.log(
        "Loading popular hentai..."
    );


    try {

        const result =
            await getPopularAnime(1);


        if (
            result &&
            result.media
        ) {

            renderAnime(
                popularGrid,
                result.media.slice(0, 18)
            );

        }


    } catch (error) {

        console.error(
            "Popular error:",
            error
        );


        if (popularGrid) {

            popularGrid.innerHTML = `
                <p style="
                    color:#8994a5;
                    grid-column:1/-1;
                ">
                    Unable to load popular anime.
                </p>
            `;

        }

    }

}


// ======================================================
// APPLY FILTERS
// ======================================================

async function applyFilters() {

    currentFilters.type =
        typeFilter?.value || "";


    currentFilters.status =
        statusFilter?.value || "";


    currentFilters.sort =
        sortFilter?.value ||
        "TRENDING_DESC";


    console.log(
        "Applying filters:",
        currentFilters
    );


    try {

        showLoading();


        const result =
            await filterAnime(
                {
                    type:
                        currentFilters.type,

                    status:
                        currentFilters.status,

                    genre:
                        currentFilters.genre,

                    sort:
                        currentFilters.sort
                },
                1
            );


        if (
            result &&
            result.media
        ) {

            renderAnime(
                filteredAnimeGrid,
                result.media
            );

            if (filterResultsSection) filterResultsSection.hidden = false;

        }


        const latest =
            document.getElementById(
                "filterResultsSection"
            );


        if (latest) {

            latest.scrollIntoView({
                behavior: "smooth"
            });

        }


    } catch (error) {

        console.error(
            "Filter error:",
            error
        );

    } finally {

        hideLoading();

    }

}


// ======================================================
// APPLY FILTER BUTTON
// ======================================================

// ======================================================
// SEARCH
// ======================================================

if (searchInput) {

    searchInput.addEventListener(
        "input",
        () => {

            clearTimeout(
                searchTimeout
            );

            const sequence = ++searchRequestSequence;


            const value =
                searchInput.value.trim();


            if (clearSearch) {

                clearSearch.style.display =
                    value
                        ? "block"
                        : "none";

            }

            if (searchResults) {
                searchResults.replaceChildren();
                searchResults.classList.remove("is-open");
                searchResults.style.display = "none";
                searchInput.setAttribute("aria-expanded", "false");
            }


            if (!value) {

                if (searchResults) {

                    searchResults.replaceChildren();

                }

                return;

            }


            searchTimeout =
                setTimeout(
                    () => performSearch(value, sequence),
                    400
                );

        }
    );

    searchInput.addEventListener("keydown", (event) => {
        if (event.key !== "Enter") return;
        const value = searchInput.value.trim();
        if (!value) return;
        event.preventDefault();
        const destination = new URL("search.html", window.location.href);
        destination.searchParams.set("mode", "anime");
        destination.searchParams.set("search", value);
        window.location.href = destination.toString();
    });

    const initialSearch =
        new URLSearchParams(window.location.search)
            .get("search");

    if (initialSearch) {

        searchInput.value =
            initialSearch;

        searchInput.dispatchEvent(
            new Event("input", { bubbles: true })
        );

    }

}


// ======================================================
// PERFORM SEARCH
// ======================================================

function appendSeeAllSearchResults(query) {
    if (!searchResults || !query) return;

    const button = document.createElement("button");
    button.type = "button";
    button.className = "site-search-see-all";
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.8 3a7.8 7.8 0 1 0 4.85 13.9l4.23 4.22 1.42-1.41-4.23-4.23A7.8 7.8 0 0 0 10.8 3Zm0 2a5.8 5.8 0 1 1 0 11.6 5.8 5.8 0 0 1 0-11.6Z"/></svg>';
    const label = document.createElement("span");
    label.textContent = `See all results for "${query}"`;
    button.appendChild(label);
    button.addEventListener("click", () => {
        const destination = new URL("search.html", window.location.href);
        destination.searchParams.set("mode", "anime");
        destination.searchParams.set("search", query);
        window.location.href = destination.toString();
    });
    searchResults.appendChild(button);
}

async function performSearch(value, sequence = ++searchRequestSequence) {

    if (!value || !value.trim()) {
        return;
    }


    console.log(
        "Searching anime catalog:",
        value
    );


    try {

        const result =
            await searchAnime(
                value,
                1
            );

        if (sequence !== searchRequestSequence) return;


        if (!searchResults) {
            return;
        }


        searchResults.replaceChildren();


        if (
            !result ||
            !result.media ||
            result.media.length === 0
        ) {

            const status = document.createElement("div");
            status.className = "site-global-search-status";
            status.textContent = "No anime found. Try another title or spelling.";
            searchResults.appendChild(status);
            appendSeeAllSearchResults(value.trim());
            searchResults.classList.add("is-open");
            searchInput.setAttribute("aria-expanded", "true");
            searchResults.style.display = "grid";

            return;

        }


        result.media
            .slice(0, 6)
            .forEach(anime => {

                const title =
                    getAnimeTitle(anime);


                const poster =
                    anime.coverImage?.medium ||
                    anime.coverImage?.large ||
                    "";


                const item = document.createElement("button");
                item.type = "button";
                item.className = "site-global-search-result";

                const image = document.createElement("img");
                image.src = poster;
                image.alt = "";
                image.loading = "lazy";

                const copy = document.createElement("span");
                copy.className = "site-global-search-copy";
                const titleNode = document.createElement("span");
                titleNode.className = "site-global-search-title";
                titleNode.textContent = title;
                const meta = document.createElement("span");
                meta.className = "site-global-search-meta";
                const statusLabels = {
                    FINISHED: "Finished",
                    RELEASING: "Airing",
                    NOT_YET_RELEASED: "Upcoming",
                    CANCELLED: "Cancelled",
                    HIATUS: "Hiatus"
                };
                meta.textContent = [
                    anime.format,
                    anime.seasonYear,
                    anime.episodes ? `${anime.episodes} ep` : "",
                    anime.averageScore ? `★ ${(anime.averageScore / 10).toFixed(1)}` : "",
                    statusLabels[anime.status] || ""
                ].filter(Boolean).join(" · ");
                copy.append(titleNode, meta);
                item.append(image, copy);


                item.addEventListener(
                    "click",
                    () => {

                        openAnimeDetails(
                            anime
                        );


                        searchResults.style.display = "none";
                        searchResults.classList.remove("is-open");
                        searchInput.setAttribute("aria-expanded", "false");

                    }
                );


                searchResults.appendChild(
                    item
                );

            });


        appendSeeAllSearchResults(value.trim());
        searchResults.classList.add("is-open");
        searchInput.setAttribute("aria-expanded", "true");
        searchResults.style.display = "grid";


    } catch (error) {

        if (sequence !== searchRequestSequence) return;

        console.error(
            "Search error:",
            error
        );


        if (searchResults) {

            const status = document.createElement("div");
            status.className = "site-global-search-status";
            status.textContent = "Search failed. Please try again.";
            searchResults.replaceChildren(status);
            appendSeeAllSearchResults(value.trim());
            searchResults.classList.add("is-open");
            searchInput.setAttribute("aria-expanded", "true");
            searchResults.style.display = "grid";

        }

    }

}


// ======================================================
// CLEAR SEARCH
// ======================================================

if (clearSearch) {

    clearSearch.addEventListener(
        "click",
        () => {

            if (searchInput) {

                searchInput.value = "";

                searchInput.focus();

            }


            if (searchResults) {

                searchResults.innerHTML = "";

                searchResults.style.display =
                    "none";

            }


            clearSearch.style.display =
                "none";

        }
    );

}


// ======================================================
// GENRE BUTTONS
// ======================================================

document
    .querySelectorAll("[data-genre]")
    .forEach(element => {

        element.addEventListener(
            "click",
            async event => {

                event.preventDefault();


                const genre =
                    element.dataset.genre;


                if (!genre) {
                    return;
                }


                currentFilters.genre =
                    genre;


                console.log(
                    "Selected genre:",
                    genre
                );


                await applyFilters();

            }
        );

    });


// ======================================================
// MOBILE MENU
// ======================================================

const mobileMenu =
    document.getElementById(
        "mobileMenu"
    );

const menuOverlay =
    document.getElementById(
        "menuOverlay"
    );

const menuButton =
    document.getElementById(
        "menuBtn"
    );

const closeMenuButton =
    document.getElementById(
        "closeMenu"
    );


function openMobileMenu() {

    if (mobileMenu) {

        mobileMenu.classList.add(
            "open"
        );

    }


    if (menuOverlay) {

        menuOverlay.classList.add(
            "active"
        );

    }

}


function closeMobileMenu() {

    if (mobileMenu) {

        mobileMenu.classList.remove(
            "open"
        );

    }


    if (menuOverlay) {

        menuOverlay.classList.remove(
            "active"
        );

    }

}


if (menuButton) {

    menuButton.addEventListener(
        "click",
        openMobileMenu
    );

}


if (closeMenuButton) {

    closeMenuButton.addEventListener(
        "click",
        closeMobileMenu
    );

}


if (menuOverlay) {

    menuOverlay.addEventListener(
        "click",
        closeMobileMenu
    );

}


// ======================================================
// HERO DETAILS
// ======================================================

const heroDetails =
    document.getElementById(
        "heroDetails"
    );


if (heroDetails) {

    heroDetails.addEventListener(
        "click",
        () => {

            openAnimeDetails(getHeroActionAnime(heroDetails));

        }
    );

}


// ======================================================
// HERO WATCH
// ======================================================

const heroWatch =
    document.getElementById(
        "heroWatch"
    );


if (heroWatch) {

    heroWatch.addEventListener(
        "click",
        () => {

            openWatchPage(getHeroActionAnime(heroWatch));

        }
    );

}


const heroSpotlightControls = document.getElementById("heroSpotlightControls");
heroSpotlightControls?.addEventListener("click", (event) => {
    const button = event.target.closest(".hero-spotlight-dot");
    if (!button) return;

    const targetIndex = Number(button.dataset.spotlightIndex);
    showSpotlight(targetIndex, targetIndex < currentSpotlightIndex ? "previous" : "next");
    startSpotlightAutoplay();
});

document.getElementById("heroPrevious")?.addEventListener("click", () => {
    showSpotlight(currentSpotlightIndex - 1, "previous");
    startSpotlightAutoplay();
});

document.getElementById("heroNext")?.addEventListener("click", () => {
    showSpotlight(currentSpotlightIndex + 1, "next");
    startSpotlightAutoplay();
});

const heroAddToList = document.getElementById("heroAddToList");
heroAddToList?.addEventListener("click", () => {
    const anime = getHeroActionAnime(heroAddToList);
    if (!anime) return;
    const title = getAnimeTitle(anime);
    const idSource = String(anime.idSource || "anilist").toLowerCase();
    const poster = getPoster(anime);
    const itemMatchesAnime = (item) => {
        if (item?.id && anime.id) {
            return String(item.id) === String(anime.id)
                && String(item.idSource || "anilist").toLowerCase() === idSource;
        }
        return String(item?.title || "").toLowerCase() === title.toLowerCase();
    };

    try {
        const stored = JSON.parse(localStorage.getItem("voidanime-watch-list") || "[]");
        const list = Array.isArray(stored) ? stored : [];
        const existingItem = list.find(itemMatchesAnime);
        const alreadySaved = Boolean(existingItem);
        const nextList = alreadySaved
            ? list.filter((item) => !itemMatchesAnime(item))
            : [...list, {
                id: anime.id,
                idSource,
                title,
                poster,
                score: anime.averageScore ? (anime.averageScore / 10).toFixed(1) : "N/A",
                year: anime.seasonYear || anime.startDate?.year || "",
                format: anime.format || "",
                episodes: anime.episodes || 0,
                genres: Array.isArray(anime.genres) ? anime.genres : [],
                status: "planned",
                progress: 0,
                addedAt: Date.now()
            }];

        localStorage.setItem("voidanime-watch-list", JSON.stringify(nextList));
        updateHeroListButton(anime);
        const status = document.getElementById("heroListStatus");
        if (status) status.textContent = alreadySaved ? `Removed ${title} from your list.` : `Added ${title} to your list.`;
    } catch {
        const status = document.getElementById("heroListStatus");
        if (status) status.textContent = "Your browser could not update your watch list.";
    }
});


// ======================================================
// VIEW ALL BUTTONS
// ======================================================

document
    .querySelectorAll(".view-all")
    .forEach(button => {

        button.addEventListener(
            "click",
            () => {

                const section =
                    button.dataset.section;


                if (!section) {
                    return;
                }


                const target =
                    document.getElementById(
                        section
                    );


                if (target) {

                    target.scrollIntoView({
                        behavior: "smooth"
                    });

                }

            }
        );

    });


// ======================================================
// CLOSE SEARCH WHEN CLICKING OUTSIDE
// ======================================================

document.addEventListener(
    "click",
    event => {

        if (
            searchResults &&
            searchInput &&
            !searchResults.contains(event.target) &&
            !searchInput.contains(event.target)
        ) {

            searchResults.style.display =
                "none";
            searchResults.classList.remove("is-open");
            searchInput.setAttribute("aria-expanded", "false");

        }

    }
);


// ======================================================
// ESCAPE KEY
// ======================================================

document.addEventListener(
    "keydown",
    event => {

        if (event.key === "Escape") {

            closeAnimeModal();

            closeMobileMenu();

            if (searchResults) {

                searchResults.style.display =
                    "none";

            }

        }

    }
);


// ======================================================
// INITIALIZE SITE
// ======================================================

async function initializeSite() {

    console.log(
        "HENTAICOSMIC: Loading site..."
    );


    showLoading();


    try {

        /*
         * Promise.allSettled is intentional.
         *
         * Each section handles AniList failures independently and can use cached data.
         */

        const results =
            await Promise.allSettled([

                loadSpotlight(),

                loadLatest(),

                loadMovieRankings(),

                loadPopular()

            ]);


        results.forEach(
            (result, index) => {

                if (
                    result.status === "rejected"
                ) {

                    console.error(
                        `Section ${index + 1} failed:`,
                        result.reason
                    );

                }

            }
        );


    } finally {

        hideLoading();

    }


    console.log(
        "HENTAICOSMIC: Site initialization complete"
    );

}


// ======================================================
// ======================================================
// HOME QUICK ACTIONS
// ======================================================

let deferredHomeInstallPrompt = null;

function initializeHomeQuickActions() {
    const installButton = document.getElementById("homeAppInstall");
    const randomButton = document.getElementById("homeRandomAnime");
    const status = document.getElementById("homeQuickStatus");

    const showStatus = (message) => {
        if (!status) return;
        status.textContent = message;
        status.hidden = false;
    };

    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("/service-worker.js")
            .catch((error) => console.warn("App install support could not be initialized:", error));
    }

    window.addEventListener("beforeinstallprompt", (event) => {
        event.preventDefault();
        deferredHomeInstallPrompt = event;
    });

    window.addEventListener("appinstalled", () => {
        deferredHomeInstallPrompt = null;
        showStatus("HentaiCosmic is installed on this device.");
    });

    installButton?.addEventListener("click", async () => {
        if (deferredHomeInstallPrompt) {
            const installPrompt = deferredHomeInstallPrompt;
            deferredHomeInstallPrompt = null;
            await installPrompt.prompt();
            const choice = await installPrompt.userChoice;
            showStatus(choice?.outcome === "accepted"
                ? "HentaiCosmic is being installed."
                : "Installation was cancelled.");
            return;
        }

        if (window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true) {
            showStatus("HentaiCosmic is already installed.");
            return;
        }

        const isAppleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent);
        showStatus(isAppleMobile
            ? "Tap Share, then choose Add to Home Screen."
            : "Open your browser menu and choose Install HentaiCosmic or Add to Home screen.");
    });

    randomButton?.addEventListener("click", async () => {
        randomButton.disabled = true;
        showStatus("Finding a random anime…");
        try {
            const page = Math.floor(Math.random() * 8) + 1;
            const result = await getAnime({ page, perPage: 50, sort: "TRENDING_DESC" });
            const choices = Array.isArray(result?.media)
                ? result.media.filter((anime) => anime?.id && anime?.title)
                : [];
            if (!choices.length) throw new Error("No anime choices were returned.");
            const anime = choices[Math.floor(Math.random() * choices.length)];
            openAnimeDetails(anime);
        } catch (error) {
            console.error("Random anime selection failed:", error);
            showStatus("Could not find an anime right now. Please try again.");
        } finally {
            randomButton.disabled = false;
        }
    });
}

initializeHomeQuickActions();


// START
// ======================================================

window.addEventListener("hanimu:stories-loaded", () => {
    if (typeof hanimuStoriesCache !== "object" || !hanimuStoriesCache) return;
    document.querySelectorAll(".anime-card[data-hanimu-slug]").forEach((card) => {
        const slug = card.dataset.hanimuSlug;
        const rawStory = slug ? hanimuStoriesCache[slug] : "";
        if (!rawStory) return;
        const summaryEl = card.querySelector(".card-hover-summary");
        if (!summaryEl) return;
        summaryEl.textContent = String(rawStory).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
        summaryEl.hidden = !summaryEl.textContent;
    });
    if (Array.isArray(spotlightAnime)) {
        spotlightAnime.forEach((item) => {
            if (item?.idSource !== "hanimu") return;
            const slug = item.hanimuSlug || item.id;
            if (slug && hanimuStoriesCache[slug] && !item.description) {
                item.description = hanimuStoriesCache[slug];
            }
        });
    }
    if (currentHeroAnime?.idSource === "hanimu") {
        const heroSlug = currentHeroAnime.hanimuSlug || currentHeroAnime.id;
        const heroStory = heroSlug ? hanimuStoriesCache[heroSlug] : "";
        const heroDescription = document.getElementById("heroDescription");
        if (heroStory && heroDescription) {
            currentHeroAnime.description = heroStory;
            heroDescription.textContent = cleanDescription(heroStory, 220);
        }
    }
});

initializeSite();
