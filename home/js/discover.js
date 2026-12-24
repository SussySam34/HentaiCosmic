const browseTabs = [...document.querySelectorAll("[data-browse-tab]")];
const browseFilterInput = document.getElementById("browseFilterInput");
const browseCategorySort = document.getElementById("browseCategorySort");
const browseDirectoryView = document.getElementById("browseDirectoryView");
const browseDirectoryCount = document.getElementById("browseDirectoryCount");
const browseCategoryGrid = document.getElementById("browseCategoryGrid");
const browseResultsView = document.getElementById("browseResultsView");
const browseBackButton = document.getElementById("browseBackButton");
const browseActiveTitle = document.getElementById("browseActiveTitle");
const browseActiveDesc = document.getElementById("browseActiveDesc");
const browseResultFormat = document.getElementById("browseResultFormat");
const browseResultSort = document.getElementById("browseResultSort");
const browseResultsStatus = document.getElementById("browseResultsStatus");
const browseResultsGrid = document.getElementById("browseResultsGrid");
const browsePagination = document.getElementById("browsePagination");
const browsePrevPage = document.getElementById("browsePrevPage");
const browseNextPage = document.getElementById("browseNextPage");
const browsePageNumber = document.getElementById("browsePageNumber");

const TAG_DESCRIPTIONS = {
    "3d": "Computer-generated 3D animated series and shorts.",
    "ahegao": "Overwhelmed expressions and intense climax scenes.",
    "anal": "Backdoor action and anal-focused scenes.",
    "bdsm": "Dominance, submission, restraint, and power play.",
    "big boobs": "Busty heroines and generously endowed characters.",
    "blow job": "Oral-focused scenes and passionate service.",
    "bondage": "Ropes, restraints, and tied-up scenarios.",
    "boob job": "Chest-focused action and paizuri scenes.",
    "censored": "Standard broadcast or Japanese-censored releases.",
    "comedy": "Lighthearted humor, parody, and comedic situations.",
    "cosplay": "Costume play, themed outfits, and roleplay.",
    "creampie": "Intimate finishing scenes and internal climax.",
    "dark skin": "Tanned, gyaru, and dark-skinned characters.",
    "facial": "Finishing scenes focused on the face.",
    "fantasy": "Magic, mythical creatures, elves, and isekai worlds.",
    "foot job": "Foot-focused teasing and stimulation.",
    "futanari": "Futanari characters and mixed anatomy.",
    "gangbang": "Group scenes with multiple partners.",
    "glasses": "Meganekko characters and bespectacled beauties.",
    "hand job": "Manual stimulation and teasing scenes.",
    "harem": "One protagonist surrounded by multiple love interests.",
    "hd": "High-definition remasters and crisp modern releases.",
    "horror": "Dark, supernatural, or eerie adult thrillers.",
    "incest": "Forbidden family and step-family dynamics.",
    "inflation": "Exaggerated fullness and belly-expansion themes.",
    "lactation": "Lactation and nursing-themed scenes.",
    "maid": "Maid outfits, domestic service, and manor settings.",
    "masturbation": "Solo scenes and self-pleasure.",
    "milf": "Mature women, mothers, and older seductresses.",
    "mind break": "Overwhelming pleasure leading to loss of composure.",
    "mind control": "Hypnosis, magic, or psychological manipulation.",
    "monster": "Demons, orcs, aliens, and otherworldly creatures.",
    "nekomimi": "Catgirls and animal-eared characters.",
    "ntr": "Netorare, jealousy, and betrayal drama.",
    "nurse": "Hospital, clinic, and medical roleplay.",
    "orgy": "Large group encounters and multi-partner parties.",
    "plot": "Story-driven series with deeper narrative arcs.",
    "pov": "First-person perspective putting you in the scene.",
    "pregnant": "Pregnancy and maternity-themed stories.",
    "public sex": "Risky encounters in public or semi-public places.",
    "reverse rape": "Assertive female leads taking total control.",
    "rimjob": "Oral teasing and rimming scenes.",
    "school girl": "Campus, classroom, and student-life settings.",
    "softcore": "Sensual, romantic, and lighter ecchi-leaning titles.",
    "swimsuit": "Beach episodes, pools, and swimwear fanservice.",
    "teacher": "Instructors, tutors, and after-class lessons.",
    "tentacle": "Tentacle creatures and supernatural encounters.",
    "threesome": "Intimate encounters involving three partners.",
    "toys": "Adult toys, vibrators, and playful accessories.",
    "trap": "Androgynous and crossdressing characters.",
    "tsundere": "Fiery, reluctant characters with a soft side.",
    "ugly bastard": "Unlikely pairings with dominant antagonists.",
    "uncensored": "Unedited releases with full uncensored visuals.",
    "vanilla": "Wholesome, affectionate, and romantic pairings.",
    "virgin": "First-time experiences and shy beginners.",
    "x-ray": "Stylized internal cross-section visual effects.",
    "yuri": "Girl-on-girl romance and intimacy."
};

