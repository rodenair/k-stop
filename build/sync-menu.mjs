/* K-Stop — builds the menu from the "K-Stop — Products" Google Sheet.
   No dependencies.

   Writes three things:
     · products.html                     the full catalogue page
     · index.html  MENU / PICKS blocks   the homepage menu, between markers
     · index.html  JSON-LD hasMenu       the structured data Google reads

   Before this existed every price lived in two places — the visible markup
   and the JSON-LD block in the <head> — and the two had already drifted:
   the JSON-LD advertised "No-Bake Blueberry Cheesecake" and "Mango &
   Strawberry Shortcake" as separate items long after the page had merged
   them into one "Cakes in a Cup" card. Both now come off the same row of
   the same spreadsheet, so they cannot disagree again.

     node build/sync-menu.mjs                     fetch the live sheet
     node build/sync-menu.mjs --from-file x.csv   build from a local CSV
     node build/sync-menu.mjs --offline           build from the cache

   Exit code is 0 whenever a site was produced, including when it fell back
   to the cache. A shop's menu going blank because Google had a bad minute
   is worse than a menu that is fifteen minutes stale. */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const CACHE = join(HERE, 'menu-cache.json');

/* The sheet is read as a plain CSV export rather than through the gviz
   endpoint. gviz infers a type per column, which turns a price of 149 into
   "149.0" and empties trailing columns unpredictably; export?format=csv is a
   faithful dump of what is in the cells. It needs the sheet shared as
   "anyone with the link can view", which also makes it publicly readable —
   see OWNERS.md. */
const SHEET_ID = '1q2QZ7Hx2SgUVmoaon2RtDt1s3XJ3QrLYTktmCqnCgC4';
const CSV_URL =
  process.env.MENU_CSV_URL ||
  `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=0`;

const ORIGIN = 'https://k-stop.vercel.app';
const PHOTO_DIR = 'public/images/products';

const warnings = [];
const warn = (msg) => { warnings.push(msg); console.warn(`  ! ${msg}`); };

/* ─────────────────────────── CSV ───────────────────────────
   RFC 4180: quoted fields may contain commas, newlines and doubled
   quotes. Sheets quotes anything containing a comma, and product
   descriptions are full of them, so a naive split on "," corrupts
   roughly half the rows. */
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false, i = 0;
  text = text.replace(/^﻿/, '');            // Sheets prepends a BOM

  while (i < text.length) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"') { quoted = true; i++; continue; }
    if (c === ',') { row.push(field); field = ''; i++; continue; }
    if (c === '\r') { i++; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += c; i++;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

/* Headers are matched loosely — trimmed, lowercased, punctuation dropped —
   so "Sold out?" still resolves if someone retypes it as "Sold Out". */
const normalise = (s) => s.trim().toLowerCase().replace(/[?:.]/g, '').replace(/\s+/g, ' ');

const TRUTHY = new Set(['true', 'yes', 'y', 'x', '1', '✓', 'ticked', 'oo']);
const FALSY = new Set(['false', 'no', 'n', '0', '']);

function parseBool(raw, { blank }) {
  const v = normalise(raw || '');
  if (v === '') return blank;
  if (TRUTHY.has(v)) return true;
  if (FALSY.has(v)) return false;
  warn(`could not read "${raw}" as a yes/no — treating it as ${blank ? 'yes' : 'no'}`);
  return blank;
}

/* Accepts 149, ₱149, P149, 1,490, 149.00 — whatever an owner types in a
   hurry. Anything genuinely unreadable becomes "no price", which the page
   renders as "Ask in store", rather than crashing the build. */
function parsePrice(raw, where) {
  const s = (raw || '').replace(/[₱P₽\s,]/gi, '').trim();
  if (s === '') return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) {
    warn(`${where}: price "${raw}" is not a number — showing "Ask in store" instead`);
    return null;
  }
  return n;
}

/* "Blueberry cheesecake ₱89, Mango shortcake ₱120" → two named variants
   with their own prices. A trailing price is optional; "Spam, Tuna" is
   just as valid. The comma is the separator, which is why OWNERS.md tells
   owners not to put one inside a flavour name. */
