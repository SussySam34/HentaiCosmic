# Cloudflare Pages

HentaiCosmic is a static site with server-side catalog and playback metadata proxies. The static files are assembled into `dist/`; the Pages Function source stays in the root `functions/` directory and imports its shared handlers from `cloudflare/`.

## Local Pages preview

Install Node.js, then run:

```sh
npm run pages:dev
```

This builds the static files and starts Wrangler's Pages preview with the Functions enabled. On Windows, `start-pages-dev.bat` runs the same command.

## Cloudflare Pages Git build

Connect the repository to a Pages project and set:

- Root directory: repository root
- Build command: `npm run build`
- Build output directory: `dist`

Pages detects the root `functions/` directory and deploys the API handlers along with the static output. The root URL redirects to `/home/index.html`.

## Wrangler deployment

After authenticating with Wrangler, build and deploy from this project root:

```sh
npm run build
npx wrangler pages deploy dist --project-name <your-pages-project-name>
```

## Cloudflare Pages deployment note

Use the existing Pages project name. Pages Functions are not compiled by dashboard drag-and-drop uploads; deploy through Git integration or Wrangler.

## API routes

- `/catalog-meta/anikoto/recent-anime`
- `/catalog-meta/anikoto/series/:id`
- `/catalog-meta/hanimu/catalog`
- `/catalog-meta/hanimu/assets/:asset`
- `/catalog-meta/reanime/flix/:anilistId/:episode`

The Hanimu endpoints discover and cache its catalog bundle paths, then serve the catalog data bundles through a same-origin frame so the browser can use Hanimu's catalog decoder. Video cards are built only from that catalog and playback opens Hanimu title pages directly.

The AniKoto catalog endpoints use Cloudflare's edge Cache API with the same fresh/stale windows as the local server. The Re:ANIME endpoint keeps the existing MAL/AniList lookup and only returns validated FlixCloud embed links for legacy routes.
