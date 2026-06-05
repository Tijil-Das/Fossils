'use strict';

/**
 * databases.js
 *
 * ─── HOW TO ADD A NEW DATABASE ───────────────────────────────────────────────
 *
 *  1. Open your .env file on the server and add two lines:
 *       TURSO_URL_MYDBNAME=libsql://my-new-db.turso.io
 *       TURSO_TOKEN_MYDBNAME=your-write-token-here
 *
 *  2. Add an entry below to the DATABASES object:
 *       mydbname: {
 *         urlEnv:   'TURSO_URL_MYDBNAME',
 *         tokenEnv: 'TURSO_TOKEN_MYDBNAME',
 *         allowedTables: new Set(['table_a', 'table_b']),
 *       },
 *
 *  3. On the server run:  pm2 reload orbit-middleware
 *
 * ─── HOW TO REMOVE A DATABASE ────────────────────────────────────────────────
 *
 *  1. Delete its entry from DATABASES below.
 *  2. Remove its two lines from .env.
 *  3. pm2 reload orbit-middleware
 *
 * ─── HOW TO ADD A TABLE TO AN EXISTING DATABASE ──────────────────────────────
 *
 *  1. Add the table name string to the relevant allowedTables Set below.
 *  2. pm2 reload orbit-middleware
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * The Electron app passes a `db` field in the request body to select which
 * database to write to. Example:
 *   { db: "main", sql: "INSERT INTO ...", args: [...] }
 *
 * If `db` is omitted, the request is rejected with a 400 error.
 */

const DATABASES = {

  // ── Primary Orbit database ──────────────────────────────────────────────────
  main: {
    urlEnv:   'TURSO_URL_MAIN',
    tokenEnv: 'TURSO_TOKEN_MAIN',
    allowedTables: new Set([
      'user_interests',
      'resources',
      'follows',
      'profile_pictures',
      'thumbnails',
      'devices',
    ]),
  },

  // ── Add more databases here as needed ───────────────────────────────────────
  // example:
  // analytics: {
  //   urlEnv:   'TURSO_URL_ANALYTICS',
  //   tokenEnv: 'TURSO_TOKEN_ANALYTICS',
  //   allowedTables: new Set(['events', 'sessions']),
  // },

};

module.exports = { DATABASES };