function parseVariations(raw, where) {
  if (!raw || !raw.trim()) return [];
  return raw.split(',').map((chunk) => {
    const m = chunk.trim().match(/^(.*?)[\s—–-]*(?:[₱P]\s*([\d,.]+))?$/i);
    const name = (m?.[1] || chunk).trim();
    const price = m?.[2] ? parsePrice(m[2], where) : null;
    return { name, price };
  }).filter((v) => v.name !== '');
}

const peso = (n) => `₱${Number.isInteger(n) ? n : n.toFixed(2)}`;

/* One rule covers every case on the menu: gather the base price and any
   variant prices, then show a single figure, a range, or nothing. */
function priceLabel(p) {
  const all = [p.price, ...p.variations.map((v) => v.price)].filter((n) => n !== null);
  if (!all.length) return 'Ask in store';
  const lo = Math.min(...all), hi = Math.max(...all);
  return lo === hi ? peso(lo) : `${peso(lo)} – ${peso(hi)}`;
}

const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

/* ─────────────────────── load & shape ─────────────────────── */
function rowsToMenu(rows) {
  const head = rows[0].map(normalise);
  const col = (name) => head.indexOf(name);
  const idx = {
    category: col('category'), name: col('name'), description: col('description'),
    price: col('price'), variations: col('variations'), photo: col('photo'),
    alt: col('alt text'), soldOut: col('sold out'), show: col('show on site'),
  };
  if (idx.category < 0 || idx.name < 0) {
    throw new Error(
      'the sheet has no "Category" or "Name" column — has the heading row been ' +
      `renamed or deleted? Found: ${rows[0].join(', ')}`
    );
  }

  const at = (row, i) => (i < 0 ? '' : (row[i] || '').trim());
  const products = [];

  rows.slice(1).forEach((row, n) => {
    const category = at(row, idx.category);
    const name = at(row, idx.name);
    const where = `row ${n + 2} (${name || 'unnamed'})`;

    if (!name) { warn(`${where}: no name — row skipped`); return; }
    if (!category) { warn(`${where}: no category — row skipped`); return; }
    /* Blank defaults to visible. An owner who types a new row and forgets
       the last column should see their product, not silently lose it. */
    if (!parseBool(at(row, idx.show), { blank: true })) return;

    const photo = at(row, idx.photo);
    if (photo && !existsSync(join(ROOT, PHOTO_DIR, photo))) {
      warn(`${where}: photo "${photo}" is not in ${PHOTO_DIR}/ — showing the item without a picture`);
    }
    const alt = at(row, idx.alt);
    if (photo && !alt) warn(`${where}: has a photo but no alt text`);

    products.push({
      category, name,
      description: at(row, idx.description),
      price: parsePrice(at(row, idx.price), where),
      variations: parseVariations(at(row, idx.variations), where),
      photo: photo && existsSync(join(ROOT, PHOTO_DIR, photo)) ? photo : '',
      alt,
      soldOut: parseBool(at(row, idx.soldOut), { blank: false }),
    });
  });

  /* Category order is the order categories first appear in the sheet, and
     item order is row order. Owners reorder the page by dragging rows,
     which beats asking them to keep a column of numbers in sync. */
  const categories = [];
  for (const p of products) {
    let c = categories.find((c) => c.name === p.category);
    if (!c) categories.push((c = { name: p.category, products: [] }));
    c.products.push(p);
  }
  return { categories, builtAt: new Date().toISOString() };
}

