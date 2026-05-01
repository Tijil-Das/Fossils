import { createClient } from "https://esm.sh/@libsql/client";

// Define the Cron job: Runs at 3:00 AM UTC daily
Deno.cron("Orbit Database Maintenance", "0 3 * * *", async () => {
  const db = createClient({
    url: Deno.env.get("TURSO_URL")!,
    authToken: Deno.env.get("TURSO_AUTH_TOKEN")!,
  });

  const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
  const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;
  const now = Date.now();

  console.log("Janitor: Starting cleanup...");

  try {
    // Action 1: Prune old shares (60 Days)
    const shareResult = await db.execute({
      sql: "DELETE FROM shares WHERE created_at < ?",
      args: [now - SIXTY_DAYS_MS],
    });

    // Action 2: Prune inactive devices (90 Days)
    const deviceResult = await db.execute({
      sql: "DELETE FROM devices WHERE last_seen < ?",
      args: [now - NINETY_DAYS_MS],
    });

    console.log(`Janitor: Success. Pruned ${shareResult.rowsAffected} shares and ${deviceResult.rowsAffected} devices.`);
  } catch (err) {
    console.error("Janitor: Maintenance failed!", err);
  }
});