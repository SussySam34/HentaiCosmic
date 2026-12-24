const toast = document.querySelector("#toast");
let toastTimer;

const watchlist = [];
const exampleWatchlistTitles = new Set(["sono bisque doll wa koi wo suru", "the apothecary diaries season 3"]);
let activeWatchStatus = "all";

function isExampleWatchlistTitle(title) {
    return exampleWatchlistTitles.has(normalizedAnimeTitle(title));
}

function restorePlayerSavedList() {
    try {
        const savedItems = JSON.parse(localStorage.getItem("voidanime-watch-list") || "[]");
        for (let index = watchlist.length - 1; index >= 0; index -= 1) {
            if (watchlist[index]._playerSaved) watchlist.splice(index, 1);
        }
        if (!Array.isArray(savedItems)) return;
        const retainedItems = savedItems.filter((item) => !isExampleWatchlistTitle(item?.title));
        if (retainedItems.length !== savedItems.length) {
            localStorage.setItem("voidanime-watch-list", JSON.stringify(retainedItems));
        }
        retainedItems.forEach((item) => {
            if (!item?.title || watchlist.some((entry) => entry.title.toLowerCase() === String(item.title).toLowerCase())) return;
            watchlist.push({
                _playerSaved: true,
                title: String(item.title),
                genres: Array.isArray(item.genres) ? item.genres : [],
                status: ["watching", "on-hold", "planned", "dropped", "watched"].includes(item.status) ? item.status : "planned",
                episodes: Number(item.episodes) || 0,
                progress: Number(item.progress) || 0,
                rating: Number.parseFloat(item.rating ?? item.score) || 0,
                malScore: Number(item.malScore) || 0,
                season: item.season || "",
                year: Number(item.year) || "",
                type: item.format || "",
                language: item.language || "Sub & Dub",
                source: item.source || "",
                id: item.id || "",
                idSource: item.idSource || "anilist",
                malId: Number(item.malId) || null,
                anilistId: Number(item.anilistId) || null,
                anilistStatus: item.anilistStatus || "",
                anilistStartedAt: item.anilistStartedAt || "",
                anilistCompletedAt: item.anilistCompletedAt || "",
                poster: item.poster || "",
                resumeEpisode: Number(item.resumeEpisode) || 0,
                resumeTimeSeconds: Number(item.resumeTimeSeconds) || 0
            });
        });
    } catch { /* Player-saved titles are optional in this browser. */ }
}

function showToast(message) {
    toast.textContent = message;
    toast.classList.add("visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 2600);
}

document.querySelectorAll(".tab").forEach((tab) => tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((item) => {
        const active = item === tab;
        item.classList.toggle("active", active);
        item.setAttribute("aria-selected", String(active));
        item.tabIndex = active ? 0 : -1;
    });
    document.querySelector(".panel-stack")?.classList.toggle("cards-tab-active", tab.dataset.tab === "watchlist-panel");
    document.querySelectorAll(".tab-panel").forEach((panel) => {
        panel.hidden = panel.id !== tab.dataset.tab;
    });
}));
document.querySelectorAll("[data-open-tab]").forEach((button) => button.addEventListener("click", () => {
    document.querySelector(`[data-tab="${button.dataset.openTab}"]`)?.click();
}));
const requestedTab = new URLSearchParams(window.location.search).get("tab");
if (requestedTab === "continue") window.location.replace("continue.html");
if (requestedTab === "watchlist") document.querySelector("#tab-watchlist")?.click();
function watchlistDetailUrl(anime) {
    const url = new URL("../home/anime.html", window.location.href);
    const requestedSource = String(anime.idSource || (anime.malId ? "mal" : "anilist")).toLowerCase();
    const source = requestedSource === "hentaidb" ? "hanimu" : requestedSource;
    const malId = Number(anime.malId || (source === "mal" ? anime.id : 0));
    const anilistId = Number(anime.anilistId || (source === "anilist" ? anime.id : 0));
    const anikoto = source === "anikoto";

    if (source === "hanimu" && /^[A-Za-z0-9_-]{1,180}$/.test(String(anime.id || ""))) {
        url.searchParams.set("source", "hanimu");
        url.searchParams.set("id", String(anime.id));
    } else if (anilistId > 0) {
        url.searchParams.set("source", "anilist");
        url.searchParams.set("id", String(anilistId));
        if (malId > 0) url.searchParams.set("mal", String(malId));
    } else if (malId > 0) {
        url.searchParams.set("source", "anikoto");
        url.searchParams.set("mal", String(malId));
    } else if (anikoto) {
        url.searchParams.set("source", "anikoto");
        url.searchParams.set("sourceId", String(anime.id || ""));
        url.searchParams.set("poster", String(anime.poster || ""));
        url.searchParams.set("description", String(anime.description || anime.synopsis || ""));
        url.searchParams.set("format", String(anime.type || anime.format || "Anime"));
        url.searchParams.set("year", String(anime.year || ""));
        url.searchParams.set("episodes", String(anime.episodes || ""));
        url.searchParams.set("score", String(anime.rating || ""));
        url.searchParams.set("genres", Array.isArray(anime.genres) ? anime.genres.join(",") : "");
        url.searchParams.set("adult", "false");
    } else if (/^\d+$/.test(String(anime.id || ""))) {
        url.searchParams.set("source", "anilist");
        url.searchParams.set("id", String(anime.id));
    } else {
        url.searchParams.set("source", "anikoto");
        url.searchParams.set("title", String(anime.title || ""));
    }

    url.searchParams.set("title", String(anime.title || ""));
    return url.toString();
}

