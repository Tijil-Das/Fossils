import { createClient } from '@libsql/client/web';

// Initialize the read-only HTTP Turso engine.
// This accommodates both Vite (import.meta.env) and Node/Electron (process.env) injection.
const getTursoClient = () => {
    return createClient({
        url: import.meta.env?.VITE_TURSO_DATABASE_URL || process.env.TURSO_DATABASE_URL || "",
        authToken: import.meta.env?.VITE_TURSO_AUTH_TOKEN || process.env.TURSO_AUTH_TOKEN || "",
    });
};

export type PublisherSearchMode = 'name' | 'email' | 'uid';

export interface PublisherResult {
    publisher_id: number;
    full_name: string;
    email: string;
    short_code: string;
}

export class PublisherFinderService {
    
    /**
     * Default state retrieval: Fetches the first 50 results sequentially using cursor-offset.
     * @param cursorId Last loaded publisher_id
     */
    static async getInitialBrowse(cursorId: number = 0): Promise<PublisherResult[]> {
        const client = getTursoClient();
        const res = await client.execute({
            sql: `
                SELECT publisher_id, full_name, email, short_code 
                FROM publishers 
                WHERE publisher_id > ? 
                ORDER BY publisher_id ASC 
                LIMIT 50
            `,
            args: [cursorId]
        });
        return res.rows as unknown as PublisherResult[];
    }

    /**
     * Executes strict search bounding for exactly 6 results with intelligent FTS fallbacks.
     */
    static async searchPublishers(query: string, mode: PublisherSearchMode): Promise<PublisherResult[]> {
        if (!query || query.trim() === '') return [];
        
        const client = getTursoClient();
        let results: any[] = [];
        const limit = 6;
        
        const formattedQuery = query.trim();
        const safeQuery = formattedQuery.replace(/"/g, '""'); // rudimentary FTS escape

        if (mode === 'name') {
            const res = await client.execute({
                sql: `
                    SELECT publisher_id, full_name, email, short_code 
                    FROM publishers_fts 
                    WHERE publishers_fts MATCH ? 
                    ORDER BY rank 
                    LIMIT ?
                `,
                // Adding quotes safely around FTS terms helps avoid tokenizer crashes with weird names
                args: [`"${safeQuery}"*`, limit]
            });
            results = res.rows;
        } 
        else if (mode === 'email') {
            // Phase 1: Explicit Exact Match
            const phase1 = await client.execute({
                sql: "SELECT publisher_id, full_name, email, short_code FROM publishers WHERE email = ? LIMIT ?",
                args: [formattedQuery, limit]
            });
            results = [...phase1.rows];
            
            // Phase 2: FTS prefix expansion
            if (results.length < limit) {
                const remaining = limit - results.length;
                const existingIds = results.map(r => r.publisher_id);
                const exclusions = existingIds.length > 0 ? existingIds.map(() => '?').join(',') : null;
                
                let fallbackSql = `
                    SELECT publisher_id, full_name, email, short_code 
                    FROM publishers_fts 
                    WHERE publishers_fts MATCH ?
                `;
                let fallbackArgs: any[] = [`email:"${safeQuery}"*`];
                
                if (exclusions) {
                    fallbackSql += ` AND publisher_id NOT IN (${exclusions}) `;
                    fallbackArgs = fallbackArgs.concat(existingIds);
                }
                
                fallbackSql += ` ORDER BY rank LIMIT ?`;
                fallbackArgs.push(remaining);

                const phase2 = await client.execute({
                    sql: fallbackSql,
                    args: fallbackArgs
                });
                results = [...results, ...phase2.rows];
            }
        } 
        else if (mode === 'uid') {
            // Phase 1: Standard Exact UID Match
            const phase1 = await client.execute({
                sql: "SELECT publisher_id, full_name, email, short_code FROM publishers WHERE short_code = ? LIMIT ?",
                args: [formattedQuery, limit]
            });
            results = [...phase1.rows];

            // Phase 2: Prefix Matching (LIKE behavior for raw tables)
            if (results.length < limit) {
                const remaining = limit - results.length;
                const existingIds = results.map(r => r.publisher_id);
                const exclusions = existingIds.length > 0 ? existingIds.map(() => '?').join(',') : null;
                
                let fallbackSql = `
                    SELECT publisher_id, full_name, email, short_code 
                    FROM publishers 
                    WHERE short_code LIKE ?
                `;
                let fallbackArgs: any[] = [`${safeQuery}%`];
                
                if (exclusions) {
                    fallbackSql += ` AND publisher_id NOT IN (${exclusions}) `;
                    fallbackArgs = fallbackArgs.concat(existingIds);
                }
                
                fallbackSql += ` ORDER BY short_code ASC LIMIT ?`;
                fallbackArgs.push(remaining);

                const phase2 = await client.execute({
                    sql: fallbackSql,
                    args: fallbackArgs
                });
                results = [...results, ...phase2.rows];
            }
        }

        return results as unknown as PublisherResult[];
    }
}
