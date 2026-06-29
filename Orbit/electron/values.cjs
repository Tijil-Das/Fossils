'use strict';

/**
 * values.cjs — Global numerical constants for the Orbit Electron main process.
 *
 * PURPOSE: Single source of truth for every magic number in the codebase.
 * All modules MUST import from here instead of hardcoding values.
 * Every constant is described with: what it controls, where it's used, and its effect.
 *
 * ┌─────────────────────────────────────────────────────────────────────────────┐
 * │                              INDEX OF CONSTANTS                             │
 * ├──────────────────────────────────────┬──────────┬───────────────────────────┤
 * │ Constant                             │  Value   │ Used in                   │
 * ├──────────────────────────────────────┼──────────┼───────────────────────────┤
 * │ THUMBNAIL UPLOAD                     │          │                           │
 * │   THUMBNAIL_MAX_WIDTH                │  267 px  │ thumbnailManager.cjs      │
 * │   THUMBNAIL_MAX_HEIGHT               │  160 px  │ thumbnailManager.cjs      │
 * │   THUMBNAIL_MAX_BYTES                │  35 840  │ thumbnailManager.cjs      │
 * │   THUMBNAIL_INITIAL_QUALITY          │    85    │ thumbnailManager.cjs      │
 * ├──────────────────────────────────────┼──────────┼───────────────────────────┤
 * │ LOCAL THUMBNAIL VAULT                │          │                           │
 * │   THUMB_VAULT_CAP                    │  11 000  │ resourceCache, main.cjs   │
 * │   THUMB_PRUNE_TRIGGER                │   100    │ main.cjs                  │
 * ├──────────────────────────────────────┼──────────┼───────────────────────────┤
 * │ RESOURCES METADATA CACHE             │          │                           │
 * │   RESOURCES_CACHE_CAP                │  30 000  │ resourceCache.cjs         │
 * ├──────────────────────────────────────┼──────────┼───────────────────────────┤
 * │ USER DP CACHE                        │          │                           │
 * │   USER_DP_VAULT_CAP                  │  10 000  │ resourceCache.cjs         │
 * │   USER_DP_TTL_DAYS                   │  5 days  │ userDpFetcher.cjs         │
 * │   USER_DP_MAX_SIZE                   │  150 px  │ userDpFetcher.cjs         │
 * │   USER_DP_WEBP_QUALITY               │    85    │ userDpFetcher.cjs         │
 * │   USER_DP_MAX_BYTES                  │  4 608   │ userDpFetcher.cjs         │
 * ├──────────────────────────────────────┼──────────┼───────────────────────────┤
 * │ OWN ACCOUNT DP                       │          │                           │
 * │   OWN_DP_MAX_SIZE                    │  150 px  │ profilePictureManager.cjs │
 * │   OWN_DP_WEBP_QUALITY                │    85    │ profilePictureManager.cjs │
 * │   OWN_DP_MAX_BYTES                   │  4 608   │ profilePictureManager.cjs │
 * ├──────────────────────────────────────┼──────────┼───────────────────────────┤
 * │ PUBLISHER PHOTOS                     │          │                           │
 * │   PUBLISHER_PHOTO_SIZE               │   32 px  │ main.cjs (get-publisher)  │
 * │   PUBLISHER_PHOTO_QUALITY            │    90    │ resourceCache.cjs         │
 * ├──────────────────────────────────────┼──────────┼───────────────────────────┤
 * │ USER NAME CACHE                      │          │                           │
 * │   USER_NAME_CACHE_MAX                │  80 000  │ userNameFetcher.cjs       │
 * │   USER_NAME_TTL_DAYS                 │  5 days  │ userNameFetcher.cjs       │
 * ├──────────────────────────────────────┼──────────┼───────────────────────────┤
 * │ ACTIVE LEARNER                       │          │                           │
 * │   ACTIVE_LEARNER_MAX_SAMPLES         │    50    │ activeLearner.cjs         │
 * │   ACTIVE_LEARNER_WRITE_DEBOUNCE_MS   │  5 000   │ activeLearner.cjs         │
 * │   ACTIVE_LEARNER_FALLBACK_BUDGET     │  4 000   │ activeLearner.cjs         │
 * ├──────────────────────────────────────┼──────────┼───────────────────────────┤
 * │ TOKEN MANAGER                        │          │                           │
 * │   TOKEN_TTL_MS                       │  86 400s │ tokenManager.cjs          │
 * │   TOKEN_WAIT_TIMEOUT_MS              │ 10 000   │ tokenManager.cjs          │
 * │   TOKEN_POLL_INTERVAL_MS             │   200    │ tokenManager.cjs          │
 * ├──────────────────────────────────────┼──────────┼───────────────────────────┤
 * │ VAULT MANAGER                        │          │                           │
 * │   WARMUP_DEBOUNCE_MS                 │ 60 000   │ vaultManager.cjs          │
 * ├──────────────────────────────────────┼──────────┼───────────────────────────┤
 * │ FEED ENGINE                          │          │                           │
 * │   USER_INTERESTS_MAX_TAGS            │    50    │ feedEngine.cjs            │
 * │   FEED_COOLDOWN_SECONDS              │ 9 900 s  │ feedEngine.cjs            │
 * │   FEED_LOCAL_CACHE_CAP               │ 150 000  │ feedEngine.cjs            │
 * │   FEED_PREFETCH_THRESHOLD            │   0.80   │ feedEngine.cjs (renderer) │
 * │   FEED_DELTA_LIMIT                   │    50    │ feedEngine.cjs            │
 * ├──────────────────────────────────────┼──────────┼───────────────────────────┤
 * │ AGENT                                │          │                           │
 * │   AGENT_MAX_LOOPS                    │    15    │ agent/AgentLoop.cjs       │
 * ├──────────────────────────────────────┼──────────┼───────────────────────────┤
 * │ GEMINI / DRIVE / TRANSFER            │          │                           │
 * │   GEMINI_MAX_RETRIES                 │     3    │ geminiChat, main.cjs      │
 * │   TRANSFER_MAX_RETRIES               │     5    │ transferSession.cjs       │
 * ├──────────────────────────────────────┼──────────┼───────────────────────────┤
 * │ AVATAR                               │          │                           │
 * │   AVATAR_FONT_RATIO                  │   0.35   │ avatarUtils.js (mirror)   │
 * └──────────────────────────────────────┴──────────┴───────────────────────────┘
 */

