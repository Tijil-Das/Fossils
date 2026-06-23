/**
 * plannerCodec.js
 *
 * Lossless, compact encoder / decoder for Orbit Planner block data.
 * Produces a URL-safe Base64 string (no padding) of a custom binary payload.
 * Zero dependencies — works in any modern browser / Electron renderer context.
 *
 * ─── Wire Format (Version 2, all integers big-endian) ────────────────────────
 *
 *  HEADER
 *    u8   version = 2
 *    u8   blockCount
 *    u32  planStart  (minutes since Unix epoch)
 *    u32  planEnd    (minutes since Unix epoch)
 *    str8 planGoal   [NEW in V2] — overall plan goal (up to 130 chars)
 *
 *  PER BLOCK
 *    u8   colorCode  — 0-27 = COLOR_TABLE index; 28-43 = CUSTOM_PRESET index;
 *                      255 = escape (raw str8 follows)
 *    str8 [colorStr] — only if colorCode == 255
 *    u16  startOff   — minutes from planStart
 *    u16  duration   — minutes
 *    u8   flags      — b0=track_music  b1=isEdited  b2=manualTrackDragged
 *                      b3=notifyStart  b4=notifyEnd  b5=wifiDisabled
 *    str8 title
 *    str8 goal       [NEW in V2] — optional block goal (up to 100 chars)
 *    u8   subCount
 *
 *  PER SUB-BLOCK
 *    u8   typeByte   — b0-b1=type (0=study 1=game 2=break 3=music_track)
 *                      b2=notifyStart  b3=notifyEnd
 *                      b4=hasStartTime b5=hasEndTime
 *    u16  [startOff] — only if hasStartTime; minutes from planStart
 *    u16  [endOff]   — only if hasEndTime;   minutes from planStart
 *    str8 [subject]  — only if type=study or type=game
 *    str8 [trackId]  — only if type=music_track
 *    u8   [loops]    — only if type=music_track
 *    str8 [trackTitle] — only if type=music_track (kept for display if song leaves library)
 *
 * str8 = u8 length (0-255) followed by that many UTF-8 bytes (long strings truncated)
 *
 * ─── Version 1 backward compat ───────────────────────────────────────────────
 *  V1 had no planGoal field and no per-block goal field. The decoder handles
 *  version 1 tokens gracefully, returning empty strings for those fields.
 *
 * ─── Usage ───────────────────────────────────────────────────────────────────
 *
 *   import { encodePlan, decodePlan } from '../utils/plannerCodec';
 *   import { getMusicLibrary } from '../utils/store';
 *
 *   // Encode
 *   const token = encodePlan(blocks, startTime, endTime, planGoal);
 *
 *   // Decode (pass getMusicLibrary so music tracks are fully hydrated)
 *   const { blocks, startTime, endTime, planGoal } = decodePlan(token, { getMusicLibrary });
 */

// ─── Color encoding tables ────────────────────────────────────────────────────

/**
 * Indices 0-27: the four system colors + 24 bg-* Tailwind classes that may
 * appear if old data existed before the custom-* scheme.
 */
const TAILWIND_TABLE = [
    /* 0  */ 'bg-red-600',
    /* 1  */ 'bg-yellow-500',
    /* 2  */ 'bg-amber-500',
    /* 3  */ 'bg-emerald-600',
    /* 4  */ 'bg-sky-600',
    /* 5  */ 'bg-blue-600',
    /* 6  */ 'bg-violet-600',
    /* 7  */ 'bg-purple-600',
    /* 8  */ 'bg-pink-600',
    /* 9  */ 'bg-rose-600',
    /* 10 */ 'bg-orange-600',
    /* 11 */ 'bg-lime-600',
    /* 12 */ 'bg-green-600',
    /* 13 */ 'bg-teal-600',
    /* 14 */ 'bg-cyan-600',
    /* 15 */ 'bg-indigo-600',
    /* 16 */ 'bg-fuchsia-600',
    /* 17 */ 'bg-slate-600',
    /* 18 */ 'bg-zinc-600',
    /* 19 */ 'bg-stone-600',
    /* 20 */ 'bg-red-500',
    /* 21 */ 'bg-blue-500',
    /* 22 */ 'bg-sky-500',
    /* 23 */ 'bg-purple-500',
    /* 24 */ 'bg-pink-500',
    /* 25 */ 'bg-orange-500',
    /* 26 */ 'bg-green-500',
    /* 27 */ 'bg-teal-500',
];
const TAILWIND_MAP = new Map(TAILWIND_TABLE.map((c, i) => [c, i]));