const RESULTS_PER_PAGE = 24;

let catalogDirectory = { tags: [], brands: [], years: [] };
let allSeries = [];
let activeTab = "tags";
let activeFilter = null; // { kind: "tag"|"brand"|"year", value: string, label: string, description: string }
let currentPage = 1;
let directoryLoaded = false;

function escapeHTML(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function cleanDescription(value) {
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

function formatCompactCount(count) {
    const value = Number(count) || 0;
    if (value >= 1000) return `${(value / 1000).toFixed(1).replace(/\.0$/, "")}K`;
    return String(value);
}

function getTagDescription(tag, count) {
    const key = String(tag || "").trim().toLowerCase();
    return TAG_DESCRIPTIONS[key] || `Explore ${count} ${count === 1 ? "series" : "series"} tagged ${tag}.`;
}

function makeAnimeDetailsUrl(anime) {
    const url = new URL("anime.html", window.location.href);
    url.searchParams.set("id", String(anime.id || ""));
    url.searchParams.set("source", String(anime.idSource || "hanimu").toLowerCase());
    if (anime.idMal) url.searchParams.set("mal", String(anime.idMal));
    url.searchParams.set("title", anime?.title?.english || anime?.title?.romaji || anime?.title?.native || "Unknown Hentai");
    return url.toString();
}

function buildDirectoryFromCatalog(catalog) {
    const indexes = getHanimuIndexes(catalog);
    const seriesList = [...indexes.groups.entries()]
        .map(([groupKey, rows]) => mapHanimuGroup(rows, groupKey, indexes.rows.length))
        .filter(Boolean);

    const tagMap = new Map();
    const brandMap = new Map();
    const yearMap = new Map();

    const addBucket = (map, rawKey, label, anime) => {
        const key = String(rawKey || "").trim();
        if (!key) return;
        const existing = map.get(key) || {
            key,
            label: label || key,
            count: 0,
            poster: "",
            topViews: -1
        };
        existing.count += 1;
        const views = Number(anime.hanimuInfo?.views || anime.popularity || 0);
        const poster = anime.coverImage?.large || anime.coverImage?.extraLarge || anime.coverImage?.medium || "";
        if (poster && (!existing.poster || views > existing.topViews)) {
            existing.poster = poster;
            existing.topViews = views;
        }
        map.set(key, existing);
    };

    seriesList.forEach((anime) => {
        const seenTags = new Set();
        (Array.isArray(anime.genres) ? anime.genres : []).forEach((tag) => {
            const cleanTag = String(tag || "").trim();
            const normalized = cleanTag.toLowerCase();
            if (!normalized || seenTags.has(normalized)) return;
            seenTags.add(normalized);
            addBucket(tagMap, normalized, cleanTag, anime);
        });

        (Array.isArray(anime.studios) ? anime.studios : []).forEach((studio) => {
            const cleanStudio = String(studio || "").trim();
            if (cleanStudio) addBucket(brandMap, cleanStudio.toLowerCase(), cleanStudio, anime);
        });

        if (anime.seasonYear) {
            const yearStr = String(anime.seasonYear);
            addBucket(yearMap, yearStr, yearStr, anime);
        }
    });

    allSeries = seriesList;
    catalogDirectory = {
        tags: [...tagMap.values()].map((item) => ({
            ...item,
            kind: "tag",
            description: getTagDescription(item.label, item.count)
        })),
        brands: [...brandMap.values()].map((item) => ({
            ...item,
            kind: "brand",
            description: `Browse ${item.count} ${item.count === 1 ? "series" : "series"} from ${item.label}.`
        })),
        years: [...yearMap.values()].map((item) => ({
            ...item,
            kind: "year",
            description: `Series released in ${item.label}.`
        }))
    };
}

function renderCategoryDirectory() {
    if (!directoryLoaded) return;

    const query = String(browseFilterInput?.value || "").trim().toLowerCase();
    const sortMode = browseCategorySort?.value || "COUNT_DESC";
    const sourceItems = catalogDirectory[activeTab] || [];

    const filtered = sourceItems.filter((item) => {
        if (!query) return true;
        return item.label.toLowerCase().includes(query) || item.description.toLowerCase().includes(query);
    });

    filtered.sort((a, b) => {
        if (activeTab === "years" && sortMode === "COUNT_DESC") {
            return (Number(b.label) || 0) - (Number(a.label) || 0);
        }
        if (sortMode === "NAME_ASC") {
            return a.label.localeCompare(b.label);
        }
        return b.count - a.count || a.label.localeCompare(b.label);
    });

    const tabLabel = activeTab === "brands" ? "brands" : activeTab === "years" ? "release years" : "categories & tags";
    if (browseDirectoryCount) {
        browseDirectoryCount.textContent = `${filtered.length} ${tabLabel}`;
    }

    if (!browseCategoryGrid) return;
    if (!filtered.length) {
        browseCategoryGrid.innerHTML = `<div class="browse-empty-state">No ${tabLabel} matched "${escapeHTML(query)}".</div>`;
        return;
    }

    const fragment = document.createDocumentFragment();
    filtered.forEach((item) => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "browse-category-card";
        card.setAttribute("aria-label", `Browse ${item.label}, ${item.count} series`);
        card.innerHTML = `
            <div class="browse-category-thumb">
                ${item.poster
                    ? `<img src="${escapeHTML(item.poster)}" alt="${escapeHTML(item.label)}" loading="lazy">`
                    : '<span class="browse-category-thumb-fallback"><i class="fa-solid fa-layer-group" aria-hidden="true"></i></span>'}
            </div>
            <div class="browse-category-body">
                <div class="browse-category-top">
                    <span class="browse-category-name">${escapeHTML(item.label)}</span>
                    <span class="browse-category-badge">${escapeHTML(formatCompactCount(item.count))}</span>
                </div>
                <p class="browse-category-desc">${escapeHTML(item.description)}</p>
            </div>
        `;
        card.addEventListener("click", () => openFilterView(item));
        fragment.appendChild(card);
    });

    browseCategoryGrid.replaceChildren(fragment);
}

function createSeriesCard(anime) {
    const title = anime?.title?.english || anime?.title?.romaji || anime?.title?.native || "Unknown Hentai";
    const poster = anime.coverImage?.extraLarge || anime.coverImage?.large || anime.coverImage?.medium || "";
    const score = anime.averageScore || "N/A";
    const format = anime.format || "N/A";
    const year = anime.seasonYear || "N/A";
    const imageBadges = window.AnimeCosmicCardMetadata?.renderImageBadges(anime, {
        compact: window.matchMedia("(max-width: 600px)").matches
    }) || "";
    const hanimuSlugs = getHanimuSlugs(anime);
    const description = cleanDescription(anime.description || getHanimuStoryFromCache(hanimuSlugs));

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

function updateResultCardDescriptions() {
    if (!browseResultsGrid || typeof hanimuStoriesCache !== "object" || !hanimuStoriesCache) return;
    browseResultsGrid.querySelectorAll(".catalog-listing-card[data-hanimu-slugs]").forEach((card) => {
        let slugs = [];
        try {
            slugs = JSON.parse(card.dataset.hanimuSlugs || "[]");
        } catch {
            slugs = [];
        }
        const description = cleanDescription(getHanimuStoryFromCache(slugs));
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

function renderFilteredResults() {
    if (!activeFilter) return;

    const selectedFormat = browseResultFormat?.value || "";
    const selectedSort = browseResultSort?.value || "TRENDING_DESC";

    const matching = allSeries.filter((anime) => {
        if (selectedFormat && anime.format !== selectedFormat) return false;
        if (activeFilter.kind === "tag") {
            return (anime.genres || []).some((g) => String(g).trim().toLowerCase() === activeFilter.key);
        }
        if (activeFilter.kind === "brand") {
            return (anime.studios || []).some((s) => String(s).trim().toLowerCase() === activeFilter.key);
        }
        if (activeFilter.kind === "year") {
            return String(anime.seasonYear || "") === activeFilter.key;
        }
        return true;
    });

    matching.sort((a, b) => {
        if (selectedSort === "VIEWS_DESC") {
            return (Number(b.hanimuInfo?.views) || 0) - (Number(a.hanimuInfo?.views) || 0);
        }
        if (selectedSort === "RELEASE_DATE_DESC") {
            const relA = Date.parse(a.hanimuInfo?.released || "") || 0;
            const relB = Date.parse(b.hanimuInfo?.released || "") || 0;
            return relB - relA || (b.popularity || 0) - (a.popularity || 0);
        }
        if (selectedSort === "TITLE") {
            return String(a.title?.english || "").localeCompare(String(b.title?.english || ""));
        }
        return (b.popularity || 0) - (a.popularity || 0);
    });

    const totalPages = Math.max(1, Math.ceil(matching.length / RESULTS_PER_PAGE));
    currentPage = Math.min(Math.max(1, currentPage), totalPages);
    const start = (currentPage - 1) * RESULTS_PER_PAGE;
    const pageItems = matching.slice(start, start + RESULTS_PER_PAGE);

    if (browseActiveTitle) browseActiveTitle.textContent = activeFilter.label;
    if (browseActiveDesc) browseActiveDesc.textContent = activeFilter.description;
    if (browseResultsStatus) {
        browseResultsStatus.textContent = `${matching.length} ${matching.length === 1 ? "series" : "series"} found`;
    }

    if (browseResultsGrid) {
        if (!pageItems.length) {
            browseResultsGrid.innerHTML = '<div class="browse-empty-state">No series match these filters.</div>';
        } else {
            browseResultsGrid.replaceChildren(...pageItems.map(createSeriesCard));
            if (typeof loadHanimuStories === "function") {
                void loadHanimuStories().then(updateResultCardDescriptions);
            }
            if (window.AnimeCosmicCardMetadata) {
                window.AnimeCosmicCardMetadata.enrichMany(pageItems).then((enriched) => {
                    if (activeFilter) {
                        browseResultsGrid.replaceChildren(...enriched.map(createSeriesCard));
                        updateResultCardDescriptions();
                    }
                }).catch(() => {});
            }
        }
    }

    if (browsePagination) {
        browsePagination.hidden = totalPages <= 1;
    }
    if (browsePageNumber) {
        browsePageNumber.textContent = `Page ${currentPage} of ${totalPages}`;
    }
    if (browsePrevPage) browsePrevPage.disabled = currentPage <= 1;
    if (browseNextPage) browseNextPage.disabled = currentPage >= totalPages;
}

function updateUrlState(filterItem, push = true) {
    const url = new URL(window.location.href);
    url.searchParams.delete("tag");
    url.searchParams.delete("brand");
    url.searchParams.delete("year");
    if (filterItem) {
        url.searchParams.set(filterItem.kind, filterItem.label);
    }
    if (push) {
        window.history.pushState({}, "", url.toString());
    } else {
        window.history.replaceState({}, "", url.toString());
    }
}

function openFilterView(item, pushHistory = true) {
    activeFilter = item;
    currentPage = 1;
    if (browseDirectoryView) browseDirectoryView.hidden = true;
    if (browseResultsView) browseResultsView.hidden = false;
    if (pushHistory) updateUrlState(item, true);
    renderFilteredResults();
    window.scrollTo({ top: 0, behavior: "smooth" });
}

function closeFilterView(pushHistory = true) {
    activeFilter = null;
    if (browseResultsView) browseResultsView.hidden = true;
    if (browseDirectoryView) browseDirectoryView.hidden = false;
    if (pushHistory) updateUrlState(null, true);
    renderCategoryDirectory();
}

function applyUrlParams() {
    const params = new URLSearchParams(window.location.search);
    const tag = params.get("tag");
    const brand = params.get("brand");
    const year = params.get("year");

    if (tag) {
        const match = catalogDirectory.tags.find((t) => t.key === tag.trim().toLowerCase());
        if (match) return openFilterView(match, false);
    }
    if (brand) {
        const match = catalogDirectory.brands.find((b) => b.key === brand.trim().toLowerCase());
        if (match) return openFilterView(match, false);
    }
    if (year) {
        const match = catalogDirectory.years.find((y) => y.key === year.trim());
        if (match) return openFilterView(match, false);
    }
    closeFilterView(false);
}

browseTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
        activeTab = tab.dataset.browseTab || "tags";
        browseTabs.forEach((btn) => {
            const isActive = btn === tab;
            btn.classList.toggle("is-active", isActive);
            btn.setAttribute("aria-selected", String(isActive));
        });
        if (activeFilter) {
            closeFilterView(true);
        } else {
            renderCategoryDirectory();
        }
    });
});

browseFilterInput?.addEventListener("input", () => {
    if (activeFilter) closeFilterView(true);
    else renderCategoryDirectory();
});

browseCategorySort?.addEventListener("change", renderCategoryDirectory);
browseBackButton?.addEventListener("click", () => closeFilterView(true));

browseResultFormat?.addEventListener("change", () => {
    currentPage = 1;
    renderFilteredResults();
});

browseResultSort?.addEventListener("change", () => {
    currentPage = 1;
    renderFilteredResults();
});

browsePrevPage?.addEventListener("click", () => {
    if (currentPage > 1) {
        currentPage -= 1;
        renderFilteredResults();
        window.scrollTo({ top: 0, behavior: "smooth" });
    }
});

browseNextPage?.addEventListener("click", () => {
    currentPage += 1;
    renderFilteredResults();
    window.scrollTo({ top: 0, behavior: "smooth" });
});

window.addEventListener("popstate", () => {
    if (directoryLoaded) applyUrlParams();
});

window.addEventListener("hanimu:stories-loaded", updateResultCardDescriptions);

async function initializeBrowsePage() {
    try {
        const catalog = await loadHanimuCatalog();
        if (typeof loadHanimuStories === "function") void loadHanimuStories();
        buildDirectoryFromCatalog(catalog);
        directoryLoaded = true;
        applyUrlParams();
    } catch (error) {
        console.error("Browse categories failed to load:", error);
        if (browseDirectoryCount) browseDirectoryCount.textContent = "Categories unavailable";
        if (browseCategoryGrid) {
            browseCategoryGrid.innerHTML = `<div class="browse-empty-state">${escapeHTML(error.message || "Unable to load catalog categories right now.")}</div>`;
        }
    }
}

initializeBrowsePage();
