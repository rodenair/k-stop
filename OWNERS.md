# Updating the K-Stop menu

The menu is a Google Sheet. Nobody needs to touch this repository to change a
price, mark something sold out, or add a product.

| | |
|---|---|
| **The sheet** | [K-Stop — Products](https://docs.google.com/spreadsheets/d/1q2QZ7Hx2SgUVmoaon2RtDt1s3XJ3QrLYTktmCqnCgC4/edit) |
| **Photo drop-box** | [K-Stop — new product photos](https://drive.google.com/drive/folders/1ywLNgpwKDEQGXMqiGnwitlgweEvbYIv_) |
| **Guide for the shop** | [How to update the menu](https://docs.google.com/document/d/1oSAKW3O_YxSIDg6tQ6AIWL9VYPwgy_RXkPQ5YwamBMs/edit) — plain English, written for the owners |

That last document is the one to send to whoever runs the shop. This file is the
technical half.

## How a change reaches the site

```
Google Sheet  ──CSV──►  build/sync-menu.mjs  ──►  products.html
                                              └─►  index.html   #menu, .picks, JSON-LD
                                                      ▲
        .github/workflows/sync-menu.yml (every 15 min, commits if changed)
                                                      ▼
                                              Vercel deploys the commit
```

Two independent paths, so a change is never stranded:

- **The scheduled workflow** reads the sheet every 15 minutes and commits when
  the output changed. That commit is what deploys.
- **Vercel's own build** runs the same script (`vercel.json` → `buildCommand`),
  so any deploy — a code push, a manual redeploy — also picks up the sheet as it
  is at that moment.

## The sheet is public, deliberately

The build reads the sheet over plain HTTPS with no credentials, which requires it
to be shared as **Anyone with the link → Viewer**. Anyone with the URL can read
every cell.

That is fine for a menu and it is the reason this design has no login to
maintain. It does mean the sheet must never hold supplier costs, margins, staff
notes or personal information. That warning is repeated at the top of the owners'
guide.

If the sharing setting is ever reset, the build says so in plain terms
(`got an HTML page instead of CSV`) and falls back to the cache rather than
shipping an empty menu.

## Running it by hand

```bash
node build/sync-menu.mjs                          # read the live sheet
node build/sync-menu.mjs --offline                # build from the cached copy
node build/sync-menu.mjs --from-file some.csv     # build from a local CSV
node build/sync-menu.mjs --from-file x.csv --write-cache   # …and reseed the cache
```

Re-running is safe: the script only ever replaces the text between the
`MENU:START` / `MENU:END` and `PICKS:START` / `PICKS:END` markers in
`index.html`, plus the `hasMenu` branch of the JSON-LD. Running it twice on
unchanged input produces no diff.

`build/menu-cache.json` is the last sheet that parsed cleanly, committed on
purpose. It is what the build falls back to when Google is unreachable — a bad
minute at Google should not blank the shop's menu. Only a real fetch (or an
explicit `--write-cache`) updates it, so a local test file can never become the
thing production falls back to.

## What is generated and what is not

**Generated — do not hand-edit:**

- `products.html` — the whole file
- `index.html` — only between the four markers, plus the JSON-LD `hasMenu`
- `build/menu-cache.json`

Everything else in `index.html` is hand-written and the script does not touch it.
That includes the "Off the wall" posters, which are shop signage rather than
products.

## How the columns are read

| Column | Behaviour |
|---|---|
| **Category** | Groups items. Category order on the page is the order categories first appear in the sheet. |
| **Name** | Required. A row without one is skipped with a warning. |
| **Description** | Optional. |
| **Price** | `149`, `₱149`, `1,490`, `149.00` all work. Blank means "Ask in store". Junk logs a warning and is treated as blank rather than crashing. |
| **Variations** | Comma-separated, with an optional trailing price each: `Blueberry cheesecake ₱89, Mango shortcake ₱120`. **A comma inside a flavour name will split it** — that is the one sharp edge of using a spreadsheet, and it is called out in the owners' guide. |
| **Photo** | A filename in `public/images/products/`. A name that is not there logs a warning and the item renders without a picture. |
| **Alt text** | Used verbatim. A photo without alt text logs a warning. |
| **Sold out?** | Keeps the item visible, greyed, badged "Sold out today". Blank means no. |
| **Show on site?** | Unticked removes the item entirely. **Blank means yes** — an owner who types a new row and forgets the last column should see their product, not silently lose it. |

Both tick-box columns accept `TRUE`/`FALSE`, `yes`/`no`, `y`/`n`, `x`, `1`/`0`.

Row order within a category is the display order. Owners reorder the page by
dragging rows, which is a great deal easier on a phone than keeping a column of
numbers in sync.

## Where things appear

A product with a photo becomes a card; one without becomes a list row. That is a
layout constraint rather than a rule someone invented: `.bento__item` is
image-led and an empty image well reads as a loading bug.

It also decides the homepage. `index.html` shows the photographed items — the
same nine it has always shown — and the rest fill the `.picks` lists below.
`/products` shows everything. Add a photo to a drink and it joins the homepage
automatically.

## Adding a photo

Owners drop the picture in the Drive folder above. It needs resizing before it
can ship, so this part is not self-service:

1. Export at 720×900, `.webp`, quality ~82.
2. Save to `public/images/products/`.
3. Put the filename in the sheet's **Photo** column and write **Alt text**.

The repo's convention is that `.png`/`.jpg` masters may be committed but are
excluded from deploy by `.vercelignore`; only the `.webp` is served.

## Still outstanding, unrelated to the menu

The Google review link is still the placeholder "get directions" URL, flagged in
the banner at the top of `index.html`. It appears in two review-labelled places
in `index.html` and three in `review.html`. Replacing it is a five-minute job
once someone pulls the real link from Google Business Profile → "Ask for
reviews". The `/review` route is encoded in the printed QR cards already on the
shop's tables, so that route must keep working whatever else changes.