let hanimuCatalogForWatchlist = null;
let hanimuCatalogLoaded = false;

function matchWatchlistItemOnHanimu(item) {
    if (!hanimuCatalogForWatchlist || typeof findHanimuAnimeMatch !== "function") return null;
    if (String(item?.idSource || "").toLowerCase() === "hanimu" && item?.id) {
        try {
            const indexes = typeof getHanimuIndexes === "function" ? getHanimuIndexes(hanimuCatalogForWatchlist) : null;
            const row = indexes?.bySlug?.get(String(item.id));
            if (row && typeof getHanimuAnimeForGroup === "function") {
                const bySlug = getHanimuAnimeForGroup(row.series?.slug || `video:${row.slug}`, hanimuCatalogForWatchlist);
                if (bySlug) return bySlug;
            }
        } catch { /* Fall back to title matching. */ }
    }
    return findHanimuAnimeMatch({ title: item?.title || "" }, hanimuCatalogForWatchlist);
}

function renderWatchlist() {
    const container = document.querySelector("#watchlist-items");
    const emptyEl = document.querySelector("#watchlist-empty");
    const totalEl = document.querySelector("#watchlist-total");

    if (!hanimuCatalogLoaded && typeof loadHanimuCatalog === "function") {
        container.replaceChildren();
        if (emptyEl) {
            emptyEl.textContent = "Checking Hanimu availability…";
            emptyEl.hidden = false;
        }
        if (totalEl) totalEl.textContent = "0 titles";
        return;
    }

    const items = watchlist
        .filter((anime) => !activeWatchStatus || activeWatchStatus === "all" || anime.status === activeWatchStatus)
        .map((anime) => {
            if (!hanimuCatalogLoaded) return anime;
            const matched = matchWatchlistItemOnHanimu(anime);
            if (!matched) return null;
            return {
                ...anime,
                id: matched.id || anime.id,
                idSource: "hanimu",
                poster: anime.poster || matched.coverImage?.large || matched.coverImage?.medium || ""
            };
        })
        .filter(Boolean);

    container.replaceChildren(...items.map((anime) => {
        const article = document.createElement("a");
        article.className = "watchlist-item";
        article.href = watchlistDetailUrl(anime);
        article.setAttribute("aria-label", "View details for " + anime.title);
        const statusLabel = { watching: "Watching", "on-hold": "On-Hold", planned: "Planned", dropped: "Dropped", watched: "Watched" }[anime.status];
        const cover = document.createElement("span");
        cover.className = "watchlist-cover";
        cover.setAttribute("aria-hidden", "true");
        const showCoverFallback = () => {
            const icon = document.createElement("i");
            icon.className = "fa-solid fa-clapperboard";
            icon.setAttribute("aria-hidden", "true");
            cover.replaceChildren(icon);
        };
        if (anime.poster) {
            const image = document.createElement("img");
            image.src = anime.poster;
            image.alt = "";
            image.loading = "lazy";
            image.decoding = "async";
            image.addEventListener("error", showCoverFallback, { once: true });
            cover.append(image);
        } else {
            showCoverFallback();
        }

        const shownRating = Number(anime.malScore) > 0 ? Number(anime.malScore) : Number(anime.rating) || 0;
        if (shownRating > 0) {
            const score = document.createElement("span");
            score.className = "watchlist-score";
            const star = document.createElement("i");
            star.className = "fa-solid fa-star";
            star.setAttribute("aria-hidden", "true");
            score.append(star, document.createTextNode(" " + shownRating.toFixed(1)));
            cover.append(score);
        }

        const copy = document.createElement("div");
        copy.className = "watchlist-copy";
        const title = document.createElement("strong");
        title.textContent = anime.title;
        const typeAndYear = [anime.type || anime.format, anime.year].filter(Boolean).join(" · ");
        const meta = document.createElement("span");
        meta.className = "watch-meta";
        meta.textContent = typeAndYear;
        meta.hidden = !typeAndYear;
        const synopsis = document.createElement("p");
        synopsis.className = "watchlist-synopsis";
        const description = String(anime.description || anime.synopsis || anime.summary || "")
            .replace(/<[^>]*>/g, " ")
            .replace(/&nbsp;/gi, " ")
            .replace(/&amp;/gi, "&")
            .replace(/\s+/g, " ")
            .trim();
        synopsis.textContent = description || (Array.isArray(anime.genres) && anime.genres.length
            ? anime.genres.join(" · ")
            : "Your hentai, saved to your list.");
        const footer = document.createElement("div");
        footer.className = "watchlist-card-footer";
        const progress = document.createElement("span");
        progress.textContent = Number(anime.episodes) > 0
            ? (Number(anime.progress) || 0) + " / " + Number(anime.episodes) + " episodes"
            : (Number(anime.progress) || 0) + " episodes watched";
        const status = document.createElement("span");
        status.className = "watch-status status-" + anime.status;
        status.textContent = statusLabel;
        footer.append(progress, status);
        copy.append(title, meta, synopsis, footer);
        article.append(cover, copy);
        return article;
    }));
    if (emptyEl) {
        emptyEl.textContent = "Empty";
        emptyEl.hidden = items.length > 0;
    }
    if (totalEl) totalEl.textContent = `${items.length} ${items.length === 1 ? "title" : "titles"}`;
}