// ── Thumbnail Upload (thumbnailManager.cjs) ───────────────────────────────────

/**
 * Maximum width (px) for resource thumbnail images uploaded to Turso.
 * Thumbnails wider than this are downscaled (fit: inside) before compression.
 * Raising this increases visual quality but also upload size and Turso storage cost.
 */
const THUMBNAIL_MAX_WIDTH = 267;

/**
 * Maximum height (px) for resource thumbnail images uploaded to Turso.
 * Paired with THUMBNAIL_MAX_WIDTH to enforce a 16:10 card aspect ratio.
 * Thumbnails taller than this are downscaled (fit: inside).
 */
const THUMBNAIL_MAX_HEIGHT = 160;

/**
 * Maximum compressed WebP byte size (35 KB) for a thumbnail uploaded to Turso.
 * The compressor loops from THUMBNAIL_INITIAL_QUALITY down by 10 until under this ceiling.
 * Keeping thumbnails small reduces Turso read latency and HTTP payload per card.
 */
const THUMBNAIL_MAX_BYTES = 35_840;

/**
 * Starting WebP quality (0–100) for the thumbnail compression loop.
 * Each iteration drops quality by 10 until the output falls below THUMBNAIL_MAX_BYTES.
 * Higher starting quality = better initial image; lower floor = smaller final file.
 */
