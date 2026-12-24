const characterProfile = document.getElementById("characterProfile");
const appearanceGrid = document.getElementById("appearanceGrid");
const appearanceCount = document.getElementById("appearanceCount");
const appearanceEmpty = document.getElementById("appearanceEmpty");
const appearancePagination = document.getElementById("appearancePagination");
const appearancePrevious = document.getElementById("appearancePrevious");
const appearanceNext = document.getElementById("appearanceNext");
const appearancePageLabel = document.getElementById("appearancePageLabel");
const characterId = Number(new URLSearchParams(window.location.search).get("id"));
const appearancePageSize = 24;

let currentAppearancePage = 1;
let currentRequestId = 0;
let currentCharacter = null;

function formatCharacterDate(value) {
    const year = Number(value?.year) || 0;
    const month = Number(value?.month) || 0;
    const day = Number(value?.day) || 0;
    if (!year && !month && !day) return "Unknown";
    const date = new Date(year || 2000, Math.max(0, month - 1), Math.max(1, day));
    const parts = [];
    if (month) parts.push(new Intl.DateTimeFormat(undefined, { month: "long" }).format(date));
    if (day) parts.push(String(day));
    if (year) parts.push(String(year));
    return parts.join(" ");
}

function cleanCharacterDescription(value) {
    return String(value || "")
        .replace(/<br\s*\/?\s*>/gi, "\n")
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .replace(/(^|\n)\s{0,3}#{1,6}\s*/g, "$1")
        .replace(/\*{1,3}([^*]+)\*{1,3}/g, "$1")
        .replace(/_{1,3}([^_]+)_{1,3}/g, "$1")
        .trim();
}

function appendCharacterFact(list, label, value) {
    if (!value) return;
    const item = document.createElement("div");
    item.className = "character-fact";
    const term = document.createElement("dt");
    term.textContent = `${label}:`;
    const description = document.createElement("dd");
    description.textContent = String(value);
    item.append(term, description);
    list.appendChild(item);
}

function renderCharacterProfile(character) {
    currentCharacter = character;
    const portrait = document.createElement("div");
    portrait.className = "character-portrait";
    const portraitUrl = character.image?.large || character.image?.medium;
    if (portraitUrl) {
        const image = document.createElement("img");
        image.src = portraitUrl;
        image.alt = character.name?.full || "Character portrait";
        image.fetchPriority = "high";
        portrait.appendChild(image);
    } else {
        const placeholder = document.createElement("span");
        placeholder.className = "character-portrait-placeholder";
        placeholder.innerHTML = '<i class="fa-regular fa-user" aria-hidden="true"></i>';
        portrait.appendChild(placeholder);
    }

    const info = document.createElement("div");
    info.className = "character-info";
    const titleRow = document.createElement("div");
    titleRow.className = "character-title-row";
    const title = document.createElement("h1");
    title.textContent = character.name?.full || character.name?.alternative?.[0] || "Unknown character";
    const favourites = document.createElement("span");
    favourites.className = "character-favourites";
    favourites.innerHTML = '<i class="fa-solid fa-heart" aria-hidden="true"></i>';
    favourites.append(document.createTextNode(` ${new Intl.NumberFormat().format(character.favourites || 0)}`));
    titleRow.append(title, favourites);

    const aliases = document.createElement("p");
    aliases.className = "character-aliases";
    const aliasNames = [character.name?.native, ...(character.name?.alternative || [])].filter(Boolean);
    if (aliasNames.length) {
        const label = document.createElement("strong");
        label.textContent = "Also known as:";
        aliases.append(label, document.createTextNode(aliasNames.join(", ")));
    } else {
        aliases.hidden = true;
    }

    const facts = document.createElement("dl");
    facts.className = "character-facts";
    appendCharacterFact(facts, "Birthday", formatCharacterDate(character.dateOfBirth));
    appendCharacterFact(facts, "Age", character.age);
    appendCharacterFact(facts, "Gender", character.gender);
    appendCharacterFact(facts, "Blood type", character.bloodType);

    const description = document.createElement("div");
    description.className = "character-description";
    const descriptionText = cleanCharacterDescription(character.description);
    const paragraphs = descriptionText.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
    if (paragraphs.length) {
        paragraphs.forEach((paragraphText) => {
            const paragraph = document.createElement("p");
            paragraph.textContent = paragraphText;
            description.appendChild(paragraph);
        });
    } else {
        const paragraph = document.createElement("p");
        paragraph.textContent = "No character description is available yet.";
        description.appendChild(paragraph);
    }

    const source = document.createElement("a");
    source.className = "character-source-link";
    source.href = character.siteUrl;
    source.target = "_blank";
    source.rel = "noopener noreferrer";
    source.innerHTML = 'View character source <i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i>';
    info.append(titleRow, aliases, facts, description, source);
    characterProfile.replaceChildren(portrait, info);
    characterProfile.setAttribute("aria-busy", "false");
    document.title = `${title.textContent} | HentaiCosmic`;
}

function makeAnimeAppearanceCard(appearance) {
    const anime = appearance.anime;
    const titleText = anime.title?.english || anime.title?.userPreferred || anime.title?.romaji || "Unknown hentai";
    const link = document.createElement("a");
    link.className = "character-anime-card";
    const detailsUrl = new URL("anime.html", window.location.href);
    detailsUrl.searchParams.set("id", String(anime.id));
    detailsUrl.searchParams.set("source", String(anime.idSource || "anilist").toLowerCase());
    if (anime.idMal) detailsUrl.searchParams.set("mal", String(anime.idMal));
    detailsUrl.searchParams.set("title", titleText);
    link.href = detailsUrl.href;
    link.setAttribute("aria-label", `${titleText}${appearance.role ? `, ${appearance.role} role` : ""}`);

    const art = document.createElement("div");
    art.className = "character-anime-art";
    const poster = anime.coverImage?.extraLarge || anime.coverImage?.large || anime.coverImage?.medium;
    if (poster) {
        const image = document.createElement("img");
        image.src = poster;
        image.alt = titleText;
        image.loading = "lazy";
        art.appendChild(image);
    }
    if (anime.averageScore) {
        const score = document.createElement("span");
        score.className = "character-anime-score";
        score.textContent = `★ ${(anime.averageScore / 10).toFixed(1)}`;
        art.appendChild(score);
    }
    if (appearance.role) {
        const role = document.createElement("span");
        role.className = "character-anime-role";
        role.textContent = appearance.role.toLowerCase();
        art.appendChild(role);
    }

    const title = document.createElement("span");
    title.className = "character-anime-title";
    title.textContent = titleText;
    const meta = document.createElement("span");
    meta.className = "character-anime-meta";
    meta.textContent = [anime.format, anime.seasonYear || anime.startDate?.year].filter(Boolean).join(" · ");
    link.append(art, title, meta);
    return link;
}

function showAppearanceLoading() {
    appearanceGrid.setAttribute("aria-busy", "true");
    appearanceEmpty.hidden = true;
    appearanceGrid.replaceChildren();
    const loader = document.createElement("div");
    loader.className = "character-appearance-loading";
    loader.setAttribute("role", "status");
    loader.setAttribute("aria-label", "Loading hentai appearances");
    loader.innerHTML = '<span class="schedule-spinner" aria-hidden="true"><span></span><span></span><span></span></span>';
    appearanceGrid.appendChild(loader);
    appearanceCount.textContent = "Loading hentai appearances…";
}

function showCharacterError(title, message) {
    characterProfile.setAttribute("aria-busy", "false");
    const error = document.createElement("div");
    error.className = "character-error";
    const heading = document.createElement("strong");
    heading.textContent = title;
    const detail = document.createElement("span");
    detail.textContent = message;
    error.append(heading, detail);
    characterProfile.replaceChildren(error);
    appearanceGrid.replaceChildren();
    appearanceGrid.setAttribute("aria-busy", "false");
    appearanceCount.textContent = "Hentai appearances unavailable";
}

function renderAppearances(appearances, pageInfo, page) {
    appearanceGrid.replaceChildren(...appearances.map(makeAnimeAppearanceCard));
    appearanceGrid.setAttribute("aria-busy", "false");
    appearanceCount.textContent = `${appearances.length} hentai ${appearances.length === 1 ? "appearance" : "appearances"} on this page`;
    appearanceEmpty.hidden = appearances.length > 0;
    appearanceEmpty.textContent = "No hentai appearances are listed for this character.";
    appearancePageLabel.textContent = `Page ${page}`;
    appearancePagination.hidden = Boolean(page <= 1 && !pageInfo?.hasNextPage);
    appearancePrevious.disabled = page <= 1;
    appearanceNext.disabled = !pageInfo?.hasNextPage;
}

async function loadCharacterPage(page = 1) {
    if (!Number.isInteger(characterId) || characterId <= 0) {
        showCharacterError("Character not found", "Open a character from Search to view its profile.");
        return;
    }
    const requestId = ++currentRequestId;
    currentAppearancePage = Math.max(1, page);
    appearancePagination.hidden = true;
    showAppearanceLoading();
    try {
        const result = await getAniListCharacterDetails(characterId, currentAppearancePage, appearancePageSize);
        if (requestId !== currentRequestId) return;
        if (!result?.character) {
            showCharacterError("Character not found", "AniList does not have a profile for this character ID.");
            return;
        }
        if (!currentCharacter || currentCharacter.id !== result.character.id) renderCharacterProfile(result.character);
        renderAppearances(result.appearances, result.pageInfo, currentAppearancePage);
    } catch (error) {
        if (requestId !== currentRequestId) return;
        console.warn("Character profile could not be loaded:", error);
        if (!currentCharacter) {
            showCharacterError("Character profile unavailable", "Please try again in a moment.");
        } else {
            appearanceGrid.replaceChildren();
            appearanceGrid.setAttribute("aria-busy", "false");
            appearanceEmpty.hidden = false;
            appearanceEmpty.textContent = "Hentai appearances could not be loaded. Please try again.";
            appearanceCount.textContent = "Hentai appearances unavailable";
        }
    }
}

appearancePrevious.addEventListener("click", () => {
    if (currentAppearancePage > 1) loadCharacterPage(currentAppearancePage - 1);
});
appearanceNext.addEventListener("click", () => {
    if (!appearanceNext.disabled) loadCharacterPage(currentAppearancePage + 1);
});

loadCharacterPage(1);
