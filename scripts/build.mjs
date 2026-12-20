#!/usr/bin/env node
// RighTool.ai production build — ZERO dependencies (node:fs/path/vm/zlib
// only, no package.json, no jsdom at build time).
//
// vercel.json runs this as buildCommand with outputDirectory "dist":
//   1. copy committed static/generated files into dist/ (api/ and
//      vercel.json are NOT copied: api/mcp.js is discovered as a function
//      from the repo root, vercel.json is read before the build)
//   2. extract inline <style> -> dist/assets/app.css and the three body
//      inline scripts -> dist/assets/app.js (with two small patches so the
//      client reuses the prerendered #pageSchema instead of duplicating it)
//   3. prerender every route by executing the app's own data+view scripts
//      in a vm with a minimal DOM stub, capturing setMeta/setSchema output
//      and #app innerHTML, then assembling the snapshot by string surgery
//      on index.html. Home -> dist/index.html, others -> dist/pages/<route>.html
//      (reached through vercel.json rewrites, after Markdown negotiation).
//
// Before changing content: edit index.html, then run
//   node scripts/generate.mjs --content-date YYYY-MM-DD --date YYYY-MM-DD --sync-mcp api/mcp.js
// and commit the regenerated outputs with index.html. This build asserts
// routes vs vercel.json rewrites + Markdown twins + sitemap + llms.txt, so
// drift fails the deploy instead of shipping stale agent surfaces.
//
// The DOM stub fails loudly if a view mutates a node the assembler does
// not know how to splice back into the snapshot (see HANDLED below), so
// future view changes cannot silently drop prerendered content.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';

const here = path.dirname(new URL(import.meta.url).pathname);
const staging = path.resolve(here, '..');
const dist = path.join(staging, 'dist');
const indexHtml = fs.readFileSync(path.join(staging, 'index.html'), 'utf8');
const stagingVercel = JSON.parse(fs.readFileSync(path.join(staging, 'vercel.json'), 'utf8'));
const escAttr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const escText = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

/* ---------- extract shared assets (same as prerender.mjs) ---------- */
const styleBlocks = [...indexHtml.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)];
if (styleBlocks.length !== 1) throw new Error('expected 1 <style>');
const bodyStart = indexHtml.indexOf('<body>');
const bodyScripts = [...indexHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
  .filter(m => m.index > bodyStart && !/\bsrc=/.test(m[1]));
if (bodyScripts.length !== 3) throw new Error('expected 3 body inline scripts');
let appJs = bodyScripts.map(m => m[2]).join('\n;\n');
for (const [from, to] of [
  ['var pageSchemaEl = null;', "var pageSchemaEl = document.getElementById('pageSchema');"],
  ['function route(){', "function route(){\n      document.documentElement.removeAttribute('data-prerendered-route');"],
]) {
  if (appJs.split(from).length !== 2) throw new Error('patch anchor not unique: ' + from);
  appJs = appJs.replace(from, to);
}

/* ---------- minimal DOM stub ---------- */
class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = []; this.attrs = {}; this.dataset = {}; this.style = {};
    this._class = new Set(); this._innerHTML = ''; this._text = ''; this.value = '';
    this.classList = {
      add: c => this._class.add(c),
      remove: c => this._class.delete(c),
      contains: c => this._class.has(c),
      toggle: (c, force) => { const on = force === undefined ? !this._class.has(c) : !!force;
        on ? this._class.add(c) : this._class.delete(c); return on; },
    };
  }
  get id() { return this.attrs.id || ''; }
  set id(v) { this.attrs.id = String(v); }
  get className() { return [...this._class].join(' '); }
  set className(v) { this._class = new Set(String(v).split(/\s+/).filter(Boolean)); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = v; }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  appendChild(c) { this.children.push(c); return c; }
  addEventListener() {}
  scrollIntoView() {}
  querySelectorAll(sel) {
    if (sel === '.chip') return this.children.filter(c => c._class.has('chip'));
    return [];
  }
  querySelector() { return new El('div'); }
  set innerHTML(v) { this._innerHTML = String(v); this.children = []; }
  get innerHTML() {
    return this.children.length ? this.children.map(serializeEl).join('') : this._innerHTML;
  }
  set textContent(v) { this._text = String(v); this.children = []; this._innerHTML = ''; }
  get textContent() { return this._text; }
}
function serializeEl(el) {
  const tag = el.tagName.toLowerCase();
  const cls = el.className ? ` class="${escAttr(el.className)}"` : '';
  const data = Object.entries(el.dataset)
    .map(([k, v]) => ` data-${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}="${escAttr(v)}"`).join('');
  return `<${tag}${cls}${data}>${escText(el._text)}${el.innerHTML}</${tag}>`;
}

