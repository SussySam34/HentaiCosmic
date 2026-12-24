(() => {
    const scriptUrl = document.currentScript?.src || window.location.href;
    const siteRoot = new URL("./", scriptUrl);
    const makeUrl = (path) => new URL(path, siteRoot).href;

    const footer = document.createElement("footer");
    footer.className = "site-footer";
    footer.innerHTML = `
        <div class="site-footer-inner">
            <div class="site-footer-top">
                <div class="site-footer-brand-block">
                    <a class="site-footer-brand" href="${makeUrl("home/index.html")}" aria-label="HentaiCosmic home">
                        <span>Hentai<span>Cosmic</span></span>
                    </a>
                    <p>Find your next favorite hentai and make it a good watch night.</p>
                </div>
                <a class="site-footer-join" href="${makeUrl("voidanime_login/index.html")}">
                    <span>Join now</span>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15m-6-6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
                </a>
            </div>
            <nav class="site-footer-links" aria-label="Footer navigation">
                <a href="${makeUrl("home/index.html")}">Home</a>
                <a href="${makeUrl("voidanime_about/index.html")}">About</a>
                <a href="${makeUrl("home/trending.html")}">Trending</a>
                <a href="${makeUrl("home/index.html#latest")}">Latest</a>
                <a href="${makeUrl("home/index.html#popular")}">Popular</a>
                <a href="${makeUrl("voidanime_dmca/DMCa.html")}">DMCA</a>
                <a href="${makeUrl("voidanime_terms/terms.html")}">Terms</a>
            </nav>
            <div class="site-footer-bottom">
                <span>© ${new Date().getFullYear()} HentaiCosmic. All rights reserved.</span>
                <span>Streams are provided by third-party services.</span>
            </div>
        </div>`;

    const existingFooters = [...document.querySelectorAll("footer:not(.site-search-modal-footer)")];
    const existingFooter = existingFooters[existingFooters.length - 1];
    if (existingFooter) existingFooter.replaceWith(footer);
    else document.body.appendChild(footer);
})();


