(() => {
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
    let activeCustomWallpaperUrl = "";

    function openAppearanceDatabase() {
        return new Promise((resolve, reject) => {
            if (!window.indexedDB) {
                reject(new Error("Browser storage is unavailable."));
                return;
            }
            const request = window.indexedDB.open(appearanceDatabaseName, 1);
            request.onupgradeneeded = () => {
                const database = request.result;
                if (!database.objectStoreNames.contains(appearanceStoreName)) database.createObjectStore(appearanceStoreName);
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error || new Error("Could not open wallpaper storage."));
        });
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

    function selectedAppearance() {
        try { return localStorage.getItem(appearanceStorageKey) || "cosmic"; }
        catch { return "cosmic"; }
    }

    function isMobileWallpaperViewport() {
        return Boolean(window.matchMedia && window.matchMedia("(max-width: 600px)").matches);
    }

    function chooseCustomWallpaper(wallpapers) {
        if (isMobileWallpaperViewport()) return wallpapers.mobile || wallpapers.desktop;
        return wallpapers.desktop || wallpapers.mobile;
    }

    function applyPresetAppearance(preset) {
        if (activeCustomWallpaperUrl) {
            URL.revokeObjectURL(activeCustomWallpaperUrl);
            activeCustomWallpaperUrl = "";
        }
        const asset = appearanceBackgrounds[preset] || appearanceBackgrounds.cosmic;
        document.documentElement.style.setProperty("--site-background-image", `url("${asset}")`);
    }

    function applySavedAppearance() {
        const selected = selectedAppearance();
        if (selected !== "custom") {
            applyPresetAppearance(selected);
            return;
        }

        readCustomWallpapers().then((wallpapers) => {
            if (selectedAppearance() !== "custom") {
                applySavedAppearance();
                return;
            }
            const wallpaper = chooseCustomWallpaper(wallpapers);
            if (!wallpaper) {
                applyPresetAppearance("cosmic");
                try { localStorage.setItem(appearanceStorageKey, "cosmic"); } catch { /* Use the default for this page view. */ }
                return;
            }
            if (activeCustomWallpaperUrl) URL.revokeObjectURL(activeCustomWallpaperUrl);
            activeCustomWallpaperUrl = URL.createObjectURL(wallpaper);
            document.documentElement.style.setProperty("--site-background-image", `url("${activeCustomWallpaperUrl}")`);
        }).catch(() => {
            if (selectedAppearance() === "custom") document.documentElement.style.removeProperty("--site-background-image");
        });
    }

    applySavedAppearance();
    window.addEventListener("storage", (event) => {
        if (event.key === appearanceStorageKey || event.key === appearanceRevisionStorageKey) applySavedAppearance();
    });
    const mobileWallpaperQuery = window.matchMedia?.("(max-width: 600px)");
    if (mobileWallpaperQuery?.addEventListener) {
        mobileWallpaperQuery.addEventListener("change", () => {
            if (selectedAppearance() === "custom") applySavedAppearance();
        });
    } else if (mobileWallpaperQuery?.addListener) {
        mobileWallpaperQuery.addListener(() => {
            if (selectedAppearance() === "custom") applySavedAppearance();
        });
    }

    if (document.body.classList.contains("net-page")) return;

    const scriptUrl = document.currentScript?.src || window.location.href;
    const siteRoot = new URL("./", scriptUrl);
    const makeUrl = (path) => new URL(path, siteRoot).href;
    const homeUrl = makeUrl("home/index.html");
    const routes = [
        ["Home", "home/index.html"],
        ["Trending", "home/trending.html"],
        ["Explore", "home/explore.html"],
        ["Latest", "home/index.html#latest"],
        ["Popular", "home/index.html#popular"]
    ];
    const oldHeader = document.querySelector("body > header") || document.querySelector("header");
    const oldMenu = document.getElementById("mobileMenu");
    const oldOverlay = document.getElementById("menuOverlay");
    const oldMenuButton = oldHeader?.querySelector("#menuBtn");
    const oldFilterButton = oldHeader?.querySelector("#filterBtn");
    const oldSearch = oldHeader?.querySelector(".header-search, .search-container, form.search");
    const oldProfileAction = oldHeader?.querySelector(".top-avatar");
    const oldNotificationButton = oldHeader?.querySelector(".notification-button");
    const oldGenreLinks = oldHeader ? [...oldHeader.querySelectorAll(".dropdown-menu a[data-genre]")] : [];
    const isHomePage = document.body.classList.contains("home-page");
    const isWatchPage = Boolean(document.getElementById("videoPlayer"));
    const currentPath = window.location.pathname.toLowerCase();

    const sideRailSelectionStorageKey = "animecosmic-side-rail-selection";
    const normalizeSideRailPath = (path) => {
        let normalized = path.toLowerCase();
        if (normalized.endsWith("/index.html")) normalized = normalized.slice(0, -11);
        while (normalized.length > 1 && normalized.endsWith("/")) normalized = normalized.slice(0, -1);
        return normalized || "/";
    };
    const sideRailUrlKey = (url) => `${normalizeSideRailPath(url.pathname)}${url.hash.toLowerCase()}`;

    function applySideRailSelection(sideRail, activeLink, urls) {
        urls.forEach(({ link, url }) => {
            const selected = link === activeLink;
            link.classList.toggle("is-active", selected);
            if (selected) {
                link.setAttribute("aria-current", url.hash ? "location" : "page");
                link.style.setProperty("background-color", "#ffffff", "important");
                link.style.setProperty("color", "#17151c", "important");
            } else {
                link.removeAttribute("aria-current");
                link.style.removeProperty("background-color");
                link.style.removeProperty("color");
            }
        });
    }

    function syncSideRailActive() {
        const sideRail = document.querySelector(".home-side-rail");
        if (!sideRail) return;

        const current = new URL(window.location.href);
        const currentPath = normalizeSideRailPath(current.pathname);
        const links = [...sideRail.querySelectorAll(".home-side-link")];
        const urls = links.map((link) => ({ link, url: new URL(link.href) }));
        const active = urls.find(({ url }) =>
            normalizeSideRailPath(url.pathname) === currentPath
            && url.hash
            && current.hash
            && url.hash.toLowerCase() === current.hash.toLowerCase()
        )?.link
            || urls.find(({ url }) =>
                normalizeSideRailPath(url.pathname) === currentPath && !url.hash
            )?.link
            || (() => {
                try {
                    const saved = window.sessionStorage.getItem(sideRailSelectionStorageKey);
                    return urls.find(({ url }) => sideRailUrlKey(url) === saved)?.link || null;
                } catch (_) {
                    return null;
                }
            })()
            || urls.find(({ link }) => link.title === "Home" || link.getAttribute("aria-label") === "Home")?.link
            || null;

        applySideRailSelection(sideRail, active, urls);
    }

    const existingSideRail = document.querySelector(".home-side-rail");
    if (existingSideRail) {
        existingSideRail.classList.add("site-side-rail");
    } else {
        document.body.classList.add("site-side-nav-page");
        const sideRailLinks = [
            ["Home", "home/index.html", "fa-solid fa-house"],
            ["Trending", "home/trending.html", "fa-solid fa-fire"],
            ["Explore", "home/explore.html", "fa-solid fa-compass"],
            ["Search", "home/search.html", "fa-solid fa-magnifying-glass"],
            ["Continue watching", "voidanime_profile/continue.html", "fa-solid fa-clock-rotate-left"],
        ];
        const sideRail = document.createElement("aside");
        sideRail.className = "home-side-rail site-side-rail";
        sideRail.setAttribute("aria-label", "Quick navigation");
        const homeSideLink = (label, path, icon) => {
            const active = path && new URL(path, siteRoot).pathname.toLowerCase() === currentPath;
            return `<a class="home-side-link${active ? " is-active" : ""}" href="${makeUrl(path)}" aria-label="${label}" title="${label}"${active ? ' aria-current="page"' : ""}><i class="${icon}" aria-hidden="true"></i></a>`;
        };
        sideRail.innerHTML = `
            <a class="home-side-brand" href="${homeUrl}" aria-label="HentaiCosmic home"><img class="site-brand-icon" src="${makeUrl("assets/animecosmic-logo-transparent.png")}" width="27" height="27" alt="" aria-hidden="true"></a>
            <nav class="home-side-nav" aria-label="Home navigation">
                ${sideRailLinks.map(([label, path, icon]) => homeSideLink(label, path, icon)).join("")}
            </nav>
            <a class="home-side-link home-side-profile" href="${makeUrl("voidanime_profile/index.html")}" aria-label="Your profile" title="Profile"><i class="fa-regular fa-user" aria-hidden="true"></i></a>`;
        document.body.insertBefore(sideRail, document.body.firstChild);
    }

    syncSideRailActive();
    window.addEventListener("hashchange", syncSideRailActive);
    window.addEventListener("popstate", syncSideRailActive);
    document.querySelector(".home-side-rail")?.addEventListener("click", (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const link = event.target instanceof Element ? event.target.closest(".home-side-link") : null;
        if (!link) return;

        const sideRail = document.querySelector(".home-side-rail");
        if (!sideRail) return;
        const urls = [...sideRail.querySelectorAll(".home-side-link")].map((item) => ({
            link: item,
            url: new URL(item.href)
        }));
        const selectedUrl = new URL(link.href);
        try {
            window.sessionStorage.setItem(sideRailSelectionStorageKey, sideRailUrlKey(selectedUrl));
        } catch (_) {}
        applySideRailSelection(sideRail, link, urls);
    });

    const header = document.createElement("header");
    header.className = `header site-global-header${isWatchPage ? " site-global-watch-header" : ""}`;
    header.innerHTML = `
        <div class="header-inner site-global-inner">
            <div id="siteMenuButtonMount"></div>
            <a class="logo site-global-logo" href="${homeUrl}" aria-label="HentaiCosmic home">Hentai<span>Cosmic</span></a>
            <nav class="desktop-nav site-global-nav" aria-label="Main navigation">
                <a href="${makeUrl("home/index.html")}">Home</a>
                <div class="nav-dropdown site-global-genres">
                    <button type="button" aria-haspopup="true">Genres <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m2 4 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
                    <div class="dropdown-menu" id="siteHeaderGenres">
                        <a href="${makeUrl("home/index.html#trending")}">Action</a>
                        <a href="${makeUrl("home/index.html#trending")}">Adventure</a>
                        <a href="${makeUrl("home/index.html#trending")}">Comedy</a>
                        <a href="${makeUrl("home/index.html#trending")}">Drama</a>
                        <a href="${makeUrl("home/index.html#trending")}">Fantasy</a>
                        <a href="${makeUrl("home/index.html#trending")}">Horror</a>
                        <a href="${makeUrl("home/index.html#trending")}">Mystery</a>
                        <a href="${makeUrl("home/index.html#trending")}">Romance</a>
                        <a href="${makeUrl("home/index.html#trending")}">Sci-Fi</a>
                        <a href="${makeUrl("home/index.html#trending")}">Sports</a>
                    </div>
                </div>
                ${routes.slice(1).map(([label, path]) => `<a href="${makeUrl(path)}">${label}</a>`).join("")}
            </nav>
            <div class="site-global-search-mount"></div>
            <div class="site-global-notification-mount"></div>
            <div class="site-global-profile-mount"><a class="profile-header-link" href="${makeUrl("voidanime_profile/index.html")}" aria-label="Open profile" title="Profile">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12a4.2 4.2 0 1 0 0-8.4 4.2 4.2 0 0 0 0 8.4Zm0 2c-4.15 0-7.5 2.12-7.5 4.75V21h15v-2.25C19.5 16.12 16.15 14 12 14Z" fill="currentColor"/></svg>
            </a></div>
            <div class="site-global-filter-mount"></div>
        </div>`;

    const menuMount = header.querySelector("#siteMenuButtonMount");
    if (oldMenuButton) {
        oldMenuButton.classList.add("site-global-menu-button");
        menuMount.replaceWith(oldMenuButton);
    } else {
        const menuButton = document.createElement("button");
        menuButton.type = "button";
        menuButton.id = "menuBtn";
        menuButton.className = "menu-btn site-global-menu-button";
        menuButton.setAttribute("aria-label", "Open menu");
        menuButton.setAttribute("aria-controls", "mobileMenu");
        menuButton.setAttribute("aria-expanded", "false");
        menuButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
        menuMount.replaceWith(menuButton);
    }

    if (oldSearch) {
        oldSearch.classList.add("header-search", "site-global-search");
        header.querySelector(".site-global-search-mount").replaceWith(oldSearch);
    } else {
        const search = document.createElement("div");
        search.className = "header-search site-global-search";
        const inputId = isWatchPage ? "siteSearch" : "searchInput";
        const resultsId = isWatchPage ? "siteSearchResults" : "searchResults";
        const resultClass = isWatchPage ? "site-search-results" : "search-results";
        search.innerHTML = `
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.8 3a7.8 7.8 0 1 0 4.85 13.9l4.23 4.22 1.42-1.41-4.23-4.23A7.8 7.8 0 0 0 10.8 3Zm0 2a5.8 5.8 0 1 1 0 11.6 5.8 5.8 0 0 1 0-11.6Z"/></svg>
            <input id="${inputId}" type="search" name="search" placeholder="Search hentai..." aria-label="Search hentai" autocomplete="off">
            <button id="clearSearch" type="button" aria-label="Clear search" hidden><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
            <div class="${resultClass}" id="${resultsId}" role="listbox" aria-label="Hentai search results" hidden></div>`;
        header.querySelector(".site-global-search-mount").replaceWith(search);
    }

    const searchContainer = header.querySelector(".header-search");
    const existingInput = searchContainer.querySelector("input");
    if (existingInput && !existingInput.id) existingInput.id = isWatchPage ? "siteSearch" : "searchInput";
    if (existingInput && !existingInput.name) existingInput.name = "search";
    const existingClearButton = searchContainer.querySelector("#clearSearch");
    if (existingClearButton && !isHomePage) {
        existingClearButton.classList.add("site-global-clear-button");
        existingClearButton.hidden = !existingInput?.value.trim();
    }
    if (existingInput && !searchContainer.querySelector("#clearSearch")) {
        const clearButton = document.createElement("button");
        clearButton.id = "clearSearch";
        clearButton.type = "button";
        clearButton.className = "site-global-clear-button";
        clearButton.setAttribute("aria-label", "Clear search");
        clearButton.hidden = true;
        clearButton.innerHTML = '<span aria-hidden="true">×</span>';
        searchContainer.appendChild(clearButton);
    }
    const expectedResultsId = isWatchPage ? "siteSearchResults" : "searchResults";
    // The new global header is assembled off-document, so document.getElementById()
    // cannot see a results panel already inside a moved legacy search container.
    if (existingInput && !searchContainer.querySelector("#" + expectedResultsId)) {
        const results = document.createElement("div");
        results.id = expectedResultsId;
        results.className = isWatchPage ? "site-search-results" : "search-results";
        results.setAttribute("role", "listbox");
        results.setAttribute("aria-label", "Hentai search results");
        results.hidden = true;
        searchContainer.appendChild(results);
    }

    const genresMenu = header.querySelector("#siteHeaderGenres");
    if (oldGenreLinks.length) genresMenu.replaceChildren(...oldGenreLinks);

    header.querySelectorAll(".site-global-nav > a").forEach((link) => {
        const targetPath = new URL(link.href).pathname.toLowerCase();
        if (targetPath === currentPath) {
            link.setAttribute("aria-current", "page");
            link.classList.add("active");
        }
    });

    if (oldProfileAction) {
        oldProfileAction.classList.add("profile-header-link");
        header.querySelector(".site-global-profile-mount").replaceChildren(oldProfileAction);
    }
    if (oldNotificationButton) {
        oldNotificationButton.classList.add("site-global-notification");
        header.querySelector(".site-global-notification-mount").replaceWith(oldNotificationButton);
    } else {
        header.querySelector(".site-global-notification-mount").remove();
    }

    const filterMount = header.querySelector(".site-global-filter-mount");
    if (oldFilterButton && !isHomePage) {
        oldFilterButton.classList.add("site-global-filter-button");
        filterMount.replaceWith(oldFilterButton);
    } else if (document.getElementById("filterPanel") && !isHomePage) {
        const filterButton = document.createElement("button");
        filterButton.type = "button";
        filterButton.id = "filterBtn";
        filterButton.className = "filter-btn site-global-filter-button";
        filterButton.setAttribute("aria-label", "Open filters");
        filterButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10m-7 6h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
        filterMount.replaceWith(filterButton);
    } else {
        filterMount.remove();
    }

    if (oldHeader) oldHeader.replaceWith(header);
    else document.body.insertBefore(header, document.body.firstChild);

    // Keep one results node for each page search. Duplicate IDs make the
    // player renderer update a hidden header copy instead of the modal panel.
    const canonicalSearchPanel = searchContainer.querySelector("#" + expectedResultsId);
    if (canonicalSearchPanel) {
        document.querySelectorAll("#" + expectedResultsId).forEach((panel) => {
            if (panel !== canonicalSearchPanel) panel.remove();
        });
    }

    let mobileMenu = oldMenu;
    let menuOverlay = oldOverlay;
    if (!mobileMenu) {
        mobileMenu = document.createElement("aside");
        mobileMenu.id = "mobileMenu";
        mobileMenu.className = "mobile-menu site-global-mobile-menu";
        mobileMenu.setAttribute("aria-label", "Mobile navigation");
        mobileMenu.innerHTML = `
            <div class="mobile-menu-header"><strong>Menu</strong><button id="closeMenu" type="button" aria-label="Close menu">×</button></div>
            ${routes.map(([label, path]) => `<a href="${makeUrl(path)}">${label}</a>`).join("")}
            <div class="mobile-section-title">Genres</div>
            ${["Action", "Adventure", "Comedy", "Drama", "Fantasy", "Horror", "Mystery", "Romance", "Sci-Fi", "Sports"].map((genre) => `<a href="${makeUrl("home/index.html#trending")}">${genre}</a>`).join("")}
            <a href="${makeUrl("voidanime_profile/index.html")}">Profile</a>`;
        document.body.appendChild(mobileMenu);
    } else {
        mobileMenu.classList.add("site-global-mobile-menu");
    }
    if (!menuOverlay) {
        menuOverlay = document.createElement("div");
        menuOverlay.id = "menuOverlay";
        menuOverlay.className = "menu-overlay site-global-mobile-overlay";
        document.body.appendChild(menuOverlay);
    } else {
        menuOverlay.classList.add("site-global-mobile-overlay");
    }

    const menuButton = header.querySelector("#menuBtn");
    const closeMenuButton = mobileMenu.querySelector("#closeMenu");
    const closeMenu = () => {
        mobileMenu.classList.remove("open");
        menuOverlay.classList.remove("active");
        menuButton?.setAttribute("aria-expanded", "false");
    };
    menuButton?.addEventListener("click", () => {
        mobileMenu.classList.add("open");
        menuOverlay.classList.add("active");
        menuButton.setAttribute("aria-expanded", "true");
    });
    closeMenuButton?.addEventListener("click", closeMenu);
    menuOverlay.addEventListener("click", closeMenu);
    mobileMenu.querySelectorAll("a").forEach((link) => link.addEventListener("click", closeMenu));

    const searchInput = document.getElementById(isWatchPage ? "siteSearch" : "searchInput");
    const searchPanel = document.getElementById(isWatchPage ? "siteSearchResults" : "searchResults");
    if (searchInput && currentPath.endsWith("/home/search.html")) {
        searchInput.value = new URLSearchParams(window.location.search).get("search") || "";
    }
    if (isWatchPage && searchInput && searchPanel) {
        const clearButton = document.getElementById("clearSearch");
        const updateClearButton = () => { if (clearButton) clearButton.hidden = !searchInput.value.trim(); };
        searchInput.addEventListener("input", updateClearButton);
        clearButton?.addEventListener("click", () => {
            searchInput.value = "";
            searchInput.dispatchEvent(new Event("input", { bubbles: true }));
            searchInput.focus({ preventScroll: true });
        });
        updateClearButton();
    }
    if (searchInput && searchPanel && !isHomePage && !isWatchPage) {
        const clearButton = document.getElementById("clearSearch");
        let searchTimer = 0;
        let requestSequence = 0;

        const appendSeeAllResults = (query) => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "site-search-see-all";
            button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.8 3a7.8 7.8 0 1 0 4.85 13.9l4.23 4.22 1.42-1.41-4.23-4.23A7.8 7.8 0 0 0 10.8 3Zm0 2a5.8 5.8 0 1 1 0 11.6 5.8 5.8 0 0 1 0-11.6Z"/></svg>';
            const label = document.createElement("span");
            label.textContent = `See all results for "${query}"`;
            button.appendChild(label);
            button.addEventListener("click", () => {
                const destination = new URL("home/search.html", siteRoot);
                destination.searchParams.set("mode", "anime");
                destination.searchParams.set("search", query);
                window.location.href = destination.href;
            });
            searchPanel.appendChild(button);
        };

        const renderSearchResults = (rows, statusMessage = "", query = "") => {
            searchPanel.replaceChildren();
            rows.forEach((anime) => {
                const item = document.createElement("button");
                item.type = "button";
                item.className = "site-global-search-result";
                item.setAttribute("role", "option");
                const poster = document.createElement("img");
                poster.src = anime.coverImage?.medium || anime.coverImage?.large || "";
                poster.alt = "";
                poster.loading = "lazy";
                const copy = document.createElement("span");
                copy.className = "site-global-search-copy";
                const title = document.createElement("span");
                title.className = "site-global-search-title";
                title.textContent = anime.title?.english || anime.title?.userPreferred || anime.title?.romaji || "Unknown Hentai";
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
                copy.append(title, meta);
                item.append(poster, copy);
                item.addEventListener("click", () => {
                    const details = new URL("home/anime.html", siteRoot);
                    details.searchParams.set("id", anime.id);
                    details.searchParams.set("source", "anilist");
                    if (anime.idMal) details.searchParams.set("mal", anime.idMal);
                    details.searchParams.set("title", title.textContent);
                    window.location.href = details.href;
                });
                searchPanel.appendChild(item);
            });
            if (statusMessage) {
                const status = document.createElement("div");
                status.className = "site-global-search-status";
                status.textContent = statusMessage;
                searchPanel.appendChild(status);
            }
            if (query) appendSeeAllResults(query);
            searchPanel.hidden = false;
            searchPanel.classList.add("is-open");
            searchInput.setAttribute("aria-expanded", "true");
        };

        const performGlobalSearch = async (query, sequence) => {
            try {
                let rows = [];
                if (typeof searchAnime === "function") {
                    const result = await searchAnime(query, 1);
                    rows = result?.media || [];
                } else {
                    const response = await fetch("https://graphql.anilist.co", {
                        method: "POST",
                        headers: { "Content-Type": "application/json", Accept: "application/json" },
                        body: JSON.stringify({
                            query: "query SiteHeaderSearch($search: String!) { Page(page: 1, perPage: 6) { media(search: $search, type: ANIME, sort: [SEARCH_MATCH, POPULARITY_DESC]) { id idMal title { english romaji userPreferred } coverImage { medium large } format seasonYear episodes averageScore status } } }",
                            variables: { search: query }
                        })
                    });
                    if (!response.ok) throw new Error(`Search failed (${response.status})`);
                    const payload = await response.json();
                    if (payload.errors?.length) throw new Error(payload.errors[0].message);
                    rows = payload.data?.Page?.media || [];
                }
                if (sequence !== requestSequence) return;
                renderSearchResults(rows.slice(0, 6), rows.length ? "" : "No hentai found.", query);
            } catch (error) {
                if (sequence !== requestSequence) return;
                renderSearchResults([], "Search is temporarily unavailable.", query);
            }
        };

        searchInput.addEventListener("input", () => {
            window.clearTimeout(searchTimer);
            const sequence = ++requestSequence;
            const query = searchInput.value.trim();
            if (clearButton) clearButton.hidden = !query;
            searchPanel.replaceChildren();
            searchPanel.hidden = true;
            searchPanel.classList.remove("is-open");
            searchInput.setAttribute("aria-expanded", "false");
            if (query.length < 2) return;
            searchTimer = window.setTimeout(() => performGlobalSearch(query, sequence), 280);
        });

        clearButton?.addEventListener("click", () => {
            searchInput.value = "";
            searchInput.dispatchEvent(new Event("input", { bubbles: true }));
            searchInput.focus();
        });
        searchInput.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                searchPanel.hidden = true;
                searchPanel.classList.remove("is-open");
                searchInput.setAttribute("aria-expanded", "false");
            } else if (event.key === "Enter") {
                event.preventDefault();
                const query = searchInput.value.trim();
                if (query) {
                    const destination = new URL("home/search.html", siteRoot);
                    destination.searchParams.set("mode", "anime");
                    destination.searchParams.set("search", query);
                    window.location.href = destination.href;
                }
            }
        });
        document.addEventListener("click", (event) => {
            if (!searchInput.closest(".header-search")?.contains(event.target) && !searchPanel.contains(event.target)) {
                searchPanel.hidden = true;
                searchPanel.classList.remove("is-open");
                searchInput.setAttribute("aria-expanded", "false");
            }
        });
    }

})();
