const detailElements = {
    hero: document.getElementById("detailHero"),
    title: document.getElementById("detailTitle"),
    breadcrumb: document.getElementById("breadcrumbTitle"),
    poster: document.getElementById("detailPoster"),
    format: document.getElementById("detailFormat"),
    badges: document.getElementById("detailBadges"),
    description: document.getElementById("detailDescription"),
    descriptionToggle: document.getElementById("descriptionToggle"),
    genres: document.getElementById("detailGenres"),
    watch: document.getElementById("detailWatch"),
    list: document.getElementById("detailList"),
    state: document.getElementById("detailState")
};

function detailTitle(anime) {
    return anime?.title?.english || anime?.title?.romaji || anime?.title?.native || "Unknown Hentai";
}

function detailDescriptionText(value) {
    if (!value) return "No synopsis is available for this hentai yet.";
    const template = document.createElement("template");
    template.innerHTML = String(value).replace(/<br\s*\/?>/gi, " ");
    return (template.content.textContent || "").replace(/\s+/g, " ").trim();
}

function detailDate(date) {
    const year = Number(date?.year);
    if (!year) return "—";
    const month = Number(date?.month);
    const day = Number(date?.day);
    if (!month) return String(year);
    const value = new Date(year, month - 1, day || 1);
    return value.toLocaleDateString(undefined, day
        ? { year: "numeric", month: "short", day: "numeric" }
        : { year: "numeric", month: "short" });
}

function detailStatus(status) {
    return ({
        RELEASING: "Currently Airing",
        FINISHED: "Finished",
        NOT_YET_RELEASED: "Not Yet Aired",
        CANCELLED: "Cancelled",
        HIATUS: "On Hiatus"
    })[status] || "Unknown";
}

function createDetailBadge(label, className = "") {
    const badge = document.createElement("span");
    badge.className = `detail-badge ${className}`.trim();
    badge.textContent = label;
    return badge;
}

function makeDetailUrl(id) {
    const url = new URL("anime.html", window.location.href);
    url.searchParams.set("id", id);
    return url.toString();
}

function makeWatchUrl(anime, episode = 1) {
    const id = encodeURIComponent(String(anime.id || ""));
    const episodeNumber = Math.max(1, Number.parseInt(episode, 10) || 1);
    const requestedSource = String(anime.idSource || "anilist").toLowerCase();
    const normalizedSource = requestedSource === "hentaidb" ? "hanimu" : requestedSource;
    const source = ["mal", "anikoto", "hanimu"].includes(normalizedSource) ? normalizedSource : "anilist";
    const sourcePath = source === "anilist" ? "" : `/${encodeURIComponent(source)}`;
    const url = new URL(`/watch${sourcePath}/${id}/${episodeNumber}`, window.location.origin);
    url.searchParams.set("id", id);
    url.searchParams.set("episode", String(episodeNumber));
    if (source !== "anilist") url.searchParams.set("idSource", source);
    if (anime.idMal) {
        url.searchParams.set("mal", String(anime.idMal));
        if (source === "anilist") url.searchParams.set("idSource", "anilist");
    }
    if (source === "hanimu") {
        url.searchParams.set("title", detailTitle(anime));
        url.searchParams.set("poster", anime.coverImage?.large || anime.coverImage?.medium || "");
        url.searchParams.set("year", String(anime.seasonYear || ""));
        url.searchParams.set("format", String(anime.format || "ANIME"));
        url.searchParams.set("episodes", String(anime.episodes || ""));
        url.searchParams.set("genres", (anime.genres || []).join(","));
    }
    return url.toString();
}