/**
 * Indices 28-43: the 16 custom-* presets from CUSTOM_COLOR_PRESETS.
 * Order MUST match ActionBlock.jsx — do not reorder.
 */
const CUSTOM_PRESET_IDS = [
    'cobalt', 'sky', 'cyan', 'seafoam', 'mint', 'acidlime',
    'peach', 'coral', 'magenta', 'deeppink', 'salmon', 'gold',
    'periwinkle', 'violet', 'lavender', 'chartreuse',
];
const CUSTOM_BASE = 28;                                   // first custom-* code
const CUSTOM_MAP  = new Map(CUSTOM_PRESET_IDS.map((id, i) => [`custom-${id}`, CUSTOM_BASE + i]));
const ESCAPE_CODE = 255;                                  // literal str8 follows

function colorEncode(color) {
    if (TAILWIND_MAP.has(color))  return TAILWIND_MAP.get(color);
    if (CUSTOM_MAP.has(color))    return CUSTOM_MAP.get(color);
    return ESCAPE_CODE;                                   // unknown / future color
}

function colorDecode(code, rawStr) {
    if (code < CUSTOM_BASE)       return TAILWIND_TABLE[code] ?? 'bg-sky-600';
    if (code < ESCAPE_CODE) {
        const id = CUSTOM_PRESET_IDS[code - CUSTOM_BASE];
        return id ? `custom-${id}` : 'bg-sky-600';
    }
    return rawStr || 'bg-sky-600';                        // escape
}

// ─── Sub-block type constants ─────────────────────────────────────────────────
const STYPE = Object.freeze({ STUDY: 0, GAME: 1, BREAK: 2, MUSIC: 3 });

// ─── Binary writer ────────────────────────────────────────────────────────────
class Writer {
    constructor() { this._b = []; }

    u8(v)  { this._b.push(v & 0xFF); }
    u16(v) { this.u8(v >>> 8); this.u8(v); }
    u32(v) { this.u8(v >>> 24); this.u8(v >>> 16); this.u8(v >>> 8); this.u8(v); }

    /** Length-prefixed UTF-8 string, max 255 bytes (silently truncates). */
    str(s) {
        const raw = s == null ? '' : String(s);
        const enc = new TextEncoder().encode(raw).slice(0, 255);
        this.u8(enc.length);
        for (let i = 0; i < enc.length; i++) this.u8(enc[i]);
    }

    bytes() { return new Uint8Array(this._b); }
}

// ─── Binary reader ────────────────────────────────────────────────────────────
class Reader {
    constructor(arr) { this._a = arr; this._p = 0; }

    u8()  { return this._a[this._p++]; }
    u16() { return (this.u8() << 8) | this.u8(); }
    u32() { return ((this.u8() << 24) | (this.u8() << 16) | (this.u8() << 8) | this.u8()) >>> 0; }

    str() {
        const len   = this.u8();
        const slice = this._a.slice(this._p, this._p + len);
        this._p += len;
        return new TextDecoder().decode(slice);
    }

    eof() { return this._p >= this._a.length; }
}

// ─── Base64url helpers ────────────────────────────────────────────────────────
function toBase64url(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s)
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=/g,  '');
}

function fromBase64url(str) {
    const b64    = str.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(b64);
    const arr    = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) arr[i] = binary.charCodeAt(i);
    return arr;
}

// ─── Time helpers ─────────────────────────────────────────────────────────────
const toMs   = v  => (v instanceof Date ? v : new Date(v)).getTime();
const toMins = ms => Math.round(ms / 60000);
const minsToDate = m => new Date(m * 60000);

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * encodePlan(blocks, startTime, endTime, planGoal) → base64url string
 *
 * Encodes the full planner state into a compact, lossless base64url token (V2).
 *
 * @param {object[]}            blocks    — Block array from TimelineCanvas state
 * @param {Date|string|number}  startTime — Plan window start
 * @param {Date|string|number}  endTime   — Plan window end
 * @param {string}              [planGoal=''] — Overall plan goal (up to 130 chars)
 * @returns {string} URL-safe, padding-free base64 token
 */
