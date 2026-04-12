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

    // 4. DECODE TO RAW BINARY
    // D1 may return the `data` column as either:
    //   a) ArrayBuffer — if the column is BLOB and data was stored via Uint8Array binding
    //   b) string      — if the column is TEXT and data was stored as a base64 string
    // We handle both cases so the binary train always contains raw WebP bytes.
    const decoded = flatResults.map(r => {
      let binaryData;
      if (Array.isArray(r.data)) {
        // D1 returns BLOB as plain Array of byte integers in Pages Functions runtime
        binaryData = new Uint8Array(r.data);
      } else if (r.data instanceof ArrayBuffer) {
        // BLOB returned as raw ArrayBuffer
        binaryData = new Uint8Array(r.data);
      } else if (ArrayBuffer.isView(r.data)) {
        // BLOB returned as Uint8Array or other TypedArray view
        binaryData = new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength);
      } else if (typeof r.data === 'string' && r.data.length > 0) {
        // TEXT column — decode base64 string to raw binary
        const binaryString = atob(r.data);
        binaryData = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          binaryData[i] = binaryString.charCodeAt(i);
        }
      } else {
        binaryData = new Uint8Array(0);
      }
      return { id: r.id, binaryData };
    // Filter out entries where we couldn't decode any data
    }).filter(e => e.binaryData.length > 0);



    if (decoded.length === 0) {
      return new Response(JSON.stringify({ error: "Decoding failed" }), { status: 404 });
    }

    // 5. BINARY TRAIN ASSEMBLY
    // metadata.size = decoded byte count = what the Electron client slices
    const metadata = decoded.map(e => ({ id: e.id, size: e.binaryData.length }));
    const header   = new TextEncoder().encode(JSON.stringify(metadata) + "|");
    const bodySize = decoded.reduce((acc, e) => acc + e.binaryData.length, 0);

    const train = new Uint8Array(header.length + bodySize);
    train.set(header, 0);
    let offset = header.length;
    for (const e of decoded) {
      train.set(e.binaryData, offset);
      offset += e.binaryData.length;
    }

    // 6. IMMUTABLE CACHE HEADERS
    response = new Response(train, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "public, s-maxage=31536000, max-age=31536000, immutable",
        "Access-Control-Allow-Origin": "*",
        "X-Orbit-Vaults": Object.keys(groups).join(","),
        "X-Orbit-Count": decoded.length.toString()
      }
    });

    context.waitUntil(cache.put(request, response.clone()));
    return response;

  } catch (err) {
    return new Response(err.message, { status: 500 });
  }
}