function renderDetailFacts(anime) {
    const raw = anime.raw || {};
    const japanese = raw.title?.native || "—";
    const aired = `${detailDate(raw.startDate || anime.startDate)}${raw.endDate?.year ? ` to ${detailDate(raw.endDate)}` : anime.status === "RELEASING" ? " to ?" : ""}`;
    const formatClock = (seconds) => {
        const s = Math.max(0, Math.round(Number(seconds) || 0));
        if (!s) return "";
        const m = Math.floor(s / 60);
        const rem = s % 60;
        return `${m}:${String(rem).padStart(2, "0")}`;
    };
    const durationClock = formatClock(anime.durationSeconds);
    const durationLabel = durationClock || (anime.duration ? `${anime.duration}m` : "");
    const duration = durationLabel ? `${durationLabel}${anime.episodes ? ` • ${anime.episodes} eps` : ""}` : (anime.episodes ? `${anime.episodes} episodes` : "—");
    const score = anime.averageScore
        ? (anime.averageScore / 10).toFixed(2)
        : (anime.hanimuInfo ? (anime.hanimuInfo.censored ? "Censored" : "Uncensored") : "N/A");
    const studios = (raw.studios?.nodes || []).map((studio) => studio.name).filter(Boolean);
    const producers = (raw.staff?.edges || [])
        .filter((edge) => /producer/i.test(edge.role || ""))
        .map((edge) => edge.node?.name?.full)
        .filter(Boolean);
    const creditParts = [];
    if (anime.hanimuInfo?.credits?.video) creditParts.push(`Video: ${anime.hanimuInfo.credits.video}`);
    if (anime.hanimuInfo?.credits?.subs) creditParts.push(`Subs: ${anime.hanimuInfo.credits.subs}`);

    document.getElementById("factJapanese").textContent = japanese;
    document.getElementById("factAired").textContent = aired;
    document.getElementById("factDuration").textContent = duration;
    document.getElementById("factStatus").textContent = detailStatus(anime.status);
    document.getElementById("factScore").textContent = score;
    document.getElementById("factStudios").textContent = studios.join(", ") || "—";
    document.getElementById("factProducers").textContent = producers.slice(0, 5).join(", ") || creditParts.join(" • ") || "—";

    const genreFacts = document.getElementById("factGenres");
    genreFacts.replaceChildren();
    (anime.genres || []).forEach((genre) => {
        const tag = document.createElement("span");
        tag.textContent = genre;
        genreFacts.appendChild(tag);
    });
}

