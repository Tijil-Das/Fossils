# Worker Configuration Guide

---

## Part 1: The Four Master Dials (Environment Variables)

These four variables act as the brain of your worker. They dynamically rewrite the script's internal pacing on every single execution.

---

### 1. `TOTAL_RESOURCES` (The Global Target)

**What it does:** This is your "North Star" metric. It tells the mathematical engine exactly how many files exist in your entire database that need to be swept.

**How to set it:** Check your current Supabase database row count for the `resources` table. Add a 15% to 20% "growth buffer" so you don't have to update it every single day. If you have 8,000 resources, set it to `10000`.

**What happens if you INCREASE it?**
- **Effect:** The script assumes it has a massive mountain of files to get through. It will recalculate the math and attempt to process larger batches on every single run to ensure it finishes the mountain before the deadline.
- **Risk:** If you increase this number too high without also speeding up the `CRON_MINUTES`, the required batch size will slam into your `MAX_BATCH_SIZE` safety ceiling, causing the sweep to fall behind schedule.

**What happens if you DECREASE it?**
- **Effect:** The script assumes it has a very light workload. It will process very small batches per run.
- **Risk:** If you set this number lower than your actual database size, the script will pace itself too slowly. The 72-hour deadline will pass, and thousands of files at the bottom of your database simply won't get checked because the script thought it was already finished.

---

### 2. `WINDOW_HOURS` (The Sweep Deadline)

**What it does:** This is the countdown timer. It defines the maximum allowable time for the script to touch every single file listed in `TOTAL_RESOURCES`.

**How to set it:** `72` (3 days) is the optimal standard. It provides a great balance between a clean library and low API consumption.

**What happens if you INCREASE it?** *(e.g., to 168 hours / 1 week)*
- **Effect:** The script breathes a sigh of relief. Because it has more time, it drops the batch size drastically.
- **Benefit:** This is the easiest way to scale on the free tier. By giving the script a week to finish, you can process hundreds of thousands of files without ever hitting Cloudflare's subrequest limits.
- **Drawback:** A broken link might sit on your platform for up to 7 days before the Janitor finally gets to it.

**What happens if you DECREASE it?** *(e.g., to 24 hours)*
- **Effect:** The script goes into overdrive. To check the entire database in just one day, it will violently multiply the batch size per run.
- **Risk:** Unless your database is very small (under 2,000 files), dropping this to `24` hours will almost certainly force the batch size past the 35-file safety limit, crashing the script unless you have a Paid Cloudflare plan.

---

### 3. `CRON_MINUTES` (The Engine RPM)

**What it does:** This tells the script's internal calculator how many "shifts" it gets to work per hour. **Crucial note:** Changing this variable does not change the Cloudflare schedule. You must manually change the Cron Trigger in your Cloudflare dashboard to match this number.

**How to set it:** If your Cloudflare trigger is `*/15 * * * *`, this must be `15`. If it's `*/2 * * * *`, this must be `2`.

**The Cron Alignment:** In the Triggers tab, your Cron Trigger MUST exactly match your `CRON_MINUTES` variable. If you set `CRON_MINUTES` to `15`, the trigger must be exactly `*/15 * * * *`.

**What happens if you INCREASE it?** *(e.g., 15 to 30 mins)*
- **Effect:** You are firing the worker less frequently. Because the worker has fewer total shifts to hit the deadline, it must process larger batches every time it wakes up.
- **Risk:** Less frequent runs mean denser, heavier executions, which push you dangerously close to the 50-subrequest hard limit.

**What happens if you DECREASE it?** *(e.g., 15 to 2 mins)*
- **Effect:** You are firing the worker very frequently. Because it works so often, it only needs to check a tiny handful of files per run.
- **Benefit:** This is the ultimate scaling trick. Running every 2 minutes allows you to sweep massive databases (100,000+ files) safely because the workload is dispersed into tiny, perfectly safe 2-to-3 file batches.

---

### 4. `MAX_BATCH_SIZE` (The Hard Safety Governor)

**What it does:** This is the emergency brake. It overrides all mathematical calculations. It tells the script: *"I don't care if the math says we need to check 80 files right now to meet the deadline. You are forbidden from checking more than [X] files."*

**How to set it:** Strictly `35` for the Cloudflare Free Tier. `5000` for the Paid Tier.

**What happens if you INCREASE it?** *(e.g., to 60 on the Free Tier)*
- **Effect:** The script will attempt to ping Google Drive 60 times in a single run.
- **Risk:** Guaranteed fatal crash. Cloudflare will physically terminate the execution mid-flight with **Error 1050: Too many subrequests**. No emails will be sent, no cleanup will occur.

**What happens if you DECREASE it?** *(e.g., to 10)*
- **Effect:** The script is heavily throttled. It will never process more than 10 files per run.
- **Risk:** If your `TOTAL_RESOURCES` requires batches of 20 to finish on time, but you cap it at `10`, the script will output a `[Scale Warning]` to your logs. It will safely execute, but you will permanently fail to meet your `WINDOW_HOURS` deadline, meaning the sweep cycle might take 6 days instead of 3.

---

## Part 2: The Hidden Bottleneck (Anatomy of a Subrequest)

Cloudflare explicitly restricts "Subrequests" on the free tier to prevent developers from using their global edge network to launch DDoS attacks. A subrequest is generated every single time your code uses `fetch()` to talk to an external server.

**The Free Tier Limit: Exactly 50 Subrequests per execution.**

If your `MAX_BATCH_SIZE` is set to `35`, here is the exact anatomical breakdown of a "Worst-Case Scenario" execution:

