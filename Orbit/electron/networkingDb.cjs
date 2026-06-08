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
            members JSON
        );

        CREATE TABLE IF NOT EXISTS total_networking_unique_users (
            user_id TEXT PRIMARY KEY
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

function addGroup(groupId, name, members) {
    const d = getDb();
    d.transaction(() => {
        d.prepare('INSERT OR REPLACE INTO groups (group_id, name, members) VALUES (?, ?, ?)').run(groupId, name, JSON.stringify(members));
        // Add all members to unique users
        const stmt = d.prepare('INSERT OR IGNORE INTO total_networking_unique_users (user_id) VALUES (?)');
        for (const userId of members) {
            stmt.run(userId);
        }
    })();
}

function getGroups() {
    const d = getDb();
    const rows = d.prepare('SELECT group_id, name, members FROM groups').all();
    return rows.map(r => ({
        groupId: r.group_id,
        name: r.name,
        members: r.members ? JSON.parse(r.members) : []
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
    closeDb
};
