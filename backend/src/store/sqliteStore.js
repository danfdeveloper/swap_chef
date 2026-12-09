import { initializeDatabase } from './database.js';
import { ConflictError } from './errors.js';

const now = () => new Date().toISOString();

function mapUser(row) {
    if (!row) return null;

    return {
        id: row.id,
        username: row.username,
        email: row.email,
        passwordHash: row.password_hash,
        createdAt: row.created_at
    };
}

function mapRecipe(row) {
    if (!row) return null;

    return {
        id: row.id,
        authorId: row.author_id,
        title: row.title,
        description: row.description,
        prepMinutes: row.prep_minutes,
        cookMinutes: row.cook_minutes,
        visibility: row.visibility,
        parent: row.parent_recipe_id == null ? null : {
            recipeId: row.parent_recipe_id,
            version: row.parent_version
        },
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        deletedAt: row.deleted_at ?? null
    };
}

function insertVersion(db, recipeId, version, ingredients, steps, timestamp) {
    db.prepare(`
        INSERT INTO recipe_versions
        (recipe_id, version, created_at)
        VALUES (?, ?, ?)
    `).run(recipeId, version, timestamp);

    const insertIngredient = db.prepare(`
        INSERT INTO ingredients
        (recipe_id, version, position, quantity, unit, name)
        VALUES (?, ?, ?, ?, ?, ?)
    `);

    ingredients.forEach((ingredient, index) => {
        insertIngredient.run(
            recipeId,
            version,
            index + 1,
            ingredient.quantity,
            ingredient.unit,
            ingredient.name
        );
    });

    const insertStep = db.prepare(`
        INSERT INTO steps
        (recipe_id, version, position, instruction)
        VALUES (?, ?, ?, ?)
    `);

    steps.forEach((step, index) => {
        insertStep.run(recipeId, version, index + 1, step);
    });
}

