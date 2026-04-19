const { createClient } = require('@libsql/client');

async function seed() {
  // Validate Environment Constants
  if (!process.env.TURSO_DATABASE_URL || !process.env.TURSO_AUTH_TOKEN) {
    console.error("FATAL: Missing TURSO_DATABASE_URL or TURSO_AUTH_TOKEN in environment.");
    console.log("Run with: TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=... node seed-available-codes.cjs");
    process.exit(1);
  }

  const client = createClient({
    url: process.env.TURSO_DATABASE_URL,
    authToken: process.env.TURSO_AUTH_TOKEN,
  });

  const TARGET_TOTAL = 2_000_000;
  const BATCH_SIZE = 10_000;

  console.log(`[1/4] Inventory Check: Verifying current available_codes capacity...`);
  let countRes = await client.execute("SELECT count(*) as count FROM available_codes;");
  let currentCount = countRes.rows[0].count;

  if (currentCount >= TARGET_TOTAL) {
    console.log(`Target reached: 20 Lakh codes available. (Current: ${currentCount}). Exiting.`);
    process.exit(0);
  }

  const needed = TARGET_TOTAL - currentCount;
  console.log(`-> Current DB Inventory: ${currentCount} codes.`);
  console.log(`-> Target: ${TARGET_TOTAL} (20 Lakh). Delta (needed): ${needed}.`);

  const TOTAL_CODES = 100_000_000;

  console.log(`[2/4] Allocating Memory: Initializing Uint32Array for ${TOTAL_CODES} integer entities...`);
  // Pre-allocate contiguous array buffer (~400MB) to avert high heap consumption
  const codes = new Uint32Array(TOTAL_CODES);

  for (let i = 0; i < TOTAL_CODES; i++) {
    codes[i] = i;
  }

  console.log(`[3/4] Randomization constraint: Performing in-place Fisher-Yates array shuffle...`);
  // Fisher-Yates shuffle directly against the optimized Uint32Array mapping
  for (let i = TOTAL_CODES - 1; i > 0; i--) {
    let j = Math.floor(Math.random() * (i + 1));
    let temp = codes[i];
    codes[i] = codes[j];
    codes[j] = temp;
  }
  
  console.log(`[4/4] Turso Ingestion: Inserting dynamically using INSERT OR IGNORE in batches of ${BATCH_SIZE.toLocaleString()}...`);
  
  let pointer = 0; // Tracks our position in the shuffled 100M array

  // Continue looping until the precise 2,000,000 mark is verified inside the DB
  while (currentCount < TARGET_TOTAL) {
    // Generate a batch. We cap strictly at BATCH_SIZE. 
    // We can pull slightly more than 'strictly needed' per batch to account for potential INSERT OR IGNORE skips from past runs.
    const remainingToTarget = TARGET_TOTAL - currentCount;
    const batchDataSize = Math.min(remainingToTarget + 1000, BATCH_SIZE);
    
    const statements = [];
    
    for (let j = 0; j < batchDataSize; j++) {
      if (pointer >= TOTAL_CODES) break;

      const codeStr = codes[pointer].toString().padStart(8, '0');
      statements.push({
        sql: 'INSERT OR IGNORE INTO available_codes (code) VALUES (?)',
        args: [codeStr],
      });
      pointer++;
    }

    if (statements.length === 0) break;

    try {
      // Send the batch payload
      await client.batch(statements, 'write');
      
      // Resynchronize true database count
      countRes = await client.execute("SELECT count(*) as count FROM available_codes;");
      currentCount = countRes.rows[0].count;
      
      const millionCount = (currentCount / 1_000_000).toFixed(2);
      const targetMillion = (TARGET_TOTAL / 1_000_000).toFixed(2);
      
      console.log(`\t-> Database Index Updated. ${millionCount}M / ${targetMillion}M complete (${currentCount} exact).`);
    } catch (err) {
      console.error(`\t-> Critical error inserting batch. Error trace:`, err);
      process.exit(1);
    }
  }

  console.log(`\n✅ [100.00%] TARGET MET: 20 LAKH PLATFORM IDENTITY CODES CAPPED AND READY!`);
}

seed().catch(console.error);