async function loadMenu(argv) {
  const fileArg = argv.indexOf('--from-file');
  if (argv.includes('--offline')) return useCache('asked for --offline');

  /* Every failure below lands in the same place: fall back to the cache and
     still produce a site. A renamed heading row is the likeliest way an
     owner breaks this, and it must not take the menu down with it. */
  try {
    let csv;
    if (fileArg > -1) {
      console.log(`Reading ${argv[fileArg + 1]}`);
      csv = readFileSync(argv[fileArg + 1], 'utf8');
    } else {
      console.log(`Fetching ${CSV_URL.replace(SHEET_ID, SHEET_ID.slice(0, 8) + '…')}`);
      const res = await fetch(CSV_URL, { redirect: 'follow' });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      csv = await res.text();
      /* A sheet that is not link-shared answers 200 with a sign-in page, so
         the status code alone does not prove we got data. */
      if (/^\s*</.test(csv)) {
        throw new Error('got an HTML page instead of CSV — is the sheet still shared with "anyone with the link"?');
      }
    }
    const menu = rowsToMenu(parseCsv(csv));
    /* Only the real sheet earns a place in the cache. A local file passed
       for testing must never become the thing production falls back to —
       pass --write-cache to seed it deliberately. */
    if (fileArg < 0 || argv.includes('--write-cache')) cache(menu);
    return menu;
  } catch (err) {
    return useCache(err.message);
  }
}

/* The last menu that parsed cleanly, committed to the repo. It is what the
   build falls back to when Google is unreachable, so it has to be written
   whenever a real sheet is read — not only on a live fetch. */
function cache(menu) {
  mkdirSync(HERE, { recursive: true });
  writeFileSync(CACHE, JSON.stringify(menu, null, 2) + '\n');
  return menu;
}

function useCache(why) {
  if (!existsSync(CACHE)) {
    console.error(`\nCannot read the sheet (${why}) and there is no cache to fall back on.`);
    process.exit(1);
  }
  warn(`could not read the sheet (${why}) — building from the last good copy in build/menu-cache.json`);
  return JSON.parse(readFileSync(CACHE, 'utf8'));
}

/* ───────────────────────── rendering ─────────────────────────
   Everything reuses the classes already in styles.css. Products with a
   photo become .bento__item cards; the rest become a .plist row, because
   the card layout is image-led and looks broken without one. That is also
   why the homepage shows exactly the photographed items — it is the same
   nine it has always shown. */

function renderVariations(p) {
  if (!p.variations.length) return '';
  const items = p.variations.map((v) =>
    `<li>${esc(v.name)}${v.price !== null ? ` <span>${peso(v.price)}</span>` : ''}</li>`
  ).join('\n              ');
  return `\n            <ul class="bento__vars">\n              ${items}\n            </ul>`;
}

function renderCard(p) {
  const soldOut = p.soldOut ? ' bento__item--soldout' : '';
  const badge = p.soldOut ? '\n            <p class="soldout">Sold out today</p>' : '';
  const desc = p.description ? `\n            <p>${esc(p.description)}</p>` : '';
  return `        <article class="bento__item${soldOut}">
          <div class="bento__img">
            <img src="${PHOTO_DIR}/${esc(p.photo)}" alt="${esc(p.alt)}" width="720" height="900" loading="lazy" decoding="async">
          </div>
          <div class="bento__body">
            <h3>${esc(p.name)}</h3>${desc}${badge}
            <p class="price">${esc(priceLabel(p))}</p>${renderVariations(p)}
          </div>
        </article>`;
}

function renderListRow(p) {
  const note = [
    p.description,
    p.variations.length ? p.variations.map((v) =>
      v.price !== null ? `${v.name} ${peso(v.price)}` : v.name).join(', ') : '',
  ].filter(Boolean).join(' ');
  const sub = note ? `<span class="plist__note">${esc(note)}</span>` : '';

  /* Nothing is gained by printing "Ask in store" seven times down a list of
     toppings that have never had a published price. The column only appears
     where there is something to say. */
  const hasPrice = p.price !== null || p.variations.some((v) => v.price !== null);
  const label = p.soldOut ? 'Sold out today' : hasPrice ? priceLabel(p) : '';
  const price = label ? `\n          <span class="plist__price">${esc(label)}</span>` : '';

  return `        <li class="plist__item${p.soldOut ? ' is-soldout' : ''}">
          <span class="plist__name">${esc(p.name)}${sub}</span>${price}
        </li>`;
}