document.querySelectorAll("[data-status]").forEach((button) => button.addEventListener("click", () => {
    activeWatchStatus = button.dataset.status;
    document.querySelectorAll("[data-status]").forEach((item) => {
        const active = item === button;
        item.classList.toggle("active", active);
        item.setAttribute("aria-pressed", String(active));
    });
    renderWatchlist();
}));
// Individual notifications can still be marked read by opening them.
document.querySelectorAll(".notification-item").forEach((item) => item.addEventListener("click", () => {
    item.classList.remove("unread");
    item.querySelector(".unread-dot").removeAttribute("aria-label");
}));

function renderLocalProfile() {
    const nameEl = document.querySelector("#mal-profile-name");
    const metaEl = document.querySelector("#mal-profile-meta");
    const linkEl = document.querySelector("#mal-profile-link");
    const meterEl = document.querySelector("#mal-profile-meter");

    let account = null;
    try {
        account = JSON.parse(localStorage.getItem("hentaicosmic-account") || "null");
    } catch { /* Ignore unreadable localStorage entry. */ }

    const accountName = account && typeof account.name === "string" ? account.name.trim() : "";
    if (nameEl) nameEl.textContent = accountName || "Your Profile";
    if (linkEl) linkEl.textContent = accountName ? "Change Name" : "Set Name";

    if (metaEl) {
        const facts = [];
        if (account?.createdAt) {
            const d = new Date(account.createdAt);
            if (!Number.isNaN(d.getTime())) {
                facts.push("Joined " + new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format(d));
            }
        }
        facts.push("Saved locally in this browser");
        metaEl.textContent = facts.join(" · ");
    }

    let list = [];
    try {
        const parsed = JSON.parse(localStorage.getItem("voidanime-watch-list") || "[]");
        if (Array.isArray(parsed)) list = parsed;
    } catch { /* Ignore unreadable list. */ }

    const counts = { watching: 0, completed: 0, on_hold: 0, dropped: 0, plan_to_watch: 0 };
    let totalEpisodes = 0;
    let scoreSum = 0;
    let scoreCount = 0;

    list.forEach((item) => {
        const s = String(item?.status || "planned").toLowerCase();
        if (s === "watching") counts.watching += 1;
        else if (s === "watched" || s === "completed") counts.completed += 1;
        else if (s === "on-hold" || s === "on_hold") counts.on_hold += 1;
        else if (s === "dropped") counts.dropped += 1;
        else counts.plan_to_watch += 1;

        totalEpisodes += Math.max(0, Number(item?.progress) || 0);
        const sc = Number(item?.rating || item?.malScore || item?.score);
        if (Number.isFinite(sc) && sc > 0) {
            scoreSum += sc;
            scoreCount += 1;
        }
    });

    const total = list.length;
    const meanScore = scoreCount ? (scoreSum / scoreCount) : 0;
    const daysWatched = (totalEpisodes * 24) / (60 * 24);

    const setStat = (id, text) => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
    };
    setStat("mal-days-watched", daysWatched.toFixed(1));
    setStat("mal-mean-score", meanScore.toFixed(2));
    setStat("mal-stat-watching", counts.watching.toLocaleString());
    setStat("mal-stat-completed", counts.completed.toLocaleString());
    setStat("mal-stat-on-hold", counts.on_hold.toLocaleString());
    setStat("mal-stat-dropped", counts.dropped.toLocaleString());
    setStat("mal-stat-planned", counts.plan_to_watch.toLocaleString());
    setStat("mal-stat-total", total.toLocaleString());
    setStat("mal-stat-rewatched", "0");
    setStat("mal-stat-episodes", totalEpisodes.toLocaleString());

    if (meterEl) {
        meterEl.querySelectorAll("[data-mal-meter]").forEach((segment) => {
            const count = counts[segment.dataset.malMeter] || 0;
            segment.style.width = total ? (count / total * 100) + "%" : "0%";
        });
    }
}

