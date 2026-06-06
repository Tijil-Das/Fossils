'use strict';

/**
 * databases.js
 *
 * ─── HOW TO ADD A NEW DATABASE ───────────────────────────────────────────────
 *
 *  1. Open .env on the server and add:
 *       TURSO_URL_MYDB=libsql://my-db.turso.io
 *       TURSO_TOKEN_MYDB=your-write-token
 *
 *  2. Add an entry below:
 *       mydb: {
 *         urlEnv:   'TURSO_URL_MYDB',
 *         tokenEnv: 'TURSO_TOKEN_MYDB',
 *         tursoDbName: 'my-db',           ← exact database name in Turso dashboard
 *         allowedTables: new Set(['table_a', 'table_b']),
 *       },
 *
 *  3. On the server: git pull → pm2 reload orbit-middleware
 *
 * ─── HOW TO REMOVE A DATABASE ────────────────────────────────────────────────
 *
 *  1. Delete its entry below.
 *  2. Remove its lines from .env.
 *  3. pm2 reload orbit-middleware
 *
 * ─── HOW TO ADD A TABLE ──────────────────────────────────────────────────────
 *
 *  1. Add the table name to the relevant allowedTables Set below.
 *  2. git push → git pull on server → pm2 reload orbit-middleware
 *
 * ─── ABOUT tursoDbName ───────────────────────────────────────────────────────
 *
 *  This is the actual database name as it appears in the Turso dashboard,
 *  NOT the key name you use in the app (e.g. "main").
 *  It's used by the token rotator to call Turso's Platform API to issue a
 *  new token for that specific database every 7 days.
 *  Example: if your Turso DB URL is libsql://orbit-main-myorg.turso.io
 *           then tursoDbName is "orbit-main"
 */

const DATABASES = {

  // ── Primary Orbit database ──────────────────────────────────────────────────
  main: {
    urlEnv:      'TURSO_URL_MAIN',
    tokenEnv:    'TURSO_TOKEN_MAIN',
    tursoDbName: 'your-actual-turso-db-name', // ← change this to your real DB name
    allowedTables: new Set([
      'user_interests',
      'resources',
      'follows',
      'profile_pictures',
      'thumbnails',
      'devices',
    ]),
  },

  // ── Add more databases here ─────────────────────────────────────────────────
  // analytics: {
  //   urlEnv:      'TURSO_URL_ANALYTICS',
  //   tokenEnv:    'TURSO_TOKEN_ANALYTICS',
  //   tursoDbName: 'orbit-analytics',
  //   allowedTables: new Set(['events', 'sessions']),
  // },

};

module.exports = { DATABASES };
