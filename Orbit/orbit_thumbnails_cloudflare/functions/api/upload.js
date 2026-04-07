export async function onRequestPost(context) {
  const { request, env } = context;
  try {
    const { id, data, size } = await request.json();

    // 1. Decode Base64 to Binary
    const binaryString = atob(data);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }

    // 2. Sharding
    const shardSize = 12000;
    const dbIndex = Math.floor((id - 1) / shardSize) + 1;
    const db = env[`DB${dbIndex}`];

    if (!db) return new Response("Vault Not Found", { status: 500 });

    // 3. Save as BLOB
    await db.prepare(
      "INSERT OR REPLACE INTO thumbnails (id, data, size) VALUES (?, ?, ?)"
    ).bind(id, bytes, size).run();

    return new Response(JSON.stringify({ success: true, id }), {
      headers: { "Content-Type": "application/json" }
    });
  } catch (err) {
    return new Response(err.message, { status: 500 });
  }
}