# Swap Chef

Web app for publishing, forking, and comparing recipes while preserving version lineage.

**Live demo:** [https://swap-chef-1.onrender.com](https://swap-chef-1.onrender.com)

See [`requirements.md`](requirements.md) and [`TODO.md`](TODO.md).

## Stack

- **Frontend:** React + Vite + CSS (`frontend/`)
- **Backend:** Node.js + Express (`backend/`)
- **Database:** SQLite (`db/`)

## Frontend

```bash
cd frontend
npm install
npm run dev
```

Then open the URL Vite prints (usually `http://localhost:5173`).

Vite proxies `/api` to `http://localhost:3000`. Pages call the live API and fall back to mock data only if the API can't be reached (backend down); a real answer such as "not found", "private", or "deleted" is shown as-is. Auth + publish forms post to the API with cookies (`credentials: 'include'`).

Data shapes: `frontend/src/data/shapes.js`, `frontend/DATA_SHAPES.md` (aligned with `docs/API.md`).

### Pages

| Route | Purpose |
| --- | --- |
| `/` | Browse recipes (newest first; title, author, fork count) |
| `/recipes/:id` | Recipe detail (author, times, ingredients, steps, parent, versions; `?version=N`) |
| `/recipes/new` | Publish recipe / fork draft (auth required) |
| `/recipes/:id/edit` | Edit own recipe or fork (shared editor; auth required) |
| `/login`, `/register` | Working auth forms |
| `/recipes/:id/compare` | Read-only comparison vs parent (API + mock fallback) |
| `/recipes/:id/lineage` | Family tree drawn as a branching tree of the whole family, with the path to the current recipe highlighted; every node links to its recipe (API + mock fallback) |
| Browse search/sort | Filter by title or author; sort newest, oldest, shortest total time, most forks, or most liked |
| Likes | Logged-in users like or unlike a recipe from its detail page; browse cards show the like count |
| Recipe import | In **Create a recipe**, paste a link to a recipe page (or the recipe text) and Gemini fills in the title, times, ingredients, and steps for you to check before publishing. Needs `GEMINI_API_KEY` on the server |
| Detail actions | Share link; delete own recipe (forks stay, and show it as deleted in their family tree with no diff) |
| Editor image | Optional recipe photo: upload (JPG/PNG/WebP/GIF, up to 2 MB) or an image link, saved on the server so everyone who can see the recipe sees it |

### Quick demo path (frontend)

1. Start backend + frontend (see below).
2. Browse → open a forked recipe (or publish/fork once auth works).
3. On detail: use **Compare with parent** and **Family tree**.
4. Guests can browse; **Fork** prompts login; logged-in users can fork/edit/publish.
5. In the editor, **Save as draft** keeps unfinished work in the browser (local only).
6. On recipe detail, use **Quick multiply** / servings controls to scale ingredient amounts without changing the saved recipe.

### Frontend extras (local only)

| Feature | Behavior |
| --- | --- |
| Save as draft | Stores incomplete create/edit forms in `localStorage`; open them from **My drafts** (`/drafts`) |
| Serving multiplier | Scales displayed ingredient quantities by desired ÷ as-written servings |
| Private / public (Finalize) | The editor's **Finalize** button saves a recipe as private or public; authors can flip it later with **Make private / Make public**. The API stores and enforces it: other users' private recipes are left out of Browse, fork lists, and fork counts, and opening one (detail, compare, family tree, fork, edit) returns `403`, which the UI shows as a "private" notice. |

## Backend (Node.js + Express)

Requires Node.js 20.12 or newer (`node -v`).

```bash
cd backend
npm install
cp .env.example .env   # optional; defaults work for local dev
npm run dev            # starts on http://localhost:3000, restarts on file changes
npm test               # runs the API and validation tests
```

Data is kept in memory until the SQLite store is connected, so it resets when the server restarts.

Check it's running: open http://localhost:3000/api/health, which should return `{"status":"ok"}`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | API port |
| `SESSION_SECRET` | dev-only value | Signs session cookies (required in production) |
| `CORS_ORIGIN` | `http://localhost:5173` | Frontend origin allowed to call the API with cookies |
| `DATABASE_PATH` | `db/swapchef.sqlite` | SQLite file path (use a persistent disk path on Render) |
| `FRONTEND_DIST` | `frontend/dist` | Built Vite app Express serves in production |
| `BCRYPT_ROUNDS` | `10` | Password hashing cost |
| `GEMINI_API_KEY` | – | Google Gemini API key for recipe import ([get one](https://aistudio.google.com/apikey)). Import is turned off without it |
| `GEMINI_MODEL` | `gemini-3.6-flash` | Gemini model used for import (`gemini-2.0-flash` was shut down on June 1, 2026) |

## Deploy on Render (UI + API together)

**Hosted app:** [https://swap-chef-1.onrender.com](https://swap-chef-1.onrender.com) · health check: [/api/health](https://swap-chef-1.onrender.com/api/health)

The production setup is **one Node service**: build the React app, then Express serves `frontend/dist` and `/api` on the same host (cookies stay simple; `VITE_API_BASE` stays `/api`).

1. Push this repo to GitHub (include the root `package.json` / `render.yaml` changes).
2. On Render, create a **Web Service** from the repo (or use the Blueprint from `render.yaml`).
3. Settings:
   - **Root Directory:** leave blank (repo root — not `backend`)
   - **Build Command:** `npm run build`
   - **Start Command:** `npm start`
4. Environment:
   - `SESSION_SECRET` — required (Generate or paste a long random string)
   - `CORS_ORIGIN` — your Render URL, e.g. `https://swap-chef-1.onrender.com`
   - `DATABASE_PATH` — `/var/data/swapchef.sqlite` if you mount a disk at `/var/data`
   - `GEMINI_API_KEY` — optional; turns on recipe import
5. Attach a **persistent disk** at `/var/data` so SQLite survives redeploys.
6. After deploy, open the service URL (React UI) and `/api/health` (API).

Local production check:

```bash
npm run build
SESSION_SECRET=local-prod-test npm start
# open http://localhost:3000
```

- **API contract:** [`docs/API.md`](docs/API.md)
- **Mock responses for frontend work:** [`docs/mock/recipes.json`](docs/mock/recipes.json)

### Backend layout

```
backend/
  src/
    server.js            starts the HTTP server
    app.js               builds the Express app (JSON, CORS, sessions, routes, errors)
    config.js            reads .env / environment variables
    schemas.js           validation rules (zod) and allowed units
    views.js             builds API response shapes from stored records
    store/
      memoryStore.js     in-memory data store; defines the interface the SQLite store must match
      errors.js          ConflictError, shared by store implementations
    middleware/
      errors.js          HttpError, 404 handler, JSON error handler
      requireAuth.js     blocks protected routes when not logged in
      validate.js        validates request bodies against a schema
    routes/
      auth.js            /api/auth/*
      recipes.js         /api/recipes/*
  test/                  node:test + supertest
```
- **Database setup:** [`db/README.md`](db/README.md)

## Continuous integration

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every pull request and every push to `main`:

| Job | What it checks |
| --- | --- |
| Backend tests | `npm test` in `backend/` on Node 22, 24, and 26: auth, publishing and validation, browse, versions, forking, compare, family tree, privacy, deletion, photos, likes, and recipe import (with a stand-in for Gemini, so no API key is needed) |
| Frontend | `npm run lint` and `npm run build` in `frontend/` |
| Smoke test | Builds the app with the same `npm run build` Render uses, starts it in production mode on a fresh SQLite file, and runs [`scripts/smoke-test.mjs`](scripts/smoke-test.mjs), which checks every core feature end to end over HTTP |

Run the smoke test locally against a production build:

```bash
npm run build
NODE_ENV=production SESSION_SECRET=local-smoke DATABASE_PATH=/tmp/smoke.sqlite npm start   # terminal 1
npm run smoke                                                                              # terminal 2
```

## Project docs

- `requirements.md` — MVP requirements
- `TODO.md` — milestone task breakdown