const THUMBNAIL_INITIAL_QUALITY = 85;

// ── Local Thumbnail Vault (resourceCache.cjs + main.cjs) ─────────────────────

/**
 * Maximum number of rows kept in the local_thumbnails table (resource-cache.db).
 * Thumbnails are stored as WebP BLOBs keyed by resource UUID.
 * When the count exceeds this cap, the Silent Reaper evicts the least-frequently-used rows.
 * Lower = less disk use, more Turso re-fetches. Higher = faster serve, more disk use.
 */
const THUMB_VAULT_CAP = 11_000;

/**
 * How many new thumbnail inserts must accumulate before the Silent Reaper runs a prune.
 * Prevents running an expensive DELETE on every single insert; batches the maintenance work.
 * Raising this delays cleanup; lowering it increases prune frequency.
 */
const THUMB_PRUNE_TRIGGER = 100;

// ── User DP Cache (userDpFetcher.cjs + resourceCache.cjs) ────────────────────

/**
 * Maximum rows in the user_dp_cache table (resource-cache.db).
 * One row per user: their 150 px circular WebP + fetch timestamp + null-flag.
 * When exceeded, the oldest rows (by fetched_at) are evicted (LRU policy).
 */
const USER_DP_VAULT_CAP = 10_000;

/**
 * Number of days a cached user DP is considered fresh.
 * On cache hit: if fetched_at is older than this, the row is treated as stale
 * and a new Turso fetch is triggered. Null-marker rows follow the same TTL.
 * Lower = more up-to-date avatars, more Turso reads. Higher = fewer reads.
 */
const USER_DP_TTL_DAYS = 5;

/**
 * Maximum output size (px) for a circular user DP image.
 * Callers can request any size from 1–USER_DP_MAX_SIZE; Turso always stores at this size.
 * Larger callers receive a downscale of the cached 150 px blob — no re-fetch needed.
 */
const USER_DP_MAX_SIZE = 150;

/**
 * Starting WebP quality for user DP compression on upload.
 * Loops down to 30 if the output exceeds USER_DP_MAX_BYTES.
 */
const USER_DP_WEBP_QUALITY = 85;

/**
 * Soft byte ceiling (4.5 KB) for user DP WebP uploads to Turso.
 * At 150 px this is rarely triggered, but the loop handles corner cases
 * (e.g. highly detailed photos or images with transparency).
 */
const USER_DP_MAX_BYTES = 4_608;

// ── Own Account DP (profilePictureManager.cjs) ────────────────────────────────

/**
 * Maximum size (px) for the authenticated user's own Orbit account DP.
 * Stored at exactly this size in both Turso and the local per-account disk cache.
 * Must equal USER_DP_MAX_SIZE so the two caches are compatible.
 */
const OWN_DP_MAX_SIZE = 150;

/**
 * Initial WebP quality for compressing the user's own DP before Turso upload.
 * Quality loops down to 30 if output exceeds OWN_DP_MAX_BYTES (4.5 KB).
 */
const OWN_DP_WEBP_QUALITY = 85;

/**
 * Soft byte ceiling for the user's own DP WebP. Matches USER_DP_MAX_BYTES.
 */
const OWN_DP_MAX_BYTES = 4_608;

// ── Publisher Account Photos (resourceCache.cjs) ──────────────────────────────

/**
 * Size (px) of the circular WebP used for publisher account photos in resource cards.
 * Passed as the `size` parameter to userDpFetcher when rendering publisher avatars.
 * Small size (32 px) keeps the in-memory data-URL payload negligible.
 */
const PUBLISHER_PHOTO_SIZE = 32;

/**
 * WebP quality for publisher account photo saved to local SQLite.
 * At 32 px, quality has minimal effect on file size; 90 balances fidelity vs bytes.
 */
const PUBLISHER_PHOTO_QUALITY = 90;

