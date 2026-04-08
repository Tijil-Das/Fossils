export default {
  /**
   * MANUAL TRIGGER: Visit your worker URL (.dev) to test the sweep immediately.
   */
  async fetch(request, env, ctx) {
    console.log("[Manual Trigger] Starting Root-Optimized Janitor shift...");
    ctx.waitUntil(this.scheduled(null, env, ctx));
    return new Response("Orbit Janitor: Transactional Sweep Started. Check logs.", { status: 200 });
  },

  /**
   * CRON TRIGGER: Runs automatically based on your Cloudflare schedule.
   */
  async scheduled(event, env, ctx) {
    if (env.IS_PAUSED === "true") return console.log("Sweep is paused.");

    // 1. DYNAMIC BATCH CALCULATION & SCALING (The Dials)
    const totalResources = parseInt(env.TOTAL_RESOURCES) || 500; 
    const hours = parseInt(env.WINDOW_HOURS) || 72;
    const cronMinutes = parseInt(env.CRON_MINUTES) || 15; 
    
    // Calculate how many times the script will run during the window
    const runsPerWindow = (60 / cronMinutes) * hours;
    
    // Calculate required batch size to complete the sweep in time
    let batchLimit = Math.ceil(totalResources / runsPerWindow) || 1;

    // THE GOVERNOR (Protects against Cloudflare Subrequest limits)
    // Free tier limit is 50 subrequests/execution. We cap at 35 to leave room for DB/Email fetches.
    // If you upgrade to Paid ($5), set MAX_BATCH_SIZE to 5000+ in your Cloudflare variables.
    const maxBatch = parseInt(env.MAX_BATCH_SIZE) || 35; 
    if (batchLimit > maxBatch) {
      console.warn(`[Scale Warning] Required batch (${batchLimit}) exceeds MAX_BATCH_SIZE (${maxBatch}). Capping to prevent crash. Drop your CRON_MINUTES to run more frequently.`);
      batchLimit = maxBatch;
    }

    // 2. STAGE 1: THE SWEEP (Identification)
    const batchRes = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/get_ids_to_check`, {
      method: 'POST',
      headers: getSupabaseHeaders(env),
      body: JSON.stringify({ batch_limit: batchLimit })
    });
    
    const batch = await batchRes.json();
    if (!batch || batch.length === 0 || batch[0] === null) return console.log("Library is clean or files checked recently.");

    for (const publisher of batch) {
      console.log(`[Sweep] Checking files for: ${publisher.email}`);
      const pubToken = await getGoogleToken(env.APP_CLIENT_ID, env.APP_CLIENT_SECRET, publisher.r_t);
      if (!pubToken) continue;

      let deadInfo = []; 

      // 🚀 HIGH GEAR: Concurrent Google Drive Checks
      const checkPromises = publisher.f.map(async (file) => {
        try {
          const gRes = await fetch(`https://www.googleapis.com/drive/v3/files/${file.d_i}?fields=trashed`, {
            headers: { 'Authorization': `Bearer ${pubToken}` }
          });

          // Check if file is completely gone (404) or in the trash bin (trashed: true)
          if (gRes.status === 404 || (gRes.ok && (await gRes.json()).trashed)) {
            deadInfo.push({ t: file.t, th: file.th });
            // Delete from DB immediately to hide broken links from users
            await deleteResourceFromDb(file.i, env);
          }
        } catch (e) { 
          console.error(`[Drive Error] File ${file.d_i}:`, e); 
        }
      });

      // Wait for all concurrent checks to finish
      await Promise.all(checkPromises);

      // Add to Outbox ONLY if dead files exist
      if (deadInfo.length > 0) {
        await fetch(`${env.SUPABASE_URL}/rest/v1/pending_notifications`, {
          method: 'POST',
          headers: getSupabaseHeaders(env),
          body: JSON.stringify({
            publisher_id: publisher.p_id,
            file_count: deadInfo.length,
            details: deadInfo, 
            status: 'pending'
          })
        });
      }
    }

    // 3. STAGE 2: THE MAILER (Action & Final Cleanup)
    ctx.waitUntil(processMailQueue(env));
  }
};

/**
 * THE ATOMIC MAILER
 * Uses the 'claim_notifications' RPC to guarantee zero duplicate emails.
 */
