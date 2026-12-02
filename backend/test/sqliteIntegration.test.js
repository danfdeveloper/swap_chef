import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { createApp } from '../src/app.js';
import { initializeDatabase } from '../src/store/database.js';
import { createSQLiteStore } from '../src/store/sqliteStore.js';
import { createSqliteSessionStore } from '../src/store/sqliteSessionStore.js';

test('Express registration persists users in SQLite', async () => {
    const db = initializeDatabase(':memory:');

    try {
        const store = createSQLiteStore(db);
        const app = createApp({ store });

        const response = await request(app)
            .post('/api/auth/register')
            .send({
                username: 'TestChef',
                email: 'testchef@example.com',
                password: 'Password123!'
            });

        assert.equal(response.status, 201);

        const user = await store.getUserByUsername('TestChef');

        assert.ok(user);
        assert.equal(user.email, 'testchef@example.com');
        assert.notEqual(user.passwordHash, 'Password123!');

    } finally {
        db.close();
    }
});

test('SQLite session store keeps login across app restarts', async () => {
    const db = initializeDatabase(':memory:');

    try {
        const store = createSQLiteStore(db);
        const sessionStore = createSqliteSessionStore(db);
        const app = createApp({ store, sessionStore });
        const agent = request.agent(app);

        const register = await agent.post('/api/auth/register').send({
            username: 'persist_chef',
            email: 'persist@example.com',
            password: 'Password123!',
        });
        assert.equal(register.status, 201);
        assert.equal((await agent.get('/api/auth/me')).status, 200);

        // New Express app, same SQLite DB + session rows → still logged in.
        const restarted = createApp({
            store: createSQLiteStore(db),
            sessionStore: createSqliteSessionStore(db),
        });
        const cookie = register.headers['set-cookie'];
        const me = await request(restarted).get('/api/auth/me').set('Cookie', cookie);
        assert.equal(me.status, 200);
        assert.deepEqual(me.body, { user: { id: 1, username: 'persist_chef' } });
    } finally {
        db.close();
    }
});