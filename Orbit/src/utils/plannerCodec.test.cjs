/**
 * plannerCodec.test.cjs
 *
 * Node.js smoke-test for plannerCodec.js.
 * Run with:  node src/utils/plannerCodec.test.cjs
 *
 * Uses inline re-implementations of the codec (CJS-compatible) so no bundler
 * is needed.  Update this file if you change the codec wire format.
 */

'use strict';

// ── Inline CJS port of plannerCodec.js ───────────────────────────────────────
// (identical logic, just module.exports instead of export)

const TAILWIND_TABLE = [
    'bg-red-600','bg-yellow-500','bg-amber-500','bg-emerald-600',
    'bg-sky-600','bg-blue-600','bg-violet-600','bg-purple-600',
    'bg-pink-600','bg-rose-600','bg-orange-600','bg-lime-600',
    'bg-green-600','bg-teal-600','bg-cyan-600','bg-indigo-600',
    'bg-fuchsia-600','bg-slate-600','bg-zinc-600','bg-stone-600',
    'bg-red-500','bg-blue-500','bg-sky-500','bg-purple-500',
    'bg-pink-500','bg-orange-500','bg-green-500','bg-teal-500',
];
const TAILWIND_MAP = new Map(TAILWIND_TABLE.map((c, i) => [c, i]));
const CUSTOM_PRESET_IDS = [
    'cobalt','sky','cyan','seafoam','mint','acidlime',
    'peach','coral','magenta','deeppink','salmon','gold',
    'periwinkle','violet','lavender','chartreuse',
];
const CUSTOM_BASE = 28;
const CUSTOM_MAP  = new Map(CUSTOM_PRESET_IDS.map((id, i) => [`custom-${id}`, CUSTOM_BASE + i]));
const ESCAPE_CODE = 255;
const STYPE = { STUDY: 0, GAME: 1, BREAK: 2, MUSIC: 3 };

function colorEncode(c) {
    if (TAILWIND_MAP.has(c)) return TAILWIND_MAP.get(c);
    if (CUSTOM_MAP.has(c))   return CUSTOM_MAP.get(c);
    return ESCAPE_CODE;
}
function colorDecode(code, raw) {
    if (code < CUSTOM_BASE)   return TAILWIND_TABLE[code] ?? 'bg-sky-600';
    if (code < ESCAPE_CODE) {
        const id = CUSTOM_PRESET_IDS[code - CUSTOM_BASE];
        return id ? `custom-${id}` : 'bg-sky-600';
    }
    return raw || 'bg-sky-600';
}

class Writer {
    constructor() { this._b = []; }
    u8(v)  { this._b.push(v & 0xFF); }
    u16(v) { this.u8(v >>> 8); this.u8(v); }
    u32(v) { this.u8(v >>> 24); this.u8(v >>> 16); this.u8(v >>> 8); this.u8(v); }
    str(s) {
        const enc = Buffer.from(s == null ? '' : String(s), 'utf8').slice(0, 255);
        this.u8(enc.length);
        for (const b of enc) this.u8(b);
    }
    bytes() { return Buffer.from(this._b); }
}
class Reader {
    constructor(buf) { this._a = buf; this._p = 0; }
    u8()  { return this._a[this._p++]; }
    u16() { return (this.u8() << 8) | this.u8(); }
    u32() { return ((this.u8() << 24) | (this.u8() << 16) | (this.u8() << 8) | this.u8()) >>> 0; }
    str() {
        const len = this.u8();
        const s   = this._a.slice(this._p, this._p + len).toString('utf8');
        this._p  += len;
        return s;
    }
    eof() { return this._p >= this._a.length; }
}

function toBase64url(buf)  { return buf.toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,''); }
function fromBase64url(s)  { return Buffer.from(s.replace(/-/g,'+').replace(/_/g,'/'), 'base64'); }

const toMs   = v  => (v instanceof Date ? v : new Date(v)).getTime();
const toMins = ms => Math.round(ms / 60000);
const minsToDate = m => new Date(m * 60000);