async function processMailQueue(env) {
  // ATOMIC CLAIM: Grab rows and lock them so no other worker can touch them
  const claimRes = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/claim_notifications`, {
    method: 'POST',
    headers: getSupabaseHeaders(env),
    body: JSON.stringify({ batch_size: 10 })
  });

  const queue = await claimRes.json();
  if (!Array.isArray(queue) || queue.length === 0) {
    return console.log("[Mailer] No pending notifications to process.");
  }

  const sysToken = await getGoogleToken(env.SYSTEM_CLIENT_ID, env.SYSTEM_CLIENT_SECRET, env.GMAIL_REFRESH_TOKEN);
  if (!sysToken) return console.error("[Mailer] Critical: Could not get System Token.");

  for (const mail of queue) {
    try {
      const profileRes = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?id=eq.${mail.publisher_id}&select=email`, { headers: getSupabaseHeaders(env) });
      const profiles = await profileRes.json();
      const user = profiles[0];

      // Invalid User/Email Check (The Drain)
      if (!user?.email) {
        console.warn(`[Mailer] No email found for publisher ${mail.publisher_id}. Deleting notification.`);
        await deleteNotification(mail.id, env);
        continue;
      }

      const deadFiles = mail.details || [];
      const listHtml = deadFiles.map(f => `<li style="margin-bottom: 8px;"><strong>${f.t}</strong></li>`).join('');

      // NEW PROFESSIONAL BRANDED EMAIL TEMPLATE
      const emailHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
      </head>
      <body style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; background-color: #f4f4f7; margin: 0; padding: 20px; color: #333333;">
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.05);">
          <tr>
            <td style="background-color: #1a1a2e; padding: 30px 20px; text-align: center;">
              <img src="https://res.cloudinary.com/dapsqerov/image/upload/q_auto/f_auto/v1775322503/Orbit_192x192_fim195.png" alt="Orbit Logo" width="72" height="72" style="display: block; margin: 0 auto; border-radius: 16px;">
              <h1 style="color: #ffffff; margin: 20px 0 0 0; font-size: 24px; font-weight: 600; letter-spacing: 0.5px;">Resource Registration Removal Notice</h1>
            </td>
          </tr>
          <tr>
            <td style="padding: 30px 40px;">
              <p style="font-size: 16px; line-height: 1.5; margin-top: 0;">Hi there,</p>
              <p style="font-size: 16px; line-height: 1.5;">To keep the Orbit Resource Cloud platform fast and reliable for everyone, we routinely check for broken links. We recently noticed that <strong>${mail.file_count} Resource/s</strong> you published were either deleted or not found in the Orbit's default resource storage directory in your connected Google Drive.</p>
              <p style="font-size: 16px; line-height: 1.5;">To maintain a seamless user experience, we have removed the following resource's registration with the Orbit Resource Cloud:</p>
              
              <div style="background-color: #f8f9fa; border-left: 4px solid #4a90e2; padding: 15px 20px; margin: 25px 0; border-radius: 4px;">
                <ul style="margin: 0; padding-left: 20px; font-size: 15px; line-height: 1.5; color: #444444;">
                  ${listHtml}
                </ul>
              </div>
              
              <p style="font-size: 16px; line-height: 1.5;">If this was a mistake, you can easily re-publish the/these resource/s to Orbit Resource Cloud at any time.</p>
              <p style="font-size: 16px; line-height: 1.5; margin-bottom: 0;">Thank you for helping us maintain a clean library!<br><br><strong>Team Orbit</strong></p>
            </td>
          </tr>
          <tr>
            <td style="background-color: #f4f4f7; padding: 20px; text-align: center; font-size: 12px; color: #888888; border-top: 1px solid #eeeeee;">
              <p style="margin: 0;">This is an automated message from Orbit. Please do not reply to this email.</p>
            </td>
          </tr>
        </table>
      </body>
      </html>`;

      const emailContent = [
        `From: "Orbit" <orbit.software.lab@gmail.com>`,
        `To: ${user.email}`,
        `Subject: Orbit Resource Cloud: Resource not found in Google Drive`,
        `Content-Type: text/html; charset=utf-8`,
        ``,
        emailHtml
      ].join('\n');

      const raw = btoa(unescape(encodeURIComponent(emailContent))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

      const sendRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${sysToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw })
      });

      if (sendRes.ok) {
        // Success Workflow: Clean Cloudinary and delete the row
        for (const file of deadFiles) { if (file.th) await deleteFromCloudinary(file.th, env); }
        await deleteNotification(mail.id, env);
        console.log(`[Mailer] Success for ${user.email}. Cleanup complete.`);
      } else {
        // Failure Workflow (3-Strike Rule)
        const nextRetry = (mail.retry_count || 0) + 1;
        if (nextRetry >= 3) {
          console.error(`[Mailer] Max retries (3) reached for ${user.email}. Deleting row to prevent flooding.`);
          await deleteNotification(mail.id, env);
        } else {
          console.warn(`[Mailer] Failed for ${user.email}. Retry ${nextRetry}/3.`);
          await fetch(`${env.SUPABASE_URL}/rest/v1/pending_notifications?id=eq.${mail.id}`, {
            method: 'PATCH',
            headers: getSupabaseHeaders(env),
            body: JSON.stringify({ status: 'pending', retry_count: nextRetry })
          });
        }
      }
    } catch (e) { 
      console.error("[Mailer Loop Error]", e); 
    }
  }
}

/** * HELPER FUNCTIONS */

async function getGoogleToken(cId, cSec, rTok) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: cId, client_secret: cSec, refresh_token: rTok, grant_type: 'refresh_token' })
  });
  const data = await res.json();
  return res.ok ? data.access_token : null;
}

// Guaranteed deletion using high-speed string manipulation (No Regex)
async function deleteFromCloudinary(storedPath, env) {
  try {
    const pathWithExt = storedPath.substring(storedPath.indexOf('/') + 1);
    const publicId = pathWithExt.substring(0, pathWithExt.lastIndexOf('.'));
    const auth = btoa(`${env.CLOUDINARY_API_KEY}:${env.CLOUDINARY_API_SECRET}`);

    const res = await fetch(`https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/resources/image/upload?public_ids[]=${encodeURIComponent(publicId)}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Basic ${auth}` }
    });
    
    if (res.ok) {
      console.log(`[Cloudinary] Deleted: ${publicId}`);
    } else {
      const err = await res.text();
      console.error(`[Cloudinary] Failed to delete ${publicId}:`, err);
    }
  } catch (e) { 
    console.error("[Cloudinary Exception]", e); 
  }
}

async function deleteResourceFromDb(id, env) {
  await fetch(`${env.SUPABASE_URL}/rest/v1/resources?id=eq.${id}`, {
    method: 'DELETE',
    headers: getSupabaseHeaders(env)
  });
}

async function deleteNotification(id, env) {
  await fetch(`${env.SUPABASE_URL}/rest/v1/pending_notifications?id=eq.${id}`, {
    method: 'DELETE',
    headers: getSupabaseHeaders(env)
  });
}

function getSupabaseHeaders(env) {
  return {
    'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
    'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json'
  };
}
