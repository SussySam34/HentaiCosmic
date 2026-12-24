import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const outputDirectory = path.resolve(projectRoot, "dist");
const ignoredEntries = new Set([
    ".git",
    ".wrangler",
    ".voidanime-cache",
    "cloudflare",
    "dist",
    "functions",
    "node_modules",
    "build-pages.mjs",
    "dev-server.js",
    "package.json",
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "anilist-api-check.html",
    "CLOUDFLARE-PAGES.md",
    "start-anivoid.bat",
    "start-pages-dev.bat",
    "start-voidanime.ps1"
]);

if (!outputDirectory.startsWith(projectRoot + path.sep)) {
    throw new Error("Refusing to write Pages output outside the project directory.");
}

await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });

for (const entry of await readdir(projectRoot, { withFileTypes: true })) {
    if (ignoredEntries.has(entry.name) || entry.name.startsWith(".")) continue;
    await cp(path.join(projectRoot, entry.name), path.join(outputDirectory, entry.name), {
        recursive: true,
        force: true
    });
}

// Publish the watch page at /watch while keeping its existing source file in
// videotest1 so legacy links and the prototype folder remain available.
const watchPageSource = await readFile(path.join(projectRoot, "videotest1", "watch.html"), "utf8");
const rootWatchPage = watchPageSource.replace(/<head>/i, '<head>\n    <base href="/">');
await writeFile(path.join(outputDirectory, "watch.html"), rootWatchPage, "utf8");

for (const controlFile of ["_headers", "_routes.json", "_redirects"]) {
    await cp(path.join(projectRoot, controlFile), path.join(outputDirectory, controlFile));
}

console.log("Cloudflare Pages assets prepared in " + outputDirectory);