// ── Resources Metadata Cache (resourceCache.cjs) ─────────────────────────────

/**
 * Maximum rows in the resources table (resource-cache.db).
 * Each row holds the full metadata for one feed resource (title, description, category,
 * tags, drive_id, publisher_id, thumbnail_index, created_at, cached_at).
 * When this cap is exceeded after a saveResources() call, the oldest rows by cached_at
 * are evicted (LRU policy) to keep disk usage strictly bounded.
 * Raising this allows more resources to be served from disk without a D1 round-trip;
 * lowering it reduces disk use but increases D1 refetches on older feed pages.
 */
const RESOURCES_CACHE_CAP = 30_000;

// ── User Name Cache (userNameFetcher.cjs) ────────────────────────────────────

/**
 * Maximum rows in the user_name_cache table (resource-cache.db).
 * Each row stores one user's resolved display name from Supabase public.users.
 * Eviction is LRU (oldest fetched_at deleted first).
 * At ~57 bytes per row, 80,000 entries consume ~4.5 MB — a negligible footprint
 * that lets the app serve names for all active platform users without network hits.
 */
const USER_NAME_CACHE_MAX = 80_000;

/**
 * Number of days a cached user name (and short code) is considered fresh.
 * On cache hit: if fetched_at is older than this, a new Turso fetch is triggered.
 */
const USER_NAME_TTL_DAYS = 5;

// ── Active Learner (activeLearner.cjs) ───────────────────────────────────────

/**
 * Rolling window size for per-model token-ratio samples.
 * Each successful API call appends a chars-per-token ratio; the oldest are dropped
 * once the array exceeds this length. More samples = more accurate budget estimate.
 */
const ACTIVE_LEARNER_MAX_SAMPLES = 50;

/**
 * Debounce delay (ms) before activeLearner flushes its stats JSON to disk.
 * Prevents a write on every single API call; groups bursts into one I/O operation.
 */
const ACTIVE_LEARNER_WRITE_DEBOUNCE_MS = 5_000;

/**
 * Conservative token budget used when absolutely no learned data exists for a model.
 * ~3 pages of dense text. Intentionally low to avoid context-overflow on first use.
 */
const ACTIVE_LEARNER_FALLBACK_BUDGET = 4_000;

// ── Token Manager (tokenManager.cjs) ─────────────────────────────────────────

/**
 * Turso auth token lifetime in milliseconds (24 hours).
 * After expiry, tokenManager re-mints tokens from the Cloudflare Worker using the stored JWT.
 * Shorter TTL = more network calls; longer = higher risk if a token is ever compromised.
 */
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Maximum time (ms) waitForToken() will poll before throwing an error.
 * Covers the 1–2 s gap between a fresh sign-in and the Worker finishing token minting.
 * Raise if network is slow; lower for faster error feedback.
 */
const TOKEN_WAIT_TIMEOUT_MS = 10_000;

/**
 * Polling interval (ms) inside waitForToken().
 * Each tick reads the encrypted token file from disk and checks expiry.
 * Lower = faster token pickup; higher = less CPU during wait loop.
 */
const TOKEN_POLL_INTERVAL_MS = 200;

// ── Vault Manager (vaultManager.cjs) ─────────────────────────────────────────

/**
 * Minimum gap (ms) between consecutive vaultManager.warmup() calls.
 * Prevents thrashing when multiple IPC handlers call warmup() on boot.
 * At 60 s, a single warmup fully covers app startup.
 */
const WARMUP_DEBOUNCE_MS = 60_000;

// ── Feed Engine (feedEngine.cjs) ──────────────────────────────────────────────

/**
 * Maximum interest tags stored per user in the Turso user_interests table.
 * After each sync, tags beyond this limit (lowest weight) are deleted.
 * Keeps per-user Turso row count bounded and feed queries fast.
 */
const USER_INTERESTS_MAX_TAGS = 50;

