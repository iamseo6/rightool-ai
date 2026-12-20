#!/usr/bin/env node
// RighTool.ai infra generator — robots.txt, llms.txt (v2.1), sitemap.xml,
// blog/feed.xml (Atom), per-page Markdown twins, vercel.json, monogram logos.
// Source of truth: index.html inline data (CATEGORIES / TOOLS / ROUNDUPS /
// POSTS). Re-run after ANY content change to index.html, then commit the
// regenerated outputs together with index.html. Nothing here invents facts:
// no affiliate URLs, no author, no new prices. Contact email
// iamseoagency@gmail.com published on /contact (Rami, Dec 14, 2026).
//
// Usage:
//   node scripts/generate.mjs [--index path/to/index.html] [--out dir]
//     [--content-date YYYY-MM-DD] [--date YYYY-MM-DD] [--with-og-image]
//     [--also-out-md dir] [--sync-mcp path/to/api/mcp.js]
//     [all|robots|llms|sitemap|feed|md|vercel|logos]
//
// --content-date: last substantive content-change date used as <lastmod>
//   for routes that carry no date of their own (tools, categories, site
//   pages). Defaults to index.html's mtime (UTC date). VERIFY it: a fresh
//   clone/checkout resets mtimes, in which case pass the real date.
// --with-og-image: add image-sitemap entries for /og.png. Only use once a
//   real og.png is actually in the repo (audit #1: it was not, Dec 8 2026).
import fs from 'node:fs';
import path from 'node:path';
import { staticPages } from './static-pages.mjs';

const SITE = 'https://rightool.ai';
const args = process.argv.slice(2);
const opt = { index: null, out: null, contentDate: null, date: null, withOg: false, alsoOutMd: null, syncMcp: null, cmd: 'all' };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--index') opt.index = args[++i];
  else if (a === '--out') opt.out = args[++i];
  else if (a === '--content-date') opt.contentDate = args[++i];
  else if (a === '--date') opt.date = args[++i];
  else if (a === '--with-og-image') opt.withOg = true;
  else if (a === '--also-out-md') opt.alsoOutMd = args[++i];
  else if (a === '--sync-mcp') opt.syncMcp = args[++i];
  else if (!a.startsWith('--')) opt.cmd = a;
  else { console.error('Unknown option ' + a); process.exit(2); }
}
const here = path.dirname(new URL(import.meta.url).pathname);
const indexPath = opt.index || path.resolve(here, '../index.html');
const outDir = opt.out || path.resolve(here, '..');
const today = opt.date || new Date().toISOString().slice(0, 10);
const html = fs.readFileSync(indexPath, 'utf8');
const contentDate = opt.contentDate || fs.statSync(indexPath).mtime.toISOString().slice(0, 10);

/* ---------- robust data extraction ----------
   Finds `var|let|const NAME = [ ... ]` (or window.NAME) and evaluates the
   array literal. Balanced-bracket scan that respects strings, template
   literals and comments, so new fields / formatting changes in the content
   stream do not break parsing. The literal is site-owner code from the
   repo, evaluated in-process — same trust level as running the site. */
function extractArray(name) {
  const re = new RegExp('(?:var|let|const|window\\.)\\s*' + name + '\\s*=');
  const m = re.exec(html);
  if (!m) throw new Error('Data array ' + name + ' not found in ' + indexPath);
  let j = html.indexOf('[', m.index);
  let depth = 0, inStr = null, esc = false, inLine = false, inBlock = false;
  for (let k = j; k < html.length; k++) {
    const c = html[k], n = html[k + 1];
    if (inLine) { if (c === '\n') inLine = false; continue; }
    if (inBlock) { if (c === '*' && n === '/') { inBlock = false; k++; } continue; }
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === inStr) inStr = null;
      continue;
    }
    if (c === '/' && n === '/') { inLine = true; k++; continue; }
    if (c === '/' && n === '*') { inBlock = true; k++; continue; }
    if (c === "'" || c === '"' || c === '`') { inStr = c; continue; }
    if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') { depth--; if (depth === 0) return eval(html.slice(j, k + 1)); }
  }
  throw new Error('Unbalanced brackets extracting ' + name);
}
const CATEGORIES = extractArray('CATEGORIES');
const TOOLS = extractArray('TOOLS');
const ROUNDUPS = extractArray('ROUNDUPS');
const POSTS = extractArray('POSTS');
const catBySlug = Object.fromEntries(CATEGORIES.map(c => [c.slug, c]));
const toolById = Object.fromEntries(TOOLS.map(t => [t.id, t]));
const postBySlug = Object.fromEntries(POSTS.map(p => [p.slug, p]));
const toolsInCat = slug => TOOLS.filter(t => t.cat === slug);
const postsFeaturing = id => POSTS.filter(p => (p.tools || []).includes(id));
const maxDate = ds => ds.filter(Boolean).sort().slice(-1)[0] || contentDate;
const blogUpdated = maxDate(POSTS.map(p => p.updated || p.date));

/* ---------- routes (canonical, indexable; mirrors sitemap) ---------- */
const STATIC_ORDER = ['/submit', '/how-we-rank', '/free-ai-tools', '/freemium-ai-tools',
  '/listing-pricing', '/advertise', '/all-categories', '/about', '/contact', '/privacy', '/terms'];
// Privacy updated Dec 12, 2026; terms carry stated Oct 26, 2026 in-page.
const STATIC_LASTMOD = { '/privacy': '2026-12-14', '/contact': '2026-12-14', '/submit': '2026-12-14', '/terms': '2026-10-26' };
function mdPathFor(p) { return p === '/' ? '/index.md' : '/md' + p + '.md'; }
const routes = [];
const addRoute = (p, kind, lastmod, ref) => routes.push({ path: p, kind, lastmod, ref, md: mdPathFor(p) });
addRoute('/', 'home', contentDate);
addRoute('/directory', 'directory', contentDate);
for (const c of CATEGORIES) addRoute('/category/' + c.slug, 'category', c.updated || contentDate, c);
for (const t of TOOLS) addRoute('/tool/' + t.id, 'tool', t.updated || t.lastReviewed || contentDate, t);
addRoute('/roundups', 'roundups', contentDate);
for (const r of ROUNDUPS) addRoute('/roundup/' + r.slug, 'roundup', r.updated || contentDate, r);
addRoute('/blog', 'blog', blogUpdated);
for (const p of POSTS) addRoute('/blog/' + p.slug, 'post', p.updated || p.date, p);
for (const p of STATIC_ORDER) addRoute(p, 'static', STATIC_LASTMOD[p] || contentDate);

/* ---------- helpers ---------- */
const escXml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const link = (text, p) => '[' + text + '](' + SITE + p + ')';
const mdLink = (text, p) => '[' + text + '](' + SITE + mdPathFor(p) + ')';
function write(rel, content) {
  const dest = path.join(outDir, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, content);
  return dest;
}
// Render data fields the content stream may add later (overview, useCase,
// vsRival, guide, faqs, ...) without code changes. Known/structural fields
// are handled by the specific renderers; affiliate/hue/icon never render.
const IGNORE_FIELDS = new Set(['id', 'slug', 'cat', 'hue', 'icon', 'affiliate', 'trend', 'featured',
  'tier', 'featuredUntil', 'fallbackTier', 'editorsPick', 'enhanced', 'featuredMeta', 'reviews',
  'url', 'tools', 'related', 'picks', 'sections', 'takeaways', 'answer', 'excerpt', 'date', 'updated',
  'lastReviewed', 'read', 'kicker', 'name', 'title', 'tag', 'desc', 'best', 'price', 'priceNote',
  'pros', 'cons', 'tags', 'blurb', 'intro', 'faqs', 'author', 'image', 'heroImage', 'ogImage',
  'rival', 'pickWhen', 'useCase', 'compare', 'question', 'guide', 'avoid', 'category', 'guidePost']);
