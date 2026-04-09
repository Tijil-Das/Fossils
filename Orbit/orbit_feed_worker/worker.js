export default {
  // 1. PRODUCER: HTTP Endpoint locally called by Electron to enqueue a feed update
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/publish-feed-update") {
      try {
        const body = await request.json();
        const { resource_id, tags } = body;

        if (!resource_id || !Array.isArray(tags)) {
          return new Response(JSON.stringify({ error: "Missing resource_id or tags array" }), { 
            status: 400,
            headers: { "Content-Type": "application/json" }
          });
        }

        // Send message to the Cloudflare Queue
        await env.FEED_QUEUE.send({ resource_id, tags });

        return new Response(JSON.stringify({ success: true, message: "Enqueued" }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: err.message }), { 
          status: 500,
          headers: { "Content-Type": "application/json" } 
        });
      }
    }

    return new Response("Not Found", { status: 404 });
  },

  // 2. CONSUMER: Queue handler invoked by Cloudflare when messages arrive
  async queue(batch, env, ctx) {
    for (let message of batch.messages) {
      try {
        const { resource_id, tags } = message.body;

        if (!tags || tags.length === 0) {
          message.ack();
          continue;
        }

        // A. Read all interested users from tag_user_index
        // Using placeholders for the IN clause
        const placeholders = tags.map(() => '?').join(',');
        const query = `
          SELECT user_id, SUM(weight) as total_weight 
          FROM tag_user_index 
          WHERE tag IN (${placeholders}) 
          GROUP BY user_id
        `;
        
        const { results } = await env.DB.prepare(query).bind(...tags).all();

        if (!results || results.length === 0) {
          message.ack();
          continue;
        }

        // B. Calculate score and prepare db.batch() statements
        // We accumulate all upserts into an array to execute as a single D1 transaction
        const statements = [];
        
        for (const row of results) {
          const { user_id, total_weight } = row;
          
          // In a precomputed architectural model, 'rank' dictates feed order.
          // In Orbit, score is sorted descending natively, but the prompt specified:
          // "ORDER BY f.rank ASC" in the client, implying a lower number = higher placement, 
          // or that rank is dynamically structured. For simplicity, we assume we insert
          // an absolute score. We'll use the UPSERT pattern.
          const score = total_weight; 
          
          statements.push(
            env.DB.prepare(`
              INSERT INTO user_feed (user_id, session_id, resource_id, score, rank) 
              VALUES (?, 'global', ?, ?, 1) 
              ON CONFLICT(user_id, rank) 
              DO UPDATE SET score = excluded.score
            `).bind(user_id, resource_id, score) 
          );
        }

        // C. Execute Batch
        if (statements.length > 0) {
          // Cloudflare D1 batch limitation is typically 100 statements. 
          // Chunking the batch execution.
          const CHUNK_SIZE = 100;
          for (let i = 0; i < statements.length; i += CHUNK_SIZE) {
            const chunk = statements.slice(i, i + CHUNK_SIZE);
            await env.DB.batch(chunk);
          }
        }

        // Acknowledge the message so it is removed from the queue
        message.ack();
      } catch (err) {
        console.error("Queue Processing Error for message", message.id, err);
        // Do not ack() on failure; Cloudflare will retry according to max_retries
      }
    }
  }
};