function renderCategory(cat, { heading = 'h3' } = {}) {
  const withPhoto = cat.products.filter((p) => p.photo);
  const without = cat.products.filter((p) => !p.photo);
  const out = [`      <${heading} class="menu-group">${esc(cat.name)}</${heading}>`];
  if (withPhoto.length) {
    out.push('      <div class="bento">', withPhoto.map(renderCard).join('\n\n'), '      </div>');
  }
  if (without.length) {
    out.push('      <ul class="plist">', without.map(renderListRow).join('\n'), '      </ul>');
  }
  return out.join('\n');
}

/* The homepage keeps showing the photographed items, as it always has. */
const homeCategories = (menu) =>
  menu.categories
    .map((c) => ({ name: c.name, products: c.products.filter((p) => p.photo) }))
    .filter((c) => c.products.length);

/* …and the picks block keeps showing the rest, in the same four-column
   layout the shop's DIY lists have always used. */
const pickCategories = (menu) =>
  menu.categories
    .map((c) => ({ name: c.name, products: c.products.filter((p) => !p.photo) }))
    .filter((c) => c.products.length);

function renderPicks(menu) {
  const blocks = pickCategories(menu).map((c) => {
    const items = c.products.map((p) => {
      const extra = p.variations.length
        ? ` <span>${esc(p.variations.map((v) => v.name).join(', '))}</span>`
        : (p.description ? ` <span>${esc(p.description.replace(/\.$/, '').toLowerCase())}</span>` : '');
      const price = p.price !== null ? ` <span>${peso(p.price)}</span>` : '';
      const soldOut = p.soldOut ? ' class="is-soldout"' : '';
      return `            <li${soldOut}>${esc(p.name)}${extra}${price}</li>`;
    }).join('\n');
    return `        <div class="pick">
          <h4>${esc(c.name)}</h4>
          <ul>
${items}
          </ul>
        </div>`;
  }).join('\n');
  return `      <div class="picks">\n${blocks}\n      </div>`;
}