/**
 * Minimum gap (seconds) between successive Turso delta fetches.
 * Within this window, feed:fetch-delta is blocked and the feed is served
 * entirely from local session_feed. 165 minutes = 9 900 s.
 * Raise for less cloud traffic; lower for fresher feeds.
 */
const FEED_COOLDOWN_SECONDS = 165 * 60;  // 9 900 s

/**
 * Hard cap on the number of rows kept in the local session_feed SQLite table.
 * When exceeded after an upsert batch, the lowest global_score rows are evicted.
 * 1.5 lakh rows ≈ 150 000. Adjust based on expected disk budget.
 */
const FEED_LOCAL_CACHE_CAP = 150_000;

/**
 * Scroll-depth fraction (0–1) at which the renderer triggers a silent prefetch.
 * 0.80 means "when the user has scrolled through 80% of locally cached items,
 * silently call feed:maybe-prefetch to start the next delta pull in the background".
 */
const FEED_PREFETCH_THRESHOLD = 0.80;

/**
 * Maximum number of rows returned per Turso delta fetch query.
 * Turso returns resources WHERE updated_at > last_sync_timestamp
 * ORDER BY global_score DESC LIMIT FEED_DELTA_LIMIT.
 */
const FEED_DELTA_LIMIT = 50;

// ── Agent (AgentLoop.cjs) ────────────────────────────────────────────────────

/**
 * Maximum agentic loop iterations before the agent is forcibly stopped.
 * Prevents runaway loops that would exhaust token budget or hang the UI.
 * Raise for complex multi-step tasks; lower for tighter resource control.
 */
const AGENT_MAX_LOOPS = 15;

// ── Chat / Gemini (geminiChat.cjs) ────────────────────────────────────────────

/**
 * Maximum retries for a failed Gemini API call before surfacing the error to the user.
 * Retries cover transient 5xx errors and rate-limit backoffs.
 */
const GEMINI_MAX_RETRIES = 3;

// ── Transfer Session (transferSession.cjs) ───────────────────────────────────

/**
 * Maximum retries for a failed file-transfer session operation.
 * Higher than GEMINI_MAX_RETRIES because network transfers are more prone to
 * transient failures (flaky connections, partial writes).
 */
const TRANSFER_MAX_RETRIES = 5;

// ── Avatar (avatarUtils.js / src/utils/values.js) ────────────────────────────

/**
 * Font size ratio for avatar initials: fontSize = size × AVATAR_FONT_RATIO.
 * At the default 40 px avatar: 40 × 0.56 = 22 px.
 * Increase for bolder initials; decrease for smaller text relative to circle.
 * This constant lives here for documentation; frontend code reads src/utils/values.js.
 */
const AVATAR_FONT_RATIO = 0.56;

// ── Ollama (ollama.cjs) ──────────────────────────────────────────────────────

/**
 * GPU layers parameter value passed to Ollama environment to load all layers onto GPU/Vulkan.
 */
const OLLAMA_NUM_GPU = '999';

/**
 * Delay (ms) to allow the OS to release GPU resources after killing an old Ollama process.
 */
const OLLAMA_GPU_RELEASE_DELAY_MS = 800;

/**
 * Timeout (ms) for checking if the local Ollama instance is currently running.
 */
const OLLAMA_RUNNING_TIMEOUT_MS = 2000;

/**
 * Timeout (ms) for querying Ollama's active models list (/api/ps).
 */
const OLLAMA_PS_TIMEOUT_MS = 3000;

/**
 * Timeout (ms) for querying Ollama's installed models tags list (/api/tags).
 */
const OLLAMA_TAGS_TIMEOUT_MS = 5000;

// ── Context Management (universalContext.cjs) ───────────────────────────────

/**
 * Extra safety multiplier applied to learned safe token budget when confidence is low.
 */
const CONTEXT_LOW_CONFIDENCE_MULTIPLIER = 0.85;