function renderTrailer(anime) {
    const section = document.getElementById("trailerSection");
    const player = document.getElementById("trailerPlayer");
    if (!section || !player) return;

    const trailer = anime.trailer || anime.raw?.trailer || {};
    const site = String(trailer.site || "").toLowerCase();
    const id = String(trailer.id || "").trim();
    if (site !== "youtube" || !/^[A-Za-z0-9_-]{6,}$/.test(id)) return;

    const poster = document.createElement("button");
    poster.className = "detail-trailer-poster";
    poster.type = "button";
    poster.setAttribute("aria-label", `Play ${detailTitle(anime)} trailer`);

    const image = document.createElement("img");
    image.alt = `${detailTitle(anime)} trailer preview`;
    image.loading = "eager";
    image.decoding = "async";
    poster.appendChild(image);

    const qualities = ["maxresdefault", "sddefault", "hqdefault"];
    let qualityIndex = 0;
    let bestWidth = 0;
    let bestUrl = "";
    let thumbnailFinished = false;

    const finishThumbnail = () => {
        if (thumbnailFinished) return;
        thumbnailFinished = true;
        if (bestUrl) image.src = bestUrl;
        else poster.classList.add("is-no-thumbnail");
    };
    const loadThumbnail = () => {
        image.src = `https://i.ytimg.com/vi/${encodeURIComponent(id)}/${qualities[qualityIndex]}.jpg`;
    };

    image.addEventListener("load", () => {
        if (thumbnailFinished) return;
        if (image.naturalWidth > bestWidth) {
            bestWidth = image.naturalWidth;
            bestUrl = image.currentSrc || image.src;
        }
        if (image.naturalWidth >= 640 || qualityIndex >= qualities.length - 1) {
            finishThumbnail();
            return;
        }
        qualityIndex += 1;
        loadThumbnail();
    });
    image.addEventListener("error", () => {
        if (thumbnailFinished) return;
        if (qualityIndex < qualities.length - 1) {
            qualityIndex += 1;
            loadThumbnail();
            return;
        }
        finishThumbnail();
    });

    poster.addEventListener("click", () => {
        const frame = document.createElement("iframe");
        frame.className = "detail-trailer-frame";
        frame.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0`;
        frame.title = `${detailTitle(anime)} trailer`;
        frame.loading = "lazy";
        frame.referrerPolicy = "strict-origin-when-cross-origin";
        frame.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
        frame.allowFullscreen = true;
        player.replaceChildren(frame);
    });

    loadThumbnail();
    player.replaceChildren(poster);
    section.hidden = false;
}
function renderEpisodes(anime) {
    const section = document.getElementById("episodesSection");
    const list = document.getElementById("episodeList");
    if (!section || !list) return;

    const episodes = (Array.isArray(anime.raw?.streamingEpisodes) ? anime.raw.streamingEpisodes : [])
        .filter((episode) => {
            if (!episode?.thumbnail) return false;
            try { return ["http:", "https:"].includes(new URL(episode.thumbnail, window.location.href).protocol); }
            catch { return false; }
        });
    list.replaceChildren();
    if (!episodes.length) return;

    const orderedEpisodes = episodes.map((episode, index) => {
        const sourceTitle = String(episode?.title || "").trim();
        const parsedNumber = Number(sourceTitle.match(/(?:episode|ep\.?)\s*(\d+)/i)?.[1]);
        const episodeNumber = parsedNumber > 0 ? parsedNumber : index + 1;
        const title = sourceTitle.replace(/^(?:episode|ep\.?)\s*\d+\s*[-:–—]?\s*/i, "").trim()
            || `Episode ${episodeNumber}`;
        return { episode, episodeNumber, title };
    }).sort((a, b) => a.episodeNumber - b.episodeNumber);

    orderedEpisodes.forEach(({ episode, episodeNumber, title }) => {
        const card = document.createElement("a");
        card.className = "detail-episode-card";
        card.href = makeWatchUrl(anime, episodeNumber);
        card.setAttribute("aria-label", `Watch episode ${episodeNumber}: ${title}`);

        const art = document.createElement("span");
        art.className = "detail-episode-art";
        const image = document.createElement("img");
        image.src = episode.thumbnail;
        image.alt = `${detailTitle(anime)} episode ${episodeNumber}`;
        image.loading = "lazy";
        image.decoding = "async";
        image.addEventListener("error", () => {
            card.remove();
            if (!list.querySelector(".detail-episode-card")) section.hidden = true;
        }, { once: true });

        const number = document.createElement("span");
        number.className = "detail-episode-number";
        number.textContent = `EP ${episodeNumber}`;
        art.append(image, number);

        const play = document.createElement("span");
        play.className = "detail-episode-play";
        play.innerHTML = '<i class="fa-solid fa-play" aria-hidden="true"></i>';
        art.appendChild(play);
        if (anime.duration) {
            const duration = document.createElement("span");
            duration.className = "detail-episode-duration";
            duration.textContent = `${anime.duration}m`;
            art.appendChild(duration);
        }

        const episodeTitle = document.createElement("span");
        episodeTitle.className = "detail-episode-title";
        episodeTitle.textContent = title;
        card.append(art, episodeTitle);
        list.appendChild(card);
    });

    section.hidden = list.querySelectorAll(".detail-episode-card").length === 0;
}

function renderCharacters(anime) {
    const edges = anime.raw?.characters?.edges || [];
    const section = document.getElementById("charactersSection");
    const grid = document.getElementById("characterGrid");
    if (!edges.length) {
        if (anime.idSource === "hanimu" && typeof getHanimuCharacters === "function") {
            getHanimuCharacters(anime).then((characters) => {
                if (!characters.length) return;
                grid.replaceChildren();
                characters.forEach((char) => {
                    const card = document.createElement("article");
                    card.className = "character-card";
                    const img = document.createElement("img");
                    img.className = "character-image";
                    img.src = char.picture || anime.coverImage?.medium || "";
                    img.alt = "";
                    img.loading = "lazy";
                    const info = document.createElement("div");
                    const name = document.createElement("span");
                    name.className = "character-card-name";
                    name.textContent = char.name || "Character";
                    const role = document.createElement("span");
                    role.className = "character-card-role";
                    role.textContent = char.role || "Character";
                    info.append(name, role);
                    card.append(img, info);
                    grid.appendChild(card);
                });
                const sourceLink = document.getElementById("charactersSource");
                if (sourceLink) sourceLink.hidden = true;
                section.hidden = false;
            }).catch(() => {});
        }
        return;
    }

    const fallback = anime.coverImage?.medium || "";
    grid.replaceChildren();
    edges.forEach((edge) => {
        const character = edge.node || {};
        const actor = (edge.voiceActors || [])[0] || null;
        const card = document.createElement("article");
        card.className = "character-card";

        const characterImage = document.createElement("img");
        characterImage.className = "character-image";
        characterImage.src = character.image?.medium || fallback;
        characterImage.alt = "";
        characterImage.loading = "lazy";

        const characterInfo = document.createElement("div");
        const characterName = document.createElement("span");
        characterName.className = "character-card-name";
        characterName.textContent = character.name?.full || "Character";
        const characterRole = document.createElement("span");
        characterRole.className = "character-card-role";
        characterRole.textContent = edge.role || "Character";
        characterInfo.append(characterName, characterRole);

        card.append(characterImage, characterInfo);
        if (actor) {
            const actorInfo = document.createElement("div");
            const actorName = document.createElement("span");
            actorName.className = "voice-actor-name";
            actorName.textContent = actor.name?.full || "Voice actor";
            const actorLanguage = document.createElement("span");
            actorLanguage.className = "voice-actor-language";
            actorLanguage.textContent = "Japanese";
            actorInfo.append(actorName, actorLanguage);

            const actorImage = document.createElement("img");
            actorImage.className = "voice-actor-image";
            actorImage.src = actor.image?.medium || fallback;
            actorImage.alt = "";
            actorImage.loading = "lazy";
            card.append(actorInfo, actorImage);
        } else {
            const noActor = document.createElement("span");
            noActor.className = "character-card-no-voice";
            noActor.textContent = "Voice actor unavailable";
            card.append(noActor);
        }
        grid.appendChild(card);
    });

    const id = anime.id;
    document.getElementById("charactersSource").href = `https://anilist.co/anime/${id}/characters`;
    section.hidden = false;
}

function makeRelatedCard(media, relationLabel = "Related") {
    const card = document.createElement("button");
    card.className = "related-card";
    card.type = "button";
    card.setAttribute("aria-label", `View details for ${media.title?.userPreferred || "related hentai"}`);

    const image = document.createElement("img");
    image.src = media.coverImage?.medium || "";
    image.alt = "";
    image.loading = "lazy";
    const info = document.createElement("span");
    const title = document.createElement("span");
    title.className = "related-card-title";
    title.textContent = media.title?.userPreferred || "Related hentai";
    const meta = document.createElement("span");
    meta.className = "related-card-meta";
    const relation = document.createElement("span");
    relation.textContent = relationLabel.replace(/_/g, " ").toLowerCase();
    const format = document.createElement("span");
    format.textContent = media.format || "Hentai";
    meta.append(relation, format);
    info.append(title, meta);
    const plus = document.createElement("span");
    plus.className = "related-card-open";
    plus.innerHTML = '<i class="fa-solid fa-plus" aria-hidden="true"></i>';
    card.append(image, info, plus);
    card.addEventListener("click", () => { window.location.href = makeDetailUrl(media.id); });
    return card;
}

function renderRelated(anime) {
    const edges = anime.raw?.relations?.edges || [];
    const mediaRows = edges.filter((edge) => edge.node?.type === "ANIME" && edge.node.id !== anime.id);
    if (!mediaRows.length) return;

    const list = document.getElementById("relatedList");
    list.replaceChildren(...mediaRows.map((edge) => makeRelatedCard(edge.node, edge.relationType || "Related")));
    document.getElementById("relatedSection").hidden = false;
}

function renderRecommendations(anime) {
    const recommendations = (anime.raw?.recommendations?.nodes || [])
        .map((node) => node.mediaRecommendation)
        .filter((media) => media?.type === "ANIME" && media.id !== anime.id &&
            (media.coverImage?.extraLarge || media.coverImage?.large || media.coverImage?.medium));
    if (!recommendations.length) return;

    const grid = document.getElementById("recommendationGrid");
    const visibleRecommendations = recommendations.slice(0, 8);
    grid.dataset.animeId = String(anime.id);

    const renderCards = (items) => {
        if (grid.dataset.animeId !== String(anime.id)) return;
        grid.replaceChildren(...items.map((media) => {
            const card = document.createElement("button");
            card.type = "button";
            card.className = "detail-recommendation-card";
            card.setAttribute("aria-label", `View details for ${media.title?.userPreferred || "recommended anime"}`);

            const poster = document.createElement("span");
            poster.className = "detail-recommendation-poster";
            const image = document.createElement("img");
            image.src = media.coverImage.extraLarge || media.coverImage.large || media.coverImage.medium;
            image.alt = "";
            image.loading = "lazy";
            image.decoding = "async";
            const imageFrame = document.createElement("span");
            imageFrame.className = "detail-recommendation-image-frame";
            imageFrame.appendChild(image);
            poster.appendChild(imageFrame);
            poster.insertAdjacentHTML("beforeend", window.AnimeCosmicCardMetadata?.renderImageBadges(media, {
                compact: window.matchMedia("(max-width: 600px)").matches
            }) || "");

            const title = document.createElement("span");
            title.className = "detail-recommendation-title";
            title.textContent = media.title?.userPreferred || "Recommended anime";
            card.append(poster, title);
            card.addEventListener("click", () => { window.location.href = makeDetailUrl(media.id); });
            return card;
        }));
        document.getElementById("recommendationsSection").hidden = false;
    };

    renderCards(visibleRecommendations);
    if (window.AnimeCosmicCardMetadata?.enrichMany) {
        window.AnimeCosmicCardMetadata.enrichMany(visibleRecommendations)
            .then(renderCards)
            .catch((error) => console.warn("Recommendation track badges could not be enriched:", error));
    }
}

function createFeedFallback(params) {
    const title = params.get("title") || "";
    if (!title) return null;

    const poster = params.get("poster") || "";
    const rawScore = Number(params.get("score")) || null;
    const averageScore = rawScore && rawScore <= 10 ? Math.round(rawScore * 10) : rawScore;
    const year = Number(params.get("year")) || null;
    const genres = (params.get("genres") || "").split(",").map((genre) => genre.trim()).filter(Boolean);
    const nativeTitle = "";
    return {
        id: params.get("sourceId") || "",
        idMal: Number(params.get("mal")) || null,
        idSource: params.get("source") || "anikoto",
        title: { english: title, romaji: title, native: nativeTitle },
        coverImage: { extraLarge: poster, large: poster, medium: poster },
        bannerImage: "",
        description: params.get("description") || "",
        averageScore,
        isAdult: params.get("adult") === "true",
        popularity: 0,
        trending: 0,
        episodes: Number(params.get("episodes")) || null,
        duration: null,
        format: params.get("format") || "ANIME",
        status: "UNKNOWN",
        season: null,
        seasonYear: year,
        genres,
        startDate: { year, month: null, day: null },
        endDate: null,
        raw: { title: { native: nativeTitle }, startDate: { year }, studios: { nodes: [] }, staff: { edges: [] } }
    };
}

function updateWatchListButton(anime) {
    const key = "voidanime-watch-list";
    const button = detailElements.list;
    const animeTitle = detailTitle(anime);
    const poster = anime.coverImage?.large || anime.coverImage?.medium || "";
    const itemMatchesAnime = (item) => {
        const stableId = item?.id && anime.id;
        return stableId
            ? String(item.id) === String(anime.id) && String(item.idSource || "anilist").toLowerCase() === String(anime.idSource || "anilist").toLowerCase()
            : String(item?.title || "").toLowerCase() === animeTitle.toLowerCase();
    };
    const readList = () => {
        try {
            const value = JSON.parse(localStorage.getItem(key) || "[]");
            return Array.isArray(value) ? value : [];
        } catch { return []; }
    };
    const renderButton = () => {
        const saved = readList().some(itemMatchesAnime);
        button.classList.toggle("is-saved", saved);
        button.setAttribute("aria-pressed", String(saved));
        button.innerHTML = saved
            ? '<i class="fa-solid fa-check" aria-hidden="true"></i> Added to List'
            : '<i class="fa-solid fa-plus" aria-hidden="true"></i> Add to List';
    };
    renderButton();
    button.addEventListener("click", () => {
        try {
            const list = readList();
            const existingItem = list.find(itemMatchesAnime);
            const exists = Boolean(existingItem);
            const addedItem = exists ? null : {
                id: anime.id,
                idSource: anime.idSource || "anilist",
                title: animeTitle,
                poster,
                score: anime.averageScore ? (anime.averageScore / 10).toFixed(1) : "N/A",
                year: anime.seasonYear || anime.raw?.startDate?.year || "",
                format: anime.format || "",
                episodes: anime.episodes || 0,
                genres: anime.genres || [],
                status: "planned",
                progress: 0,
                addedAt: Date.now()
            };
            const next = exists ? list.filter((item) => !itemMatchesAnime(item)) : [...list, addedItem];
            localStorage.setItem(key, JSON.stringify(next));
            renderButton();
        } catch {
            detailElements.state.textContent = "Your browser could not save this list item.";
            detailElements.state.classList.add("is-error");
            detailElements.state.hidden = false;
        }
    });
    window.addEventListener("storage", (event) => {
        if (event.key === key) renderButton();
    });
}

function renderAnimeDetails(anime) {
    const title = detailTitle(anime);
    const raw = anime.raw || {};
    const poster = anime.coverImage?.extraLarge || anime.coverImage?.large || anime.coverImage?.medium || "";
    const banner = anime.bannerImage || poster;
    const safeBanner = banner.replace(/["\\\n\r]/g, "");
    const year = anime.seasonYear || raw.startDate?.year || "—";
    const score = anime.averageScore ? `${anime.averageScore} / 100` : "Score unavailable";

    document.title = `${title} | HentaiCosmic`;
    detailElements.title.textContent = title;
    detailElements.breadcrumb.textContent = title;
    detailElements.format.textContent = `${anime.format || "Hentai"}${year !== "—" ? ` • ${year}` : ""}`;
    detailElements.poster.src = poster;
    detailElements.poster.alt = `${title} poster`;
    detailElements.hero.style.setProperty("--detail-banner", banner ? `url("${safeBanner}")` : "none");

    const description = detailDescriptionText(anime.description);
    detailElements.description.textContent = description;
    if (description.length > 360) {
        detailElements.description.classList.add("is-clamped");
        detailElements.descriptionToggle.hidden = false;
        detailElements.descriptionToggle.addEventListener("click", () => {
            const expanded = detailElements.description.classList.toggle("is-clamped") === false;
            detailElements.descriptionToggle.textContent = expanded ? "Read less" : "Read more";
        });
    }

    const qualityHeight = anime.hanimuInfo?.officialHeight || anime.hanimuInfo?.height || 0;
    const qualityLabel = qualityHeight ? `${qualityHeight}p` : "HD";
    const hanimuExtra = anime.hanimuInfo
        ? (anime.hanimuInfo.censored ? "Censored" : "Uncensored")
        : score;

    detailElements.badges.replaceChildren();
    detailElements.badges.append(
        createDetailBadge(anime.isAdult ? "18+" : "PG-13", "detail-badge-rating"),
        createDetailBadge(qualityLabel),
        createDetailBadge(anime.episodes ? `${anime.episodes} EP` : "Episodes TBA"),
        createDetailBadge(hanimuExtra, "detail-badge-score")
    );

    detailElements.genres.replaceChildren();
    (anime.genres || []).slice(0, 6).forEach((genre) => {
        const tag = document.createElement("span");
        tag.className = "detail-genre-tag";
        tag.textContent = genre;
        detailElements.genres.appendChild(tag);
    });

    detailElements.watch.addEventListener("click", () => { window.location.href = makeWatchUrl(anime); });
    updateWatchListButton(anime);
    renderDetailFacts(anime);
    renderEpisodes(anime);
    renderCharacters(anime);
    renderTrailer(anime);
    renderRelated(anime);
    renderRecommendations(anime);
}

async function loadAnimeDetails() {
    const params = new URLSearchParams(window.location.search);
    const id = params.get("id");
    const malId = params.get("mal");
    const requestedSource = String(params.get("source") || "anilist").toLowerCase();
    const source = requestedSource === "hentaidb" ? "hanimu" : requestedSource;
    const requestedTitle = params.get("title") || "";
    const validAniListId = /^\d+$/.test(id || "");
    const validMalId = /^\d+$/.test(malId || "");

    const validHanimuSlug = /^[A-Za-z0-9_-]{1,180}$/.test(id || "");
    if (source === "hanimu" ? !validHanimuSlug : source !== "anikoto" && !validAniListId && !validMalId) {
        detailElements.title.textContent = "Anime not found";
        detailElements.description.textContent = "Open a title from the catalog to see its details.";
        detailElements.state.textContent = "No anime ID was provided.";
        detailElements.state.classList.add("is-error");
        return;
    }

    try {
        let anime = null;
        if (source === "hanimu") {
            anime = await getHanimuAnimeDetail(id);
            if (!anime && requestedTitle) {
                const result = await searchAnime(requestedTitle);
                const normalize = (value) => String(value || "").normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
                const requested = normalize(requestedTitle);
                anime = result.media?.find((candidate) => [candidate.title?.english, candidate.title?.romaji, candidate.title?.native]
                    .some((title) => normalize(title) === requested)) || null;
            }
        } else if (source === "anikoto") {
            if (validMalId) {
                try { anime = await getAnimeDetailByMalId(malId); }
                catch (error) { console.warn("AniList MAL lookup failed for latest anime:", error.message); }
            }
            if (!anime && requestedTitle) {
                try {
                    const searchResult = await searchAnime(requestedTitle);
                    const matchesTitle = (candidate) => {
                        const normalize = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
                        const target = normalize(requestedTitle);
                        return [candidate.title?.english, candidate.title?.romaji, candidate.title?.native]
                            .some((candidateTitle) => normalize(candidateTitle) === target);
                    };
                    const match = searchResult.media?.find(matchesTitle) || searchResult.media?.[0];
                    if (match?.id) anime = await getAnimeDetailById(match.id);
                } catch (error) { console.warn("AniList title lookup failed for latest anime:", error.message); }
            }
            if (!anime) anime = createFeedFallback(params);
        } else if (validAniListId) {
            anime = await getAnimeDetailById(id);
        } else if (validMalId) {
            anime = await getAnimeDetailByMalId(malId);
        }
        if (!anime) throw new Error("This anime could not be found.");
        renderAnimeDetails(anime);
        detailElements.state.hidden = true;
    } catch (error) {
        console.error("Anime detail error:", error);
        detailElements.title.textContent = "Anime details unavailable";
        detailElements.breadcrumb.textContent = "Unavailable";
        detailElements.description.textContent = "We could not load this anime right now. Please go back and try again.";
        detailElements.state.textContent = error.message || "Anime details could not be loaded.";
        detailElements.state.classList.add("is-error");
    }
}

loadAnimeDetails();
