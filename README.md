
# Comic Cataloguer

Published by [Starchild Innovations](https://starchildinnovations.com).

Electron desktop app to import comic cover photos, auto-extract details with OpenAI, estimate selling price, and manage your collection locally.

## Quick Start

1. **Install prerequisites**
   - Node 18+
   - MongoDB running locally

2. **Clone & install**
```bash
npm install
```

3. **Configure env**
Copy `.env.example` to `.env` and fill in your keys.

4. **Run in dev**
```bash
# Option A: start server then Electron
node server/index.js &
electron .

# Option B: combined script (requires wait-on installed globally or use npm script)
npm run start
```

5. **Seed demo data (optional)**
```bash
npm run seed
```

6. **Package installers**
```bash
npm run dist
```

## Notes
- Images are stored in `./data/images/<_id>/` with `original`, `display`, and `thumb` derivatives.
- OCR is optional; toggle via Settings (or `.env` `ENABLE_OCR`).
- OpenAI usage has a daily guard. Adjust `DAILY_ENRICH_LIMIT`.
- Export selected items as a zip with JSON data and images.

## API (JSON envelopes)
All endpoints return `{ ok, data, error }`. See `server/routes/*`.

## Keyboard Shortcuts
- **U** – Upload dialog
- **P** – Price (in drawer)
- **S** – Save (in drawer)
- **L** – Listing (copy to clipboard)

## Testing
```bash
npm test
```

## Security & Privacy
- Data stays local; only calls out to OpenAI for enrichment/pricing/listings.
- Uploads sanitized by MIME & size limits.
- Wipe traces by deleting `data/daily_limits.json` and any logs.

## Known Limitations
- **Settings are per-renderer-window.** Preferences (theme, pricing mode, auto-enrich) live in `localStorage` and don't sync between separate windows.
- **Comps fetcher is a stub.** `server/lib/fetchers.js::fetchCompsFromWeb` returns no rows unless you wire in a marketplace SDK and set `ALLOW_EXTERNAL_FETCH=true`. The comps routes and storage are otherwise functional.
- **CSS `color-mix()` requires Chromium ≥111.** Electron 30+ is fine; downgrade Electron at your own risk.
- **Helmet's default CSP allows inline `style="..."` attributes** but blocks inline `<style>` blocks. Put new CSS in `renderer/index.css`.
- **Mongo `$text` search parses operators** — `-foo` excludes "foo", `"phrase"` matches a literal phrase. Document this if you expose the search box to less technical users.
