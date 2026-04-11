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

  // 2. CONSUMER: Queue handler — updates the single-blob user_feed row per user.
  //    Each message carries a resource_id and its tags.
  //    For each interested user, we read-modify-write their JSON blob:
  //    prepend the new resource UUID and trim to MAX_FEED_SIZE.
  async queue(batch, env, ctx) {
    const MAX_FEED_SIZE = 200;

    for (let message of batch.messages) {
      try {
        const { resource_id, tags } = message.body;

        if (!tags || tags.length === 0) {
          message.ack();
          continue;
        }

        // A. Find all users interested in any of the resource's tags
        const placeholders = tags.map(() => '?').join(',');
        const { results: interestedUsers } = await env.DB.prepare(`
          SELECT user_id, SUM(weight) as total_weight
          FROM tag_user_index
          WHERE tag IN (${placeholders})
          GROUP BY user_id
          ORDER BY total_weight DESC
        `).bind(...tags).all();

        if (!interestedUsers || interestedUsers.length === 0) {
          message.ack();
          continue;
        }

        // B. For each interested user, read their current feed blob and update it.
        //    We chunk DB.batch() calls to stay within D1's 100-statement limit.
        const CHUNK_SIZE = 100;
        const statements = [];

        for (const { user_id } of interestedUsers) {
          // Read current blob (1 read per user — unavoidable for correctness)
          const existing = await env.DB.prepare(
            `SELECT resource_ids FROM user_feed WHERE user_id = ?`
          ).bind(user_id).first();

          let currentIds = [];
          if (existing && existing.resource_ids) {
            try { currentIds = JSON.parse(existing.resource_ids); } catch { currentIds = []; }
          }

          // Remove if already present (de-duplicate), prepend to front (freshest first)
          const deduped = currentIds.filter(id => id !== resource_id);
          const updatedIds = [resource_id, ...deduped].slice(0, MAX_FEED_SIZE);

          statements.push(
            env.DB.prepare(`
              INSERT INTO user_feed (user_id, resource_ids, updated_at)
              VALUES (?, ?, unixepoch())
              ON CONFLICT(user_id) DO UPDATE SET
                resource_ids = excluded.resource_ids,
                updated_at   = unixepoch()
            `).bind(user_id, JSON.stringify(updatedIds))
          );
        }

        // C. Execute batch in chunks
        for (let i = 0; i < statements.length; i += CHUNK_SIZE) {
          await env.DB.batch(statements.slice(i, i + CHUNK_SIZE));
        }

        message.ack();
      } catch (err) {
        console.error("Queue Processing Error for message", message.id, err);
        // Do not ack() on failure; Cloudflare will retry per max_retries
      }
    }
  }
};
