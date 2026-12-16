# Tiotai site

The Tiotai homepage (Vite, plain HTML/CSS and one script) and the small service behind its waitlist.

```
index.html          the homepage
src/site.css        its styles
src/site.js         photos redrawn as squares, the tank scene, agent mode, the waitlist form
public/llms.txt     plain text for AI agents, also shown by the Agent switch (/?mode=agent)
public/aqua/        the AQUA dashboard
waitlist/           the n8n workflow behind the form, and a standalone version for local use
```

`old/homepage/` is the homepage this one replaced. `old/index.html` and `testing/` are earlier drafts. None of them are published.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
```

To try the form locally, run the waitlist beside it:

```bash
cd waitlist && PORT=5055 ALLOW_ORIGIN=http://localhost:5173 npm start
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
2. It makes a data table called "Tiotai waitlist" on the first signup and saves each email once.
3. Set `VITE_WAITLIST_URL` in `.env.production` to `https://<your-n8n-address>/webhook/tiotai` and publish the site.

n8n needs a public HTTPS address. The workflow only lets browsers on `https://tiotai.com` read its answers.
To remove someone, delete their row from the table.

`waitlist/server.js` is a standalone version of the same thing, not in use. Run it locally to try the form.

## Photographs

Both are stand-ins from Unsplash, to replace with Tiotai's own:

- `public/img/hero.webp`: [Chris Grant](https://unsplash.com/photos/8BE6pb8x2Vg)
- `public/img/aqua.webp`: [Nathália Arantes](https://unsplash.com/photos/c95U5AbZ79g)
