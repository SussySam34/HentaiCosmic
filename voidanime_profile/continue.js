const toast = document.querySelector("#toast");
let toastTimer;

function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 2600);
}

const continueItemsContainer = document.querySelector("#continue-items");
const continueEmptyState = document.querySelector("#continue-empty");
const clearContinueButton = document.querySelector("#clear-continue");

function readContinueItems() {
    try {
        const key = "voidanime-continue-watching";
        const storedItems = JSON.parse(localStorage.getItem(key) || "[]");
        if (!Array.isArray(storedItems)) return [];
        const items = storedItems.filter((item) => {
            if (!item || typeof item !== "object") return false;
            const title = String(item.title || "").trim();
            if (!title || /^anime(?: details unavailable|\s+\d+)$/i.test(title)) return false;
            const position = Math.max(0, Number(item.positionSeconds) || 0);
            return position > 0 || item.readyAfterCompletion === true;
        });
        if (items.length !== storedItems.length) localStorage.setItem(key, JSON.stringify(items));
        return items.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
    } catch {
        return [];
    }
}

function formatPlaybackTime(value) {
    const seconds = Math.max(0, Math.floor(Number(value) || 0));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainder = seconds % 60;
    return hours
        ? hours + ":" + String(minutes).padStart(2, "0") + ":" + String(remainder).padStart(2, "0")
        : minutes + ":" + String(remainder).padStart(2, "0");
}

function continueWatchUrl(item) {
    const requestedSource = String(item.idSource || (item.malId ? "mal" : "anilist")).toLowerCase();
    const normalizedSource = requestedSource === "hentaidb" ? "hanimu" : requestedSource;
    const source = ["mal", "anikoto", "hanimu"].includes(normalizedSource) ? normalizedSource : "anilist";
    const id = String(item.id || (source === "mal" ? item.malId : "") || item.anilistId || item.malId || "").trim();
    const episode = Math.max(1, Math.floor(Number(item.episode) || 1));
    const url = id && id !== "unknown"
        ? new URL("/watch" + (source === "anilist" ? "" : "/" + encodeURIComponent(source)) + "/" + encodeURIComponent(id) + "/" + episode, window.location.origin)
        : new URL("../videotest1/watch.html", window.location.href);

    if (id && id !== "unknown" && source === "mal") url.searchParams.set("mal", String(item.malId || id));
    if (source === "anilist" && item.malId) url.searchParams.set("mal", String(item.malId));
    url.searchParams.set("title", String(item.title || ""));
    if (item.poster) url.searchParams.set("poster", String(item.poster));
    if (Number(item.episodes) > 0) url.searchParams.set("episodes", String(item.episodes));
    url.searchParams.set("episode", String(episode));
    if (source !== "anilist") url.searchParams.set("idSource", source);
    if (id && id !== "unknown") url.searchParams.set("id", id);
    return url.toString();
}

function renderContinueItems() {
    const items = readContinueItems();
    continueItemsContainer.replaceChildren(...items.map((item) => {
        const episode = Math.max(1, Math.floor(Number(item.episode) || 1));
        const positionSeconds = Math.max(0, Number(item.positionSeconds) || 0);
        const durationSeconds = Math.max(0, Number(item.durationSeconds) || 0);
        const progressValue = Number(item.progress);
        const percentage = durationSeconds > 0
            ? Math.max(0, Math.min(100, positionSeconds / durationSeconds * 100))
            : Math.max(0, Math.min(100, (Number.isFinite(progressValue) ? progressValue : 0) * 100));
        const card = document.createElement("a");
        card.className = "continue-card";
        card.href = continueWatchUrl(item);
        card.setAttribute("aria-label", "Continue " + item.title + ", episode " + episode);

        const poster = document.createElement("span");
        poster.className = "continue-poster";
        poster.setAttribute("aria-hidden", "true");
        const showPosterFallback = () => {
            const icon = document.createElement("i");
            icon.className = "fa-solid fa-clapperboard";
            icon.setAttribute("aria-hidden", "true");
            poster.replaceChildren(icon);
        };
        if (item.poster) {
            const image = document.createElement("img");
            image.src = String(item.poster);
            image.alt = "";
            image.loading = "lazy";
            image.decoding = "async";
            image.addEventListener("error", showPosterFallback, { once: true });
            poster.append(image);
        } else {
            showPosterFallback();
        }

        const copy = document.createElement("div");
        copy.className = "continue-copy";
        const title = document.createElement("strong");
        title.textContent = String(item.title);
        const episodeLabel = document.createElement("span");
        episodeLabel.textContent = "Episode " + episode;

        const progress = document.createElement("div");
        progress.className = "continue-progress";
        progress.setAttribute("role", "progressbar");
        progress.setAttribute("aria-label", "Episode playback progress");
        progress.setAttribute("aria-valuemin", "0");
        progress.setAttribute("aria-valuemax", "100");
        progress.setAttribute("aria-valuenow", String(Math.round(percentage)));
        const progressFill = document.createElement("i");
        progressFill.style.width = percentage + "%";
        progress.append(progressFill);

        const position = document.createElement("div");
        position.className = "continue-position";
        if (durationSeconds > 0) {
            position.textContent = "Last position " + formatPlaybackTime(positionSeconds) + " / " + formatPlaybackTime(durationSeconds);
        } else if (positionSeconds > 0) {
            position.textContent = "Last position " + formatPlaybackTime(positionSeconds);
        } else {
            position.textContent = "Ready to continue";
        }
        copy.append(title, episodeLabel, progress, position);
        card.append(poster, copy);
        return card;
    }));
    continueEmptyState.hidden = items.length > 0;
    clearContinueButton.hidden = items.length === 0;
}

clearContinueButton.addEventListener("click", () => {
    try {
        localStorage.removeItem("voidanime-continue-watching");
        renderContinueItems();
        showToast("Continue-watching list cleared on this device.");
    } catch {
        showToast("The continue-watching list could not be cleared.");
    }
});
window.addEventListener("storage", (event) => {
    if (event.key === "voidanime-continue-watching") renderContinueItems();
});
renderContinueItems();