document.querySelector("#mal-profile-refresh")?.addEventListener("click", renderLocalProfile);
renderLocalProfile();

(() => {
    const WATCHLIST_KEY = "voidanime-watch-list";
    const ACCOUNT_KEY = "hentaicosmic-account";
    const exportBtn = document.querySelector("#watchlist-export-btn");
    const importBtn = document.querySelector("#watchlist-import-btn");
    const importInput = document.querySelector("#watchlist-import-file");

    const notify = (msg) => {
        if (typeof showToast === "function") showToast(msg);
    };

    const readList = () => {
        try {
            const parsed = JSON.parse(localStorage.getItem(WATCHLIST_KEY) || "[]");
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    };

    const readAccount = () => {
        try {
            const parsed = JSON.parse(localStorage.getItem(ACCOUNT_KEY) || "null");
            return parsed && typeof parsed === "object" ? parsed : null;
        } catch {
            return null;
        }
    };

    const normTitle = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

    exportBtn?.addEventListener("click", () => {
        const items = readList();
        const account = readAccount();
        const date = new Date().toISOString().slice(0, 10);
        const createdAt = account?.createdAt ? Number(account.createdAt) || account.createdAt : null;
        const joinDate = createdAt && !Number.isNaN(new Date(createdAt).getTime())
            ? new Date(createdAt).toISOString().slice(0, 10)
            : null;
        const userName = typeof account?.name === "string" && account.name.trim() ? account.name.trim() : "";

        const payload = {
            app: "HentaiCosmic",
            version: 1,
            exportedAt: new Date().toISOString(),
            user: {
                name: userName,
                joinDate,
                createdAt
            },
            items
        };
        try {
            const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `hentaicosmic-watchlist-${date}.json`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            notify(`Exported ${items.length} title${items.length === 1 ? "" : "s"}`);
        } catch {
            notify("Could not export watch list.");
        }
    });

    importBtn?.addEventListener("click", () => {
        importInput?.click();
    });

    importInput?.addEventListener("change", async () => {
        const file = importInput.files?.[0];
        importInput.value = "";
        if (!file) return;
        try {
            const text = await file.text();
            const parsed = JSON.parse(text);
            const incoming = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.items) ? parsed.items : null);
            if (!incoming) {
                notify("Invalid watch list file.");
                return;
            }

            if (parsed?.user && typeof parsed.user === "object") {
                const importedName = typeof parsed.user.name === "string" ? parsed.user.name.trim() : "";
                const rawDate = parsed.user.createdAt || parsed.user.joinDate;
                const parsedDate = rawDate ? new Date(rawDate).getTime() : NaN;
                const existing = readAccount();
                const nextName = importedName || (typeof existing?.name === "string" ? existing.name.trim() : "");
                const nextCreatedAt = !Number.isNaN(parsedDate) ? parsedDate : (existing?.createdAt || null);
                if (nextName || nextCreatedAt) {
                    localStorage.setItem(ACCOUNT_KEY, JSON.stringify({
                        name: nextName,
                        createdAt: nextCreatedAt || Date.now()
                    }));
                }
            }

            const current = readList();
            let count = 0;
            incoming.forEach((entry) => {
                if (!entry || typeof entry !== "object" || !String(entry.title || "").trim()) return;
                const entryId = String(entry.id || "");
                const entrySource = String(entry.idSource || "").toLowerCase();
                const entryMal = Number(entry.malId) || 0;
                const entryTitle = normTitle(entry.title);
                const idx = current.findIndex((item) => {
                    if (entryId && item?.id && String(item.id) === entryId && String(item.idSource || "").toLowerCase() === entrySource) return true;
                    if (entryMal > 0 && Number(item?.malId) === entryMal) return true;
                    return normTitle(item?.title) === entryTitle;
                });
                if (idx >= 0) current[idx] = { ...current[idx], ...entry };
                else current.push(entry);
                count += 1;
            });
            localStorage.setItem(WATCHLIST_KEY, JSON.stringify(current));
            restorePlayerSavedList();
            renderWatchlist();
            renderLocalProfile();
            notify(`Imported ${count} title${count === 1 ? "" : "s"}`);
        } catch {
            notify("Could not read watch list file.");
        }
    });
})();