const NAV_KEYS = [...indexHtml.matchAll(/data-nav="([^"]+)"/g)].map(m => m[1]);
// Ids whose post-render mutations the assembler splices into the snapshot,
// plus listener-only ids that need no splicing. Anything else mutated = error.
const HANDLED = new Set(['app', 'footCats', 'dirGrid', 'dirCount', 'catChips',
  'priceChips', 'dirEmpty', 'dirQ', 'dirSponsored', 'fTier',
  // Submit-form attribution hidden fields: values are per-visitor, set
  // client-side at runtime; prerender ships them empty on purpose.
  'fReferrer', 'fLanding', 'fUtmSource', 'fUtmMedium', 'fUtmCampaign',
  // Review-form attribution hidden fields: same per-visitor treatment.
  'rReferrer', 'rLanding', 'rUtmSource', 'rUtmMedium', 'rUtmCampaign']);
const LISTENER_ONLY = new Set(['mobileNav', 'burger', 'heroSearch', 'heroQ',
  'newsForm', 'dirSort', 'submitForm', 'contactForm', 'cCopy', 'cDownload', 'reviewForm']);

function renderRoute(route) {
  const registry = new Map();
  const byId = id => {
    if (!registry.has(id)) { const el = new El('div'); el.attrs.id = id; registry.set(id, el); }
    return registry.get(id);
  };
  const head = new El('head');
  const metaDesc = new El('meta');
  const navStubs = NAV_KEYS.map(k => { const a = new El('a'); a.dataset.nav = k; return a; });
  let tierStubs = null;
  const document = {
    title: '', referrer: '', head, body: new El('body'), documentElement: new El('html'),
    getElementById: byId,
    createElement: tag => new El(tag),
    addEventListener() {}, execCommand() { return true; },
    querySelector(sel) {
      if (sel === 'meta[name="description"]') return metaDesc;
      return new El('div');
    },
    querySelectorAll(sel) {
      if (sel === '#mainNav a') return navStubs;
      if (sel === '.tier button') {
        if (!tierStubs) {
          tierStubs = [...byId('app')._innerHTML.matchAll(/data-tier="([^"]+)"/g)]
            .map(m => { const b = new El('button'); b.dataset.tier = m[1]; return b; });
        }
        return tierStubs;
      }
      return [];
    },
  };
  const dataLayer = [];
  const sandbox = {
    console: { info() {}, log() {}, warn() {}, error() {} },
    document, navigator: {}, URL, URLSearchParams,
    location: { pathname: route, search: '', hash: '', origin: 'https://rightool.ai',
      href: 'https://rightool.ai' + route },
    history: { pushState() {}, replaceState() {}, scrollRestoration: 'auto' },
    dataLayer, gtag: (...a) => dataLayer.push(a),
    addEventListener() {}, scrollTo() {},
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  // Data, app/router (calls route() at the end), WebMCP — as classic scripts.
  for (const m of bodyScripts) vm.runInContext(m[2], sandbox, { filename: 'index.html-inline.js' });

  const pageViews = dataLayer.filter(a => a[0] === 'event' && a[1] === 'page_view').map(a => a[2]);
  if (pageViews.length !== 1 || pageViews[0].page_path !== route)
    throw new Error(route + ': page_views ' + JSON.stringify(pageViews));
  const pageSchema = head.children.find(el => el.attrs.id === 'pageSchema');
  if (!pageSchema) throw new Error(route + ': no pageSchema captured');

  // Fail loudly on unhandled DOM mutations.
  for (const [id, el] of registry) {
    const mutated = el._innerHTML || el._text || el.children.length || el.value;
    if (mutated && !HANDLED.has(id) && !LISTENER_ONLY.has(id) &&
        !['canonicalLink', 'ogTitle', 'ogDesc', 'twTitle', 'twDesc', 'ogUrl', 'ogImage', 'twImage', 'mdAlternate'].includes(id))
      throw new Error(route + ': unhandled DOM mutation on #' + id + ' — extend build.mjs assembler');
  }

  /* Splice directory/submit post-render mutations into the #app string. */
  let appHtml = byId('app')._innerHTML;
  const splice = (from, to, label) => {
    if (!appHtml.includes(from)) throw new Error(route + ': splice anchor missing: ' + label);
    appHtml = appHtml.replace(from, to);
  };
  if (registry.has('dirGrid')) {
    splice('<div class="tool-grid" id="dirGrid"></div>',
      '<div class="tool-grid" id="dirGrid">' + byId('dirGrid')._innerHTML + '</div>', 'dirGrid');
    splice('<p class="result-count" id="dirCount" role="status" aria-live="polite"></p>',
      '<p class="result-count" id="dirCount" role="status" aria-live="polite">' + escText(byId('dirCount')._text) + '</p>', 'dirCount');
    splice('<div class="chip-row" id="catChips"><span class="lbl">Category</span></div>',
      '<div class="chip-row" id="catChips"><span class="lbl">Category</span>' +
        byId('catChips').children.map(serializeEl).join('') + '</div>', 'catChips');
    splice('<div class="chip-row" id="priceChips"><span class="lbl">Pricing</span></div>',
      '<div class="chip-row" id="priceChips"><span class="lbl">Pricing</span>' +
        byId('priceChips').children.map(serializeEl).join('') + '</div>', 'priceChips');
  }
  if (registry.has('dirSponsored') && byId('dirSponsored')._innerHTML) {
    splice('<div id="dirSponsored"></div>',
      '<div id="dirSponsored">' + byId('dirSponsored')._innerHTML + '</div>', 'dirSponsored');
  }
  if (registry.has('fTier') && byId('fTier').value) {
    splice('<input id="fTier" name="tier" readonly />',
      '<input id="fTier" name="tier" readonly value="' + escAttr(byId('fTier').value) + '" />', 'fTier');
    const picked = (tierStubs || []).find(b => b._class.has('pick-on'));
    if (picked) splice('<button type="button" data-tier="' + picked.dataset.tier + '">',
      '<button type="button" class="pick-on" data-tier="' + picked.dataset.tier + '">', 'tier pick-on');
  }
  if (!/<h1[\s>]/.test(appHtml)) throw new Error(route + ': no H1 in rendered #app');

  return {
    sandbox, appHtml,
    title: document.title,
    description: metaDesc.attrs.content,
    canonical: byId('canonicalLink').attrs.href,
    mdAlternate: byId('mdAlternate').attrs.href,
    ogTitle: byId('ogTitle').attrs.content, ogDesc: byId('ogDesc').attrs.content,
    ogUrl: byId('ogUrl').attrs.content,
    ogImage: byId('ogImage').attrs.content, twImage: byId('twImage').attrs.content,
    twTitle: byId('twTitle').attrs.content, twDesc: byId('twDesc').attrs.content,
    schemaJson: pageSchema._text,
    footCatsHtml: byId('footCats')._innerHTML,
    activeNav: (navStubs.find(a => a._class.has('active')) || {}).dataset?.nav || null,
  };
}

/* ---------- assemble snapshot by string surgery on index.html ---------- */
function assemble(route, r) {
  let html = indexHtml;
  const sub = (re, to, label) => {
    if (!re.test(html)) throw new Error(route + ': assembly anchor missing: ' + label);
    html = html.replace(re, to);
  };
  sub(/<html lang="en">/, `<html lang="en" data-prerendered-route="${route}">`, 'html tag');
  sub(/<title>[\s\S]*?<\/title>/, () => '<title>' + escText(r.title) + '</title>', 'title');
  sub(/(<meta name="description" content=")[^"]*(")/, (m, a, b) => a + escAttr(r.description) + b, 'description');
  for (const [id, attr, val] of [
    ['canonicalLink', 'href', r.canonical], ['mdAlternate', 'href', r.mdAlternate],
    ['ogTitle', 'content', r.ogTitle], ['ogDesc', 'content', r.ogDesc],
    ['ogUrl', 'content', r.ogUrl], ['twTitle', 'content', r.twTitle],
    ['twDesc', 'content', r.twDesc],
    ['ogImage', 'content', r.ogImage], ['twImage', 'content', r.twImage],
  ]) {
    sub(new RegExp('(<[^>]*id="' + id + '"[^>]*' + attr + '=")[^"]*(")'),
      (m, a, b) => a + escAttr(val) + b, id);
  }
  sub(/<\/head>/, () => '    <script type="application/ld+json" id="pageSchema">' +
    r.schemaJson.replace(/</g, '\\u003c') + '</script>\n  </head>', 'pageSchema insert');
  sub(/<style\b[^>]*>[\s\S]*?<\/style>/, '<link rel="stylesheet" href="/assets/app.css" />', 'style extract');
  sub(/<noscript>[\s\S]*?<\/noscript>/, '', 'noscript remove');
  sub(/<main id="app" tabindex="-1"><\/main>/, () => '<main id="app" tabindex="-1">' + r.appHtml + '</main>', 'app fill');
  sub(/<ul id="footCats"><\/ul>/, () => '<ul id="footCats">' + r.footCatsHtml + '</ul>', 'footCats fill');
  if (r.activeNav) {
    sub(new RegExp('(<a href="[^"]*" data-nav="' + r.activeNav + '")>'),
      (m, a) => a + ' class="active">', 'nav active');
  }
  // Body inline scripts -> shared /assets/app.js (first slot), rest removed.
  let n = 0;
  html = html.replace(/<script\b([^>]*)>[\s\S]*?<\/script>/g, (m, attrs, offset) => {
    if (offset < html.indexOf('<body>') || /\bsrc=/.test(attrs)) return m;
    n++;
    return n === 1 ? '<script src="/assets/app.js"></script>' : '';
  });
  if (n !== 3) throw new Error(route + ': replaced ' + n + ' body scripts, expected 3');
  return html;
}

/* ---------- build ---------- */
const t0 = Date.now();
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
const EXCLUDE = new Set(['api', 'scripts', 'dist', 'vercel.json', 'index.html', '.gitignore', 'README.md', 'README_DEPLOY.txt', 'LICENSE']);
(function copyTree(srcDir, destDir) {
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const rel = path.relative(staging, path.join(srcDir, entry.name));
    if (EXCLUDE.has(rel.split(path.sep)[0]) || EXCLUDE.has(rel)) continue;
    const src = path.join(srcDir, entry.name);
    const dest = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(dest, { recursive: true });
      copyTree(src, dest);
    } else if (entry.isFile()) {
      fs.copyFileSync(src, dest);
    }
  }
})(staging, dist);
fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });
fs.writeFileSync(path.join(dist, 'assets/app.css'), styleBlocks[0][1]);
fs.writeFileSync(path.join(dist, 'assets/app.js'), appJs);

