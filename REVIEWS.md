# Reader reviews — how they work

Real, moderated user reviews only. A tool with no published reviews shows
**no stars and no `aggregateRating` schema** — that is deliberate. Invented
ratings would break Google's review-snippet guidelines and the directory's
whole trust pitch.

## How a review arrives

Every tool page has a "Rate this tool" form (1–5 stars, display name,
optional role/company, title, body, private email for verification,
honeypot, referrer/UTM capture). Submitting emails the editors at
iamseoagency@gmail.com via FormSubmit with subject:

```
RighTool.ai review for moderation — <tool-slug> (<rating>/5)
```

Nothing auto-publishes. The reviewer's email is never published.

## Moderation rules — publish only if ALL hold

- **Real and first-hand:** the reviewer actually used the tool for a job;
  specifics beat adjectives. Vague praise ("great tool!!") is rejected.
- **No incentives:** reject anything that smells of a reward, discount or
  contest entry in exchange for the review.
- **No undisclosed self-reviews:** vendors/employees must disclose in the
  review text; undisclosed vendor reviews are rejected, disclosed ones are
  labelled in the role field (e.g. "Founder, <tool>").
- **No astroturf/spam:** check the email, referrer/UTM fields, duplicate
  text across tools, and bursts of 5-star reviews for one tool.
- **Verify when unsure:** reply to the reviewer (the form sets reply-to)
  and ask one specific question about their use. No answer = no publish.
- **Edit only for length/profanity**, never to change the rating or meaning.
  Keep the title/body as written otherwise.
- **Negative reviews publish too**, on the same bar. Payment (Enhanced/
  Featured) never buys removal or softening of a review.

## Publish an approved review (one data change + rebuild)

Add a `reviews` array to the tool's record in the `TOOLS` array in
`index.html` (append to it if it already exists):

```js
reviews:[
  {author:'Alex M.', rating:5, datePublished:'2026-12-20',
   title:'Cut our captioning time in half',
   body:'Used it for weekly YouTube uploads…',
   role:'Marketing lead, Acme', verified:true}
]
```

- `datePublished` = the date you publish it (YYYY-MM-DD).
- `verified:true` only if you actually verified (replied/confirmed).
- Never copy the reviewer's email into the record.

Then regenerate and rebuild, and push:

```bash
node scripts/generate.mjs --content-date YYYY-MM-DD --date YYYY-MM-DD --sync-mcp api/mcp.js
node scripts/build.mjs   # prerenders all routes; must pass
```

## What appears automatically once ≥1 real review exists

- Tool page: average, count, 5→1 distribution, each review with stars,
  author, role, date, verified mark.
- Cards (directory/category/home): star badge with average + count.
- Schema: `SoftwareApplication.aggregateRating` + `review[]` matching the
  visible content exactly (Google review-snippet format).
- Markdown twin, llms.txt and MCP (`userRating`/`userReviewCount`) carry
  the rating only when real reviews exist.

## Removing a review

Delete its object from the `reviews` array, regenerate, rebuild, push.
If the array becomes empty, stars and schema disappear automatically.