restorePlayerSavedList();
renderWatchlist();
if (typeof loadHanimuCatalog === "function") {
    loadHanimuCatalog()
        .then((catalog) => {
            hanimuCatalogForWatchlist = catalog;
            hanimuCatalogLoaded = true;
            renderWatchlist();
        })
        .catch(() => {
            hanimuCatalogForWatchlist = null;
            hanimuCatalogLoaded = true;
            renderWatchlist();
        });
}
window.addEventListener("storage", (event) => {
    if (event.key === "voidanime-watch-list") {
        restorePlayerSavedList();
        renderWatchlist();
    }
});


const appearanceStorageKey = "animecosmic-background-preset";
const appearanceRevisionStorageKey = "animecosmic-local-wallpaper-revision";
const appearanceDatabaseName = "animecosmic-local-appearance";
const appearanceStoreName = "wallpapers";
const appearanceBackgrounds = {
    cosmic: "/assets/animecosmic-space-background.jpg",
    galaxy: "/voidanime_login/background.jpg",
    autumn: "/assets/background-autumn.jpg",
    summer: "/assets/background-summer.jpg",
    winter: "/assets/background-winter.jpg",
    rainy: "/assets/background-rainy.jpg",
    moonlit: "/voidanime_net/background.jpg"
};
const wallpaperViewportQuery = window.matchMedia?.("(max-width: 600px)");
const wallpaperSlots = {
    desktop: {
        ratio: 16 / 9,
        example: "1920 × 1080",
        input: document.querySelector("#appearance-desktop-wallpaper-file"),
        preview: document.querySelector("#appearance-desktop-wallpaper-preview"),
        placeholder: document.querySelector("#appearance-desktop-wallpaper-placeholder"),
        status: document.querySelector("#appearance-desktop-wallpaper-status"),
        upload: document.querySelector("#appearance-desktop-wallpaper-upload"),
        remove: document.querySelector("#appearance-desktop-wallpaper-remove")
    },
    mobile: {
        ratio: 9 / 16,
        example: "1080 × 1920",
        input: document.querySelector("#appearance-mobile-wallpaper-file"),
        preview: document.querySelector("#appearance-mobile-wallpaper-preview"),
        placeholder: document.querySelector("#appearance-mobile-wallpaper-placeholder"),
        status: document.querySelector("#appearance-mobile-wallpaper-status"),
        upload: document.querySelector("#appearance-mobile-wallpaper-upload"),
        remove: document.querySelector("#appearance-mobile-wallpaper-remove")
    }
};
const customWallpaperPreview = document.querySelector("#appearance-custom-preview");
const customWallpaperPlaceholder = document.querySelector("#appearance-custom-placeholder");
const customWallpaperDescription = document.querySelector("#appearance-custom-description");
let customWallpaperPreviewUrl = "";
let customWallpaperBackgroundUrl = "";
let wallpaperPreviewUrls = { desktop: "", mobile: "" };
let savedCustomWallpapers = { desktop: null, mobile: null };
let customWallpaperSaved = false;

function setAppearanceStatus(message) {
    const status = document.querySelector("#appearance-status");
    if (status) status.textContent = message;
}

function openAppearanceDatabase() {
    return new Promise((resolve, reject) => {
        if (!window.indexedDB) {
            reject(new Error("This browser does not allow local wallpaper storage."));
            return;
        }
        const request = window.indexedDB.open(appearanceDatabaseName, 1);
        request.onupgradeneeded = () => {
            const database = request.result;
            if (!database.objectStoreNames.contains(appearanceStoreName)) database.createObjectStore(appearanceStoreName);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("Could not open local wallpaper storage."));
    });
}

function runWallpaperTransaction(mode, action) {
    return openAppearanceDatabase().then((database) => new Promise((resolve, reject) => {
        let result;
        let transaction;
        try {
            transaction = database.transaction(appearanceStoreName, mode);
            const request = action(transaction.objectStore(appearanceStoreName));
            request.onsuccess = () => { result = request.result; };
        } catch (error) {
            database.close();
            reject(error);
            return;
        }
        transaction.oncomplete = () => {
            database.close();
            resolve(result);
        };
        transaction.onerror = () => {
            database.close();
            reject(transaction.error || new Error("Local wallpaper storage failed."));
        };
        transaction.onabort = () => {
            database.close();
            reject(transaction.error || new Error("Local wallpaper storage failed."));
        };
    }));
}