// Routes from the app's own data (home render exposes the arrays), asserted
// against vercel.json rewrites + Markdown twins so drift fails the build.
const home = renderRoute('/');
const { CATEGORIES, TOOLS, ROUNDUPS, POSTS } = home.sandbox;
const routes = ['/', '/directory',
  ...CATEGORIES.map(c => '/category/' + c.slug),
  ...TOOLS.map(t => '/tool/' + t.id),
  '/roundups', ...ROUNDUPS.map(r => '/roundup/' + r.slug),
  '/blog', ...POSTS.map(p => '/blog/' + p.slug),
  '/submit', '/how-we-rank', '/free-ai-tools', '/freemium-ai-tools',
  '/listing-pricing', '/advertise', '/all-categories', '/about',
  '/contact', '/privacy', '/terms'];
const rewriteSources = stagingVercel.rewrites
  .filter(r => r.destination === '/pages' + r.source + '.html').map(r => r.source);
if (JSON.stringify(routes.slice(1)) !== JSON.stringify(rewriteSources))
  throw new Error('route drift: data arrays vs vercel.json HTML rewrites — re-run scripts/generate.mjs');
const sitemap = fs.readFileSync(path.join(dist, 'sitemap.xml'), 'utf8');
const llms = fs.readFileSync(path.join(dist, 'llms.txt'), 'utf8');
for (const route of routes) {
  const md = route === '/' ? 'index.md' : 'md' + route + '.md';
  if (!fs.existsSync(path.join(dist, md))) throw new Error(route + ': missing Markdown twin ' + md);
  const loc = 'https://rightool.ai' + (route === '/' ? '/' : route);
  if (!sitemap.includes('<loc>' + loc + '</loc>')) throw new Error(route + ': missing from sitemap.xml — re-run scripts/generate.mjs');
  if (!llms.includes('https://rightool.ai/' + md)) throw new Error(route + ': missing from llms.txt — re-run scripts/generate.mjs');
}

const manifest = [];
for (const route of routes) {
  const r = route === '/' ? home : renderRoute(route);
  const html = assemble(route, r);
  const rel = route === '/' ? 'index.html' : 'pages' + route + '.html';
  const dest = path.join(dist, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, html);
  manifest.push({ route, file: rel, title: r.title, bytes: Buffer.byteLength(html),
    gzipBytes: zlib.gzipSync(html).length });
}

console.log(JSON.stringify({
  routes: manifest.length, tools: TOOLS.length, categories: CATEGORIES.length,
  posts: POSTS.length, roundups: ROUNDUPS.length, buildMs: Date.now() - t0,
  snapshotBytes: manifest.reduce((n, m) => n + m.bytes, 0),
  snapshotGzipBytes: manifest.reduce((n, m) => n + m.gzipBytes, 0),
}, null, 2));