function encodePlan(blocks, startTime, endTime) {
    const w = new Writer();
    const planStartMs = toMs(startTime);
    w.u8(1); w.u8(Math.min(blocks.length, 255));
    w.u32(toMins(planStartMs)); w.u32(toMins(toMs(endTime)));
    for (const block of blocks.slice(0, 255)) {
        const code = colorEncode(block.color ?? 'bg-sky-600');
        w.u8(code);
        if (code === ESCAPE_CODE) w.str(block.color);
        const startOff = Math.max(0, toMins(toMs(block.startTime) - planStartMs));
        const duration = Math.max(1, toMins(toMs(block.endTime) - toMs(block.startTime)));
        w.u16(Math.min(startOff, 0xFFFF));
        w.u16(Math.min(duration, 0xFFFF));
        const flags =
            ((block.track === 'music'  ? 1:0) << 0) |
            ((block.isEdited           ? 1:0) << 1) |
            ((block.manualTrackDragged ? 1:0) << 2) |
            ((block.notifyStart        ? 1:0) << 3) |
            ((block.notifyEnd          ? 1:0) << 4);
        w.u8(flags);
        w.str(block.title ?? '');
        const subs = (block.subBlocks ?? []).slice(0, 255);
        w.u8(subs.length);
        for (const sub of subs) {
            let stype;
            if (sub.instanceId !== undefined) stype = STYPE.MUSIC;
            else if (sub.type === 'study')    stype = STYPE.STUDY;
            else if (sub.type === 'game')     stype = STYPE.GAME;
            else                              stype = STYPE.BREAK;
            const hasStart = sub.startTime != null;
            const hasEnd   = sub.endTime   != null;
            const typeByte =
                (stype & 0x03)                     |
                ((sub.notifyStart ? 1:0) << 2)     |
                ((sub.notifyEnd   ? 1:0) << 3)     |
                ((hasStart        ? 1:0) << 4)     |
                ((hasEnd          ? 1:0) << 5);
            w.u8(typeByte);
            if (hasStart) w.u16(Math.min(Math.max(0, toMins(toMs(sub.startTime) - planStartMs)), 0xFFFF));
            if (hasEnd)   w.u16(Math.min(Math.max(0, toMins(toMs(sub.endTime)   - planStartMs)), 0xFFFF));
            if (stype === STYPE.STUDY || stype === STYPE.GAME) w.str(sub.subject ?? '');
            if (stype === STYPE.MUSIC) {
                w.str(sub.track?.id ?? ''); w.u8(Math.min(sub.loops ?? 0, 255)); w.str(sub.track?.title ?? '');
            }
        }
    }
    return toBase64url(w.bytes());
}