function readCustomWallpapers() {
    return openAppearanceDatabase().then((database) => new Promise((resolve, reject) => {
        let desktop = null;
        let mobile = null;
        let legacy = null;
        let transaction;
        try {
            transaction = database.transaction(appearanceStoreName, "readonly");
            const store = transaction.objectStore(appearanceStoreName);
            store.get("desktop").onsuccess = (event) => { desktop = event.target.result || null; };
            store.get("mobile").onsuccess = (event) => { mobile = event.target.result || null; };
            store.get("wallpaper").onsuccess = (event) => { legacy = event.target.result || null; };
        } catch (error) {
            database.close();
            reject(error);
            return;
        }
        transaction.oncomplete = () => {
            database.close();
            resolve({
                desktop: desktop instanceof Blob ? desktop : (legacy instanceof Blob ? legacy : null),
                mobile: mobile instanceof Blob ? mobile : null
            });
        };
        transaction.onerror = () => {
            database.close();
            reject(transaction.error || new Error("Could not read saved wallpapers."));
        };
        transaction.onabort = () => {
            database.close();
            reject(transaction.error || new Error("Could not read saved wallpapers."));
        };
    }));
}

function writeCustomWallpaper(slot, file) {
    return runWallpaperTransaction("readwrite", (store) => {
        const request = store.put(file, slot);
        if (slot === "desktop") store.delete("wallpaper");
        return request;
    });
}

function removeCustomWallpaper(slot) {
    return runWallpaperTransaction("readwrite", (store) => {
        const request = store.delete(slot);
        if (slot === "desktop") store.delete("wallpaper");
        return request;
    });
}

function checkWallpaperAspectRatio(file, slot) {
    return new Promise((resolve, reject) => {
        const source = URL.createObjectURL(file);
        const image = new Image();
        image.onload = () => {
            const width = image.naturalWidth;
            const height = image.naturalHeight;
            URL.revokeObjectURL(source);
            const expectedRatio = wallpaperSlots[slot].ratio;
            if (!width || !height || Math.abs(width / height - expectedRatio) > 0.003) {
                reject(new Error(`${slot === "desktop" ? "Desktop" : "Phone"} wallpapers must be ${slot === "desktop" ? "16:9" : "9:16"} (for example, ${wallpaperSlots[slot].example}).`));
                return;
            }
            resolve({ width, height });
        };
        image.onerror = () => {
            URL.revokeObjectURL(source);
            reject(new Error("That file could not be opened as an image."));
        };
        image.src = source;
    });
}

function isMobileWallpaperViewport() {
    return Boolean(wallpaperViewportQuery?.matches);
}

function chooseCustomWallpaper(wallpapers) {
    if (isMobileWallpaperViewport()) return wallpapers.mobile || wallpapers.desktop;
    return wallpapers.desktop || wallpapers.mobile;
}

function updateAppearanceSelection(preset) {
    const selectedPreset = preset === "custom" || appearanceBackgrounds[preset] ? preset : "cosmic";
    document.querySelectorAll("[data-background-choice]").forEach((choice) => {
        const selected = choice.dataset.backgroundChoice === selectedPreset;
        choice.classList.toggle("selected", selected);
        choice.setAttribute("aria-checked", String(selected));
        choice.setAttribute("aria-pressed", String(selected));
    });
}

function updateWallpaperSlotPreview(slotName, file) {
    const slot = wallpaperSlots[slotName];
    if (!slot) return;
    if (wallpaperPreviewUrls[slotName]) URL.revokeObjectURL(wallpaperPreviewUrls[slotName]);
    wallpaperPreviewUrls[slotName] = "";
    const hasFile = file instanceof Blob;
    if (slot.preview) {
        if (hasFile) {
            wallpaperPreviewUrls[slotName] = URL.createObjectURL(file);
            slot.preview.src = wallpaperPreviewUrls[slotName];
            slot.preview.hidden = false;
        } else {
            slot.preview.removeAttribute("src");
            slot.preview.hidden = true;
        }
    }
    if (slot.placeholder) slot.placeholder.hidden = hasFile;
    if (slot.status) slot.status.textContent = hasFile ? "Saved only on this device" : "Not set";
    if (slot.remove) slot.remove.disabled = !hasFile;
}