/* ───────────────────────── JSON-LD ───────────────────────── */
function updateJsonLd(html, menu) {
  const re = /(<script type="application\/ld\+json">\n)([\s\S]*?)(\n<\/script>)/;
  const m = html.match(re);
  if (!m) throw new Error('could not find the JSON-LD block in index.html');

  const data = JSON.parse(m[2]);
  data.hasMenu = {
    '@type': 'Menu',
    name: 'K-Stop Food to Go',
    hasMenuSection: menu.categories.map((c) => ({
      '@type': 'MenuSection',
      name: c.name,
      hasMenuItem: c.products.map((p) => {
        const item = { '@type': 'MenuItem', name: p.name };
        if (p.description) item.description = p.description;
        /* Only a real number becomes an Offer. Inventing a price for
           "Ask in store" would put a number in Google's index that the
           shop never quoted. */
        if (p.price !== null) {
          item.offers = { '@type': 'Offer', price: String(p.price), priceCurrency: 'PHP' };
        }
        if (p.variations.some((v) => v.price !== null)) {
          item.menuAddOn = p.variations.filter((v) => v.price !== null).map((v) => ({
            '@type': 'MenuItem', name: v.name,
            offers: { '@type': 'Offer', price: String(v.price), priceCurrency: 'PHP' },
          }));
        }
        return item;
      }),
    })),
  };

  /* "</script" inside a JSON string would end the block early. */
  const json = JSON.stringify(data, null, 2).replace(/<\//g, '<\\/');
  return html.replace(re, `$1${json}$3`);
}

/* ───────────────────── index.html rewrite ───────────────────── */
function replaceBetween(html, label, body) {
  const re = new RegExp(`(<!-- ${label}:START[\\s\\S]*?-->\\n)[\\s\\S]*?(  *<!-- ${label}:END -->)`);
  if (!re.test(html)) throw new Error(`could not find the ${label}:START / ${label}:END markers in index.html`);
  return html.replace(re, `$1${body}\n$2`);
}

/* ───────────────────── products.html ───────────────────── */
function renderProductsPage(menu, indexHtml) {
  /* Nav and footer are lifted straight out of index.html so the two pages
     cannot drift apart. Bare "#section" links have to become "/#section"
     here, or they would scroll to nothing on this page. */
  const grab = (re, what) => {
    const m = indexHtml.match(re);
    if (!m) throw new Error(`could not find the ${what} in index.html`);
    return m[0];
  };
  const toHome = (s) => s.replace(/href="#(?!top")/g, 'href="/#').replace(/href="#top"/g, 'href="/"');
  const nav = toHome(grab(/<header class="nav" id="nav">[\s\S]*?<\/header>/, 'site header'));
  const footer = grab(/<footer class="footer">[\s\S]*?<\/footer>/, 'site footer');

  const sections = menu.categories.map((c) => renderCategory(c, { heading: 'h2' })).join('\n\n');

  return `<!DOCTYPE html>
<!-- Generated by build/sync-menu.mjs from the "K-Stop — Products" Google
     Sheet. Do not edit by hand — every change here is overwritten by the
     next sync. Edit the sheet instead; see OWNERS.md. -->
<html lang="en-PH">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">

<title>Everything we sell — K-Stop Korean Mart, Balanga City</title>
<meta name="description" content="The full K-Stop line-up: bento boxes, kimbap, japchae and sweets, plus the ramyeon packs, toppings, drinks and Korean snacks on the shelf in Balanga City, Bataan.">

<link rel="canonical" href="${ORIGIN}/products">

<meta property="og:type" content="website">
<meta property="og:title" content="Everything we sell — K-Stop Korean Mart">
<meta property="og:description" content="Bento boxes, kimbap, japchae and sweets, plus the ramyeon packs, toppings, drinks and snacks on the shelf.">
<meta property="og:url" content="${ORIGIN}/products">
<meta property="og:image" content="${ORIGIN}/${PHOTO_DIR}/image-jeyuk-bokkeum.webp">

<link rel="icon" href="public/images/favicon-32.png" sizes="32x32">
<link rel="apple-touch-icon" href="public/images/apple-touch-icon.png">

<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Archivo+Black&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">

<link rel="stylesheet" href="styles.css">
</head>
<body class="intro-seen">

<a class="skip" href="#main">Skip to content</a>

${nav}

<main id="main">

  <section class="section section--cream" id="products">
    <div class="wrap">
      <header class="head">
        <p class="kicker">Everything we sell</p>
        <h1>The full line-up</h1>
        <p class="sub">Cooked in-house and packed fresh, plus the packs, toppings, drinks and snacks on the shelf. Prices and stock shift with what has come in — anything marked sold out is back soon.</p>
      </header>

${sections}

      <p class="foot-note">
        To order, <a href="https://www.facebook.com/profile.php?id=61590482188708" target="_blank" rel="noopener">message us on Facebook</a>
        or call <a href="tel:+639175280162">0917 528 0162</a>. Cash · GCash · Card.
        <br><a href="/#menu">← Back to the homepage menu</a>
      </p>
    </div>
  </section>

</main>

${footer}

<script src="script.js"></script>
</body>
</html>
`;
}

/* ───────────────────────── main ───────────────────────── */
const menu = await loadMenu(process.argv.slice(2));

const counts = menu.categories.map((c) => `${c.name} (${c.products.length})`).join(', ');
console.log(`\n${menu.categories.reduce((n, c) => n + c.products.length, 0)} products: ${counts}`);

const indexPath = join(ROOT, 'index.html');
let html = readFileSync(indexPath, 'utf8');

html = replaceBetween(html, 'MENU', homeCategories(menu).map((c) => renderCategory(c)).join('\n\n'));
html = replaceBetween(html, 'PICKS', renderPicks(menu));
html = updateJsonLd(html, menu);
writeFileSync(indexPath, html);

writeFileSync(join(ROOT, 'products.html'), renderProductsPage(menu, html));

console.log(`\nWrote index.html and products.html`);
if (warnings.length) {
  console.log(`\n${warnings.length} warning(s) above — the site still built.`);
}