/**
 * Split ratio of safe input budget reserved for keeping most recent verbatim history.
 */
const CONTEXT_SUMMARIZE_SPLIT_RATIO = 0.40;

/**
 * Character limit threshold for trimming messages before building the summary prompt.
 */
const CONTEXT_SUMMARIZE_TEXT_LIMIT = 2000;

/**
 * Maximum generation tokens for summarization requests.
 */
const CONTEXT_SUMMARIZE_MAX_TOKENS = 300;

/**
 * Low temperature value to enforce deterministic factual summary responses.
 */
const CONTEXT_SUMMARIZE_TEMPERATURE = 0.1;

/**
 * Timeout (ms) for summarization API requests.
 */
const CONTEXT_SUMMARIZE_TIMEOUT_MS = 20000;

// ── Retry & Backoff (universalContext.cjs) ──────────────────────────────────

/**
 * Safety buffer (ms) added to parsed Retry-After header duration to avoid immediate rate limit hits.
 */
const RETRY_BUFFER_MS = 500;

/**
 * Base delay (ms) for exponential backoff calculations.
 */
const BACKOFF_BASE_DELAY_MS = 1000;

/**
 * Maximum backoff delay (ms) cap for retrying rate-limited requests.
 */
const BACKOFF_MAX_DELAY_MS = 30000;

// ── Drive Resumable Transfer (drive.cjs) ─────────────────────────────────────

/**
 * Chunk size (bytes) for True Resumable Google Drive file uploads (8MB).
 */
const DRIVE_UPLOAD_CHUNK_SIZE = 8 * 1024 * 1024;

/**
 * Buffer size (bytes) for large file downloading streams (4MB).
 */
const DRIVE_DOWNLOAD_WRITE_BUFFER_SIZE = 4 * 1024 * 1024;

/**
 * Throttle delay (ms) between download progress updates to minimize IPC overhead.
 */
const DRIVE_PROGRESS_THROTTLE_MS = 500;

// ── User Name Resolver (userNameFetcher.cjs) ─────────────────────────────────

/**
 * Chunk size for batching Supabase profile display name queries to stay under URL limit.
 */
const USER_NAME_RESOLVER_CHUNK_SIZE = 20;

/**
 * Timeout (ms) for Supabase profile name fetch queries.
 */
const USER_NAME_RESOLVER_TIMEOUT_MS = 10000;

// ── DNS Focus Server (dnsServer.cjs) ─────────────────────────────────────────

/**
 * Upstream DNS resolution query timeout (ms).
 */
const DNS_UPSTREAM_TIMEOUT_MS = 2000;

/**
 * Minimum high port fallback range bound.
 */
const DNS_PORT_MIN = 5353;

/**
 * Maximum high port fallback range bound.
 */
const DNS_PORT_MAX = 5356;

/**
 * Standard port for DNS traffic.
 */
const DNS_STANDARD_PORT = 53;

// ── D1 & Feed limits (main.cjs) ──────────────────────────────────────────────

/**
 * Timeout (ms) for executing queries against Cloudflare D1.
 */
const D1_QUERY_TIMEOUT_MS = 12000;

/**
 * D1 database engine hard limit for bound query parameters.
 */
const D1_PARAMETER_LIMIT = 100;

/**
 * Chunk size used to safely split batch queries below D1_PARAMETER_LIMIT.
 */
const D1_BATCH_CHUNK_SIZE = 90;

/**
 * Cap on items retrieved for the discovery chronological fallback home feed.
 */
const FEED_FALLBACK_DISCOVERY_LIMIT = 200;

/**
 * Max number of publisher records returned by lists/queries.
 */
const PUBLISHER_LIST_LIMIT = 50;

/**
 * Limit for publisher short code suggestion lookups.
 */
const SHORT_CODE_SUGGESTION_LIMIT = 6;

// ── Key Validation (geminiChat.cjs) ─────────────────────────────────────────

