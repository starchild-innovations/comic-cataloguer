
# Comic Cataloguer

Published by [Starchild Innovations](https://starchildinnovations.com).

Electron desktop app to import comic cover photos, auto-extract details with OpenAI, estimate selling price, and manage your collection locally.

## Quick Start

1. **Install prerequisites**
   - Node.js 22 or later
   - MongoDB running locally (the default address is `mongodb://127.0.0.1:27017`). Install the free [MongoDB Community Server](https://www.mongodb.com/try/download/community); on Windows its installer can run MongoDB as a service, so it starts with your computer.
   - An OpenAI API key

2. **Clone and install**
```bash
git clone https://github.com/starchild-innovations/comic-cataloguer.git
cd comic-cataloguer
npm install
```
`npm install` ends with a count of known vulnerabilities, some marked critical. `npm audit --omit=dev` lists the ones in the packages the app itself runs on:
   - The critical ones are in the MongoDB driver that Mongoose 8 brings in. One affects `mongodb+srv://` addresses (such as MongoDB Atlas), one matters only when several people share one app server, and one affects OIDC sign-in. With the default local `mongodb://127.0.0.1` address none of them applies; if you use a `mongodb+srv://` address, the first one does. The fix needs Mongoose 9, which this app has not been tested with yet.
   - The moderate ones are in the file-matching helpers of the zip tool used for exports, which only reads the app's own files.
   - The rest are in development-only packages (Electron and its build tools).

3. **Configure**
Copy `.env.example` to `.env`, then set `OPENAI_API_KEY`. The other values work as they are for a local MongoDB.
```bash
cp .env.example .env      # Windows: copy .env.example .env
```

4. **Run**
```bash
npm start      # opens the app; it starts its own local server
npm run dev    # the same, reloading the server when you change its code
```
The first start prints "Downloading Electron binary..." and fetches the Electron runtime before the window opens, so it needs an internet connection and takes a little longer. Later starts skip this.

5. **Seed demo data (optional)**
```bash
npm run seed   # adds 10 made-up comics with placeholder covers
```

## Configuration

| Variable | Required | Default | What it does |
| --- | --- | --- | --- |
| `MONGODB_URI` | yes | none | Where your collection is stored, for example `mongodb://127.0.0.1:27017/comics`. |
| `OPENAI_API_KEY` | yes | none | Used to read covers, estimate prices and write listings. |
| `PORT` | no | `4310` | Port for the local server the app talks to. |
| `OPENAI_MODEL_VISION` | no | `gpt-4o` | Model that reads cover photos. |
| `OPENAI_MODEL_TEXT` | no | `gpt-4o-mini` | Model that estimates prices and writes listings. |
| `DAILY_ENRICH_LIMIT` | no | `100` | Most AI cover reads per day, to cap spending on them (pricing and listing drafts are not counted). A whole number; `0` allows none, and anything else falls back to `100`. The count starts again at midnight UTC; a read that fails is not counted. |
| `PRICE_HEURISTIC` | no | `balanced` | `conservative` (-10%), `balanced` or `aggressive` (+10%), applied to the AI's price estimate; anything else counts as `balanced`. The app's **Settings → Pricing mode** uses this unless you pick another mode there. |
| `ENABLE_OCR` | no | `false` | Set to `true` to read cover text on your computer before calling OpenAI. |
| `ALLOWED_HOSTS` | no | none | Extra host names the local server answers to. By default it answers only `localhost`, `127.0.0.1` and `[::1]`, and refuses uploads and changes sent from other sites. |
| `IMAGE_DIR` | no | `./data/images` | Where imported photos and their resized copies are kept. If you move that folder, set this to its new place. |
| `DEBUG_OPENAI` | no | `0` | Set to `1` to log OpenAI calls to the console. |
| `ALLOW_EXTERNAL_FETCH` | no | `false` | Reserved for a market-prices fetcher; the current one is a stub. |

## Notes
- Images are stored in `./data/images/<_id>/` with `original`, `display`, and `thumb` derivatives.
- Cover photos must be JPEG or PNG, up to 25 MB each. HEIC (the iPhone default) isn't supported: save those photos as JPEG first.
- A photo that looks like a comic you already have is skipped. A notice names each one and the comic it looks like, and stays until you close it; choose **Import anyway** on it to import them. Look before you close it: different issues with the same cover layout can look alike. The very same image file is never imported twice: importing it again after deleting its comic brings that comic back, and if a comic has lost its pictures, importing its file again puts them back. A new photo of a deleted comic is imported as a new comic.
- Corrections you save in the drawer are what the grid, search, filters, dashboard, prices and listings use. Re-enriching from the drawer asks before replacing them, and before replacing details you typed and have not saved. Correcting which comic it is (title, series, issue, publisher or characters) hides the AI's summary of the old reading and removes its price, so price it again.
- Pricing and listing drafts need a title or a series, from the AI's reading or typed in the drawer. A comic with neither is not sent to OpenAI; pricing several at once skips it and says how many were skipped. If you change which comic it is while a price or a draft is on its way, that result is dropped and you are asked to run it again.
- OCR is optional; set `ENABLE_OCR=true` in `.env` and restart the app. If it fails (for example, its language data can't be downloaded), covers are read without it.
- **Del** and **Delete** remove a comic from the library; they do not erase it. It no longer shows in the grid, search, dashboard or exports, but its record stays in MongoDB and its photos stay in `data/images/<_id>/`. **Undo** on the notice brings it back for a few seconds; after that, importing the very same image file again brings it back. There is no trash view yet.
- AI cover reads have a daily limit, which starts again at midnight UTC. Adjust `DAILY_ENRICH_LIMIT`. Price estimates and listing drafts also call OpenAI and are not counted or limited.
- `npm run backfill:hashes` adds the duplicate check to comics imported by older versions. It removes only exact copies of the same file from the library (as **Delete** does), keeps the copy that has your corrections, prices, tags or condition (both, if both do), and lists look-alike photos without changing them. Run `npm run backfill:hashes -- --dry-run` first to see what it would do.
- Export selected items as a zip with their JSON data and thumbnail images. `latestPriceSuggested` is the price the app shows, or `null`; an older estimate made before you corrected which comic it is has `"outdated": true`. If a comic's picture file is missing from the images folder, the comic is still in the JSON, its picture is left out, and the notice and a `missing_images.txt` in the zip say which.

## API (JSON envelopes)
All endpoints return `{ ok, data, error }`. See `server/routes/*`.

## Keyboard Shortcuts
- **U** – Upload dialog
- **P** – Price (in drawer)
- **S** – Save (in drawer)
- **L** – Listing (saves the drawer, then drafts a sale listing; copy it with the buttons under it)
- **Esc** – Close a dialog, or the drawer (in a drawer field, the first Esc leaves the field)
- **Tab** to a comic's title and press **Enter** to open it

## Testing
```bash
npm test
```

## Data and AI services
- The cover photos you import are sent to OpenAI to read their details. Those details are then sent to OpenAI to estimate prices and draft sale listings.
- Your collection stays on your computer: in your MongoDB database and in `data/`.
- If you turn on OCR, it runs on your computer, but the first time it downloads its English language data from the jsDelivr CDN and keeps it in `data/ocr`.
- Uploads are checked by file type and size. To clear the daily cover-read counter, delete `data/daily_limits.json`.

## Troubleshooting
- **"Can't reach MongoDB" when the app starts:** MongoDB is not running, or `MONGODB_URI` in `.env` points somewhere else. Start MongoDB (for example `mongod`, or the MongoDB service on Windows), then open the app again.
- **"MONGODB_URI is not set":** copy `.env.example` to `.env`.
- **"Can't reach MongoDB" while you use the app:** MongoDB stopped. Start it again, then repeat what you were doing.
- **"OPENAI_API_KEY is not set"** when you enrich, price or draft a listing: add your key to `.env`, then restart the app. Browsing your collection works without one.
- **"Port 4310 is already in use":** Comic Cataloguer is probably open already. Close it, or set another `PORT` in `.env`.
- **`npm run dev` shows "No server on port 4310":** read the server message above it in the terminal; it says what is wrong (most often MongoDB is not running).

## Known Limitations
- **No installers yet.** `npm run dist` is not ready to use: a packaged app ships without a `.env` and has no screen for `MONGODB_URI` or the OpenAI key, so it stops at startup. Run from source as above.
- **Settings are per-renderer-window.** Preferences (theme, pricing mode, auto-enrich) live in `localStorage` and don't sync between separate windows.
- **No live sales data yet.** Comparable sales ("comps") are not fetched from any marketplace, so prices come from the AI estimate only (it weighs condition, publisher, characters, era and variants), with your Conservative / Aggressive setting applied.
- **How search works.** It looks in the title, series, characters, summary and tags. The start of a word is enough ("bat" finds Batman), except in the summary, which needs whole words. A number must match the issue number, a number in the title, series, characters or tags, or a four-digit year on the cover: `batman 423` finds Batman #423. Several words find comics with any of them. `-foo` leaves out comics with the whole word "foo" (`-spider-man` leaves out Spider-Man, not Iron Man), and `"exact phrase"` matches that phrase only.

## Security
Please report security problems privately, as described in the [security policy](https://github.com/starchild-innovations/.github/blob/main/SECURITY.md), not in a public issue.

## Contributing
Issues and pull requests are welcome. See the [contributing guide](https://github.com/starchild-innovations/.github/blob/main/CONTRIBUTING.md).

## License
MIT. Copyright (c) 2026 Starchild Innovations LLC. See [LICENSE](LICENSE).