export function encodePlan(blocks, startTime, endTime, planGoal = '') {
    const w           = new Writer();
    const planStartMs = toMs(startTime);

    // ── Header ──
    w.u8(2);                                          // version 2
    w.u8(Math.min(blocks.length, 255));               // block count
    w.u32(toMins(planStartMs));                       // plan start (epoch mins)
    w.u32(toMins(toMs(endTime)));                     // plan end   (epoch mins)
    w.str(planGoal ?? '');                            // [V2] plan-level goal

    const blockList = blocks.slice(0, 255);
    for (const block of blockList) {
        // ── Color ──
        const code = colorEncode(block.color ?? 'bg-sky-600');
        w.u8(code);
        if (code === ESCAPE_CODE) w.str(block.color);

        // ── Timing ──
        const startOff = Math.max(0, toMins(toMs(block.startTime) - planStartMs));
        const duration = Math.max(1, toMins(toMs(block.endTime) - toMs(block.startTime)));
        w.u16(Math.min(startOff, 0xFFFF));
        w.u16(Math.min(duration, 0xFFFF));

        // ── Flags ──
        const flags =
            ((block.track === 'music'  ? 1 : 0) << 0) |
            ((block.isEdited           ? 1 : 0) << 1) |
            ((block.manualTrackDragged ? 1 : 0) << 2) |
            ((block.notifyStart        ? 1 : 0) << 3) |
            ((block.notifyEnd          ? 1 : 0) << 4) |
            ((block.wifiDisabled       ? 1 : 0) << 5);
        w.u8(flags);

        // ── Title ──
        w.str(block.title ?? '');

        // ── [V2] Block Goal ──
        w.str(block.goal ?? '');

        // ── Sub-blocks ──
        const subs = (block.subBlocks ?? []).slice(0, 255);
        w.u8(subs.length);

        for (const sub of subs) {
            // Detect sub-block type
            let stype;
            if (sub.instanceId !== undefined) stype = STYPE.MUSIC;
            else if (sub.type === 'study')    stype = STYPE.STUDY;
            else if (sub.type === 'game')     stype = STYPE.GAME;
            else                              stype = STYPE.BREAK;

            const hasStart = sub.startTime != null;
            const hasEnd   = sub.endTime   != null;

            const typeByte =
                (stype & 0x03)                       |
                ((sub.notifyStart ? 1 : 0) << 2)     |
                ((sub.notifyEnd   ? 1 : 0) << 3)     |
                ((hasStart        ? 1 : 0) << 4)     |
                ((hasEnd          ? 1 : 0) << 5);

            w.u8(typeByte);

            if (hasStart) {
                w.u16(Math.min(Math.max(0, toMins(toMs(sub.startTime) - planStartMs)), 0xFFFF));
            }
            if (hasEnd) {
                w.u16(Math.min(Math.max(0, toMins(toMs(sub.endTime) - planStartMs)), 0xFFFF));
            }

            if (stype === STYPE.STUDY || stype === STYPE.GAME) {
                w.str(sub.subject ?? '');
            }

            if (stype === STYPE.MUSIC) {
                w.str(sub.track?.id    ?? '');
                w.u8(Math.min(sub.loops ?? 0, 255));
                w.str(sub.track?.title ?? '');
            }
        }
    }

    return toBase64url(w.bytes());
}

/**
 * decodePlan(encoded, opts) → { blocks, startTime, endTime, planGoal }
 *
 * Decodes a base64url token back into a fully-hydrated planner state.
 * Supports V1 (no planGoal / no block goal) and V2.
 *
 * @param {string}  encoded
 * @param {{ getMusicLibrary?: () => object[] }} [opts]
 * @returns {{ blocks: object[], startTime: Date, endTime: Date, planGoal: string }}
 * @throws {Error} on unsupported version or malformed data
 */