/**
 * Timeout (ms) for standard API validation requests.
 */
const API_VALIDATION_TIMEOUT_MS = 10000;

/**
 * Timeout (ms) for validation probe chat completions.
 */
const API_VALIDATION_PROBE_TIMEOUT_MS = 12000;

/**
 * Timeout (ms) for checking model availability.
 */
const API_MODEL_FETCH_TIMEOUT_MS = 8000;

// ── Agent Execution (ProviderIntegrationStubs.cjs & AgentHandlers.cjs) ──────

/**
 * Maximum output token budget for Agent LLM reasoning calls.
 */
const AGENT_LLM_MAX_TOKENS = 1024;

/**
 * Timeout (ms) for Agent LLM response queries.
 */
const AGENT_LLM_TIMEOUT_MS = 30000;

/**
 * IPC timeout (ms) waiting for the React renderer to reply to agent commands.
 */
const AGENT_RENDERER_REPLY_TIMEOUT_MS = 10000;

// ── Notifications (notificationsDb.cjs) ──────────────────────────────────────

/**
 * Maximum rows returned by standard lists queries in notifications history.
 */
const NOTIFICATIONS_LIST_LIMIT = 200;

// ── P2P Study Room & Live Session Constants ──────────────────────────────────

/**
 * Single source of truth for the local storage state key of live study rooms.
 */
const LIVE_STUDY_STATE_KEY = 'orbit_live_study_state';

/**
 * P2P study room interaction codes
 */
const P2P_LIVE_STUDY_PROBE = 1290;
const P2P_LIVE_STUDY_YES = 1291;
const P2P_LIVE_STUDY_NO = 1292;
const P2P_JOIN_ROOM = 1293;
const P2P_MEMBER_PING = 1294;
const P2P_MEMBER_PONG = 1295;
const P2P_MEMBER_LEAVE = 1296;
const P2P_MEMBER_UPDATE = 1297;
const P2P_MEMBER_LEAVE_NORMAL = 1298;
const P2P_MEMBER_LEAVE_GOAL_ACHIEVED = 1299;
const P2P_BREAK_START = 1300;
const P2P_BREAK_END = 1301;
const P2P_DAY_RESET = 1302;

// ── Classwork Negotiation Meeting Codes ────────────────────────────────────────

const P2P_MEETING_INVITE = 6000;
const P2P_MEETING_JOIN = 6001;
const P2P_MEETING_EVENT = 6002;
const P2P_MEETING_SYNC_REQ = 6003;
const P2P_MEETING_SYNC_RES = 6004;

// ── Exports ───────────────────────────────────────────────────────────────────