function decodePlan(encoded, opts = {}) {
    const { getMusicLibrary } = opts;
    const r = new Reader(fromBase64url(encoded));
    const version = r.u8();
    if (version !== 1) throw new Error(`Unsupported version: ${version}`);
    const blockCount   = r.u8();
    const planStartMin = r.u32();
    const planEndMin   = r.u32();
    const planStartMs  = planStartMin * 60000;
    const startTime    = minsToDate(planStartMin);
    const endTime      = minsToDate(planEndMin);
    const musicLib     = getMusicLibrary ? getMusicLibrary() : [];
    const blocks = [];
    const now    = Date.now();
    for (let bi = 0; bi < blockCount; bi++) {
        const code  = r.u8();
        const color = colorDecode(code, code === ESCAPE_CODE ? r.str() : undefined);
        const startOff = r.u16(); const duration = r.u16();
        const blockStart = new Date(planStartMs + startOff * 60000);
        const blockEnd   = new Date(planStartMs + startOff * 60000 + duration * 60000);
        const flags = r.u8();
        const track            = (flags & 1) ? 'music' : 'primary';
        const isEdited         = Boolean(flags & 2);
        const manualTrackDragged = Boolean(flags & 4);
        const notifyStart      = Boolean(flags & 8);
        const notifyEnd        = Boolean(flags & 16);
        const title            = r.str();
        const subCount         = r.u8();
        const subBlocks        = [];
        for (let si = 0; si < subCount; si++) {
            const tb      = r.u8();
            const stype   = tb & 0x03;
            const subNS   = Boolean(tb & 4);
            const subNE   = Boolean(tb & 8);
            const hasStart= Boolean(tb & 16);
            const hasEnd  = Boolean(tb & 32);
            const subST   = hasStart ? new Date(planStartMs + r.u16() * 60000) : undefined;
            const subET   = hasEnd   ? new Date(planStartMs + r.u16() * 60000) : undefined;
            const base    = { ...(subNS ? {notifyStart:true}:{}) , ...(subNE ? {notifyEnd:true}:{}) , ...(subST ? {startTime:subST}:{}) , ...(subET ? {endTime:subET}:{}) };
            if (stype === STYPE.STUDY) {
                subBlocks.push({ id:`sub-${now}-${bi}-${si}`, type:'study', subject:r.str(), ...base });
            } else if (stype === STYPE.GAME) {
                subBlocks.push({ id:`sub-${now}-${bi}-${si}`, type:'game',  subject:r.str(), ...base });
            } else if (stype === STYPE.BREAK) {
                subBlocks.push({ id:`sub-${now}-${bi}-${si}`, type:'break', ...base });
            } else if (stype === STYPE.MUSIC) {
                const trackId = r.str(); const loops = r.u8(); const trackTitle = r.str();
                const fullTrack = musicLib.find(t => t.id === trackId) ?? { id:trackId, title:trackTitle };
                subBlocks.push({ instanceId:`${trackId}-${now}-${bi}-${si}`, track:fullTrack, loops, ...base });
            }
        }
        const block = {
            id: `block-${now}-${bi}`, title, startTime:blockStart, endTime:blockEnd, color, track, isEdited,
            ...(color === 'bg-emerald-600' ? {manualTrackDragged} : {}),
            ...(notifyStart ? {notifyStart:true} : {}),
            ...(notifyEnd   ? {notifyEnd:true}   : {}),
            ...(subBlocks.length > 0 ? {subBlocks} : {}),
        };
        blocks.push(block);
    }
    blocks.sort((a,b) => a.startTime - b.startTime);
    return { blocks, startTime, endTime };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

let passed = 0, failed = 0;

function assert(label, condition, extra = '') {
    if (condition) {
        console.log(`  ✓ ${label}`);
        passed++;
    } else {
        console.error(`  ✗ ${label}${extra ? ' — ' + extra : ''}`);
        failed++;
    }
}

function deepEq(a, b) {
    // Simple deep equality for primitives and plain objects (no Date)
    if (a === b) return true;
    if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
    if (typeof a !== 'object' || typeof b !== 'object') return false;
    if (a == null || b == null) return a === b;
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    return ka.every(k => deepEq(a[k], b[k]));
}

const BASE_START = new Date('2026-06-23T22:00:00.000Z');
const BASE_END   = new Date('2026-06-24T06:00:00.000Z');

// ── Test 1: Empty plan ────────────────────────────────────────────────────────
console.log('\n[Test 1] Empty plan');
{
    const token = encodePlan([], BASE_START, BASE_END);
    const { blocks, startTime, endTime } = decodePlan(token);
    assert('blocks is empty', blocks.length === 0);
    assert('startTime preserved', startTime.getTime() === BASE_START.getTime(),
        `${startTime.getTime()} vs ${BASE_START.getTime()}`);
    assert('endTime preserved', endTime.getTime() === BASE_END.getTime());
    console.log(`  token length: ${token.length} chars`);
}

// ── Test 2: Single custom block ───────────────────────────────────────────────
console.log('\n[Test 2] Custom block — all custom-* color presets round-trip');
{
    let ok = true;
    for (const id of CUSTOM_PRESET_IDS) {
        const color = `custom-${id}`;
        const block = {
            id: 'x', title: 'Work', color,
            startTime: new Date(BASE_START.getTime() + 30 * 60000),
            endTime:   new Date(BASE_START.getTime() + 90 * 60000),
            track: 'primary', isEdited: false,
            notifyStart: true, notifyEnd: false,
        };
        const { blocks } = decodePlan(encodePlan([block], BASE_START, BASE_END));
        if (blocks[0].color !== color) { ok = false; console.error(`  ✗ ${color} decoded as ${blocks[0].color}`); }
    }
    if (ok) { assert('all custom-* colors round-trip', true); passed++; }
}

// ── Test 3: Study block with sub-blocks ───────────────────────────────────────
console.log('\n[Test 3] Study block with mixed sub-blocks');
{
    const block = {
        id: 'b1', title: '', color: 'bg-red-600',
        startTime: new Date(BASE_START.getTime() + 60 * 60000),
        endTime:   new Date(BASE_START.getTime() + 150 * 60000),
        track: 'primary', isEdited: true,
        subBlocks: [
            { id: 's1', type: 'study', subject: 'Permutations & Combinations (Class 11 Math)', notifyStart: true },
            { id: 's2', type: 'break' },
            { id: 's3', type: 'study', subject: 'Kinematics', notifyEnd: true },
        ],
    };
    const { blocks } = decodePlan(encodePlan([block], BASE_START, BASE_END));
    const b = blocks[0];
    assert('color preserved', b.color === 'bg-red-600');
    assert('isEdited preserved', b.isEdited === true);
    assert('subBlocks count', b.subBlocks.length === 3);
    assert('study subject preserved', b.subBlocks[0].subject === 'Permutations & Combinations (Class 11 Math)');
    assert('break type preserved', b.subBlocks[1].type === 'break');
    assert('notifyStart on sub preserved', b.subBlocks[0].notifyStart === true);
    assert('notifyEnd on sub preserved', b.subBlocks[2].notifyEnd === true);
    assert('no stray notifyStart on break', !b.subBlocks[1].notifyStart);
}

// ── Test 4: Game block ────────────────────────────────────────────────────────
console.log('\n[Test 4] Game block');
{
    const block = {
        id: 'b2', title: '', color: 'bg-yellow-500',
        startTime: new Date(BASE_START.getTime() + 200 * 60000),
        endTime:   new Date(BASE_START.getTime() + 230 * 60000),
        track: 'primary', isEdited: false,
        subBlocks: [
            { id: 's1', type: 'game', subject: 'Chess' },
            { id: 's2', type: 'break' },
            { id: 's3', type: 'game', subject: 'Flappy bird' },
        ],
    };
    const { blocks } = decodePlan(encodePlan([block], BASE_START, BASE_END));
    const b = blocks[0];
    assert('game color preserved', b.color === 'bg-yellow-500');
    assert('game subjects preserved', b.subBlocks[0].subject === 'Chess' && b.subBlocks[2].subject === 'Flappy bird');
}

// ── Test 5: Music block ───────────────────────────────────────────────────────
console.log('\n[Test 5] Music block with playlist');
{
    const block = {
        id: 'b3', title: '', color: 'bg-emerald-600',
        startTime: new Date(BASE_START.getTime() + 10 * 60000),
        endTime:   new Date(BASE_START.getTime() + 40 * 60000),
        track: 'music', isEdited: false, manualTrackDragged: true,
        subBlocks: [
            { instanceId: 'tid1-abc', track: { id: 'tid1', title: 'Bohemian Rhapsody' }, loops: 2 },
            { instanceId: 'tid2-xyz', track: { id: 'tid2', title: 'Stairway to Heaven' }, loops: 0 },
        ],
    };
    const fakeLib = [
        { id: 'tid1', title: 'Bohemian Rhapsody', duration: 354, thumbnailPath: '/music/br.jpg' },
    ];
    const { blocks } = decodePlan(encodePlan([block], BASE_START, BASE_END), {
        getMusicLibrary: () => fakeLib,
    });
    const b = blocks[0];
    assert('music color preserved', b.color === 'bg-emerald-600');
    assert('track=music preserved', b.track === 'music');
    assert('manualTrackDragged preserved', b.manualTrackDragged === true);
    assert('playlist length preserved', b.subBlocks.length === 2);
    assert('loops preserved', b.subBlocks[0].loops === 2 && b.subBlocks[1].loops === 0);
    assert('track fully hydrated from lib', b.subBlocks[0].track.duration === 354);
    assert('track title fallback for absent song', b.subBlocks[1].track.title === 'Stairway to Heaven');
}

// ── Test 6: Escape color (unknown Tailwind class) ─────────────────────────────
console.log('\n[Test 6] Escape path for unknown color class');
{
    const block = {
        id: 'b4', title: 'Exotic', color: 'bg-foobar-900',
        startTime: new Date(BASE_START.getTime() + 5 * 60000),
        endTime:   new Date(BASE_START.getTime() + 25 * 60000),
        track: 'primary', isEdited: false,
    };
    const { blocks } = decodePlan(encodePlan([block], BASE_START, BASE_END));
    assert('escape color preserved', blocks[0].color === 'bg-foobar-900');
}

// ── Test 7: Timing precision ──────────────────────────────────────────────────
console.log('\n[Test 7] Timing precision (minute-level round-trip)');
{
    const block = {
        id: 'b5', title: 'Focus', color: 'custom-violet',
        startTime: new Date(BASE_START.getTime() + 97 * 60000),
        endTime:   new Date(BASE_START.getTime() + 153 * 60000),
        track: 'primary', isEdited: false,
    };
    const { blocks } = decodePlan(encodePlan([block], BASE_START, BASE_END));
    const b = blocks[0];
    assert('startTime minute-accurate', b.startTime.getTime() === block.startTime.getTime());
    assert('endTime minute-accurate',   b.endTime.getTime()   === block.endTime.getTime());
}

// ── Test 8: Multi-block sorting ───────────────────────────────────────────────
console.log('\n[Test 8] Multi-block round-trip and sorting');
{
    const mk = (off, dur, color, title) => ({
        id: `b-${off}`, title, color,
        startTime: new Date(BASE_START.getTime() + off * 60000),
        endTime:   new Date(BASE_START.getTime() + (off + dur) * 60000),
        track: 'primary', isEdited: false,
    });
    // Insert in reverse order — decoder should sort
    const inputBlocks = [
        mk(240, 60, 'bg-red-600',       ''),
        mk(120, 90, 'custom-cobalt',    'Deep Work'),
        mk(30,  60, 'bg-yellow-500',    ''),
    ];
    const { blocks } = decodePlan(encodePlan(inputBlocks, BASE_START, BASE_END));
    assert('all 3 blocks decoded', blocks.length === 3);
    assert('sorted by startTime', blocks[0].startTime < blocks[1].startTime && blocks[1].startTime < blocks[2].startTime);
    assert('titles preserved', blocks[1].title === 'Deep Work');
}

// ── Test 9: Token size sanity ─────────────────────────────────────────────────
console.log('\n[Test 9] Token compactness');
{
    const blocks = [];
    for (let i = 0; i < 10; i++) {
        blocks.push({
            id: `b${i}`, title: 'Sprint', color: 'custom-cobalt',
            startTime: new Date(BASE_START.getTime() + i * 60 * 60000),
            endTime:   new Date(BASE_START.getTime() + (i * 60 + 50) * 60000),
            track: 'primary', isEdited: false,
            subBlocks: [
                { id: `s${i}a`, type: 'study', subject: 'Thermodynamics' },
                { id: `s${i}b`, type: 'break' },
            ],
        });
    }
    const token = encodePlan(blocks, BASE_START, BASE_END);
    console.log(`  10 blocks with 2 subs each → ${token.length} base64url chars`);
    assert('under 1000 chars for 10 blocks', token.length < 1000);
}

// ── Summary ───────────────────────────────────────────────────────────────────
console.log(`\n${'─'.repeat(50)}`);
console.log(`Results: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
