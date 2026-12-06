'use strict';

const path = require('path');
const fs = require('fs');

let _db = null;
let _dbAccountName = null;
let _getAccount = () => 'Account 1';

function init(getAccountFn) {
    _getAccount = getAccountFn;
}

function _accountDataDir(accountName) {
    const { app } = require('electron');
    return path.join(app.getPath('userData'), 'Data', accountName);
}

function getDb() {
    const accountName = _getAccount();
    if (_db && _dbAccountName === accountName) return _db;
    if (_db) {
        try { _db.close(); } catch { }
        _db = null;
    }

    const dataDir = _accountDataDir(accountName);
    fs.mkdirSync(dataDir, { recursive: true });

    const dbPath = path.join(dataDir, 'networking.db');
    const Database = require('better-sqlite3');
    _db = new Database(dbPath);
    _dbAccountName = accountName;
    _db.pragma('journal_mode = WAL');
    _db.pragma('foreign_keys = ON');
    _initSchema();
    return _db;
}

function _initSchema() {
    _db.exec(`
        CREATE TABLE IF NOT EXISTS chats (
            user_id TEXT PRIMARY KEY,
            has_unseen INTEGER NOT NULL DEFAULT 0,
            res_sharing_location INTEGER
        );

        CREATE TABLE IF NOT EXISTS groups (
            group_id TEXT PRIMARY KEY,
            name TEXT,
            members JSON,
            res_sharing_location INTEGER,
            has_unseen INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS group_activities (
            group_id TEXT,
            timestamp INTEGER,
            code TEXT,
            user_id TEXT,
            meta JSON,
            human_readable TEXT,
            PRIMARY KEY (group_id, timestamp)
        );

        CREATE TABLE IF NOT EXISTS total_networking_unique_users (
            user_id TEXT PRIMARY KEY
        );

        CREATE TABLE IF NOT EXISTS group_doubts (
            dbt_id TEXT PRIMARY KEY,
            group_id TEXT,
            timestamp INTEGER,
            resource_id TEXT,
            user_id TEXT,
            dbt_value TEXT
        );

        CREATE TABLE IF NOT EXISTS group_answers (
            ans_id TEXT PRIMARY KEY,
            group_id TEXT,
            dbt_id TEXT,
            timestamp INTEGER,
            user_id TEXT,
            ans_value TEXT
        );

        CREATE TABLE IF NOT EXISTS group_notices (
            notice_id TEXT PRIMARY KEY,
            group_id TEXT,
            timestamp INTEGER,
            user_id TEXT,
            heading TEXT,
            body TEXT
        );

        CREATE TABLE IF NOT EXISTS group_resources (
            res_id TEXT PRIMARY KEY,
            group_id TEXT,
            timestamp INTEGER,
            user_id TEXT,
            res_name TEXT,
            res_type TEXT,
            file_path TEXT,
            link TEXT,
            chapter_id TEXT,
            drive_no INTEGER,
            drive_id TEXT,
            is_cw INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS sync_timestamps (
            key TEXT PRIMARY KEY,
            ts INTEGER NOT NULL DEFAULT 1451606400000
        );

        CREATE TABLE IF NOT EXISTS classwork_responsibilities (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            group_id TEXT NOT NULL,
            week_id TEXT NOT NULL,
            day TEXT NOT NULL,
            subject TEXT NOT NULL,
            assigned_to TEXT NOT NULL,
            finalized_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS group_feed_views (
            group_id TEXT,
            viewed_at INTEGER,
            PRIMARY KEY (group_id)
        );
    `);

    // Schema Migrations (adding new columns to groups table safely)
    const addColumnSafely = (table, column, type) => {
        try {
            _db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
        } catch (e) {
            // Column already exists, ignore
        }
    };
    addColumnSafely('groups', 'curr_adm_id', 'TEXT');
    addColumnSafely('group_resources', 'is_cw', 'INTEGER DEFAULT 0');
    addColumnSafely('group_resources', 'drive_id', 'TEXT');
    addColumnSafely('groups', 'can_oth_join_oth', 'INTEGER');
    addColumnSafely('groups', 'can_oth_rem_oth', 'INTEGER');
    addColumnSafely('groups', 'can_oth_chng_grp_nam_and_dp', 'INTEGER');
    addColumnSafely('groups', 'res_sharing_location', 'INTEGER');
    addColumnSafely('group_doubts', 'citation', 'TEXT');

    // Migrations for existing DBs
    try {
        const chatCols = _db.prepare("PRAGMA table_info(chats)").all().map(c => c.name);
        if (!chatCols.includes('has_unseen')) {
            _db.exec("ALTER TABLE chats ADD COLUMN has_unseen INTEGER NOT NULL DEFAULT 0");
        }
        
        // Add expiration column to group_notices
        addColumnSafely('group_notices', 'expiration', 'INTEGER');

        if (!chatCols.includes('res_sharing_location')) {
            _db.exec("ALTER TABLE chats ADD COLUMN res_sharing_location INTEGER");
        }
        const grpCols = _db.prepare("PRAGMA table_info(groups)").all().map(c => c.name);
        if (!grpCols.includes('has_unseen')) {
            _db.exec("ALTER TABLE groups ADD COLUMN has_unseen INTEGER NOT NULL DEFAULT 0");
        }
    } catch (e) {
        console.warn('[NetworkingDB] Migration warning:', e.message);
    }
}

