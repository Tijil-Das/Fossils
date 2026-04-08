/**
 * Cloudflare D1 Client Bridge
 * 
 * In a Cloudflare Pages/Workers environment, you would typically use 'env.DB'.
 * This client provides a consistent interface for the app to interact with D1.
 */

// If running in a context where 'db' or 'DB' is globally available (like Cloudflare Workers),
// we use it. Otherwise, we fallback to a fetch-based proxy if you have one.
const db = typeof DB !== 'undefined' ? DB : (typeof db_conn !== 'undefined' ? db_conn : {
  prepare: (sql) => ({
    bind: (...args) => ({
      all: async () => { throw new Error("D1 not initialized. Ensure 'DB' binding is available."); },
      first: async () => { throw new Error("D1 not initialized. Ensure 'DB' binding is available."); },
      run: async () => { throw new Error("D1 not initialized. Ensure 'DB' binding is available."); },
    }),
  }),
});

export default db;