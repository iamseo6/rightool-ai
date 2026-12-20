# Listing tiers — operations

Three tiers (see /listing-pricing): **Free $0**, **Enhanced $49 one-time**,
**Featured $347 one-time for 30 days**. Payment buys a richer listing and
labelled placement — never a ranking, roundup spot or kinder review.
Paid placements are labelled everywhere (cards, homepage, category,
directory search, tool page, Markdown twins, llms.txt, MCP), and paid
outbound links render `rel="noopener sponsored nofollow"`.
`editorsPick:true` is editorial only and must never be labelled Featured.

## Activate a paying customer (one data change)

In `index.html`, find the tool's record in the `TOOLS` array and add:

Enhanced ($49):

```js
tier:'enhanced',
enhanced:{
  screenshots:[{src:'https://…/shot1.png', alt:'What the screenshot shows'}],
  videoUrl:'https://www.youtube.com/watch?v=…',   // YouTube, Vimeo or .mp4
  ctaLabel:'Start free trial', ctaUrl:'https://…',
  deal:{headline:'20% off for RighTool visitors', code:'RIGHTOOL20',
        url:'https://…', terms:'New customers, ends …'},
  whoFor:'…', useCases:['…','…'], integrations:['Slack','Zapier']
},
```

Featured ($347, 30 days) — same `enhanced` block, plus:

```js
tier:'featured', featuredUntil:'2027-01-19',  // payment date + 30 days
fallbackTier:'enhanced',  // only if they also bought Enhanced; omit = falls back to Free
featuredMeta:{newsletterMention:'2026-12-27 issue', socialMention:'posted 2026-12-21'},
```

Every `enhanced` field is optional — missing fields render nothing
(no placeholders). Then regenerate and push:

```bash
node scripts/generate.mjs --content-date YYYY-MM-DD --date YYYY-MM-DD --sync-mcp api/mcp.js
node scripts/build.mjs   # must pass before pushing
```

## Expiry

Featured expires automatically: after `featuredUntil`, the tool falls back
to `fallbackTier` (or Free) in the live app, cards, slots and search.
A Featured record **without** `featuredUntil` never shows as Featured
(fail-safe). Prerendered snapshots and Markdown twins are generated at
build time, so redeploy (any push, or Vercel redeploy) on/after an expiry
date to refresh snapshots, llms.txt and MCP data.

## Monthly click report (Featured)

Outbound clicks on Visit / custom CTA / deal buttons fire the GA4 event
`tool_outbound_click` with `tool_id`, `listing_tier` and `placement`
parameters (GA4 property G-HQ93036WSC). Register those three as custom
dimensions in GA4, then report per tool: page views of `/tool/<id>` +
`tool_outbound_click` count for the Featured term.

## Rules

- Never mark a tool Enhanced/Featured before payment is received.
- Never sell undisclosed ranking boosts or dofollow links.
- Screenshots/deals/claims come from the maker; label vendor claims as such.
