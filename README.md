# Swap Chef

Web app for publishing, forking, and comparing recipes while preserving version lineage.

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
| `BCRYPT_ROUNDS` | `10` | Password hashing cost |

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