function setCustomWallpaperPreview(wallpapers) {
    savedCustomWallpapers = {
        desktop: wallpapers.desktop instanceof Blob ? wallpapers.desktop : null,
        mobile: wallpapers.mobile instanceof Blob ? wallpapers.mobile : null
    };
    customWallpaperSaved = Boolean(savedCustomWallpapers.desktop || savedCustomWallpapers.mobile);
    updateWallpaperSlotPreview("desktop", savedCustomWallpapers.desktop);
    updateWallpaperSlotPreview("mobile", savedCustomWallpapers.mobile);

    if (customWallpaperPreviewUrl) {
        URL.revokeObjectURL(customWallpaperPreviewUrl);
        customWallpaperPreviewUrl = "";
    }
    const cardPreview = chooseCustomWallpaper(savedCustomWallpapers);
    if (customWallpaperPreview) {
        if (cardPreview) {
            customWallpaperPreviewUrl = URL.createObjectURL(cardPreview);
            customWallpaperPreview.src = customWallpaperPreviewUrl;
            customWallpaperPreview.hidden = false;
        } else {
            customWallpaperPreview.removeAttribute("src");
            customWallpaperPreview.hidden = true;
        }
    }
    if (customWallpaperPlaceholder) customWallpaperPlaceholder.hidden = Boolean(cardPreview);
    if (customWallpaperDescription) {
        if (savedCustomWallpapers.desktop && savedCustomWallpapers.mobile) {
            customWallpaperDescription.textContent = "Desktop 16:9 and phone 9:16 saved here";
        } else if (savedCustomWallpapers.desktop) {
            customWallpaperDescription.textContent = "Desktop 16:9 saved here · add a phone image";
        } else if (savedCustomWallpapers.mobile) {
            customWallpaperDescription.textContent = "Phone 9:16 saved here · add a desktop image";
        } else {
            customWallpaperDescription.textContent = "Desktop 16:9 · phone 9:16";
        }
    }
}

function applyPresetAppearance(preset, announce = false) {
    const selectedPreset = appearanceBackgrounds[preset] ? preset : "cosmic";
    if (customWallpaperBackgroundUrl) {
        URL.revokeObjectURL(customWallpaperBackgroundUrl);
        customWallpaperBackgroundUrl = "";
    }
    document.documentElement.style.setProperty("--site-background-image", `url("${appearanceBackgrounds[selectedPreset]}")`);
    updateAppearanceSelection(selectedPreset);
    if (announce) {
        const name = selectedPreset === "cosmic" ? "Cosmic Starfield" : selectedPreset[0].toUpperCase() + selectedPreset.slice(1);
        setAppearanceStatus(`${name} background applied and saved in this browser.`);
    }
}

async function applyCustomWallpaper(announce = false, knownWallpapers = null) {
    let wallpapers = knownWallpapers;
    try {
        if (!wallpapers) wallpapers = await readCustomWallpapers();
    } catch {
        if (announce) setAppearanceStatus("Saved wallpapers could not be opened in this browser.");
        return false;
    }
    setCustomWallpaperPreview(wallpapers);
    const wallpaper = chooseCustomWallpaper(wallpapers);
    if (!(wallpaper instanceof Blob)) {
        if (localStorage.getItem(appearanceStorageKey) === "custom") {
            try { localStorage.setItem(appearanceStorageKey, "cosmic"); } catch { /* Use the default for this page view. */ }
        }
        applyPresetAppearance("cosmic");
        if (announce) setAppearanceStatus("Add a desktop 16:9 or phone 9:16 image before applying a custom wallpaper.");
        return false;
    }
    if (customWallpaperBackgroundUrl) URL.revokeObjectURL(customWallpaperBackgroundUrl);
    customWallpaperBackgroundUrl = URL.createObjectURL(wallpaper);
    document.documentElement.style.setProperty("--site-background-image", `url("${customWallpaperBackgroundUrl}")`);
    updateAppearanceSelection("custom");
    if (announce) {
        const kind = isMobileWallpaperViewport() ? "Phone" : "Desktop";
        const hasExactSize = isMobileWallpaperViewport() ? Boolean(wallpapers.mobile) : Boolean(wallpapers.desktop);
        setAppearanceStatus(hasExactSize
            ? `Custom ${kind.toLowerCase()} wallpaper applied and saved only on this device.`
            : `No ${kind.toLowerCase()} image is saved; using the other wallpaper as a fallback.`);
    }
    return true;
}

function applyAppearanceSelection(preset, announce = false) {
    if (preset === "custom") return applyCustomWallpaper(announce);
    applyPresetAppearance(preset, announce);
    return Promise.resolve(true);
}

document.querySelectorAll("[data-background-choice]").forEach((choice) => {
    choice.addEventListener("click", async () => {
        const preset = choice.dataset.backgroundChoice;
        if (preset === "custom") {
            if (!customWallpaperSaved) {
                setAppearanceStatus("Choose a desktop 16:9 or phone 9:16 image to add your wallpaper.");
                const slot = isMobileWallpaperViewport() ? "mobile" : "desktop";
                wallpaperSlots[slot].input?.click();
                return;
            }
            try { localStorage.setItem(appearanceStorageKey, "custom"); } catch { /* Apply for this page view. */ }
            await applyCustomWallpaper(true);
            return;
        }
        if (!appearanceBackgrounds[preset]) return;
        try { localStorage.setItem(appearanceStorageKey, preset); } catch { /* Keep the selection for this page view. */ }
        applyPresetAppearance(preset, true);
    });
});

