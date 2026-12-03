# Swap Chef — Development TODO

**Team responsibilities:** Emma — frontend; Dan — backend; Aman — database; Mark — cross-stack integration and testing. Everyone contributes to comparison and lineage features and reviews another person's code.

## Milestone 1 — Repository, scaffolding, schema, API contract
**Goal:** Everyone can run the application locally.

- [x] **All:** Create shared GitHub repository and agree on branch/PR review workflow.
- [x] **Emma:** Scaffold React + Vite frontend and basic CSS layout.
- [x] **Dan:** Scaffold Node.js + Express server and basic API response conventions.
- [x] **Aman:** Set up SQLite database and initial schema for users, recipes, versions, ingredients, steps, and fork relationships.
  - Merged via PR #4 (`database/milestone-1`).
- [x] **Dan + Aman:** Define API requests/responses, validation rules, and parent-version references.
  - Contract in `docs/API.md` + `docs/mock/recipes.json` (+ Zod schemas in `backend/src/schemas.js`).
- [x] **Emma + Dan:** Agree on frontend data shapes and create mock recipe data.
  - Frontend shapes aligned to `docs/API.md` in `frontend/src/data/` and `frontend/DATA_SHAPES.md`.
- [ ] **Mark:** Verify local setup instructions and test frontend/backend/database integration.
- [x] **All:** Document installation, run commands, and any API/schema decisions.
  - Root `README.md`, `docs/API.md`, frontend + backend run instructions.
- [ ] **All:** Confirm the complete app can run locally.

## Milestone 2 — Authentication, publishing, browse page
**Goal:** Users can register, log in, publish recipes, and browse published recipes.

- [x] **Aman:** Implement user, recipe, version, ingredient, and step persistence.
  - Merged with Milestones 2–3 DB work (PR #5).
- [x] **Dan:** Implement registration, password hashing, login, logout, and sessions.
  - Backend M2/M3 merged (PR #3).
- [x] **Dan:** Enforce authenticated publishing and validate recipe inputs.
- [x] **Dan:** Implement publish-recipe and list-recipes routes.
- [x] **Emma:** Build registration and login forms.
- [x] **Emma:** Build recipe creation form with ingredient quantities/units and ordered steps.
- [x] **Emma:** Build newest-first browse page with title, author, and fork count.
- [ ] **Mark:** Test auth, publishing, validation, database persistence, and UI/API integration.
- [ ] **All:** Demo registration → login → publish → browse locally.

## Milestone 3 — Recipe detail, forking, editing, version history
**Goal:** Users can view recipes, fork a specific version, edit forks, and retain earlier versions.

- [x] **Aman:** Implement exact parent-version links and version creation/retrieval.
- [x] **Dan:** Implement recipe-detail and fork routes.
- [x] **Dan:** Implement edit/save logic that preserves previous ingredient/step versions.
- [x] **Emma:** Build recipe detail page with author, times, ingredients, steps, version, and parent link.
- [x] **Emma:** Add Fork action for logged-in users and login prompt for guests.
- [x] **Emma:** Reuse editor for new recipes and forked recipes.
- [x] **Emma + Dan:** Show version history on the recipe detail page.
- [ ] **Mark:** Test fork ownership, exact source-version references, repeat edits, and unchanged parent recipes.
- [ ] **All:** Demo original recipe → fork → edit → saved new version.

## Milestone 4 — Diff engine and family tree
**Goal:** Automatically display recipe differences and lineage.

- [x] **Dan + Aman:** Implement ingredient comparison (added, removed, changed quantities/units).
  - `backend/src/diff.js`; matching rules documented in `docs/API.md` (Diff). Aman to review.
- [x] **Dan + Aman:** Implement ingredient-name normalization and conservative unmatched-item handling.
  - Ambiguous or unmatched ingredients are reported as removal + addition, never a guessed substitution.
- [x] **Dan:** Implement ordered step comparison and structured diff response.
  - `GET /recipes/:id/diff` compares the fork's latest version with the exact parent version it was forked from.
- [x] **Aman + Dan:** Implement ancestor traversal and direct-child fork lookup.
  - `GET /recipes/:id/lineage` (`recipeLineage` in `backend/src/views.js`), built on existing store methods. Aman to review.
- [x] **Emma:** Build read-only comparison view.
  - `ComparePage` loads `GET /api/recipes/:id/diff`, shows fields/ingredients/steps (added/removed/changed), mock fallback when API is unavailable.
- [x] **Emma:** Build read-only family-tree view with clickable recipe nodes.
  - `FamilyTreePage` loads `GET /api/recipes/:id/lineage`, ancestry + direct forks, every node links to detail; mock fallback when API is unavailable.
- [ ] **Mark + All:** Add predefined before/after comparison test cases.
  - Starter cases in `backend/test/diff.test.js`; Mark to extend.
- [ ] **Mark:** Test multi-generation forks, original recipes without parents, and direct forks.
  - Backend coverage in `backend/test/diffLineage.test.js` (memory + SQLite); still needs a UI/integration pass.
- [ ] **All:** Use simpler changed-line reporting if advanced matching proves unreliable.
- [ ] **All:** Demo diff and lineage across multiple generations.
  - Emma UI and diff + lineage endpoints are both ready.

## Milestone 5 — Testing, bug fixes, polish, MVP demo
**Goal:** Stable, runnable MVP and demonstration.

- [ ] **Mark:** Coordinate end-to-end regression testing across all features.
- [ ] **Dan:** Review authentication, validation, and server error handling.
- [ ] **Aman:** Verify persistence, database relationships, and version integrity.
  - Fork-time metadata snapshots, existing-database migration, and regression coverage prepared; verify the full backend suite locally before marking complete.
- [x] **Emma:** Polish page layouts, forms, loading/error states, and navigation.
  - Shared loading/status components; clearer empty states; browse CTA; session-aware nav feedback; compare/lineage/detail/editor polish.
- [ ] **All:** Fix integration bugs and review outstanding pull requests.
- [ ] **All:** Verify guest browsing and authenticated publishing/forking.
- [ ] **All:** Verify automatic diffs and recipe lineage against sample data.
- [ ] **All:** Update README with setup instructions and demo steps.
  - Emma updated README demo steps for compare/lineage UI; team should confirm after M4 backend lands.
- [ ] **All:** Rehearse MVP demonstration and confirm local startup works.

## Optional backlog — only after MVP
- [ ] Search by recipe name, ingredient, or dietary tag.
- [ ] Printable PDF recipe export.
- [ ] Recipe image upload and display.

## Ongoing team practices
- [ ] Keep each feature on its own branch and merge via reviewed pull request.
- [ ] Have each team member review another team member's code.
- [ ] Review and understand any AI-generated code before merging.
- [ ] Announce API or schema changes before implementing them.
- [ ] Merge small changes frequently.
- [ ] Keep the app runnable at the end of every milestone.

## Definition of done (for each feature)
- [ ] Implements the relevant item in `requirements.md`.
- [ ] Uses the agreed API/data schema.
- [ ] Has appropriate validation and error handling.
- [ ] Has been tested, including key edge cases.
- [ ] Has been reviewed and merged into the shared repository.
