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

Vite proxies `/api` to `http://localhost:3000`. Browse calls the live API and falls back to mock data if the backend is down or still returning `501`. Auth + publish forms post to the API with cookies (`credentials: 'include'`).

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
| `/recipes/:id/lineage` | Family-tree / lineage with clickable nodes (API + mock fallback) |
| Browse search/sort | Filter by title or author; sort newest, oldest, shortest total time, or most forks |
| Detail actions | Share link; delete own recipe (UI ready; needs delete API) |
| Editor image | Optional recipe photo (stored in this browser) |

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
| Private / public (Finalize) | The editor's **Finalize** button saves a recipe as private or public; authors can flip it later with **Make private / Make public**. Private recipes are hidden from Browse and show a "private" notice to other users. **Stored in the browser only** (`localStorage`), so it is not real privacy until the API has a `visibility` field. The UI already prefers `recipe.visibility` from the API when it exists. |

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

## Project docs

- `requirements.md` — MVP requirements
- `TODO.md` — milestone task breakdown