function notifyCustomWallpaperChanged() {
    try { localStorage.setItem(appearanceRevisionStorageKey, String(Date.now())); } catch { /* Current page still updates. */ }
}

for (const [slotName, slot] of Object.entries(wallpaperSlots)) {
    slot.upload?.addEventListener("click", () => slot.input?.click());
    slot.input?.addEventListener("change", async () => {
        const file = slot.input.files?.[0];
        if (!file) return;
        setAppearanceStatus(`Checking ${slotName} wallpaper dimensions…`);
        try {
            const dimensions = await checkWallpaperAspectRatio(file, slotName);
            await writeCustomWallpaper(slotName, file);
            const wallpapers = await readCustomWallpapers();
            setCustomWallpaperPreview(wallpapers);
            let selectionSaved = true;
            try {
                localStorage.setItem(appearanceStorageKey, "custom");
                notifyCustomWallpaperChanged();
            } catch { selectionSaved = false; }
            await applyCustomWallpaper(false, wallpapers);
            setAppearanceStatus(selectionSaved
                ? `${slotName === "desktop" ? "Desktop" : "Phone"} wallpaper saved locally (${dimensions.width} × ${dimensions.height}).`
                : "Wallpaper saved in this browser, but its selection could not be saved for other pages.");
        } catch (error) {
            setAppearanceStatus(error?.message || "The wallpaper could not be saved in this browser.");
        } finally {
            slot.input.value = "";
        }
    });
    slot.remove?.addEventListener("click", async () => {
        try {
            await removeCustomWallpaper(slotName);
            const wallpapers = await readCustomWallpapers();
            setCustomWallpaperPreview(wallpapers);
            notifyCustomWallpaperChanged();
            if (localStorage.getItem(appearanceStorageKey) === "custom") {
                if (wallpapers.desktop || wallpapers.mobile) await applyCustomWallpaper(false, wallpapers);
                else {
                    try { localStorage.setItem(appearanceStorageKey, "cosmic"); } catch { /* Use the default for this page view. */ }
                    applyPresetAppearance("cosmic");
                }
            }
            setAppearanceStatus(`${slotName === "desktop" ? "Desktop" : "Phone"} wallpaper removed from this device.`);
        } catch {
            setAppearanceStatus("The wallpaper could not be removed from this browser.");
        }
    });
}

document.querySelector("#appearance-reset")?.addEventListener("click", () => {
    try { localStorage.removeItem(appearanceStorageKey); } catch { /* Reset still applies for this page view. */ }
    applyPresetAppearance("cosmic");
    setAppearanceStatus(customWallpaperSaved
        ? "Default Cosmic Starfield restored. Your device wallpapers are still saved."
        : "Default Cosmic Starfield restored.");
});

async function loadSavedWallpapers() {
    try {
        const wallpapers = await readCustomWallpapers();
        setCustomWallpaperPreview(wallpapers);
        const selected = (() => {
            try { return localStorage.getItem(appearanceStorageKey) || "cosmic"; }
            catch { return "cosmic"; }
        })();
        if (selected === "custom") {
            if (!wallpapers.desktop && !wallpapers.mobile) {
                applyPresetAppearance("cosmic");
                setAppearanceStatus("No custom wallpapers are saved here. Choose an image to add one.");
                return;
            }
            await applyCustomWallpaper(false, wallpapers);
        } else {
            applyPresetAppearance(selected);
        }
    } catch {
        let selected = "cosmic";
        try { selected = localStorage.getItem(appearanceStorageKey) || "cosmic"; } catch { /* Use the default. */ }
        applyPresetAppearance(selected);
        if (selected === "custom") setAppearanceStatus("Local wallpaper storage is unavailable in this browser.");
    }
}
void loadSavedWallpapers();

window.addEventListener("storage", (event) => {
    if (event.key === appearanceStorageKey) {
        void applyAppearanceSelection(event.newValue || "cosmic");
        return;
    }
    if (event.key === appearanceRevisionStorageKey) {
        void readCustomWallpapers().then((wallpapers) => {
            setCustomWallpaperPreview(wallpapers);
            if (localStorage.getItem(appearanceStorageKey) === "custom") void applyCustomWallpaper(false, wallpapers);
        });
    }
});
if (wallpaperViewportQuery?.addEventListener) {
    wallpaperViewportQuery.addEventListener("change", () => {
        setCustomWallpaperPreview(savedCustomWallpapers);
        if (localStorage.getItem(appearanceStorageKey) === "custom") void applyCustomWallpaper(false, savedCustomWallpapers);
    });
}
