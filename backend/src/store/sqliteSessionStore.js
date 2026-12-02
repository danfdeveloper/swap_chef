import session from 'express-session';

/**
 * Minimal express-session Store backed by better-sqlite3.
 * Uses the shared `sessions` table in db/schema.sql.
 */
export function createSqliteSessionStore(db) {
  const getStmt = db.prepare(
    'SELECT sess FROM sessions WHERE sid = ? AND expired > ?',
  );
  const setStmt = db.prepare(`
    INSERT INTO sessions (sid, expired, sess)
    VALUES (?, ?, ?)
    ON CONFLICT(sid) DO UPDATE SET
      expired = excluded.expired,
      sess = excluded.sess
  `);
  const destroyStmt = db.prepare('DELETE FROM sessions WHERE sid = ?');
  const touchStmt = db.prepare(
    'UPDATE sessions SET expired = ? WHERE sid = ? AND expired > ?',
  );

  // Drop expired rows on startup so the table stays small for demos.
  db.prepare('DELETE FROM sessions WHERE expired <= ?').run(Date.now());

  class SqliteSessionStore extends session.Store {
    get(sid, callback) {
      try {
        const row = getStmt.get(sid, Date.now());
        callback(null, row ? JSON.parse(row.sess) : null);
      } catch (err) {
        callback(err);
      }
    }

    set(sid, sess, callback) {
      try {
        const maxAge = sess?.cookie?.maxAge;
        const expires = sess?.cookie?.expires
          ? new Date(sess.cookie.expires).getTime()
          : Date.now() + (Number.isFinite(maxAge) ? maxAge : 86400000);
        setStmt.run(sid, expires, JSON.stringify(sess));
        callback(null);
      } catch (err) {
        callback(err);
      }
    }

    destroy(sid, callback) {
      try {
        destroyStmt.run(sid);
        callback(null);
      } catch (err) {
        callback(err);
      }
    }

    touch(sid, sess, callback) {
      try {
        const maxAge = sess?.cookie?.maxAge;
        const expires = sess?.cookie?.expires
          ? new Date(sess.cookie.expires).getTime()
          : Date.now() + (Number.isFinite(maxAge) ? maxAge : 86400000);
        touchStmt.run(expires, sid, Date.now());
        callback(null);
      } catch (err) {
        callback(err);
      }
    }
  }

  return new SqliteSessionStore();
}