export function createSQLiteStore(db = initializeDatabase()) {
    return {
        // ---- Users ----

        async createUser({ username, email, passwordHash }) {
            email = email.toLowerCase();

            const existingUsername = db.prepare(`
                SELECT id FROM users WHERE username = ?
            `).get(username);

            if (existingUsername) {
                throw new ConflictError('username');
            }

            const existingEmail = db.prepare(`
                SELECT id FROM users WHERE email = ?
            `).get(email);

            if (existingEmail) {
                throw new ConflictError('email');
            }

            const result = db.prepare(`
                INSERT INTO users
                (username, email, password_hash, created_at)
                VALUES (?, ?, ?, ?)
            `).run(username, email, passwordHash, now());

            const row = db.prepare(`
                SELECT * FROM users WHERE id = ?
            `).get(result.lastInsertRowid);

            return mapUser(row);
        },

        async getUserById(id) {
            const row = db.prepare(`
                SELECT * FROM users WHERE id = ?
            `).get(id);

            return mapUser(row);
        },

        async getUserByUsername(username) {
            const row = db.prepare(`
                SELECT * FROM users WHERE username = ?
            `).get(username);

            return mapUser(row);
        },

        // ---- Recipes ----

        async createRecipe({
            authorId, title, description,
            prepMinutes, cookMinutes, visibility = 'public',
            parent = null, ingredients, steps
        }) {
            const create = db.transaction(() => {
                const timestamp = now();

                const result = db.prepare(`
            INSERT INTO recipes
            (author_id, title, description, prep_minutes,
             cook_minutes, visibility, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
                    authorId, title, description,
                    prepMinutes, cookMinutes, visibility,
                    timestamp, timestamp
                );

                const recipeId = result.lastInsertRowid;

                insertVersion(
                    db, recipeId, 1,
                    ingredients, steps, timestamp
                );

                if (parent) {
                    // Snapshot the parent's metadata at the instant of forking.
                    // Ingredient/step snapshots already live in recipe_versions.
                    const source = db.prepare(`
                        SELECT title, description, prep_minutes, cook_minutes
                        FROM recipes WHERE id = ?
                    `).get(parent.recipeId);
                    if (!source) throw new Error('Parent recipe not found');
                    db.prepare(`
                        INSERT INTO forks
                        (child_recipe_id, parent_recipe_id, parent_version,
                         parent_title_snapshot, parent_description_snapshot,
                         parent_prep_minutes_snapshot, parent_cook_minutes_snapshot)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                    `).run(recipeId, parent.recipeId, parent.version,
                        source.title, source.description,
                        source.prep_minutes, source.cook_minutes);
                }

                return recipeId;
            });

            const recipeId = create();
            return this.getRecipe(recipeId);
        },

        async getRecipe(id) {
            const row = db.prepare(`
        SELECT recipes.*,
               forks.parent_recipe_id,
               forks.parent_version
        FROM recipes
        LEFT JOIN forks ON recipes.id = forks.child_recipe_id
        WHERE recipes.id = ?
    `).get(id);

            return mapRecipe(row);
        },

        async listRecipes() {
            const rows = db.prepare(`
        SELECT recipes.*,
               forks.parent_recipe_id,
               forks.parent_version
        FROM recipes
        LEFT JOIN forks ON recipes.id = forks.child_recipe_id
        ORDER BY recipes.created_at DESC, recipes.id DESC
    `).all();

            return rows.map(mapRecipe);
        },

        async updateRecipe(id, fields) {
            const recipe = await this.getRecipe(id);

            if (!recipe) return null;

            db.prepare(`
        UPDATE recipes
        SET title = ?,
            description = ?,
            prep_minutes = ?,
            cook_minutes = ?,
            visibility = ?,
            updated_at = ?
        WHERE id = ?
    `).run(
                fields.title ?? recipe.title,
                fields.description ?? recipe.description,
                fields.prepMinutes ?? recipe.prepMinutes,
                fields.cookMinutes ?? recipe.cookMinutes,
                fields.visibility ?? recipe.visibility,
                now(),
                id
            );

            return this.getRecipe(id);
        },

        // Soft delete: the row, its versions, and fork links stay so lineage still works.
        async deleteRecipe(id) {
            const timestamp = now();
            db.prepare(`
                UPDATE recipes SET deleted_at = ?, updated_at = ?
                WHERE id = ? AND deleted_at IS NULL
            `).run(timestamp, timestamp, id);
            return this.getRecipe(id);
        },
        // ---- Images ----

        /** image is { mimeType, data: Buffer } for an upload, or { url } for a link. */
        async setRecipeImage(recipeId, image) {
            db.prepare(`
                INSERT INTO recipe_images (recipe_id, mime_type, data, url, updated_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(recipe_id) DO UPDATE SET
                    mime_type = excluded.mime_type, data = excluded.data,
                    url = excluded.url, updated_at = excluded.updated_at
            `).run(recipeId, image.mimeType ?? null, image.data ?? null, image.url ?? null, now());
            return this.getRecipeImageInfo(recipeId);
        },

        /** { url, updatedAt } without the image bytes (url is null for uploads), or null. */
        async getRecipeImageInfo(recipeId) {
            const row = db.prepare(`
                SELECT url, updated_at FROM recipe_images WHERE recipe_id = ?
            `).get(recipeId);
            return row ? { url: row.url, updatedAt: row.updated_at } : null;
        },

        /** { mimeType, data, url, updatedAt }, or null. */
        async getRecipeImage(recipeId) {
            const row = db.prepare(`
                SELECT mime_type, data, url, updated_at FROM recipe_images WHERE recipe_id = ?
            `).get(recipeId);
            return row
                ? { mimeType: row.mime_type, data: row.data, url: row.url, updatedAt: row.updated_at }
                : null;
        },

        async deleteRecipeImage(recipeId) {
            db.prepare('DELETE FROM recipe_images WHERE recipe_id = ?').run(recipeId);
        },

        // ---- Likes ----

        /** Like (liked = true) or unlike a recipe. Liking twice is the same as liking once. */
        async setLike(recipeId, userId, liked) {
            if (liked) {
                db.prepare(`
                    INSERT OR IGNORE INTO recipe_likes (recipe_id, user_id, created_at) VALUES (?, ?, ?)
                `).run(recipeId, userId, now());
            } else {
                db.prepare('DELETE FROM recipe_likes WHERE recipe_id = ? AND user_id = ?').run(recipeId, userId);
            }
            return this.getLikes(recipeId, userId);
        },

        /** { count, likedByMe } for a recipe; likedByMe is false when userId is missing. */
        async getLikes(recipeId, userId) {
            const row = db.prepare(`
                SELECT COUNT(*) AS count, COALESCE(MAX(user_id = ?), 0) AS mine
                FROM recipe_likes WHERE recipe_id = ?
            `).get(userId ?? null, recipeId);
            return { count: row.count, likedByMe: row.mine === 1 };
        },

        // ---- Versions ----

        async addVersion(recipeId, { ingredients, steps }) {
            const save = db.transaction(() => {
                const recipe = db.prepare(`
            SELECT id FROM recipes WHERE id = ?
        `).get(recipeId);

                if (!recipe) return null;

                const result = db.prepare(`
            SELECT MAX(version) AS latest
            FROM recipe_versions
            WHERE recipe_id = ?
        `).get(recipeId);

                const version = (result.latest ?? 0) + 1;

                insertVersion(
                    db, recipeId, version,
                    ingredients, steps, now()
                );

                return version;
            });

            const version = save();

            if (version === null) return null;

            return this.getVersion(recipeId, version);
        },

        async getVersion(recipeId, versionNumber) {
            let row;

            if (versionNumber === undefined) {
                row = db.prepare(`
            SELECT * FROM recipe_versions
            WHERE recipe_id = ?
            ORDER BY version DESC
            LIMIT 1
        `).get(recipeId);
            } else {
                row = db.prepare(`
            SELECT * FROM recipe_versions
            WHERE recipe_id = ? AND version = ?
        `).get(recipeId, versionNumber);
            }

            if (!row) return null;

            const ingredients = db.prepare(`
        SELECT quantity, unit, name
        FROM ingredients
        WHERE recipe_id = ? AND version = ?
        ORDER BY position
    `).all(recipeId, row.version);

            const steps = db.prepare(`
        SELECT instruction
        FROM steps
        WHERE recipe_id = ? AND version = ?
        ORDER BY position
    `).all(recipeId, row.version);

            return {
                version: row.version,
                ingredients,
                steps: steps.map(step => step.instruction),
                createdAt: row.created_at
            };
        },

        async listVersions(recipeId) {
            return db.prepare(`
        SELECT version, created_at AS createdAt
        FROM recipe_versions
        WHERE recipe_id = ?
        ORDER BY version ASC
    `).all(recipeId);
        },
        // ---- Forks ----

        async listForks(recipeId) {
            const rows = db.prepare(`
        SELECT recipes.*,
               forks.parent_recipe_id,
               forks.parent_version
        FROM recipes
        JOIN forks ON recipes.id = forks.child_recipe_id
        WHERE forks.parent_recipe_id = ?
        ORDER BY recipes.created_at ASC, recipes.id ASC
    `).all(recipeId);

            return rows.map(mapRecipe);
        },

        // Only used for diffs: stable parent metadata from when this fork was made.
        async getForkParentSnapshot(childRecipeId) {
            const row = db.prepare(`
                SELECT parent_title_snapshot, parent_description_snapshot,
                       parent_prep_minutes_snapshot, parent_cook_minutes_snapshot
                FROM forks WHERE child_recipe_id = ?
            `).get(childRecipeId);
            if (!row || row.parent_title_snapshot === null) return null;
            return {
                title: row.parent_title_snapshot,
                description: row.parent_description_snapshot,
                prepMinutes: row.parent_prep_minutes_snapshot,
                cookMinutes: row.parent_cook_minutes_snapshot,
            };
        },

        async countForks(recipeId) {
            const result = db.prepare(`
        SELECT COUNT(*) AS count
        FROM forks
        WHERE parent_recipe_id = ?
    `).get(recipeId);

            return result.count;
        }
    };
}