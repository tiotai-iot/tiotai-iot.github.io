# Tiotai site

The Tiotai homepage (Vite, plain HTML/CSS and one script) and the small service behind its waitlist.

```
index.html          the homepage
src/site.css        its styles
src/scene.js        the 3D community (three.js)
src/story.js        what happens as you scroll, and the scripted demo
src/site.js         agent mode, the waitlist forms
public/llms.txt     plain text for AI agents, also shown by the Agent switch (/?mode=agent)
public/aqua/        the earlier AQUA dashboard, published but no longer linked
waitlist/           the rules and n8n workflow behind the forms, and a local stand-in
```

`old/homepage/` is the homepage this one replaced. `old/index.html` and `testing/` are earlier drafts. None of them are published.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
```

To try the form locally, run the waitlist beside it:

```bash
cd waitlist && npm start
```

Pushing to `main` builds the site and publishes it to GitHub Pages.

## Go back to the old homepage

```bash
cp -R old/homepage/. . && npm ci && npm run build
```

Then commit and push to `main`.

## Waitlist

Signups go to n8n on the home server, through the workflow in `waitlist/n8n-workflow.json`:

1. In n8n, create a workflow, choose "Import from file" and pick that file. Then publish it.
2. It makes a data table called "Tiotai priority waitlist" on the first signup and saves each email once.
3. `VITE_WAITLIST_URL` in `.env.production` is `https://<your-n8n-address>/webhook/tiotai`. The site posts to `/priority` under it.

Publish the workflow before the site, or the form will fail. The previous homepage uses a separate workflow
(`/join`) and table ("Tiotai waitlist"), so keep that one if you may roll back.

The rules for tiers, places and referrals are in `waitlist/logic.js`. After changing them, rebuild and import again:

```bash
cd waitlist && npm run build && npm test
```

Sort the table by `score` to see who is most ready. The `tier` and `score` columns are updated when that person, or
someone they referred, signs up. To remove someone, delete their row.

n8n needs a public HTTPS address. The workflow only lets browsers on `https://tiotai.com` read its answers.