| Step | Action | Cost |
|---|---|---|
| The Sweep Fetch | `fetch(Supabase_RPC)` to get the 35 IDs | 1 subrequest |
| The Drive Checks | Script fires `fetch(Google_Drive)` 35 times concurrently | 35 subrequests |
| The Outbox Dump | `fetch(Supabase_Pending)` to save the 35 dead files | 1 subrequest |
| The Mailer Claim | `fetch(Supabase_Claim_RPC)` to grab the next 10 emails | 1 subrequest |
| Fetch User Profile | *(assuming 1 email claimed)* | 1 subrequest |
| Send Gmail API payload | | 1 subrequest |

> **The Tragedy Scenario:** Let's imagine all 35 of those files were deleted by the user. If the script then attempted to delete 35 Cloudinary thumbnails in the same execution, that would generate 35 additional subrequests, blowing past the 50-limit and crashing the mailer.
>
> **Why you are safe:** This is why the script separates the Sweep from the Mailer via the "Outbox" pattern. If the script crashes during the Cloudinary cleanup, the database transaction holds the line. The next time the worker wakes up 15 minutes later, it will resume exactly where it left off, deleting the remaining thumbnails in a fresh execution with a fresh 50-subrequest quota.

---

## Part 3: The Internal Mathematics

When the Cloudflare Worker boots up, it executes a strict order of operations to figure out its daily tasks.

### Step 1: Calculate "Shifts" per Window

The script figures out how many times it will run before the deadline.

```
Runs Per Hour  = 60 / CRON_MINUTES
Total Runs     = Runs Per Hour × WINDOW_HOURS

Calculation (15-min cron, 72-hr window):
(60 / 15) × 72 = 288 total runs
```

### Step 2: Calculate the Required Batch Size

The script divides the total workload by the total shifts.

```
Required Batch = Math.ceil(TOTAL_RESOURCES / Total Runs)

Calculation (10,000 resources):
10000 / 288 = 34.72 → Math.ceil rounds up to 35 files per run
```

### Step 3: The Governor Intercept

The script checks if `Required Batch` (35) is greater than `MAX_BATCH_SIZE` (35).

It is exactly equal, so the Governor allows it to proceed. The script will fetch exactly **35 rows** from Supabase.

---

## Part 4: The Scaling Playbook (Expanded Scenarios)

Here is exactly how the math works out in real-world scenarios.

| Phase | DB Size | TOTAL_RESOURCES | WINDOW_HOURS | CRON_MINUTES | MAX_BATCH_SIZE | The Internal Math & Outcome |
|---|---|---|---|---|---|---|
| Startup | 1,000 | 2000 | 72 | 15 | 35 | Runs: 288. Required Batch: 2000 / 288 = 7. Outcome: The script safely checks 7 files every 15 minutes. High efficiency, massive safety margin. |
| Growth | 8,000 | 10000 | 72 | 15 | 35 | Runs: 288. Required Batch: 10000 / 288 = 35. Outcome: The script checks 35 files every 15 mins. You are hovering exactly at the maximum safe limit for the 15-minute schedule. |
| Danger Zone | 15,000 | 20000 | 72 | 15 | 35 | Runs: 288. Required Batch: 20000 / 288 = 70. Outcome: Governor activates. Script caps at 35 to prevent a crash. Warning logged. Sweep will take 6 Days to finish instead of 3. |
| Max Free Tier | 100,000 | 120000 | 72 | 2 | 35 | Runs: 2,160. Required Batch: 120000 / 2160 = 56. Outcome: Governor activates, capping at 35. You must either increase WINDOW to 120 hours, or drop CRON to 1 minute to safely process this much data. |
| Enterprise | 2M | 2500000 | 72 | 15 | 5000 | Runs: 288. Required Batch: 2500000 / 288 = 8,680. Outcome: Requires Paid Cloudflare plan. Checks nearly 9,000 files instantly using Promise.all. |

---

## Part 5: Deep Dive into Supabase Egress

**Egress** is the physical bandwidth of data leaving Supabase's servers and traveling across the internet into Cloudflare's servers.

- **Inbound Data (Ingress):** Free *(writing new users to the DB)*
- **Outbound Data (Egress):** Strictly metered — **5,000 MB (5 GB) per month** for free

### The Mathematical Payload Breakdown

When the Worker calls `get_ids_to_check`, Supabase compiles the data and sends it as a JSON array. Here is the physical size of the text being sent for a single file:

```json
{
  "p_id": "a1b2c3d4-e5f6-7890-1234-56789abcdef0",
  "email": "user@orbit-software.lab",
  "r_t": "1//04xyzABCDEFGH_XYZ-123_abc",
  "f": [
    {
      "i": 9942,
      "d_i": "1B2M2Y8AsgTpgAmY7PhCfgCJ6PtSjYpKJ",
      "t": "Advanced Physics Notes - Chapter 4",
      "th": "v1775317084/orbit-thumbnails/uuid.webp"
    }
  ]
}
```

If you count the raw characters (including quotes, colons, and spaces), that single payload is roughly **380 Bytes**. Rounded up to **0.5 KB** to account for larger titles or multiple files per user.

### Monthly Egress Scenarios

| Scenario | Files per Sweep | Size per Sweep | Cycles per Month | Monthly Total | Free Tier Consumption |
|---|---|---|---|---|---|
| Checking 10,000 files in 72 hours | 10,000 | 5 MB | ~10 | 50 MB | **1.0%** of 5,000 MB |
| Checking 100,000 files in 72 hours | 100,000 | 50 MB | ~10 | 500 MB | **10.0%** of 5,000 MB |

### The Egress Verdict

The database is heavily optimized. Because you are only requesting the specific subset of data needed for the check — dropping things like heavy descriptions, tags, and view counts — your data footprint is microscopic. You will reach the physical hard drive limits of the Supabase free tier long before you ever hit the network egress limits.