module.exports = {
    // Thumbnails
    THUMBNAIL_MAX_WIDTH,
    THUMBNAIL_MAX_HEIGHT,
    THUMBNAIL_MAX_BYTES,
    THUMBNAIL_INITIAL_QUALITY,
    THUMB_VAULT_CAP,
    THUMB_PRUNE_TRIGGER,
    // User DP cache
    USER_DP_VAULT_CAP,
    USER_DP_TTL_DAYS,
    USER_DP_MAX_SIZE,
    USER_DP_WEBP_QUALITY,
    USER_DP_MAX_BYTES,
    // Own account DP
    OWN_DP_MAX_SIZE,
    OWN_DP_WEBP_QUALITY,
    OWN_DP_MAX_BYTES,
    // Publisher photos
    PUBLISHER_PHOTO_SIZE,
    PUBLISHER_PHOTO_QUALITY,
    // Resources metadata cache
    RESOURCES_CACHE_CAP,
    // User name cache
    USER_NAME_CACHE_MAX,
    USER_NAME_TTL_DAYS,
    // Active learner
    ACTIVE_LEARNER_MAX_SAMPLES,
    ACTIVE_LEARNER_WRITE_DEBOUNCE_MS,
    ACTIVE_LEARNER_FALLBACK_BUDGET,
    // Token manager
    TOKEN_TTL_MS,
    TOKEN_WAIT_TIMEOUT_MS,
    TOKEN_POLL_INTERVAL_MS,
    // Vault manager
    WARMUP_DEBOUNCE_MS,
    // Feed engine
    USER_INTERESTS_MAX_TAGS,
    FEED_COOLDOWN_SECONDS,
    FEED_LOCAL_CACHE_CAP,
    FEED_PREFETCH_THRESHOLD,
    FEED_DELTA_LIMIT,
    // Agent
    AGENT_MAX_LOOPS,
    // Gemini
    GEMINI_MAX_RETRIES,
    // Transfer
    TRANSFER_MAX_RETRIES,
    // Avatar
    AVATAR_FONT_RATIO,

    // Newly Centralised Values
    OLLAMA_NUM_GPU,
    OLLAMA_GPU_RELEASE_DELAY_MS,
    OLLAMA_RUNNING_TIMEOUT_MS,
    OLLAMA_PS_TIMEOUT_MS,
    OLLAMA_TAGS_TIMEOUT_MS,
    CONTEXT_LOW_CONFIDENCE_MULTIPLIER,
    CONTEXT_SUMMARIZE_SPLIT_RATIO,
    CONTEXT_SUMMARIZE_TEXT_LIMIT,
    CONTEXT_SUMMARIZE_MAX_TOKENS,
    CONTEXT_SUMMARIZE_TEMPERATURE,
    CONTEXT_SUMMARIZE_TIMEOUT_MS,
    RETRY_BUFFER_MS,
    BACKOFF_BASE_DELAY_MS,
    BACKOFF_MAX_DELAY_MS,
    DRIVE_UPLOAD_CHUNK_SIZE,
    DRIVE_DOWNLOAD_WRITE_BUFFER_SIZE,
    DRIVE_PROGRESS_THROTTLE_MS,
    USER_NAME_RESOLVER_CHUNK_SIZE,
    USER_NAME_RESOLVER_TIMEOUT_MS,
    DNS_UPSTREAM_TIMEOUT_MS,
    DNS_PORT_MIN,
    DNS_PORT_MAX,
    DNS_STANDARD_PORT,
    D1_QUERY_TIMEOUT_MS,
    D1_PARAMETER_LIMIT,
    D1_BATCH_CHUNK_SIZE,
    FEED_FALLBACK_DISCOVERY_LIMIT,
    PUBLISHER_LIST_LIMIT,
    SHORT_CODE_SUGGESTION_LIMIT,
    API_VALIDATION_TIMEOUT_MS,
    API_VALIDATION_PROBE_TIMEOUT_MS,
    API_MODEL_FETCH_TIMEOUT_MS,
    AGENT_LLM_MAX_TOKENS,
    AGENT_LLM_TIMEOUT_MS,
    AGENT_RENDERER_REPLY_TIMEOUT_MS,
    NOTIFICATIONS_LIST_LIMIT,
    // P2P Study Room
    LIVE_STUDY_STATE_KEY,
    P2P_LIVE_STUDY_PROBE,
    P2P_LIVE_STUDY_YES,
    P2P_LIVE_STUDY_NO,
    P2P_JOIN_ROOM,
    P2P_MEMBER_PING,
    P2P_MEMBER_PONG,
    P2P_MEMBER_LEAVE,
    P2P_MEMBER_UPDATE,
    P2P_MEMBER_LEAVE_NORMAL,
    P2P_MEMBER_LEAVE_GOAL_ACHIEVED,
    P2P_BREAK_START,
    P2P_BREAK_END,
    P2P_DAY_RESET,

    // Classwork Negotiation Meeting
    P2P_MEETING_INVITE,
    P2P_MEETING_JOIN,
    P2P_MEETING_EVENT,
    P2P_MEETING_SYNC_REQ,
    P2P_MEETING_SYNC_RES,
};

