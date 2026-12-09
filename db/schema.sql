PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS recipes (
    id INTEGER PRIMARY KEY,
    author_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    prep_minutes INTEGER NOT NULL CHECK(prep_minutes >= 0),
    cook_minutes INTEGER NOT NULL CHECK(cook_minutes >= 0),
    -- 'private' recipes are only visible to their author (enforced by the API).
    visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('public', 'private')),
    -- Set when the author deletes it. The row stays so forks keep their parent link and the
    -- family tree can show "deleted"; the API never returns a deleted recipe's content.
    deleted_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS recipe_versions (
    recipe_id INTEGER NOT NULL REFERENCES recipes(id),
    version INTEGER NOT NULL CHECK(version > 0),
    created_at TEXT NOT NULL,

    PRIMARY KEY (recipe_id, version)
);

CREATE TABLE IF NOT EXISTS ingredients (
    recipe_id INTEGER NOT NULL,
    version INTEGER NOT NULL,
    position INTEGER NOT NULL CHECK(position > 0),
    quantity REAL NOT NULL CHECK(quantity > 0),
    unit TEXT,
    name TEXT NOT NULL,

    PRIMARY KEY (recipe_id, version, position),

    FOREIGN KEY (recipe_id, version)
        REFERENCES recipe_versions(recipe_id, version)
);

CREATE TABLE IF NOT EXISTS steps (
    recipe_id INTEGER NOT NULL,
    version INTEGER NOT NULL,
    position INTEGER NOT NULL CHECK(position > 0),
    instruction TEXT NOT NULL,

    PRIMARY KEY (recipe_id, version, position),

    FOREIGN KEY (recipe_id, version)
        REFERENCES recipe_versions(recipe_id, version)
);

CREATE TABLE IF NOT EXISTS forks (
    child_recipe_id INTEGER PRIMARY KEY REFERENCES recipes(id),
    parent_recipe_id INTEGER NOT NULL,
    parent_version INTEGER NOT NULL,
    -- Captured at fork creation; prevents later parent edits changing a fork's diff.
    parent_title_snapshot TEXT,
    parent_description_snapshot TEXT,
    parent_prep_minutes_snapshot INTEGER,
    parent_cook_minutes_snapshot INTEGER,

    CHECK(child_recipe_id <> parent_recipe_id),

    FOREIGN KEY (parent_recipe_id, parent_version)
        REFERENCES recipe_versions(recipe_id, version)
);

-- One optional photo per recipe: either uploaded bytes or a link to an image elsewhere.
-- Kept out of the recipes table so browsing never loads image data.
CREATE TABLE IF NOT EXISTS recipe_images (
    recipe_id INTEGER PRIMARY KEY REFERENCES recipes(id),
    mime_type TEXT,
    data BLOB,
    url TEXT,
    updated_at TEXT NOT NULL,

    CHECK((data IS NOT NULL AND mime_type IS NOT NULL AND url IS NULL)
       OR (data IS NULL AND mime_type IS NULL AND url IS NOT NULL))
);

-- One row per user who liked a recipe; the primary key stops anyone liking twice.
CREATE TABLE IF NOT EXISTS recipe_likes (
    recipe_id INTEGER NOT NULL REFERENCES recipes(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,

    PRIMARY KEY (recipe_id, user_id)
);

CREATE INDEX IF NOT EXISTS forks_parent_idx
    ON forks(parent_recipe_id);

CREATE INDEX IF NOT EXISTS recipes_created_idx
    ON recipes(created_at DESC, id DESC);

-- express-session persistence (survives server restarts)
CREATE TABLE IF NOT EXISTS sessions (
    sid TEXT PRIMARY KEY,
    expired INTEGER NOT NULL,
    sess TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS sessions_expired_idx
    ON sessions(expired);