const humanize = k => k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ')
  .replace(/^./, c => c.toUpperCase());
function extraFieldsMd(obj) {
  let out = '';
  for (const [k, v] of Object.entries(obj || {})) {
    if (IGNORE_FIELDS.has(k) || v == null || v === '') continue;
    if (typeof v === 'string') out += '\n## ' + humanize(k) + '\n\n' + v + '\n';
    else if (Array.isArray(v) && v.length && v.every(x => typeof x === 'string'))
      out += '\n## ' + humanize(k) + '\n\n' + v.map(x => '- ' + x).join('\n') + '\n';
    else if (Array.isArray(v) && v.length && v.every(x => x && typeof x === 'object' && x.q && x.a))
      out += '\n## ' + humanize(k) + '\n\n' + v.map(x => '### ' + x.q + '\n\n' + x.a).join('\n\n') + '\n';
    else if (typeof v === 'number' || typeof v === 'boolean')
      out += '\n- **' + humanize(k) + ':** ' + v + '\n';
    // other shapes are skipped rather than dumped raw
  }
  return out;
}
function faqsMd(faqs, heading = 'Frequently asked questions') {
  if (!faqs || !faqs.length) return '';
  return '\n## ' + heading + '\n\n' + faqs.map(f => '### ' + f.q + '\n\n' + f.a).join('\n\n') + '\n';
}
function frontmatter(route, title, description) {
  const q = s => '"' + String(s).replace(/"/g, '\\"') + '"';
  return '---\ntitle: ' + q(title) + '\ncanonical: ' + SITE + (route.path === '/' ? '/' : route.path) +
    '\nmarkdown: ' + SITE + route.md + '\nlastmod: ' + route.lastmod +
    (description ? '\ndescription: ' + q(description) : '') + '\n---\n\n';
}
const canonLine = route => 'Canonical: ' + SITE + (route.path === '/' ? '/' : route.path) +
  ' · Markdown: ' + SITE + route.md + '\n';

/* ---------- Markdown renderers ---------- */
function toolFaqs(t) { // mirrors toolFaqs() in index.html
  const priceA = t.price === 'Free' ? 'Yes — ' + t.name + ' is free. ' + t.priceNote + '.'
    : t.price === 'Freemium' ? t.name + ' has a free tier, with paid plans when you need more. ' + t.priceNote + '.'
    : t.name + ' is a paid tool with no ongoing free tier. ' + t.priceNote + '. Check its site for any current free trial.';
  return [
    { q: 'What is ' + t.name + ' best for?', a: 'Best for: ' + t.best + '.' },
    { q: 'Is ' + t.name + ' free?', a: priceA },
    { q: 'What are the pros and cons of ' + t.name + '?', a: 'Pros: ' + (t.pros || []).join('; ') + '. Cons: ' + (t.cons || []).join('; ') + '.' },
  ];
}
/* Real moderated user reviews only — mirrors validReviews()/reviewStats()
   in index.html. No reviews = no rating anywhere. */
function validReviews(t) {
  return (t.reviews || []).filter(r => r && r.author && r.body && r.datePublished &&
    Number(r.rating) >= 1 && Number(r.rating) <= 5);
}
function reviewStats(t) {
  const rs = validReviews(t);
  if (!rs.length) return null;
  const sum = rs.reduce((a, r) => a + Number(r.rating), 0);
  return { count: rs.length, avg: Math.round((sum / rs.length) * 10) / 10 };
}
function reviewsMd(t) {
  const st = reviewStats(t);
  if (!st) return '\n## User reviews\n\nNo reviews yet — ' + t.name +
    ' has not been reviewed by RighTool readers. Reviews are moderated, real first-hand experiences only; rate it on the [tool page](' +
    SITE + '/tool/' + t.id + '#reviews).\n';
  let out = '\n## User reviews\n\n**' + st.avg.toFixed(1) + ' / 5** from ' + st.count +
    ' reader review' + (st.count === 1 ? '' : 's') + '.\n';
  for (const r of validReviews(t).slice().sort((a, b) => a.datePublished < b.datePublished ? 1 : -1))
    out += '\n### ' + (r.title || (Number(r.rating) + '/5')) + ' — ' + Number(r.rating) + '/5\n\n' +
      r.body + '\n\n— ' + r.author + (r.role ? ', ' + r.role : '') + ', ' + r.datePublished +
      (r.verified ? ' (verified review)' : '') + '\n';
  return out;
}
function renderTool(route) {
  const t = route.ref, c = catBySlug[t.cat];
  let s = frontmatter(route, 'What Is ' + t.name + ' Best For? Pricing, Pros & Cons | RighTool.ai', 'What is ' + t.name + ' best for? ' + t.best + '. ' + t.tag + '. Pricing: ' + t.price + ' — ' + t.priceNote + '.');
  s += '# What is ' + t.name + ' best for?\n\n' + canonLine(route) + '\n';
  s += '**Short answer:** ' + t.name + ' is best for ' + t.best.charAt(0).toLowerCase() + t.best.slice(1) + '. It is ' + t.price.toLowerCase() + ' (' + t.priceNote + ')' + (t.rival && toolById[t.rival] ? ', and its closest alternative in this directory is ' + link(toolById[t.rival].name, '/tool/' + t.rival) : '') + '.\n\n' + t.desc + '\n';
  const lt = listingTier(t);
  if (lt !== 'free') s += '\n> ' + (lt === 'featured' ? 'Featured listing' : 'Enhanced listing') + ' — paid placement, clearly labelled. Payment never buys a ranking, a roundup spot or a kinder review.\n';
  if (lt !== 'free' && t.enhanced && t.enhanced.deal && t.enhanced.deal.headline)
    s += '\n**Deal:** ' + t.enhanced.deal.headline + (t.enhanced.deal.code ? ' (code: ' + t.enhanced.deal.code + ')' : '') + (t.enhanced.deal.terms ? ' — ' + t.enhanced.deal.terms : '') + '\n';
  s += '\n| Fact | Detail |\n|---|---|\n';
  s += '| Category | ' + (c ? link(c.name, '/category/' + c.slug) : t.cat) + ' |\n';
  s += '| Pricing model | ' + t.price + ' |\n| Price detail | ' + t.priceNote + ' |\n';
  if (t.lastReviewed) s += '| Pricing checked | ' + t.lastReviewed + ' |\n';
  if (t.url) s += '| Official website | ' + t.url + ' |\n';
  if (t.tags && t.tags.length) s += '| Tags | ' + t.tags.join(', ') + ' |\n';
  s += '\nPrices change — always check the tool\'s own site before you buy.\n';
  if (t.pros && t.pros.length) s += '\n## Pros\n\n' + t.pros.map(p => '- ' + p).join('\n') + '\n';
  if (t.cons && t.cons.length) s += '\n## Cons\n\n' + t.cons.map(p => '- ' + p).join('\n') + '\n';
  const rival = t.rival ? toolById[t.rival] : null;
  if (t.pickWhen) s += '\n## When to pick ' + t.name + (rival ? ' over ' + rival.name : '') + '\n\n' + t.pickWhen + '\n';
  if (t.useCase) s += '\n## A concrete use case\n\n' + t.useCase + '\n';
  if (t.compare) s += '\n## ' + t.name + (rival ? ' vs ' + rival.name : '') + ': the nearest alternative\n\n' + t.compare + (rival ? '\n\nCompare it directly: ' + link(rival.name, '/tool/' + rival.id) + ' · ' + (c ? link(c.name + ' category', '/category/' + c.slug) : '') : '') + '\n';
  s += extraFieldsMd(t);
  s += reviewsMd(t);
  const tfaqs = (t.faqs && t.faqs.length ? t.faqs : toolFaqs(t)).concat(t.pickWhen ? [{ q: 'When should you pick ' + t.name + (rival ? ' over ' + rival.name : '') + '?', a: t.pickWhen }] : []);
  s += faqsMd(tfaqs, t.name + ' — quick answers');
  const catTools = toolsInCat(t.cat);
  const start = catTools.indexOf(t);
  const related = [];
  for (let i = 1; i < catTools.length && related.length < 3; i++) {
    const candidate = catTools[(start + i) % catTools.length];
    if (candidate.id !== t.id && candidate.id !== t.rival) related.push(candidate);
  }
  if (t.rival && toolById[t.rival]) related.unshift(toolById[t.rival]);
  related.splice(3);
  if (related.length) s += '\n## Also in ' + (c ? c.name : t.cat) + '\n\n' +
    related.map(r => '- ' + link(r.name, '/tool/' + r.id) + ': ' + r.tag + ' (' + r.price + ' — ' + r.priceNote + ')').join('\n') + '\n';
  const guides = postsFeaturing(t.id).slice(0, 3);
  if (guides.length) s += '\n## Guides featuring ' + t.name + '\n\n' +
    guides.map(p => '- ' + link(p.title, '/blog/' + p.slug)).join('\n') + '\n';
  return s;
}
function renderCategory(route) {
  const c = route.ref, list = toolsInCat(c.slug);
  const freeCount = list.filter(t => t.price !== 'Paid').length;
  let s = frontmatter(route, (c.question || ('Best ' + c.name + ' AI Tools')) + ' (' + list.length + ' Curated Picks) | RighTool.ai',
    (c.question || ('Best ' + c.name + ' AI tools')) + ' Compare ' + list.length + ' curated ' + c.name.toLowerCase() + ' tools with honest pros, cons and real pricing.');
  s += '# ' + (c.question || ('Best ' + c.name + ' AI tools')) + '\n\n' + canonLine(route) + '\n';
  if (c.guide) s += (Array.isArray(c.guide) ? c.guide.join('\n\n') : c.guide) + '\n';
  if (c.avoid) s += '\n**What to avoid:** ' + c.avoid + ' Compare the ' + list.length + ' curated picks below, filter the ' + link('full directory', '/directory') + ' by pricing, or start from ' + link('free AI tools', '/free-ai-tools') + ' if budget decides it.\n';
  s += extraFieldsMd(c);
  const sponsored = list.filter(t => listingTier(t) === 'featured');
  if (sponsored.length) s += '\n## Featured in this category (paid placements, clearly labelled)\n\n' +
    sponsored.map(t => '- ' + link(t.name, '/tool/' + t.id) + ': ' + t.tag).join('\n') + '\n';
  s += '\n## The picks\n\n| Tool | What it does | Pricing |\n|---|---|---|\n' +
    list.map(t => '| ' + link(t.name, '/tool/' + t.id) + ' | ' + t.tag + ' | ' + t.price + ' — ' + t.priceNote + ' |').join('\n') + '\n';
  for (const t of list) s += '\n### ' + link(t.name, '/tool/' + t.id) + '\n\n**Best for:** ' + t.best + '.\n\n' + t.desc + '\n';
  const catPosts = POSTS.filter(p => (p.tools || []).some(id => toolById[id] && toolById[id].cat === c.slug)).slice(0, 3);
  if (catPosts.length) s += '\n## Guides & comparisons\n\n' + catPosts.map(p => '- ' + link(p.title, '/blog/' + p.slug)).join('\n') + '\n';
  const faqs = c.faqs && c.faqs.length ? c.faqs : [ // mirrors viewCategory()
    { q: c.question || ('What is the best ' + c.name.toLowerCase() + ' AI tool?'), a: 'Start with ' + list.slice(0, 3).map(t => t.name).join(', ') + '. ' + (c.avoid || 'Which one is best depends on the exact job.') + ' Each listing shows honest pros, cons and pricing so you can match the pick to your exact task.' },
    { q: 'Are there free ' + c.name.toLowerCase() + ' AI tools?', a: freeCount > 0 ? 'Yes — ' + freeCount + ' of the ' + list.length + ' tools in this category are free or have a free tier. Every card shows the pricing model before you click through.' : 'The tools in this category are paid products, though most offer a free trial. Every card shows the pricing model before you click through.' },
    { q: 'How does RighTool rank ' + c.name.toLowerCase() + ' tools?', a: 'Editorially, on merit for the job: output quality, honest pricing, and whether we would hand the tool to a friend. No tool can pay for a ranking or a better review — paid placements are labelled Featured and never affect order.' },
  ];
  s += faqsMd(faqs);
  s += '\n## Other categories\n\n' + CATEGORIES.filter(x => x.slug !== c.slug)
    .map(x => '- ' + link(x.name, '/category/' + x.slug) + ' — ' + x.blurb + ' (' + toolsInCat(x.slug).length + ' tools)').join('\n') + '\n';
  return s;
}
function renderPost(route) {
  const p = route.ref;
  let s = frontmatter(route, p.title + ' | RighTool.ai Blog', p.excerpt);
  s += '# ' + p.title + '\n\n' + canonLine(route) + '\n';
  const byline = typeof p.author === 'string' ? p.author
    : (p.author && p.author.name) ? p.author.name : 'the RighTool editors';
  s += 'Published ' + p.date + ' · Updated ' + (p.updated || p.date) +
    (p.read ? ' · ' + p.read : '') + ' · By ' + byline + '\n\n';
  s += '**Short answer:** ' + p.answer + '\n';
  if (p.takeaways && p.takeaways.length)
    s += '\n## Key takeaways\n\n' + p.takeaways.map(x => '- ' + x).join('\n') + '\n';
  for (const sec of p.sections || [])
    s += '\n## ' + sec.h + '\n\n' + (Array.isArray(sec.body) ? sec.body.join('\n\n') : sec.body) + '\n';
  s += extraFieldsMd(p);
  s += faqsMd(p.faqs);
  const tools = (p.tools || []).map(id => toolById[id]).filter(Boolean);
  if (tools.length) s += '\n## Tools mentioned in this article\n\n' +
    tools.map(t => '- ' + link(t.name, '/tool/' + t.id) + ': ' + t.tag + ' (' + t.price + ' — ' + t.priceNote + ')').join('\n') + '\n';
  const rel = (p.related || []).map(slug => postBySlug[slug]).filter(Boolean);
  if (rel.length) s += '\n## Keep reading\n\n' + rel.map(r => '- ' + link(r.title, '/blog/' + r.slug)).join('\n') + '\n';
  return s;
}
function renderRoundup(route) {
  const r = route.ref;
  const picks = (r.picks || []).map(pk => ({ ...pk, tool: toolById[pk.id] })).filter(pk => pk.tool);
  let s = frontmatter(route, (r.question || r.title) + ' | RighTool.ai', (r.question || r.title) + ' Our #1 pick is ' + (picks[0] ? picks[0].tool.name : '') + '. ' + r.intro);
  s += '# ' + (r.question || r.title) + '\n\n' + canonLine(route) + '\n' + r.intro + '\n';
  if (r.guide) s += '\n' + r.guide + (r.category ? ' Browse the full ' + link((catBySlug[r.category] ? catBySlug[r.category].name : r.category) + ' category', '/category/' + r.category) : '') + (r.guidePost ? ', read the ' + link('related guide', '/blog/' + r.guidePost) : '') + ', or filter the ' + link('directory', '/directory') + ' by pricing.\n';
  if (picks.length) s += '\n**Short answer:** Our #1 pick is **' + picks[0].tool.name + '** — ' + picks[0].why + '\n';
  s += '\n## The ranked picks\n';
  picks.forEach((pk, i) => {
    s += '\n### ' + (i + 1) + '. ' + link(pk.tool.name, '/tool/' + pk.tool.id) + '\n\n' + pk.why +
      '\n\nPricing: ' + pk.tool.price + ' — ' + pk.tool.priceNote + '. Best for: ' + pk.tool.best + '.\n';
  });
  s += extraFieldsMd(r);
  s += '\n## How this list was made\n\nEvery pick comes from our curated directory and is ranked on merit for this specific job. No tool can pay to appear in a roundup — paid placements on this site are labelled "Featured" and live in clearly marked slots only. Read the full methodology: ' + link('How we rank', '/how-we-rank') + '.\n';
  s += faqsMd(r.faqs && r.faqs.length ? r.faqs : (picks.length ? [
    { q: 'What is the best pick in this roundup?', a: 'Our #1 pick is ' + picks[0].tool.name + ': ' + picks[0].why + ' The full ranked list is on this page, with pricing on every pick.' },
    { q: 'Are these roundup picks sponsored?', a: 'No. Roundup picks are editorial and cannot be bought at any price. Paid placements on RighTool live only in clearly labelled Featured slots and never enter a roundup.' },
    { q: 'How was this list ranked?', a: 'Each tool was judged on merit for this specific job — output quality, honest pricing, and whether we would hand it to a friend — using the same directory data as our full listings.' },
  ] : []));
  const relPosts = POSTS.filter(p => (p.tools || []).some(id => picks.some(pk => pk.id === id))).slice(0, 3);
  if (relPosts.length) s += '\n## Keep reading\n\n' + relPosts.map(p => '- ' + link(p.title, '/blog/' + p.slug)).join('\n') + '\n';
  return s;
}
function toolTable(list) {
  return '| Tool | Category | What it does | Pricing |\n|---|---|---|---|\n' + list.map(t =>
    '| ' + link(t.name, '/tool/' + t.id) + ' | ' + (catBySlug[t.cat] ? catBySlug[t.cat].name : t.cat) +
    ' | ' + t.tag + ' | ' + t.price + ' — ' + t.priceNote + ' |').join('\n') + '\n';
}
function listingTier(t) { // mirrors listingTier() in index.html
  if (t.tier === 'featured') {
    if (t.featuredUntil && t.featuredUntil >= today) return 'featured';
    return t.fallbackTier === 'enhanced' ? 'enhanced' : 'free';
  }
  return t.tier === 'enhanced' ? 'enhanced' : 'free';
}
function renderHome(route) {
  const featured = TOOLS.filter(t => listingTier(t) === 'featured');
  const editorsPicks = TOOLS.filter(t => t.editorsPick);
  const trending = TOOLS.filter(t => t.trend);
  let s = frontmatter(route, 'Best AI Tools for Every Job — ' + TOOLS.length + ' Curated Picks | RighTool.ai',
    'What is the best AI tool for the job? ChatGPT for everyday questions, Claude for long documents, Cursor for coding, ElevenLabs for voice and Canva for design — ' + TOOLS.length + ' curated tools with honest pros, cons and pricing.');
  s += '# What is the right AI tool for the job?\n\n' + canonLine(route) + '\n';
  s += 'The best AI tool depends on the job: ' + link('ChatGPT', '/tool/chatgpt') + ' for everyday questions, ' + link('Claude', '/tool/claude') + ' for long documents, ' + link('Cursor', '/tool/cursor') + ' for coding, ' + link('ElevenLabs', '/tool/elevenlabs') + ' for voice and ' + link('Canva', '/tool/canva') + ' for design. RighTool curates ' + TOOLS.length + ' tools across ' + CATEGORIES.length + ' categories with honest pros, cons and pricing — organised by the job you need done. ' +
    TOOLS.length + ' tools hand-picked, not scraped; ' + CATEGORIES.length + ' categories organised by job, not hype; zero paid rankings (' +
    link('how we rank', '/how-we-rank') + '). Sponsored placements are always labelled.\n';
  s += '\n## Browse by job\n\n' + CATEGORIES.map(c =>
    '- ' + link(c.name, '/category/' + c.slug) + ' — ' + c.blurb + ' (' + toolsInCat(c.slug).length + ' tools)').join('\n') + '\n';
  if (featured.length) s += '\n## Featured tools (paid placements, clearly labelled)\n\n' +
    featured.map(t => '- ' + link(t.name, '/tool/' + t.id) + ': ' + t.tag + ' (' + t.price + ' — ' + t.priceNote + ')').join('\n') + '\n';
  if (editorsPicks.length) s += "\n## Editor's picks (editorial, not paid)\n\n" +
    editorsPicks.map(t => '- ' + link(t.name, '/tool/' + t.id) + ': ' + t.tag + ' (' + t.price + ' — ' + t.priceNote + ')').join('\n') + '\n';
  if (trending.length) s += '\n## Trending now\n\n' +
    trending.map(t => '- ' + link(t.name, '/tool/' + t.id) + ': ' + t.tag + ' (' + t.price + ' — ' + t.priceNote + ')').join('\n') + '\n';
  s += '\n## Best AI tools for…\n\n' + ROUNDUPS.map(r => '- ' + link(r.title, '/roundup/' + r.slug) + ': ' + r.intro).join('\n') +
    '\n- ' + link('Free AI tools', '/free-ai-tools') + ' and ' + link('Freemium AI tools', '/freemium-ai-tools') + '\n';
  s += '\n## From the blog\n\n' + POSTS.slice(0, 3).map(p =>
    '- ' + link(p.title, '/blog/' + p.slug) + ' (' + p.date + '): ' + p.excerpt).join('\n') +
    '\n- All articles: ' + link('Blog', '/blog') + ' · Feed: ' + SITE + '/blog/feed.xml\n';
  s += faqsMd([
    { q: 'What is RighTool.ai?', a: 'RighTool.ai is a curated directory of AI tools organised by the job you need done — writing, video, image generation, coding, meetings, marketing and more. Every listing is picked by a human editor and shows honest pros, cons and the real pricing model.' },
    { q: 'Are the rankings on RighTool paid?', a: 'No. Rankings, roundups and category order are editorial and cannot be bought at any price. Paid placements exist only in clearly labelled Featured slots, and they never affect a ranking or a review.' },
    { q: 'How many AI tools are listed?', a: 'The directory currently lists ' + TOOLS.length + ' hand-picked tools across ' + CATEGORIES.length + ' categories. We add tools when they earn a place, not to grow the count.' },
    { q: 'What does the "Featured" label mean?', a: 'A Featured tool paid for that labelled slot — for visibility, never for position. Featured tools are reviewed against the same bar as every other listing, and their pros and cons are written the same honest way.' },
    { q: 'Are the tools on RighTool free?', a: 'Many are free or freemium, and every listing shows its pricing model up front. See ' + link('free AI tools', '/free-ai-tools') + ' for tools with a genuinely free tier.' },
  ], 'Questions, answered straight');
  s += '\n## For AI agents\n\n- Curated index (llms.txt): ' + SITE + '/llms.txt\n- Sitemap: ' + SITE + '/sitemap.xml\n- Blog feed (Atom): ' + SITE + '/blog/feed.xml\n- MCP server (read-only directory tools): ' + SITE + '/mcp — server card: ' + SITE + '/.well-known/mcp/server-card.json\n- Every page also serves Markdown: send `Accept: text/markdown`, or fetch the `/md/<route>.md` twin linked from llms.txt.\n';
  return s;
}
function renderStatic(route) {
  const pages = staticPages({ toolCount: TOOLS.length, catCount: CATEGORIES.length });
  if (route.path === '/free-ai-tools' || route.path === '/freemium-ai-tools') {
    const isFree = route.path === '/free-ai-tools';
    const list = TOOLS.filter(t => t.price === (isFree ? 'Free' : 'Freemium'));
    const freeTiers = TOOLS.filter(t => t.price === 'Freemium');
    let s = frontmatter(route, (isFree ? 'Which AI Tools Are Actually Free?' : 'Which AI Tools Are Free to Start?') + ' | RighTool.ai');
    s += '# ' + (isFree ? 'Which AI tools are actually free?' : 'Which AI tools are free to start?') + '\n\n' + canonLine(route) + '\n';
    if (isFree) {
      s += '**' + list.map(t => t.name).join(', ') + '** are the ' + list.length + ' tools listed as Free in this directory. DeepSeek chat is free, while its API is billed separately per token. Below them are the **' + freeTiers.length + ' best free tiers** — freemium tools whose free plans finish real jobs, not just demos.\n';
      s += '\n## Completely free\n\n' + toolTable(list);
      s += '\n## Free tiers worth using\n\n' + toolTable(freeTiers);
      s += faqsMd([
        { q: 'Which AI tools are completely free?', a: 'Of the ' + TOOLS.length + ' tools in this directory, ' + list.length + ' are listed as Free: ' + list.map(t => t.name).join(', ') + '. DeepSeek chat is free, while its API is billed separately per token. The rest of this page lists freemium tools whose free tiers are generous enough to finish real jobs — we label them as free tiers, not free tools.' },
        { q: 'Are free tiers actually usable?', a: "The ones listed here are — that's why they made the directory. A free tier that exists only to collect an email address scores badly in our reviews and usually doesn't get listed at all." },
        { q: 'Do free AI tools show ads or sell my data?', a: "Business models vary by tool, and each listing links to the tool's own site, where its current terms live. Prices and free-tier limits change often — always check the tool's own pricing page before you rely on it." },
      ]);
    } else {
      s += '**' + list.length + ' of the ' + TOOLS.length + ' tools** in this directory are freemium: free to start, with paid plans when you outgrow the free tier. Every listing shows the real pricing model before you click through.\n\n';
      s += toolTable(list);
      s += faqsMd([
        { q: 'What does freemium mean?', a: 'A freemium tool has a free tier you can use indefinitely, plus paid plans that unlock more capacity, better models or team features. Every tool on this page works that way — start free, pay only if the job outgrows the free tier.' },
        { q: 'How is this different from the free AI tools page?', a: 'The free page leads with tools that are completely free and rounds up the best free tiers. This page is the full freemium list: every tool in the directory whose pricing model is free-to-start with paid upgrades.' },
        { q: 'When is a freemium tool worth paying for?', a: "When the free tier's limit — generations, minutes, seats or the best model — is the thing slowing down a job you do every week." },
      ]);
    }
    return s;
  }
  if (route.path === '/all-categories') {
    let s = frontmatter(route, 'Which AI Tool Category Fits Your Job? | RighTool.ai');
    s += '# Which AI tool category fits your job?\n\n' + canonLine(route) + '\n';
    s += 'The directory is organised by the job you need done. Pick the job and you\'ll find the handful of tools that actually earn a place in it.\n\n';
    s += CATEGORIES.map(c => '- ' + link(c.name, '/category/' + c.slug) + ' — ' + c.blurb + ' (' + toolsInCat(c.slug).length + ' tools: ' +
      toolsInCat(c.slug).map(t => t.name).join(', ') + ')').join('\n') + '\n';
    s += '\nNot sure which job yours is? Start from the task, not the tool name: ' +
      link('how to choose the right AI tool', '/blog/how-to-choose-the-right-ai-tool') +
      ', or browse the ' + link('full directory', '/directory') + '.\n';
    return s;
  }
  const page = pages[route.path];
  if (!page) throw new Error('No static Markdown for ' + route.path + ' — add it to static-pages.mjs');
  return frontmatter(route, page.title + ' | RighTool.ai', page.answer) +
    '# ' + page.title + '\n\n' + canonLine(route) + '\n' + page.answer + '\n\n' + page.body + '\n';
}
function renderMd(route) {
  switch (route.kind) {
    case 'home': return renderHome(route);
    case 'tool': return renderTool(route);
    case 'category': return renderCategory(route);
    case 'post': return renderPost(route);
    case 'roundup': return renderRoundup(route);
    case 'directory': {
      let s = frontmatter(route, 'Which AI Tool Do You Need? — ' + TOOLS.length + ' Curated Tools by Job | RighTool.ai');
      s += '# Which AI tool do you need?\n\n' + canonLine(route) + '\n';
      s += 'Every tool we list, in one place — ' + TOOLS.length + ' curated AI tools across ' + CATEGORIES.length +
        ' categories. Check the real pricing model before you click out. Rankings are editorial, never paid.\n';
      for (const c of CATEGORIES) {
        s += '\n## ' + link(c.name, '/category/' + c.slug) + ' — ' + c.blurb + '\n\n' + toolTable(toolsInCat(c.slug));
      }
      return s;
    }
    case 'roundups': {
      let s = frontmatter(route, 'What Are the Best AI Tools for Each Job? | RighTool.ai');
      s += '# What are the best AI tools for each job?\n\n' + canonLine(route) + '\n';
      s += 'Ranked roundups for a specific job, built from the same tools in our directory. Picks are editorial — appearing here cannot be bought. ' + link('How we rank', '/how-we-rank') + '.\n\n';
      s += ROUNDUPS.map(r => '- ' + link(r.title, '/roundup/' + r.slug) + ' (' + r.picks.length + ' picks): ' + r.intro).join('\n') + '\n';
      s += '- ' + link('Free AI tools', '/free-ai-tools') + ': every directory tool with a real free tier.\n';
      return s;
    }
    case 'blog': {
      let s = frontmatter(route, 'Which AI Tool Should You Choose? — Guides & Comparisons | RighTool.ai Blog');
      s += '# Which AI tool should you choose?\n\n' + canonLine(route) + '\n';
      s += 'Guides and comparisons for choosing AI tools well. Every article leads with the short answer, then shows its working — the same honesty rules as the directory. Atom feed: ' + SITE + '/blog/feed.xml\n\n';
      s += POSTS.map(p => '- ' + link(p.title, '/blog/' + p.slug) + ' (' + p.date + (p.updated && p.updated !== p.date ? ', updated ' + p.updated : '') + '): ' + p.excerpt).join('\n') + '\n';
      return s;
    }
    default: return renderStatic(route);
  }
}

/* ---------- robots.txt (policy: search=yes, ai-input=yes, ai-train=no) ---------- */
function robotsTxt() {
  const group = (agents, rule, comment) =>
    (comment ? '# ' + comment + '\n' : '') +
    agents.map(a => 'User-agent: ' + a).join('\n') + '\n' + rule + '\n';
  return `# robots.txt — RighTool.ai
# Policy: visible in Search and AI answers (search / ai-input = yes),
# NOT used to train models (ai-train = no). Reviewed ${today}.
# Named groups ignore the "*" group (RFC 9309), so every token that
# matters is named explicitly. There are no private paths to repeat:
# the whole public site, including the read-only /mcp endpoint, is open
# to search and answer crawlers.

# --- AI training opt-out (shared token, IETF draft — forward-looking) ---
User-agent: __usage_ai-training
Disallow: /

# --- Training / dataset crawlers: do not train on this site ---
${group(['GPTBot'], 'Disallow: /', 'OpenAI training')}
${group(['ClaudeBot'], 'Disallow: /', 'Anthropic training')}
${group(['Google-Extended'], 'Disallow: /', 'Google Gemini training/grounding token (no effect on Search)')}
${group(['Applebot-Extended'], 'Disallow: /', 'Apple model-training token (Applebot search below stays allowed)')}
${group(['Meta-ExternalAgent'], 'Disallow: /', 'Meta training / direct indexing')}
${group(['CCBot'], 'Disallow: /', 'Common Crawl open dataset (feeds many models)')}
${group(['Bytespider'], 'Disallow: /', 'ByteDance training')}
${group(['Amazonbot'], 'Disallow: /', 'Amazon training (per Cloudflare managed-robots example)')}
${group(['Cohere-ai'], 'Disallow: /', 'Cohere data-collection/training crawler; no search-citation surface, so ai-train=no means Disallow')}
${group(['MistralAI-Training'], 'Disallow: /', 'Mistral training')}
# --- Search / answer crawlers: ALLOW (these make the site citable) ---
${group(['Googlebot'], 'Allow: /', 'Google Search incl. AI Overviews / AI Mode')}
${group(['Bingbot'], 'Allow: /', 'Bing / Copilot search')}
${group(['OAI-SearchBot'], 'Allow: /', 'ChatGPT search')}
${group(['Claude-SearchBot'], 'Allow: /', 'Claude search index')}
${group(['PerplexityBot'], 'Allow: /', 'Perplexity search (not training)')}
${group(['Applebot'], 'Allow: /', 'Siri / Spotlight / Safari search')}
${group(['Meta-WebIndexer'], 'Allow: /', 'Meta AI search / citations')}
${group(['DuckAssistBot'], 'Allow: /', 'DuckDuckGo AI answers')}
${group(['YouBot'], 'Allow: /', 'You.com search / answers')}
${group(['MistralAI-Index'], 'Allow: /', 'Mistral search index')}
# --- User-triggered fetchers: ALLOW ---
# ChatGPT-User / Perplexity-User generally ignore robots.txt; listing
# them documents intent. Claude-User honours the rules.
${group(['ChatGPT-User'], 'Allow: /')}
${group(['Claude-User'], 'Allow: /')}
${group(['Perplexity-User'], 'Allow: /')}
# --- Everyone else ---
User-agent: *
Allow: /

# Content Signals: search=yes (index + show in search results),
# ai-input=yes (use as input/grounding for AI answers),
# ai-train=no (do not train or fine-tune on this content).
# A use-preference record, not enforcement — the Disallow groups above
# are the fetch-level control.
Content-Signal: search=yes, ai-input=yes, ai-train=no

Sitemap: ${SITE}/sitemap.xml
`;
}

/* ---------- llms.txt v2.1 ---------- */
function llmsTxt() {
  let s = '# RighTool.ai\n\n';
  s += '> RighTool.ai is a human-curated directory of ' + TOOLS.length + ' AI tools across ' + CATEGORIES.length +
    ' categories, organised by the job you need done — writing, image generation, video, audio, coding, productivity, marketing, design and business automation. ' +
    'Every listing shows honest pros, cons and the real pricing model. Rankings, roundups and category order are editorial and never for sale; paid placements are always labelled "Featured". ' +
    'Links below point to the Markdown version of each page on this site; the canonical HTML URL is the same path without the /md/ prefix and .md suffix (homepage: ' + SITE + '/).\n\n';
  s += 'Base URL: ' + SITE + '/\n\n';
  s += '## Start here\n\n';
  s += '- ' + mdLink('Homepage', '/') + ': what RighTool is, categories, featured/trending tools, latest guides.\n';
  s += '- ' + mdLink('AI tools directory', '/directory') + ': all ' + TOOLS.length + ' tools with pricing, grouped by category.\n';
  s += '- ' + mdLink('How we rank', '/how-we-rank') + ': methodology — rankings are never for sale.\n';
  s += '- ' + mdLink('Free AI tools', '/free-ai-tools') + ': completely free tools plus the best free tiers.\n';
  s += '- ' + mdLink('Freemium AI tools', '/freemium-ai-tools') + ': free to start, paid when you outgrow the free tier.\n\n';
  s += '## Categories\n\n';
  for (const c of CATEGORIES)
    s += '- ' + mdLink(c.question || ('Best ' + c.name + ' AI tools'), '/category/' + c.slug) + ': ' + (c.guide || c.blurb) +
      ' — ' + toolsInCat(c.slug).length + ' curated picks with pricing and trade-offs.\n';
  s += '\n';
  for (const c of CATEGORIES) {
    s += '## Tools: ' + c.name + '\n\n';
    for (const t of toolsInCat(c.slug)) {
      const rst = reviewStats(t);
      s += '- ' + mdLink(t.name, '/tool/' + t.id) + ': ' + t.tag + ' (' + t.price + ' — ' + t.priceNote + ')' +
        (rst ? ' — rated ' + rst.avg.toFixed(1) + '/5 from ' + rst.count + ' reader review' + (rst.count === 1 ? '' : 's') : '') + '\n';
    }
    s += '\n';
  }
  s += '## Roundups\n\n';
  s += '- ' + mdLink('All roundups', '/roundups') + ': ranked best-of lists by job.\n';
  for (const r of ROUNDUPS) s += '- ' + mdLink(r.title, '/roundup/' + r.slug) + ': ' + r.intro + '\n';
  s += '\n## Blog\n\n';
  s += '- ' + mdLink('Blog index', '/blog') + ': guides and comparisons, answer-first. Atom feed: ' + SITE + '/blog/feed.xml\n';
  for (const p of POSTS) s += '- ' + mdLink(p.title, '/blog/' + p.slug) + ': ' + p.excerpt + '\n';
  s += '\n## Site pages\n\n';
  const sitePages = [
    ['/all-categories', 'All categories', 'every category and its tools in one index'],
    ['/submit', 'Submit your tool', 'free listing, $49 Enhanced verified listing, $347 Featured placement for 30 days'],
    ['/listing-pricing', 'Listing & launch pricing', 'the three listing tiers and what each includes'],
    ['/advertise', 'Advertise & sponsorships', 'labelled Featured placements; what is never for sale'],
    ['/about', 'About RighTool.ai', 'what the directory is and how listings are made'],
    ['/contact', 'Contact', 'corrections, listing questions, sponsorships; email iamseoagency@gmail.com or use the form (submissions are emailed to the editors)'],
    ['/privacy', 'Privacy policy', 'no user accounts; personal data is never sold'],
    ['/terms', 'Terms of use', 'directory terms; prices change, check the tool\'s own site'],
  ];
  for (const [p, name, desc] of sitePages) s += '- ' + mdLink(name, p) + ': ' + desc + '.\n';
  s += '\n## Optional\n\n';
  s += '- [Sitemap](' + SITE + '/sitemap.xml): every canonical HTML page with lastmod dates.\n';
  s += '- [Robots](' + SITE + '/robots.txt): crawler policy — search/ai-input yes, ai-train no.\n';
  s += '- [Blog feed (Atom)](' + SITE + '/blog/feed.xml): full-text blog feed.\n';
  s += '- [MCP server](' + SITE + '/mcp): read-only Model Context Protocol endpoint (Streamable HTTP, no auth) with search_tools, get_tool_details, list_categories, list_guides, get_ranking_methodology, get_listing_options. Server card: ' + SITE + '/.well-known/mcp/server-card.json\n';
  s += '- [AI catalog](' + SITE + '/.well-known/ai-catalog.json): agentic resource discovery manifest.\n';
  s += '- [Agent skills index](' + SITE + '/.well-known/agent-skills/index.json): find-ai-tool and compare-ai-tools skills.\n';
  s += '- [API catalog](' + SITE + '/.well-known/api-catalog): RFC 9727 linkset for the public data endpoints.\n';
  return s;
}

/* ---------- sitemap.xml ---------- */
function sitemapXml() {
  const ogImg = opt.withOg
    ? '\n    <image:image><image:loc>' + SITE + '/og.png</image:loc><image:title>RighTool.ai — Find the right AI tool for the job</image:title></image:image>'
    : '';
  const socialImg = (r) => {
    if (r.kind === 'tool') return '\n    <image:image><image:loc>' + SITE + '/assets/logos/' + r.ref.id + '.svg</image:loc><image:title>' + escXml(r.ref.name + ' logo') + '</image:title></image:image>';
    const m = r.path.match(/^\/(category|blog|roundup)\/(.+)$/);
    if (!m) return '';
    const title = r.kind === 'category' ? r.ref.question : r.kind === 'post' ? r.ref.title : r.kind === 'roundup' ? r.ref.question : '';
    return '\n    <image:image><image:loc>' + SITE + '/assets/social/' + m[1] + '-' + m[2] + '.svg</image:loc><image:title>' + escXml(title) + '</image:title></image:image>';
  };
  let s = '<?xml version="1.0" encoding="UTF-8"?>\n';
  s += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"' +
    '\n        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n';
  for (const r of routes) {
    s += '  <url>\n    <loc>' + SITE + (r.path === '/' ? '/' : r.path) + '</loc>\n' +
      '    <lastmod>' + r.lastmod + '</lastmod>' +
      socialImg(r) + ((r.path === '/' || r.kind === 'post') ? ogImg : '') + '\n  </url>\n';
  }
  return s + '</urlset>\n';
}

/* ---------- Atom feed (blog/feed.xml) ---------- */
function postHtml(p) {
  let h = '<p><strong>Short answer:</strong> ' + escXml(p.answer) + '</p>';
  if (p.takeaways && p.takeaways.length)
    h += '<h2>Key takeaways</h2><ul>' + p.takeaways.map(x => '<li>' + escXml(x) + '</li>').join('') + '</ul>';
  for (const sec of p.sections || [])
    h += '<h2>' + escXml(sec.h) + '</h2>' + (Array.isArray(sec.body) ? sec.body : [sec.body])
      .map(par => '<p>' + escXml(par) + '</p>').join('');
  if (p.faqs && p.faqs.length)
    h += '<h2>Frequently asked questions</h2>' + p.faqs.map(f =>
      '<h3>' + escXml(f.q) + '</h3><p>' + escXml(f.a) + '</p>').join('');
  const tools = (p.tools || []).map(id => toolById[id]).filter(Boolean);
  if (tools.length) h += '<h2>Tools mentioned</h2><ul>' + tools.map(t =>
    '<li><a href="' + SITE + '/tool/' + t.id + '">' + escXml(t.name) + '</a> — ' + escXml(t.tag) +
    ' (' + escXml(t.price) + ' — ' + escXml(t.priceNote) + ')</li>').join('') + '</ul>';
  return h;
}
function feedXml() {
  const sorted = [...POSTS].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  let s = '<?xml version="1.0" encoding="UTF-8"?>\n';
  s += '<feed xmlns="http://www.w3.org/2005/Atom">\n';
  s += '  <title>RighTool.ai Blog — AI Tool Guides, Comparisons &amp; Roundups</title>\n';
  s += '  <subtitle>Guides and comparisons for choosing AI tools well — short answer first, evidence after. Rankings are editorial and never for sale.</subtitle>\n';
  s += '  <link href="' + SITE + '/blog" rel="alternate" type="text/html"/>\n';
  s += '  <link href="' + SITE + '/blog/feed.xml" rel="self" type="application/atom+xml"/>\n';
  s += '  <id>' + SITE + '/blog</id>\n';
  s += '  <updated>' + blogUpdated + 'T00:00:00Z</updated>\n';
  s += '  <author><name>RighTool.ai</name><uri>' + SITE + '/</uri></author>\n';
  s += '  <generator>rightool infra generate.mjs</generator>\n';
  for (const p of sorted) {
    s += '  <entry>\n';
    s += '    <title>' + escXml(p.title) + '</title>\n';
    s += '    <link href="' + SITE + '/blog/' + p.slug + '" rel="alternate" type="text/html"/>\n';
    s += '    <link href="' + SITE + '/md/blog/' + p.slug + '.md" rel="alternate" type="text/markdown"/>\n';
    s += '    <id>' + SITE + '/blog/' + p.slug + '</id>\n';
    s += '    <published>' + p.date + 'T00:00:00Z</published>\n';
    s += '    <updated>' + (p.updated || p.date) + 'T00:00:00Z</updated>\n';
    if (p.kicker) s += '    <category term="' + escXml(p.kicker) + '"/>\n';
    s += '    <summary>' + escXml(p.excerpt) + '</summary>\n';
    s += '    <content type="html">' + escXml(postHtml(p)) + '</content>\n';
    s += '  </entry>\n';
  }
  return s + '</feed>\n';
}

/* ---------- vercel.json ---------- */
function vercelJson() {
  const MD_ACCEPT = [{ type: 'header', key: 'Accept', value: '.*text/markdown.*' }];
  const CACHE_HTML = 'public, max-age=0, must-revalidate';
  const CACHE_DOC = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400';
  const CACHE_ASSET = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800';
  // CSP inventory (index.html, verified Dec 12 2026): inline <style> +
  // style attributes, inline scripts + onerror/onsubmit handlers, GA4
  // (googletagmanager script; google-analytics collect), Google Fonts
  // (fonts.googleapis.com CSS, fonts.gstatic.com files), data: favicon,
  // same-origin logo images (google.com allowed for vendor-favicon img
  // fallback if the content stream uses direct favicon URLs instead of
  // the local monogram SVGs). 'unsafe-inline' is required until the
  // inline script/style/handlers are externalised or hashed.
  const CSP = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: https://www.google.com https://www.google-analytics.com",
    "connect-src 'self' https://www.google-analytics.com https://*.google-analytics.com https://analytics.google.com https://*.analytics.google.com https://www.googletagmanager.com https://formsubmit.co",
    "form-action 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
  ].join('; ');
  const headers = [];
  headers.push({
    source: '/(.*)',
    headers: [
      { key: 'Content-Security-Policy', value: CSP },
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=(), browsing-topics=()' },
      { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
      { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
      { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
      // Origin-stated so edge Markdown converters cannot default to
      // ai-train=yes; mirrors robots.txt.
      { key: 'Content-Signal', value: 'search=yes, ai-input=yes, ai-train=no' },
    ],
  });
  const fileRule = (source, type, cache) => headers.push({
    source, headers: [
      { key: 'Content-Type', value: type },
      { key: 'Cache-Control', value: cache || CACHE_DOC },
    ],
  });
  fileRule('/robots.txt', 'text/plain; charset=utf-8');
  fileRule('/llms.txt', 'text/plain; charset=utf-8');
  fileRule('/sitemap.xml', 'application/xml; charset=utf-8');
  fileRule('/blog/feed.xml', 'application/atom+xml; charset=utf-8');
  fileRule('/auth.md', 'text/markdown; charset=utf-8');
  fileRule('/favicon.svg', 'image/svg+xml', CACHE_ASSET);
  fileRule('/assets/logos/(.*)', 'image/svg+xml', CACHE_ASSET);
  fileRule('/.well-known/api-catalog', 'application/linkset+json; charset=utf-8');
  headers.push({ source: '/assets/app.js', headers: [{ key: 'Cache-Control', value: CACHE_HTML }] });
  headers.push({ source: '/assets/app.css', headers: [{ key: 'Cache-Control', value: CACHE_HTML }] });
  headers.push({
    source: '/.well-known/(.*)',
    headers: [{ key: 'Cache-Control', value: CACHE_DOC }, { key: 'Access-Control-Allow-Origin', value: '*' }],
  });
  // Prerender snapshots live under /pages/ in the build output and are
  // reached through the route rewrites below. Direct /pages/ URLs carry
  // the snapshot canonical plus noindex; wildcard redirects are avoided
  // because their interaction with rewrite destinations is unproven.
  headers.push({
    source: '/pages/(.*)',
    headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }, { key: 'Cache-Control', value: CACHE_HTML }],
  });
  // Per-route discovery Link headers + Vary on the HTML routes, and
  // content-type/canonical on the Markdown twins (both the /md/… URL and
  // the /<route>.md alias). Headers match the request path, so the HTML
  // rule also covers the Accept-negotiated Markdown response — Vary:
  // Accept on both variants keeps shared caches correct.
  for (const r of routes) {
    const links = [
      '<' + r.md + '>; rel="alternate"; type="text/markdown"',
      '</llms.txt>; rel="describedby"; type="text/plain"',
      '</sitemap.xml>; rel="sitemap"; type="application/xml"',
    ];
    if (r.path === '/') links.push(
      '</.well-known/ai-catalog.json>; rel="alternate"; type="application/json"',
      '</.well-known/agent-skills/index.json>; rel="alternate"; type="application/json"',
      '</.well-known/api-catalog>; rel="api-catalog"',
      '</.well-known/mcp/server-card.json>; rel="mcp-server-card"; type="application/json"',
      '</blog/feed.xml>; rel="alternate"; type="application/atom+xml"');
    if (r.path === '/blog' || r.kind === 'post')
      links.push('</blog/feed.xml>; rel="alternate"; type="application/atom+xml"');
    headers.push({
      source: r.path,
      headers: [
        { key: 'Link', value: links.join(', ') },
        { key: 'Vary', value: 'Accept' },
        { key: 'Cache-Control', value: CACHE_HTML },
      ],
    });
    const mdHeaders = [
      { key: 'Content-Type', value: 'text/markdown; charset=utf-8' },
      { key: 'Vary', value: 'Accept' },
      { key: 'Cache-Control', value: CACHE_DOC },
      { key: 'Link', value: '<' + (r.path === '/' ? '/' : r.path) + '>; rel="canonical", </llms.txt>; rel="describedby"; type="text/plain"' },
    ];
    headers.push({ source: r.md, headers: mdHeaders });
    if (r.path !== '/') headers.push({ source: r.path + '.md', headers: mdHeaders });
  }
  const rewrites = [{ source: '/mcp', destination: '/api/mcp' }];
  // 1) Markdown negotiation, known routes only (homepage handled by the
  //    redirect below: "/" exists in the filesystem, and Vercel rewrites
  //    run after the filesystem check, so a rewrite for "/" would never
  //    fire; redirects run before it).
  for (const r of routes) if (r.path !== '/')
    rewrites.push({ source: r.path, has: MD_ACCEPT, destination: r.md });
  // 2) /<route>.md aliases for known routes (llms.txt pattern-1 URLs).
  for (const r of routes) if (r.path !== '/')
    rewrites.push({ source: r.path + '.md', destination: r.md });
  // 3) Prerendered snapshot for known HTML routes only. Everything else — unknown
  //    paths, missing assets, llms-full.txt, favicon.ico, og.png (until
  //    uploaded), /.well-known/oauth-protected-resource, /.well-known/ucp,
  //    /.well-known/acp.json — has no file and no rewrite, so Vercel
  //    returns a true 404. Real files (robots.txt, md twins, logos,
  //    .well-known/*) are served from the filesystem before rewrites.
  for (const r of routes) if (r.path !== '/')
    rewrites.push({ source: r.path, destination: '/pages' + r.path + '.html' });
  return {
    $schema: 'https://openapi.vercel.sh/vercel.json',
    buildCommand: 'node scripts/build.mjs',
    installCommand: 'echo "No dependencies to install"',
    outputDirectory: 'dist',
    trailingSlash: false,
    headers,
    redirects: [
      { source: '/', has: MD_ACCEPT, destination: '/index.md', permanent: false },
    ],
    rewrites,
  };
}

/* ---------- monogram logo SVGs (replace Google favicon proxy rewrites) ---------- */
function initials(name) { // mirrors initials() in index.html
  const parts = name.replace(/\.ai$/i, '').split(/[\s-]+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2);
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
function logoSvg(t) {
  const hue = /^#[0-9a-fA-F]{3,8}$/.test(t.hue || '') ? t.hue : '#40506b';
  const text = escXml(initials(t.name));
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" role="img" aria-label="' + escXml(t.name) + '">\n' +
    '  <rect width="128" height="128" rx="28" fill="' + hue + '"/>\n' +
    '  <text x="64" y="82" font-family="Arial, Helvetica, sans-serif" font-size="52" font-weight="700" fill="#ffffff" text-anchor="middle">' + text + '</text>\n</svg>\n';
}

/* ---------- sync MCP catalog from index.html data ---------- */
function syncMcp(file) {
  let src = fs.readFileSync(file, 'utf8');
  const tools = 'const TOOLS = ' + JSON.stringify(TOOLS.map(t => ({
    id: t.id,
    name: t.name,
    category: t.cat,
    pricing: t.price,
    description: t.tag,
    homepage: t.url,
    listingTier: listingTier(t),
    ...(reviewStats(t) ? { userRating: reviewStats(t).avg, userReviewCount: reviewStats(t).count } : {}),
  })), null, 2) + ';';
  const toolsRe = /\/\/ TOOLS:START[\s\S]*?\/\/ TOOLS:END/;
  if (!toolsRe.test(src)) throw new Error('TOOLS markers not found in ' + file);
  src = src.replace(toolsRe, '// TOOLS:START (generated by scripts/generate.mjs --sync-mcp; do not hand-edit)\n' + tools + '\n// TOOLS:END');
  const guides = 'const GUIDES = ' + JSON.stringify({
    posts: POSTS.map(p => ({ title: p.title, url: SITE + '/blog/' + p.slug })),
    roundups: ROUNDUPS.map(r => ({ title: r.title, url: SITE + '/roundup/' + r.slug })),
  }, null, 2) + ';';
  const guidesRe = /\/\/ GUIDES:START[\s\S]*?\/\/ GUIDES:END/;
  if (!guidesRe.test(src)) throw new Error('GUIDES markers not found in ' + file);
  src = src.replace(guidesRe, '// GUIDES:START (generated by scripts/generate.mjs --sync-mcp; do not hand-edit)\n' + guides + '\n// GUIDES:END');
  src = src.replace(/Serves the directory's real data: \d+ tools, \d+ categories, \d+ guides \+/,
    'Serves the directory\'s real data: ' + TOOLS.length + ' tools, ' + CATEGORIES.length + ' categories, ' + POSTS.length + ' guides +');
  fs.writeFileSync(file, src);
  console.log('synced TOOLS (' + TOOLS.length + ') and GUIDES (' + POSTS.length + ' posts, ' + ROUNDUPS.length + ' roundups) -> ' + file);
}

/* ---------- main ---------- */
const cmd = opt.cmd;
const run = name => cmd === 'all' || cmd === name;
let counts = {};
if (run('robots')) { write('robots.txt', robotsTxt()); counts.robots = 1; }
if (run('llms')) { write('llms.txt', llmsTxt()); counts.llms = 1; }
if (run('sitemap')) { write('sitemap.xml', sitemapXml()); counts.sitemap = routes.length; }
if (run('feed')) { write('blog/feed.xml', feedXml()); counts.feed = POSTS.length; }
if (run('md')) {
  for (const r of routes) write(r.md.slice(1), renderMd(r));
  counts.md = routes.length;
  if (opt.alsoOutMd) {
    for (const r of routes) {
      const dest = path.join(opt.alsoOutMd, r.md.slice(1));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, renderMd(r));
    }
  }
}
if (run('vercel')) { write('vercel.json', JSON.stringify(vercelJson(), null, 2) + '\n'); counts.vercel = 1; }
if (run('logos')) { for (const t of TOOLS) write('assets/logos/' + t.id + '.svg', logoSvg(t)); counts.logos = TOOLS.length; }
if (opt.syncMcp) syncMcp(opt.syncMcp);
console.log(JSON.stringify({
  index: indexPath, out: outDir, contentDate, date: today,
  tools: TOOLS.length, categories: CATEGORIES.length, posts: POSTS.length,
  roundups: ROUNDUPS.length, routes: routes.length, generated: counts,
}, null, 2));