export function decodePlan(encoded, opts = {}) {
    const { getMusicLibrary } = opts;
    const r = new Reader(fromBase64url(encoded));

    // ── Header ──
    const version = r.u8();
    if (version !== 1 && version !== 2) {
        throw new Error(`[plannerCodec] Unsupported version: ${version}. Expected 1 or 2.`);
    }
    const blockCount   = r.u8();
    const planStartMin = r.u32();
    const planEndMin   = r.u32();

    const planStartMs = planStartMin * 60000;
    const startTime   = minsToDate(planStartMin);
    const endTime     = minsToDate(planEndMin);

    // [V2] Plan-level goal
    const planGoal = version >= 2 ? r.str() : '';

    // Pre-load music library once if available
    const musicLib = getMusicLibrary ? getMusicLibrary() : [];

    const blocks = [];
    const now    = Date.now();

    for (let bi = 0; bi < blockCount; bi++) {
        // ── Color ──
        const code  = r.u8();
        const color = colorDecode(code, code === ESCAPE_CODE ? r.str() : undefined);

        // ── Timing ──
        const startOff   = r.u16();
        const duration   = r.u16();
        const blockStart = new Date(planStartMs + startOff * 60000);
        const blockEnd   = new Date(planStartMs + startOff * 60000 + duration * 60000);

        // ── Flags ──
        const flags            = r.u8();
        const track            = (flags & (1 << 0)) ? 'music'   : 'primary';
        const isEdited         = Boolean(flags & (1 << 1));
        const manualTrackDragged = Boolean(flags & (1 << 2));
        const notifyStart      = Boolean(flags & (1 << 3));
        const notifyEnd        = Boolean(flags & (1 << 4));
        const wifiDisabled     = Boolean(flags & (1 << 5));

        // ── Title ──
        const title = r.str();

        // ── [V2] Block Goal ──
        const goal = version >= 2 ? r.str() : '';

        // ── Sub-blocks ──
        const subCount = r.u8();
        const subBlocks = [];

        for (let si = 0; si < subCount; si++) {
            const typeByte    = r.u8();
            const stype       = typeByte & 0x03;
            const subNS       = Boolean(typeByte & (1 << 2));
            const subNE       = Boolean(typeByte & (1 << 3));
            const hasStart    = Boolean(typeByte & (1 << 4));
            const hasEnd      = Boolean(typeByte & (1 << 5));

            const subStartTime = hasStart ? new Date(planStartMs + r.u16() * 60000) : undefined;
            const subEndTime   = hasEnd   ? new Date(planStartMs + r.u16() * 60000) : undefined;

            if (stype === STYPE.STUDY) {
                const subject = r.str();
                const sub = {
                    id:          `sub-${now}-${bi}-${si}`,
                    type:        'study',
                    subject,
                    ...(subNS          ? { notifyStart: true }  : {}),
                    ...(subNE          ? { notifyEnd:   true }  : {}),
                    ...(subStartTime   ? { startTime: subStartTime } : {}),
                    ...(subEndTime     ? { endTime:   subEndTime   } : {}),
                };
                subBlocks.push(sub);

            } else if (stype === STYPE.GAME) {
                const subject = r.str();
                const sub = {
                    id:          `sub-${now}-${bi}-${si}`,
                    type:        'game',
                    subject,
                    ...(subNS          ? { notifyStart: true }  : {}),
                    ...(subNE          ? { notifyEnd:   true }  : {}),
                    ...(subStartTime   ? { startTime: subStartTime } : {}),
                    ...(subEndTime     ? { endTime:   subEndTime   } : {}),
                };
                subBlocks.push(sub);

            } else if (stype === STYPE.BREAK) {
                const sub = {
                    id:          `sub-${now}-${bi}-${si}`,
                    type:        'break',
                    ...(subNS          ? { notifyStart: true }  : {}),
                    ...(subNE          ? { notifyEnd:   true }  : {}),
                    ...(subStartTime   ? { startTime: subStartTime } : {}),
                    ...(subEndTime     ? { endTime:   subEndTime   } : {}),
                };
                subBlocks.push(sub);

            } else if (stype === STYPE.MUSIC) {
                const trackId    = r.str();
                const loops      = r.u8();
                const trackTitle = r.str();

                // Re-hydrate from local music library if available
                const fullTrack = musicLib.find(t => t.id === trackId)
                    ?? { id: trackId, title: trackTitle };

                subBlocks.push({
                    instanceId: `${trackId}-decoded-${now}-${bi}-${si}`,
                    track:      fullTrack,
                    loops,
                    ...(subNS        ? { notifyStart: true } : {}),
                    ...(subNE        ? { notifyEnd:   true } : {}),
                });
            }
        }

        // ── Assemble block ──
        const block = {
            id:        `block-${now}-${bi}`,
            title,
            startTime: blockStart,
            endTime:   blockEnd,
            color,
            track,
            isEdited,
            ...(color === 'bg-emerald-600' ? { manualTrackDragged } : {}),
            ...(notifyStart                ? { notifyStart: true }  : {}),
            ...(notifyEnd                  ? { notifyEnd:   true }  : {}),
            ...(wifiDisabled               ? { wifiDisabled: true } : {}),
            ...(goal                       ? { goal }               : {}),
            ...(subBlocks.length > 0       ? { subBlocks }          : {}),
        };

        blocks.push(block);
    }

    // Sort by startTime (matches TimelineCanvas internal ordering)
    blocks.sort((a, b) => a.startTime - b.startTime);

    return { blocks, startTime, endTime, planGoal };
}
