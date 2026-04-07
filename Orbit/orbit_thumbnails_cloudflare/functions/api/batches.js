export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const idsString = url.searchParams.get("ids");
  
  if (!idsString) return new Response("Orbit Error: No IDs", { status: 400 });

  const ids = [...new Set(
    idsString.split(",")
      .map(id => parseInt(id.trim()))
      .filter(id => !isNaN(id) && id > 0)
  )];

  if (ids.length === 0) return new Response("Orbit Error: Invalid IDs", { status: 400 });

  // 1. THE CACHE SHIELD
  const cache = caches.default;
  let response = await cache.match(request);
  if (response) return response;

  // 2. SHARDING LOGIC
  const shardSize = 12000;
  const groups = {};
  for (const id of ids) {
    const dbIndex = Math.floor((id - 1) / shardSize) + 1;
    const binding = `DB${dbIndex}`;
    if (!groups[binding]) groups[binding] = [];
    groups[binding].push(id);
  }

  try {
    // 3. PARALLEL VAULT SEARCH
    const fetchPromises = Object.entries(groups).map(async ([binding, groupIds]) => {
      const db = env[binding];
      if (!db) return []; 
      const { results } = await db.prepare(
        `SELECT id, data, size FROM thumbnails WHERE id IN (${groupIds.map(() => "?").join(",")})`
      ).bind(...groupIds).all();
      return results;
    });

    const dbResults = await Promise.all(fetchPromises);
    const flatResults = dbResults.flat().filter(r => r && r.data);

    if (flatResults.length === 0) {
      return new Response(JSON.stringify({ error: "Not Found" }), { status: 404 });
    }

    // 4. BINARY ASSEMBLY
    const metadata = flatResults.map(r => ({ id: r.id, size: r.size }));
    const header = new TextEncoder().encode(JSON.stringify(metadata) + "|");
    
    const bodySize = flatResults.reduce((acc, r) => {
      const len = r.data instanceof ArrayBuffer ? r.data.byteLength : (new TextEncoder().encode(r.data)).length;
      return acc + len;
    }, 0);
    
    const train = new Uint8Array(header.length + bodySize);
    train.set(header, 0);
    
    let offset = header.length;
    for (const r of flatResults) {
      const imageData = r.data instanceof ArrayBuffer ? new Uint8Array(r.data) : new TextEncoder().encode(r.data);
      train.set(imageData, offset);
      offset += imageData.length;
    }

    // 5. IMMUTABLE CACHE HEADERS (The "Forever" Settings)
    response = new Response(train, {
      headers: {
        "Content-Type": "application/octet-stream",
        // s-maxage is for Cloudflare, max-age is for the user's browser/Electron app
        "Cache-Control": "public, s-maxage=31536000, max-age=31536000, immutable",
        "Access-Control-Allow-Origin": "*",
        "X-Orbit-Vaults": Object.keys(groups).join(","),
        "X-Orbit-Count": flatResults.length.toString()
      }
    });

    context.waitUntil(cache.put(request, response.clone()));
    return response;

  } catch (err) {
    return new Response(err.message, { status: 500 });
  }
}