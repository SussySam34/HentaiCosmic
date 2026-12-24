(() => {
    const ACCOUNT_KEY = "hentaicosmic-account";
    const form = document.querySelector("#local-account-form");
    const nameInput = document.querySelector("#local-account-name");
    const submitBtn = document.querySelector("#local-account-submit");
    const statusEl = document.querySelector("#local-account-status");

    if (!form || !nameInput) return;

    try {
        const saved = JSON.parse(localStorage.getItem(ACCOUNT_KEY) || "null");
        if (saved && typeof saved.name === "string" && saved.name.trim()) {
            nameInput.value = saved.name.trim();
            if (submitBtn) submitBtn.textContent = "Save Name";
        }
    } catch { /* Ignore unreadable localStorage entry. */ }

    form.addEventListener("submit", (event) => {
        event.preventDefault();
        const name = nameInput.value.trim();
        if (!name) {
            if (statusEl) statusEl.textContent = "Please enter your name.";
            nameInput.focus();
            return;
        }
        try {
            let existingCreatedAt = null;
            try {
                const prev = JSON.parse(localStorage.getItem(ACCOUNT_KEY) || "null");
                if (prev && prev.createdAt) existingCreatedAt = prev.createdAt;
            } catch { /* Ignore parse error. */ }

            localStorage.setItem(ACCOUNT_KEY, JSON.stringify({
                name,
                createdAt: existingCreatedAt || Date.now()
            }));
            window.location.assign("../voidanime_profile/index.html");
        } catch {
            if (statusEl) statusEl.textContent = "Could not save your account in this browser.";
        }
    });
})();
