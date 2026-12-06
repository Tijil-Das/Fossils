/**
 * Cloudflare D1 Client Bridge
 * 
 * In a Cloudflare Pages/Workers environment, you would typically use 'env.DB'.
 * This client provides a consistent interface for the app to interact with D1.
 */

// If running via IPC bridge, generate the appropriate query objects
class PreparedStatement {
  constructor(sql, params = []) {
    this.sql = sql;
    this.params = params;
  }
  bind(...params) {
    return new PreparedStatement(this.sql, params);
  }
  async all() {
    const res = await window.electron.invoke('d1-query', { sql: this.sql, params: this.params });
    if (!res.success) throw new Error(res.error);
    return { results: res.result[0].results };
  }
  async first() {
    const { results } = await this.all();
    return results && results.length > 0 ? results[0] : null;
  }
  async run() {
    const res = await window.electron.invoke('d1-query', { sql: this.sql, params: this.params });
    if (!res.success) throw new Error(res.error);
    return res.result[0];
  }
}

const db = {
  prepare: (sql) => new PreparedStatement(sql),
  batch: async (statements) => {
    const payload = statements.map(s => ({ sql: s.sql, params: s.params }));
    const res = await window.electron.invoke('d1-query', payload);
    if (!res.success) throw new Error(res.error);
    return res.result;
  }
};

export default db;