function addChat(userId, resSharingLocation = null) {
    const d = getDb();
    d.transaction(() => {
        d.prepare('INSERT OR IGNORE INTO chats (user_id, res_sharing_location) VALUES (?, ?)').run(userId, resSharingLocation);
        d.prepare('INSERT OR IGNORE INTO total_networking_unique_users (user_id) VALUES (?)').run(userId);
    })();
}

function getChats() {
    const d = getDb();
    const rows = d.prepare('SELECT user_id, res_sharing_location FROM chats').all();
    return rows.map(r => ({ userId: r.user_id, resSharingLocation: r.res_sharing_location }));
}

/** Returns just the user_id strings (for backward compat) */
function getChatIds() {
    const d = getDb();
    return d.prepare('SELECT user_id FROM chats').all().map(r => r.user_id);
}

function addGroup(groupId, name, members, resSharingLocation = null) {
    const d = getDb();
    d.transaction(() => {
        d.prepare('INSERT OR REPLACE INTO groups (group_id, name, members, res_sharing_location) VALUES (?, ?, ?, ?)').run(groupId, name, JSON.stringify(members), resSharingLocation);
        // Add all members to unique users
        const stmt = d.prepare('INSERT OR IGNORE INTO total_networking_unique_users (user_id) VALUES (?)');
        for (const userId of members) {
            stmt.run(userId);
        }
    })();
}

function getGroups() {
    const d = getDb();
    const rows = d.prepare('SELECT group_id, name, members, res_sharing_location, curr_adm_id, can_oth_join_oth, can_oth_rem_oth, can_oth_chng_grp_nam_and_dp FROM groups').all();
    return rows.map(r => ({
        groupId: r.group_id,
        name: r.name,
        members: r.members ? JSON.parse(r.members) : [],
        resSharingLocation: r.res_sharing_location,
        currAdmId: r.curr_adm_id,
        canOthJoinOth: r.can_oth_join_oth,
        canOthRemOth: r.can_oth_rem_oth,
        canOthChngGrpNamAndDp: r.can_oth_chng_grp_nam_and_dp
    }));
}

function updateGroupStatus(groupId, name, currAdmId, members, canOthJoin, canOthRem, canOthChng) {
    const d = getDb();
    d.transaction(() => {
        d.prepare(`
            UPDATE groups 
            SET name = ?, curr_adm_id = ?, members = ?, can_oth_join_oth = ?, can_oth_rem_oth = ?, can_oth_chng_grp_nam_and_dp = ?
            WHERE group_id = ?
        `).run(
            name,
            currAdmId,
            JSON.stringify(members),
            canOthJoin ? 1 : 0,
            canOthRem ? 1 : 0,
            canOthChng ? 1 : 0,
            groupId
        );
        // Add all members to unique users
        if (Array.isArray(members)) {
            const stmt = d.prepare('INSERT OR IGNORE INTO total_networking_unique_users (user_id) VALUES (?)');
            for (const userId of members) {
                stmt.run(userId);
            }
        }
    })();
}

function syncGroupActivities(groupId, activitiesObj) {
    if (!activitiesObj || typeof activitiesObj !== 'object') return;
    const d = getDb();
    d.transaction(() => {
        const stmt = d.prepare('INSERT OR REPLACE INTO group_activities (group_id, timestamp, code, user_id, meta, human_readable) VALUES (?, ?, ?, ?, ?, ?)');
        for (const [tsStr, act] of Object.entries(activitiesObj)) {
            const ts = parseInt(tsStr, 10);
            if (isNaN(ts)) continue;
            stmt.run(groupId, ts, act.code?.toString() || '', act.user_id || act.data || '', JSON.stringify(act.meta || {}), act.human_readable || null);
        }
    })();
}

function getGroupActivities(groupId) {
    const d = getDb();
    const rows = d.prepare('SELECT timestamp, code, user_id, meta, human_readable FROM group_activities WHERE group_id = ? ORDER BY timestamp DESC').all(groupId);
    return rows.map(r => ({
        timestamp: r.timestamp,
        code: r.code,
        userId: r.user_id,
        meta: r.meta ? JSON.parse(r.meta) : {},
        humanReadable: r.human_readable
    }));
}

