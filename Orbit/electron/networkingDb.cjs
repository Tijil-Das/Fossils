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
            user_id TEXT PRIMARY KEY
        );

        CREATE TABLE IF NOT EXISTS groups (
            group_id TEXT PRIMARY KEY,
            name TEXT,
            members JSON,
            res_sharing_location INTEGER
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
            drive_no INTEGER
        );
    `);
}

function addChat(userId) {
    const d = getDb();
    d.transaction(() => {
        d.prepare('INSERT OR IGNORE INTO chats (user_id) VALUES (?)').run(userId);
        d.prepare('INSERT OR IGNORE INTO total_networking_unique_users (user_id) VALUES (?)').run(userId);
    })();
}

function getChats() {
    const d = getDb();
    const rows = d.prepare('SELECT user_id FROM chats').all();
    return rows.map(r => r.user_id);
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
    const rows = d.prepare('SELECT group_id, name, members, res_sharing_location FROM groups').all();
    return rows.map(r => ({
        groupId: r.group_id,
        name: r.name,
        members: r.members ? JSON.parse(r.members) : [],
        resSharingLocation: r.res_sharing_location
    }));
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

function addGroupDoubt(groupId, dbtId, timestamp, resourceId, userId, dbtValue) {
    const d = getDb();
    d.prepare(
        'INSERT OR IGNORE INTO group_doubts (dbt_id, group_id, timestamp, resource_id, user_id, dbt_value) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(dbtId, groupId, timestamp, resourceId, userId, dbtValue);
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
        dbtValue: row.dbt_value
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
        dbtValue: r.dbt_value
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

function addGroupNotice(groupId, noticeId, timestamp, userId, heading, body) {
    const d = getDb();
    d.prepare(
        'INSERT OR IGNORE INTO group_notices (notice_id, group_id, timestamp, user_id, heading, body) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(noticeId, groupId, timestamp, userId, heading, body);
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
        body: row.body
    };
}

function getGroupNotices(groupId) {
    const d = getDb();
    const rows = d.prepare('SELECT * FROM group_notices WHERE group_id = ? ORDER BY timestamp DESC').all(groupId);
    return rows.map(r => ({
        noticeId: r.notice_id,
        groupId: r.group_id,
        timestamp: r.timestamp,
        userId: r.user_id,
        heading: r.heading,
        body: r.body
    }));
}

function addGroupResource(groupId, resId, timestamp, userId, resName, resType, filePath, link, chapterId, driveNo) {
    const d = getDb();
    d.prepare(
        'INSERT OR IGNORE INTO group_resources (res_id, group_id, timestamp, user_id, res_name, res_type, file_path, link, chapter_id, drive_no) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(resId, groupId, timestamp, userId, resName, resType, filePath || null, link || null, chapterId || null, driveNo || null);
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
        driveNo: row.drive_no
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
        driveNo: r.drive_no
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

module.exports = {
    init,
    getDb,
    addChat,
    getChats,
    addGroup,
    getGroups,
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
    getGroupResource,
    getGroupResources,
    closeDb
};