function addGroupDoubt(groupId, dbtId, timestamp, resourceId, userId, dbtValue, citation = null) {
    const d = getDb();
    d.prepare(
        'INSERT OR IGNORE INTO group_doubts (dbt_id, group_id, timestamp, resource_id, user_id, dbt_value, citation) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(dbtId, groupId, timestamp, resourceId, userId, dbtValue, citation || null);
}

function getGroupDoubt(dbtId) {
    const d = getDb();
    const row = d.prepare('SELECT * FROM group_doubts WHERE dbt_id = ?').get(dbtId);
    if (!row) return null;
    return {
        dbtId: row.dbt_id,
        groupId: row.group_id,
        timestamp: row.timestamp,
        resourceId: row.resource_id,
        userId: row.user_id,
        dbtValue: row.dbt_value,
        citation: row.citation || null
    };
}

function getGroupDoubts(groupId) {
    const d = getDb();
    const rows = d.prepare('SELECT * FROM group_doubts WHERE group_id = ? ORDER BY timestamp DESC').all(groupId);
    return rows.map(r => ({
        dbtId: r.dbt_id,
        groupId: r.group_id,
        timestamp: r.timestamp,
        resourceId: r.resource_id,
        userId: r.user_id,
        dbtValue: r.dbt_value,
        citation: r.citation || null
    }));
}

function addGroupAnswer(groupId, ansId, dbtId, timestamp, userId, ansValue) {
    const d = getDb();
    d.prepare(
        'INSERT OR IGNORE INTO group_answers (ans_id, group_id, dbt_id, timestamp, user_id, ans_value) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(ansId, groupId, dbtId, timestamp, userId, ansValue);
}

function getGroupAnswer(ansId) {
    const d = getDb();
    const row = d.prepare('SELECT * FROM group_answers WHERE ans_id = ?').get(ansId);
    if (!row) return null;
    return {
        ansId: row.ans_id,
        groupId: row.group_id,
        dbtId: row.dbt_id,
        timestamp: row.timestamp,
        userId: row.user_id,
        ansValue: row.ans_value
    };
}

function getAnswersForDoubt(dbtId) {
    const d = getDb();
    const rows = d.prepare('SELECT * FROM group_answers WHERE dbt_id = ? ORDER BY timestamp ASC').all(dbtId);
    return rows.map(r => ({
        ansId: r.ans_id,
        groupId: r.group_id,
        dbtId: r.dbt_id,
        timestamp: r.timestamp,
        userId: r.user_id,
        ansValue: r.ans_value
    }));
}

function addGroupNotice(groupId, noticeId, timestamp, userId, heading, body, expiration = null) {
    const d = getDb();
    d.prepare(
        'INSERT OR IGNORE INTO group_notices (notice_id, group_id, timestamp, user_id, heading, body, expiration) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(noticeId, groupId, timestamp, userId, heading, body, expiration);
}

function getGroupNotice(noticeId) {
    const d = getDb();
    const row = d.prepare('SELECT * FROM group_notices WHERE notice_id = ?').get(noticeId);
    if (!row) return null;
    return {
        noticeId: row.notice_id,
        groupId: row.group_id,
        timestamp: row.timestamp,
        userId: row.user_id,
        heading: row.heading,
        body: row.body,
        expiration: row.expiration
    };
}

function getGroupNotices(groupId) {
    const d = getDb();
    
    // Purge expired notices first
    const now = Date.now();
    try {
        d.prepare('DELETE FROM group_notices WHERE expiration IS NOT NULL AND expiration < ?').run(now);
    } catch(e) {
        console.error('Error purging expired notices:', e);
    }

    const rows = d.prepare('SELECT * FROM group_notices WHERE group_id = ? ORDER BY timestamp DESC').all(groupId);
    return rows.map(r => ({
        noticeId: r.notice_id,
        groupId: r.group_id,
        timestamp: r.timestamp,
        userId: r.user_id,
        heading: r.heading,
        body: r.body,
        expiration: r.expiration
    }));
}

function addGroupResource(groupId, resId, timestamp, userId, resName, resType, filePath, link, chapterId, driveNo, isCw = 0, driveId = null) {
    const d = getDb();
    d.prepare(
        'INSERT OR IGNORE INTO group_resources (res_id, group_id, timestamp, user_id, res_name, res_type, file_path, link, chapter_id, drive_no, is_cw, drive_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(resId, groupId, timestamp, userId, resName, resType, filePath || null, link || null, chapterId || null, driveNo || null, isCw, driveId || null);
}

function updateGroupResourceDriveId(resId, driveId) {
    const d = getDb();
    d.prepare('UPDATE group_resources SET drive_id = ? WHERE res_id = ?').run(driveId, resId);
}

function getGroupResource(resId) {
    const d = getDb();
    const row = d.prepare('SELECT * FROM group_resources WHERE res_id = ?').get(resId);
    if (!row) return null;
    return {
        resId: row.res_id,
        groupId: row.group_id,
        timestamp: row.timestamp,
        userId: row.user_id,
        resName: row.res_name,
        resType: row.res_type,
        filePath: row.file_path,
        link: row.link,
        chapterId: row.chapter_id,
        driveNo: row.drive_no,
        driveId: row.drive_id || null,
        isCw: row.is_cw === 1
    };
}

function getGroupResources(groupId) {
    const d = getDb();
    const rows = d.prepare('SELECT * FROM group_resources WHERE group_id = ? ORDER BY timestamp DESC').all(groupId);
    return rows.map(r => ({
        resId: r.res_id,
        groupId: r.group_id,
        timestamp: r.timestamp,
        userId: r.user_id,
        resName: r.res_name,
        resType: r.res_type,
        filePath: r.file_path,
        link: r.link,
        chapterId: r.chapter_id,
        driveNo: r.drive_no,
        driveId: r.drive_id || null,
        isCw: r.is_cw === 1
    }));
}

function saveClassworkResponsibilities(groupId, weekId, day, subject, assignedTo, finalizedAt) {
    const d = getDb();
    d.prepare(
        'INSERT INTO classwork_responsibilities (group_id, week_id, day, subject, assigned_to, finalized_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(groupId, weekId, day, subject, assignedTo, finalizedAt);
}

function getClassworkResponsibilities(groupId, weekId) {
    const d = getDb();
    const rows = d.prepare('SELECT * FROM classwork_responsibilities WHERE group_id = ? AND week_id = ?').all(groupId, weekId);
    return rows.map(r => ({
        id: r.id,
        groupId: r.group_id,
        weekId: r.week_id,
        day: r.day,
        subject: r.subject,
        assignedTo: r.assigned_to,
        finalizedAt: r.finalized_at
    }));
}

function closeDb() {
    if (_db) {
        try {
            _db.pragma('wal_checkpoint(TRUNCATE)');
            _db.close();
        } catch (e) {
            console.warn('[NetworkingDB] Failed to close:', e.message);
        }
        _db = null;
    }
}

// ── Unseen helpers ─────────────────────────────────────────────────────────────

function markChatUnseen(userId) {
    getDb().prepare('UPDATE chats SET has_unseen = 1 WHERE user_id = ?').run(userId);
}

function clearChatUnseen(userId) {
    getDb().prepare('UPDATE chats SET has_unseen = 0 WHERE user_id = ?').run(userId);
}

function getChatUnseenIds() {
    return getDb().prepare('SELECT user_id FROM chats WHERE has_unseen = 1').all().map(r => r.user_id);
}

function markGroupUnseen(groupId) {
    getDb().prepare('UPDATE groups SET has_unseen = 1 WHERE group_id = ?').run(groupId);
}

function clearGroupUnseen(groupId) {
    getDb().prepare('UPDATE groups SET has_unseen = 0 WHERE group_id = ?').run(groupId);
}

function getGroupUnseenIds() {
    return getDb().prepare('SELECT group_id FROM groups WHERE has_unseen = 1').all().map(r => r.group_id);
}

// ── Sync timestamp helpers ─────────────────────────────────────────────────────
// Default timestamp: 2026-01-01T00:00:00Z in ms = 1767225600000
const DEFAULT_SYNC_TS = 1767225600000;

function getSyncTimestamp(key) {
    const row = getDb().prepare('SELECT ts FROM sync_timestamps WHERE key = ?').get(key);
    return row ? row.ts : DEFAULT_SYNC_TS;
}

function setSyncTimestamp(key, ts) {
    getDb().prepare(
        'INSERT OR REPLACE INTO sync_timestamps (key, ts) VALUES (?, ?)'
    ).run(key, ts);
}

module.exports = {
    init,
    getDb,
    addChat,
    getChats,
    getChatIds,
    addGroup,
    getGroups,
    updateGroupStatus,
    syncGroupActivities,
    getGroupActivities,
    addGroupDoubt,
    getGroupDoubt,
    getGroupDoubts,
    addGroupAnswer,
    getGroupAnswer,
    getAnswersForDoubt,
    addGroupNotice,
    getGroupNotice,
    getGroupNotices,
    addGroupResource,
    updateGroupResourceDriveId,
    getGroupResource,
    getGroupResources,
    closeDb,
    // Unseen
    markChatUnseen,
    clearChatUnseen,
    getChatUnseenIds,
    markGroupUnseen,
    clearGroupUnseen,
    getGroupUnseenIds,
    // Sync timestamps
    getSyncTimestamp,
    setSyncTimestamp,
    
    // Classwork Responsibilities
    saveClassworkResponsibilities,
    getClassworkResponsibilities,
};
