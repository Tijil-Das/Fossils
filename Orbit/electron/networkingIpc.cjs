'use strict';

const { ipcMain } = require('electron');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { createClient: createTursoClient } = require('@libsql/client');
const networkingDb = require('./networkingDb.cjs');
const { fetchUserNameBatch, fetchUserShortCodeBatch } = require('./userNameFetcher.cjs');
const { fetchUserDpBatch } = require('./userDpFetcher.cjs');
const { getEnv } = require('./env.cjs');
const vaultManager = require('./vaultManager.cjs');
const { generateRandomInt } = require('./random.cjs');
const { app, BrowserWindow } = require('electron');

// Utility to get the path where local syllabus should be stored
function getSyllabusPath(getAccountFn, groupId) {
    const acct = getAccountFn ? getAccountFn() : 'Account 1';
    const acctPath = path.join(app.getPath('userData'), 'Data', acct);
    const groupDir = path.join(acctPath, 'Groups', groupId);
    if (!fs.existsSync(groupDir)) {
        fs.mkdirSync(groupDir, { recursive: true });
    }
    return path.join(groupDir, 'syllabus.json');
}

function initNetworkingIpc(getAccountFn) {
    // Initialize the DB
    networkingDb.init(getAccountFn);

    ipcMain.handle('add-network-chat', async (event, { userId, resSharingLocation }) => {
        try {
            networkingDb.addChat(userId, resSharingLocation || null);
            return { success: true };
        } catch (error) {
            console.error('[NetworkingIpc] add-network-chat error:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('get-network-chats', async (event) => {
        try {
            return networkingDb.getChats(); // now returns [{ userId, resSharingLocation }]
        } catch (error) {
            console.error('[NetworkingIpc] get-network-chats error:', error);
            return [];
        }
    });
    
    ipcMain.handle('get-network-groups', async (event) => {
        try {
            return networkingDb.getGroups();
        } catch (error) {
            console.error('[NetworkingIpc] get-network-groups error:', error);
            return [];
        }
    });

    ipcMain.handle('get-group-activities', async (event, groupId) => {
        try {
            return networkingDb.getGroupActivities(groupId);
        } catch (error) {
            console.error('[NetworkingIpc] get-group-activities error:', error);
            return [];
        }
    });

    ipcMain.handle('fetch-user-names', async (event, userIds) => {
        try {
            const nameMap = await fetchUserNameBatch(userIds);
            // Convert Map to plain object for IPC serialization
            const result = {};
            if (nameMap) {
                for (const [id, name] of nameMap.entries()) {
                    result[id] = name;
                }
            }
            return result;
        } catch (error) {
            console.error('[NetworkingIpc] fetch-user-names error:', error);
            return {};
        }
    });

    ipcMain.handle('fetch-user-short-codes', async (event, userIds) => {
        try {
            const shortCodeMap = await fetchUserShortCodeBatch(userIds);
            // Convert Map to plain object for IPC serialization
            const result = {};
            if (shortCodeMap) {
                for (const [id, shortCode] of shortCodeMap.entries()) {
                    result[id] = shortCode;
                }
            }
            return result;
        } catch (error) {
            console.error('[NetworkingIpc] fetch-user-short-codes error:', error);
            return {};
        }
    });

    ipcMain.handle('fetch-user-dps', async (event, requests) => {
        try {
            // requests should be [{userId, size, userName?}]
            const dpMap = await fetchUserDpBatch(requests);
            const result = {};
            if (dpMap) {
                for (const [id, dp] of dpMap.entries()) {
                    result[id] = dp;
                }
            }
            return result;
        } catch (error) {
            console.error('[NetworkingIpc] fetch-user-dps error:', error);
            return {};
        }
    });

    ipcMain.handle('add-chat-request', async (event, { userId, requesterId }) => {
        try {
            const env = getEnv();
            const supabaseUrl = env.supabase_acc_2_URL;
            const supabaseKey = env.supabase_acc_2_publishable_key;

            if (!supabaseUrl || !supabaseKey) {
                return { success: false, error: 'supabase_acc_2 credentials missing from Credentials.env' };
            }

            const cleanUrl = supabaseUrl.replace(/\/$/, '');
            const headers = {
                'apikey': supabaseKey,
                'Authorization': `Bearer ${supabaseKey}`,
                'Content-Type': 'application/json'
            };

            const resSharingLocation = generateRandomInt(3);
            const reqString = `{${requesterId}}{${resSharingLocation}}`;

            // 1. GET row
            let existingRow = null;
            try {
                const getResp = await axios.get(`${cleanUrl}/rest/v1/new_chann_or_grp_reqest?user_id=eq.${userId}`, { headers });
                if (getResp.data && getResp.data.length > 0) {
                    existingRow = getResp.data[0];
                }
            } catch (err) {
                console.warn('[NetworkingIpc] GET chat request failed, assuming not found:', err.message);
            }

            if (existingRow) {
                let reqArray = existingRow.requester_id || [];
                if (!reqArray.includes(reqString)) {
                    reqArray.push(reqString);
                    await axios.patch(`${cleanUrl}/rest/v1/new_chann_or_grp_reqest?user_id=eq.${userId}`, {
                        requester_id: reqArray
                    }, { headers: { ...headers, 'Prefer': 'return=minimal' } });
                }
            } else {
                await axios.post(`${cleanUrl}/rest/v1/new_chann_or_grp_reqest`, {
                    user_id: userId,
                    requester_id: [reqString],
                    group_joining_reqs: []
                }, { headers: { ...headers, 'Prefer': 'return=minimal' } });
            }

            return { success: true, resSharingLocation };
        } catch (error) {
            console.error('[NetworkingIpc] add-chat-request error:', error.message);
            const detail = error.response?.data?.message || error.message;
            return { success: false, error: detail };
        }
    });

    ipcMain.handle('sync-network-requests', async (event, { userId, jwtToken }) => {
        try {
            // Check internet
            try {
                const { net } = require('electron');
                if (!net.isOnline()) return { success: true, status: 'offline' };
            } catch (_) {}

            const env = getEnv();
            const supabaseUrl2 = env.supabase_acc_2_URL;
            const supabaseKey2 = env.supabase_acc_2_publishable_key;
            if (!supabaseUrl2 || !supabaseKey2) return { success: false, error: 'supabase_acc_2 missing' };

            const cleanUrl2 = supabaseUrl2.replace(/\/$/, '');
            const headers2 = {
                'apikey': supabaseKey2,
                'Authorization': `Bearer ${supabaseKey2}`,
                'Content-Type': 'application/json'
            };

            // Get primary Supabase URL dynamically (the main DB)
            const primarySupabaseUrl = vaultManager.getSupabaseUrl();
            const primaryAnonKey = vaultManager.getSupabaseAnonKey();
            if (!primarySupabaseUrl || !jwtToken) return { success: false, error: 'primary supabase URL or JWT missing' };
            const cleanUrl1 = primarySupabaseUrl.replace(/\/$/, '');
            const headers1 = {
                'apikey': primaryAnonKey,
                'Authorization': `Bearer ${jwtToken}`,
                'Content-Type': 'application/json',
                'Prefer': 'return=minimal'
            };

            // Fetch acc_2 requests
            let requestsRow = null;
            try {
                const getResp = await axios.get(`${cleanUrl2}/rest/v1/new_chann_or_grp_reqest?user_id=eq.${userId}`, { headers: headers2 });
                if (getResp.data && getResp.data.length > 0) {
                    requestsRow = getResp.data[0];
                }
            } catch (err) {
                console.warn('[NetworkingIpc] GET chat requests failed:', err.message);
                return { success: false, error: 'fetch failed' };
            }

            if (!requestsRow) return { success: true, msg: 'No requests' };

            // Fetch primary profiles row to append to text arrays
            let profileRow = null;
            try {
                const profResp = await axios.get(`${cleanUrl1}/rest/v1/profiles?id=eq.${userId}`, { headers: headers1 });
                if (profResp.data && profResp.data.length > 0) {
                    profileRow = profResp.data[0];
                }
            } catch (err) {}

            let chatsInvolved = profileRow?.chats_involved || [];
            if (!Array.isArray(chatsInvolved)) chatsInvolved = [];
            let groupsInvolved = profileRow?.groups_involved || [];
            if (!Array.isArray(groupsInvolved)) groupsInvolved = [];

            let profileUpdatesNeeded = false;
            let sendNotif = (msg) => {
                const wins = BrowserWindow.getAllWindows();
                if (wins.length > 0) wins[0].webContents.send('network-notification', msg);
            };

            // Compare chats
            const localChats = networkingDb.getChatIds();
            const chatReqs = requestsRow.requester_id || [];
            for (const req of chatReqs) {
                // req is "{requesterId}{resSharingLocation}"
                const match = req.match(/^\{([^}]+)\}\{([^}]+)\}$/);
                if (match) {
                    const reqId = match[1];
                    const resSharingLoc = parseInt(match[2], 10);
                    if (!localChats.includes(reqId)) {
                        networkingDb.addChat(reqId, isNaN(resSharingLoc) ? null : resSharingLoc);
                        networkingDb.markChatUnseen(reqId);
                        if (!chatsInvolved.includes(reqId)) {
                            chatsInvolved.push(reqId);
                            profileUpdatesNeeded = true;
                        }
                        // Fetch name for notification
                        let userName = reqId;
                        const names = await fetchUserNameBatch([reqId]);
                        if (names && names.has(reqId)) userName = names.get(reqId);
                        sendNotif(`${userName} has opened a chat with you!`);
                    }
                }
            }

            // Compare groups
            const localGroups = networkingDb.getGroups().map(g => g.groupId);
            const groupReqs = requestsRow.group_joining_reqs || [];
            for (const req of groupReqs) {
                // req is "{requesterId}{groupId}{groupName}{resSharingLocation}"
                const match = req.match(/^\{([^}]+)\}\{([^}]+)\}\{([^}]+)\}\{([^}]+)\}$/);
                if (match) {
                    const [_, reqId, gId, gName, resSharingStr] = match;
                    if (!localGroups.includes(gId)) {
                        const loc = parseInt(resSharingStr, 10);
                        networkingDb.addGroup(gId, gName, [userId, reqId], loc);
                        networkingDb.markGroupUnseen(gId);
                        if (!groupsInvolved.includes(gId)) {
                            groupsInvolved.push(gId);
                            profileUpdatesNeeded = true;
                        }
                        // Fetch name for notification
                        let userName = reqId;
                        const names = await fetchUserNameBatch([reqId]);
                        if (names && names.has(reqId)) userName = names.get(reqId);
                        sendNotif(`${userName} has added you to the Group: ${gName}`);
                    }
                }
            }

            // Notify renderer of unseen updates
            const wins = BrowserWindow.getAllWindows();
            if (wins.length > 0) wins[0].webContents.send('network-unseen-update');

            if (profileUpdatesNeeded) {
                try {
                    await axios.patch(`${cleanUrl1}/rest/v1/profiles?id=eq.${userId}`, {
                        chats_involved: chatsInvolved,
                        groups_involved: groupsInvolved
                    }, { headers: headers1 });
                } catch (err) {
                    console.error('[NetworkingIpc] Failed to patch profiles:', err.message);
                }
            }

            return { success: true };
        } catch (error) {
            console.error('[NetworkingIpc] sync-network-requests error:', error.message);
            return { success: false, error: error.message };
        }
    });

    // ── Unseen state management ────────────────────────────────────────────────
    ipcMain.handle('get-unseen-ids', async () => {
        try {
            return {
                chatIds: networkingDb.getChatUnseenIds(),
                groupIds: networkingDb.getGroupUnseenIds()
            };
        } catch (error) {
            console.error('[NetworkingIpc] get-unseen-ids error:', error.message);
            return { chatIds: [], groupIds: [] };
        }
    });

    ipcMain.handle('clear-chat-unseen', async (event, userId) => {
        try {
            networkingDb.clearChatUnseen(userId);
            return { success: true };
        } catch (error) {
            console.error('[NetworkingIpc] clear-chat-unseen error:', error.message);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('clear-group-unseen', async (event, groupId) => {
        try {
            networkingDb.clearGroupUnseen(groupId);
            return { success: true };
        } catch (error) {
            console.error('[NetworkingIpc] clear-group-unseen error:', error.message);
            return { success: false, error: error.message };
        }
    });

    // ── Turso incremental sync ─────────────────────────────────────────────
    ipcMain.handle('run-turso-incremental-sync', async (event, { groups, chats }) => {
        try {
            const env = getEnv();
            const tursoDbtsUrl = env.orbit_dbts_ans_URL;
            const tursoDbtsToken = env.orbit_dbts_ans_TOKEN;
            const tursoGrpUrl = env.turso_grp_config_URL;
            const tursoGrpToken = env.turso_grp_config_TOKEN;

            if (!tursoDbtsUrl || !tursoDbtsToken) throw new Error('orbit-dbts-ans credentials missing');
            if (!tursoGrpUrl || !tursoGrpToken) throw new Error('turso grp-config credentials missing');

            // ── BULK GROUP STATUS SYNC ─────────────────────────────────────────────
            const groupIds = (groups || []).map(g => g.groupId);
            if (groupIds.length > 0 && tursoGrpUrl && tursoGrpToken) {
                try {
                    const grpClient = createTursoClient({ url: tursoGrpUrl, authToken: tursoGrpToken });
                    const placeholders = groupIds.map(() => '?').join(',');
                    const result = await grpClient.execute({
                        sql: `SELECT grp_id, grp_name, syllabus, curr_adm_id, memb_ids, can_oth_join_oth, can_oth_rem_oth, can_oth_chng_grp_nam_and_dp FROM grp_data WHERE grp_id IN (${placeholders})`,
                        args: groupIds
                    });

                    for (const row of result.rows) {
                        try {
                            let membIds = [];
                            try { membIds = row.memb_ids ? JSON.parse(row.memb_ids) : []; } catch (e) {}
                            
                            networkingDb.updateGroupStatus(
                                row.grp_id,
                                row.grp_name,
                                row.curr_adm_id,
                                membIds,
                                row.can_oth_join_oth,
                                row.can_oth_rem_oth,
                                row.can_oth_chng_grp_nam_and_dp
                            );

                            if (row.syllabus) {
                                let syllabusObj = { subjects: [] };
                                try {
                                    const blob = row.syllabus;
                                    const buf = Buffer.isBuffer(blob) ? blob : (blob.buffer ? Buffer.from(blob) : Buffer.from(blob, 'base64'));
                                    const decompressed = zlib.gunzipSync(buf);
                                    syllabusObj = JSON.parse(decompressed.toString('utf-8'));
                                } catch (e) {
                                    console.error("[NetworkingIpc] Failed to decompress syllabus in bulk sync:", e.message);
                                }
                                const sPath = getSyllabusPath(getAccountFn, row.grp_id);
                                fs.writeFileSync(sPath, JSON.stringify(syllabusObj, null, 2));
                            }
                        } catch (err) {
                            console.warn(`[IncrementalSync] Bulk status update failed for group ${row.grp_id}:`, err.message);
                        }
                    }
                } catch (err) {
                    console.warn('[IncrementalSync] Bulk group status sync failed:', err.message);
                }
            }

            // — Process each GROUP —
            for (const grp of (groups || [])) {
                const { groupId, resSharingLocation } = grp;

                // 1. orbit-dbts-ans: group table — doubts_and_answers + notices in one read
                try {
                    const dbtsClient = createTursoClient({ url: tursoDbtsUrl, authToken: tursoDbtsToken });
                    const dbtResult = await dbtsClient.execute({
                        sql: 'SELECT doubts_and_answers, notices FROM `group` WHERE grp_id = ?',
                        args: [groupId]
                    });

                    if (dbtResult.rows.length > 0) {
                        const row = dbtResult.rows[0];
                        const dbtsTs = networkingDb.getSyncTimestamp(`dbts_ans_group_${groupId}`);
                        let newestTs = dbtsTs;

                        // Process doubts_and_answers
                        const dbtsData = JSON.parse(row.doubts_and_answers || '[]');
                        for (const obj of dbtsData) {
                            const ts = parseInt(Object.keys(obj)[0], 10);
                            if (isNaN(ts) || ts <= dbtsTs) continue;
                            const payload = obj[ts];
                            if (payload.type === 'dbt') {
                                networkingDb.addGroupDoubt(groupId, payload.dbt_id, ts, payload.res_id || '', payload.user_id, payload.dbt_value);
                            } else if (payload.type === 'ans') {
                                networkingDb.addGroupAnswer(groupId, payload.ans_id, payload.dbt_id, ts, payload.user_id, payload.ans_value);
                            }
                            if (ts > newestTs) newestTs = ts;
                        }

                        // Process notices
                        const noticesData = JSON.parse(row.notices || '[]');
                        for (const obj of noticesData) {
                            const ts = parseInt(Object.keys(obj)[0], 10);
                            if (isNaN(ts) || ts <= dbtsTs) continue;
                            const payload = obj[ts];
                            networkingDb.addGroupNotice(groupId, payload.notice_id, ts, payload.user_id, payload.heading, payload.body, payload.expiration);
                            if (ts > newestTs) newestTs = ts;
                        }

                        if (newestTs > dbtsTs) networkingDb.setSyncTimestamp(`dbts_ans_group_${groupId}`, newestTs);
                    }
                } catch (err) {
                    console.warn(`[IncrementalSync] orbit-dbts-ans group ${groupId} failed:`, err.message);
                }

                // 2. orbit-grp-config: grp_data — recent_activities + memb_ids in one read
                try {
                    const grpClient = createTursoClient({ url: tursoGrpUrl, authToken: tursoGrpToken });
                    const grpResult = await grpClient.execute({
                        sql: 'SELECT recent_activities, memb_ids FROM grp_data WHERE grp_id = ?',
                        args: [groupId]
                    });

                    if (grpResult.rows.length > 0) {
                        const row = grpResult.rows[0];
                        const grpCfgTs = networkingDb.getSyncTimestamp(`grp_config_${groupId}`);
                        let newestTs = grpCfgTs;

                        const activities = JSON.parse(row.recent_activities || '[]');
                        const newActivities = {};
                        for (const obj of activities) {
                            const ts = parseInt(Object.keys(obj)[0], 10);
                            if (isNaN(ts) || ts <= grpCfgTs) continue;
                            newActivities[ts] = obj[ts];
                            if (ts > newestTs) newestTs = ts;
                        }
                        if (Object.keys(newActivities).length > 0) {
                            networkingDb.syncGroupActivities(groupId, newActivities);
                        }

                        if (newestTs > grpCfgTs) networkingDb.setSyncTimestamp(`grp_config_${groupId}`, newestTs);
                    }
                } catch (err) {
                    console.warn(`[IncrementalSync] grp-config group ${groupId} failed:`, err.message);
                }

                // 3. resource-sharing-{resSharingLocation}: group table — resources in one read
                const loc = resSharingLocation;
                if (loc && loc >= 1 && loc <= 3) {
                    const resUrl = env[`resource_sharing_${loc}_URL`];
                    const resToken = env[`resource_sharing_${loc}_TOKEN`];
                    if (resUrl && resToken) {
                        try {
                            const resClient = createTursoClient({ url: resUrl, authToken: resToken });
                            const resResult = await resClient.execute({
                                sql: 'SELECT resources FROM "group" WHERE grp_id = ?',
                                args: [groupId]
                            });

                            if (resResult.rows.length > 0) {
                                const resTs = networkingDb.getSyncTimestamp(`res_sharing_group_${groupId}`);
                                let newestTs = resTs;
                                const resources = JSON.parse(resResult.rows[0].resources || '[]');
                                for (const obj of resources) {
                                    const ts = parseInt(Object.keys(obj)[0], 10);
                                    if (isNaN(ts) || ts <= resTs) continue;
                                    const payload = obj[ts];
                                    networkingDb.addGroupResource(
                                        groupId, payload.id, ts,
                                        payload.creator_id, '', 'file',
                                        null, null, null,
                                        payload['drive_no.'],
                                        payload.cw || 0
                                    );
                                    if (ts > newestTs) newestTs = ts;
                                }
                                if (newestTs > resTs) networkingDb.setSyncTimestamp(`res_sharing_group_${groupId}`, newestTs);
                            }
                        } catch (err) {
                            console.warn(`[IncrementalSync] resource-sharing-${loc} group ${groupId} failed:`, err.message);
                        }
                    }
                }
            }

            // — Process each CHAT (channel in orbit-dbts-ans + personal resources) —
            for (const chat of (chats || [])) {
                // chats is now [{userId, resSharingLocation}] — fall back to string for backward compat
                const chatUserId = typeof chat === 'string' ? chat : chat.userId;
                const chatResLoc = typeof chat === 'string' ? null : chat.resSharingLocation;

                // 1. orbit-dbts-ans: channel table — doubts_and_answers in one read
                try {
                    const dbtsClient = createTursoClient({ url: tursoDbtsUrl, authToken: tursoDbtsToken });
                    const chanResult = await dbtsClient.execute({
                        sql: 'SELECT doubts_and_answers FROM channel WHERE user_id = ?',
                        args: [chatUserId]
                    });

                    if (chanResult.rows.length > 0) {
                        const chanTs = networkingDb.getSyncTimestamp(`dbts_ans_channel_${chatUserId}`);
                        let newestTs = chanTs;
                        const dbtsData = JSON.parse(chanResult.rows[0].doubts_and_answers || '[]');
                        for (const obj of dbtsData) {
                            const ts = parseInt(Object.keys(obj)[0], 10);
                            if (isNaN(ts) || ts <= chanTs) continue;
                            const payload = obj[ts];
                            // Store channel doubts/answers locally under chatUserId as the groupId
                            if (payload.type === 'dbt') {
                                networkingDb.addGroupDoubt(chatUserId, payload.dbt_id, ts, payload.res_id || '', payload.user_id, payload.dbt_value);
                            } else if (payload.type === 'ans') {
                                networkingDb.addGroupAnswer(chatUserId, payload.ans_id, payload.dbt_id, ts, payload.user_id, payload.ans_value);
                            }
                            if (ts > newestTs) newestTs = ts;
                        }
                        if (newestTs > chanTs) networkingDb.setSyncTimestamp(`dbts_ans_channel_${chatUserId}`, newestTs);
                    }
                } catch (err) {
                    console.warn(`[IncrementalSync] orbit-dbts-ans channel ${chatUserId} failed:`, err.message);
                }

                // 2. resource-sharing-{chatResLoc}: personal table — resources for this user
                if (chatResLoc && chatResLoc >= 1 && chatResLoc <= 3) {
                    const resUrl = env[`resource_sharing_${chatResLoc}_URL`];
                    const resToken = env[`resource_sharing_${chatResLoc}_TOKEN`];
                    if (resUrl && resToken) {
                        try {
                            const resClient = createTursoClient({ url: resUrl, authToken: resToken });
                            const resResult = await resClient.execute({
                                sql: 'SELECT resources FROM personal WHERE user_id = ?',
                                args: [chatUserId]
                            });

                            if (resResult.rows.length > 0) {
                                const resTs = networkingDb.getSyncTimestamp(`res_sharing_chat_${chatUserId}`);
                                let newestTs = resTs;
                                const resources = JSON.parse(resResult.rows[0].resources || '[]');
                                for (const obj of resources) {
                                    const ts = parseInt(Object.keys(obj)[0], 10);
                                    if (isNaN(ts) || ts <= resTs) continue;
                                    const payload = obj[ts];
                                    // Store personal resources locally — use chatUserId as groupId prefix for local storage
                                    networkingDb.addGroupResource(
                                        `chat:${chatUserId}`, payload.id, ts,
                                        payload.creator_id, '', 'file',
                                        null, null, null,
                                        payload['drive_no.'],
                                        payload.cw || 0
                                    );
                                    if (ts > newestTs) newestTs = ts;
                                }
                                if (newestTs > resTs) networkingDb.setSyncTimestamp(`res_sharing_chat_${chatUserId}`, newestTs);
                            }
                        } catch (err) {
                            console.warn(`[IncrementalSync] resource-sharing-${chatResLoc} personal ${chatUserId} failed:`, err.message);
                        }
                    }
                }
            }

            return { success: true };
        } catch (error) {
            console.error('[NetworkingIpc] run-turso-incremental-sync error:', error.message);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('create-group', async (event, { groupId, groupName, groupDp, memberIds, utcTimestamp, requesterId }) => {
        try {
            const env = getEnv();
            
            // Supabase setup
            const supabaseUrl = env.supabase_acc_2_URL;
            const supabaseKey = env.supabase_acc_2_publishable_key;
            if (!supabaseUrl || !supabaseKey) throw new Error('supabase_acc_2 credentials missing');
            const cleanUrl = supabaseUrl.replace(/\/$/, '');
            const supabaseHeaders = {
                'apikey': supabaseKey,
                'Authorization': `Bearer ${supabaseKey}`,
                'Content-Type': 'application/json'
            };

            // Turso setup
            const dpConfig = vaultManager.getTursoConfig('dp');
            const tursoDpUrl = dpConfig?.url;
            const tursoDpToken = dpConfig?.token;
            const tursoGrpUrl = env.turso_grp_config_URL;
            const tursoGrpToken = env.turso_grp_config_TOKEN;

            // Optional fallback if not set yet, but we warn
            if (!tursoDpUrl || !tursoGrpUrl) {
                console.warn('[NetworkingIpc] Turso credentials for DP or GrpConfig missing from env. Skipping DB writes.');
            }

            const resSharingLocation = generateRandomInt(3);

            // 1. Write DP to turso_dp_DB
            if (tursoDpUrl && tursoDpToken) {
                const dpClient = createTursoClient({ url: tursoDpUrl, authToken: tursoDpToken });
                let imageBuffer = null;
                if (groupDp) {
                    const base64Data = groupDp.replace(/^data:image\/\w+;base64,/, '');
                    imageBuffer = Buffer.from(base64Data, 'base64');
                }
                await dpClient.execute({
                    sql: 'INSERT INTO group_pictures (group_id, image_data) VALUES (?, ?)',
                    args: [groupId, imageBuffer]
                });
            }

            // 2. Write Config to turso_grp_config_DB
            if (tursoGrpUrl && tursoGrpToken) {
                const grpClient = createTursoClient({ url: tursoGrpUrl, authToken: tursoGrpToken });
                const recentActivities = [{ [utcTimestamp]: { code: 1, data: requesterId } }];
                
                await grpClient.execute({
                    sql: `INSERT INTO grp_data (
                        grp_id, grp_name, syllabus, curr_adm_id, memb_ids,
                        can_oth_join_oth, can_oth_rem_oth, can_oth_chng_grp_nam_and_dp, recent_activities,
                        res_sharing_location
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    args: [
                        groupId, groupName, null, requesterId, JSON.stringify(memberIds),
                        0, 0, 0, JSON.stringify(recentActivities), resSharingLocation
                    ]
                });
                
                // Sync the activity locally
                const actMap = { [utcTimestamp]: { code: 1, user_id: requesterId, meta: {} } };
                networkingDb.syncGroupActivities(groupId, actMap);
            }

            // 3. Supabase Requests for each member
            for (const userId of memberIds) {
                const reqString = `{${requesterId}}{${groupId}}{${groupName}}{${resSharingLocation}}`;
                
                let existingRow = null;
                try {
                    const getResp = await axios.get(`${cleanUrl}/rest/v1/new_chann_or_grp_reqest?user_id=eq.${userId}`, { headers: supabaseHeaders });
                    if (getResp.data && getResp.data.length > 0) {
                        existingRow = getResp.data[0];
                    }
                } catch (e) {
                    console.warn(`[NetworkingIpc] Failed to fetch existing request row for ${userId}`);
                }

                if (existingRow) {
                    let groupReqs = existingRow.group_joining_reqs || [];
                    if (!groupReqs.includes(reqString)) {
                        groupReqs.push(reqString);
                        await axios.patch(`${cleanUrl}/rest/v1/new_chann_or_grp_reqest?user_id=eq.${userId}`, {
                            group_joining_reqs: groupReqs
                        }, { headers: { ...supabaseHeaders, 'Prefer': 'return=minimal' } });
                    }
                } else {
                    await axios.post(`${cleanUrl}/rest/v1/new_chann_or_grp_reqest`, {
                        user_id: userId,
                        requester_id: [],
                        group_joining_reqs: [reqString]
                    }, { headers: { ...supabaseHeaders, 'Prefer': 'return=minimal' } });
                }
            }

            // 4. Update local Groups DB
            networkingDb.addGroup(groupId, groupName, memberIds, resSharingLocation);

            return { success: true };
        } catch (error) {
            console.error('[NetworkingIpc] create-group error:', error.message);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('fetch-group-syllabus', async (event, groupId) => {
        try {
            const env = getEnv();
            const tursoGrpUrl = env.turso_grp_config_URL;
            const tursoGrpToken = env.turso_grp_config_TOKEN;

            if (!tursoGrpUrl || !tursoGrpToken) {
                throw new Error("Turso group config credentials missing");
            }

            const grpClient = createTursoClient({ url: tursoGrpUrl, authToken: tursoGrpToken });
            const result = await grpClient.execute({
                sql: "SELECT syllabus, recent_activities FROM grp_data WHERE grp_id = ?",
                args: [groupId]
            });

            if (result.rows.length === 0) {
                return { success: false, error: "Group not found" };
            }

            // Sync activities to local DB
            let rawActivities = result.rows[0].recent_activities;
            if (rawActivities) {
                const activitiesArray = JSON.parse(rawActivities);
                const actMap = {};
                if (Array.isArray(activitiesArray)) {
                    activitiesArray.forEach(obj => {
                        const ts = Object.keys(obj)[0];
                        actMap[ts] = obj[ts];
                    });
                }
                networkingDb.syncGroupActivities(groupId, actMap);
            }

            // Parse Syllabus
            const blob = result.rows[0].syllabus;
            let syllabusObj = { subjects: [] }; // Default empty state
            
            if (blob) {
                try {
                    // Turn Base64/Buffer back into a valid Buffer if libSQL didn't
                    const buf = Buffer.isBuffer(blob) ? blob : (blob.buffer ? Buffer.from(blob) : Buffer.from(blob, 'base64'));
                    const decompressed = zlib.gunzipSync(buf);
                    syllabusObj = JSON.parse(decompressed.toString('utf-8'));
                } catch (e) {
                    console.error("[NetworkingIpc] Failed to decompress syllabus:", e);
                }
            }

            // Save to local file
            const sPath = getSyllabusPath(getAccountFn, groupId);
            fs.writeFileSync(sPath, JSON.stringify(syllabusObj, null, 2));

            return { success: true, syllabus: syllabusObj };
        } catch (error) {
            console.error('[NetworkingIpc] fetch-group-syllabus error:', error.message);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('update-group-syllabus', async (event, { groupId, syllabusObj, activityPayload }) => {
        try {
            const env = getEnv();
            const tursoGrpUrl = env.turso_grp_config_URL;
            const tursoGrpToken = env.turso_grp_config_TOKEN;

            if (!tursoGrpUrl || !tursoGrpToken) {
                throw new Error("Turso group config credentials missing");
            }

            // Save locally first
            const sPath = getSyllabusPath(getAccountFn, groupId);
            fs.writeFileSync(sPath, JSON.stringify(syllabusObj, null, 2));

            // Compress for upload
            const compressed = zlib.gzipSync(JSON.stringify(syllabusObj));

            const grpClient = createTursoClient({ url: tursoGrpUrl, authToken: tursoGrpToken });
            const tx = await grpClient.transaction("write");

            try {
                const result = await tx.execute({
                    sql: "SELECT recent_activities FROM grp_data WHERE grp_id = ?",
                    args: [groupId],
                });

                let data = JSON.parse(result.rows[0].recent_activities || "[]");
                if (!Array.isArray(data)) data = [];

                data.push(activityPayload);

                if (data.length > 70) {
                    data.sort((a, b) => parseInt(Object.keys(a)[0], 10) - parseInt(Object.keys(b)[0], 10));
                    data = data.slice(-70);
                }

                // Sync the local DB with the new activity BEFORE writing to Turso
                const ts = Object.keys(activityPayload)[0];
                networkingDb.syncGroupActivities(groupId, { [ts]: activityPayload[ts] });

                await tx.execute({
                    sql: "UPDATE grp_data SET syllabus = ?, recent_activities = ? WHERE grp_id = ?",
                    args: [compressed, JSON.stringify(data), groupId],
                });

                await tx.commit();

            } catch (e) {
                await tx.rollback();
                throw e;
            }

            return { success: true };
        } catch (error) {
            console.error('[NetworkingIpc] update-group-syllabus error:', error.message);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('get-group-doubts', async (event, groupId) => {
        try {
            return networkingDb.getGroupDoubts(groupId);
        } catch (error) {
            console.error('[NetworkingIpc] get-group-doubts error:', error);
            return [];
        }
    });

    ipcMain.handle('submit-doubt', async (event, { groupId, resourceId, userId, dbtValue, citation, utcTimestamp }) => {
        try {
            const env = getEnv();
            const tursoGrpUrl = env.turso_grp_config_URL;
            const tursoGrpToken = env.turso_grp_config_TOKEN;
            const tursoDbtsUrl = env.orbit_dbts_ans_URL;
            const tursoDbtsToken = env.orbit_dbts_ans_TOKEN;

            if (!tursoGrpUrl || !tursoGrpToken) throw new Error('Turso group config credentials missing');
            if (!tursoDbtsUrl || !tursoDbtsToken) throw new Error('orbit-dbts-ans credentials missing from Credentials.env');

            // Generate an 8-character random dbt_id
            const dbtId = Array.from({ length: 8 }, () =>
                'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[Math.floor(Math.random() * 62)]
            ).join('');

            const ts = typeof utcTimestamp === 'number' ? utcTimestamp : new Date(utcTimestamp).getTime();

            // Doubt payload object (stored in orbit-dbts-ans)
            const doubtPayload = {
                [ts]: {
                    type: 'dbt',
                    res_id: resourceId,
                    user_id: userId,
                    dbt_id: dbtId,
                    dbt_value: dbtValue,
                    ...(citation ? { cit: citation } : {})
                }
            };

            // --- Step 1: Save doubt to local DB ---
            networkingDb.addGroupDoubt(groupId, dbtId, ts, resourceId, userId, dbtValue, citation || null);

            // --- Step 2: Get human readable name for recent activity ---
            let userName = userId;
            try {
                const nameMap = await fetchUserNameBatch([userId]);
                if (nameMap && nameMap.has(userId)) userName = nameMap.get(userId);
            } catch (_) {}

            // Recent activity object stored in grp_data (lean — only dbt_id, no text)
            const activityPayload = {
                [ts]: {
                    code: '50.1',
                    user_id: userId,
                    meta: { dbt_id: dbtId },
                    human_readable: `${userName} asked a doubt: ${dbtValue}`
                }
            };

            // --- Step 3: Sync recent activity to local DB BEFORE Turso writes ---
            networkingDb.syncGroupActivities(groupId, activityPayload);

            // --- Step 4: Write doubt to orbit-dbts-ans Turso (max 40 objects) ---
            const dbtsClient = createTursoClient({ url: tursoDbtsUrl, authToken: tursoDbtsToken });
            const dbtsTx = await dbtsClient.transaction('write');
            try {
                const dbtResult = await dbtsTx.execute({
                    sql: 'SELECT doubts_and_answers FROM `group` WHERE grp_id = ?',
                    args: [groupId]
                });

                let dbtsData = [];
                if (dbtResult.rows.length > 0 && dbtResult.rows[0].doubts_and_answers) {
                    dbtsData = JSON.parse(dbtResult.rows[0].doubts_and_answers);
                }
                if (!Array.isArray(dbtsData)) dbtsData = [];

                dbtsData.push(doubtPayload);

                if (dbtsData.length > 40) {
                    dbtsData.sort((a, b) => parseInt(Object.keys(a)[0], 10) - parseInt(Object.keys(b)[0], 10));
                    dbtsData = dbtsData.slice(-40);
                }

                if (dbtResult.rows.length > 0) {
                    await dbtsTx.execute({
                        sql: 'UPDATE `group` SET doubts_and_answers = ? WHERE grp_id = ?',
                        args: [JSON.stringify(dbtsData), groupId]
                    });
                } else {
                    await dbtsTx.execute({
                        sql: 'INSERT INTO `group` (grp_id, doubts_and_answers, notices) VALUES (?, ?, ?)',
                        args: [groupId, JSON.stringify(dbtsData), JSON.stringify([])]
                    });
                }

                await dbtsTx.commit();
            } catch (e) {
                await dbtsTx.rollback();
                throw e;
            }

            // --- Step 5: Write lean recent activity to grp_data Turso (max 70 objects) ---
            const grpClient = createTursoClient({ url: tursoGrpUrl, authToken: tursoGrpToken });
            const grpTx = await grpClient.transaction('write');
            try {
                const grpResult = await grpTx.execute({
                    sql: 'SELECT recent_activities FROM grp_data WHERE grp_id = ?',
                    args: [groupId]
                });

                let grpData = JSON.parse((grpResult.rows[0]?.recent_activities) || '[]');
                if (!Array.isArray(grpData)) grpData = [];

                // Lean object stored in turso — only has code, user_id, and dbt_id (NO text)
                grpData.push({ [ts]: { code: '50.1', user_id: userId, meta: { dbt_id: dbtId } } });

                if (grpData.length > 70) {
                    grpData.sort((a, b) => parseInt(Object.keys(a)[0], 10) - parseInt(Object.keys(b)[0], 10));
                    grpData = grpData.slice(-70);
                }

                await grpTx.execute({
                    sql: 'UPDATE grp_data SET recent_activities = ? WHERE grp_id = ?',
                    args: [JSON.stringify(grpData), groupId]
                });

                await grpTx.commit();
            } catch (e) {
                await grpTx.rollback();
                throw e;
            }

            return { success: true, dbtId };
        } catch (error) {
            console.error('[NetworkingIpc] submit-doubt error:', error.message);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('get-answers-for-doubt', async (event, dbtId) => {
        try {
            return networkingDb.getAnswersForDoubt(dbtId);
        } catch (error) {
            console.error('[NetworkingIpc] get-answers-for-doubt error:', error);
            return [];
        }
    });

    ipcMain.handle('submit-answer', async (event, { groupId, dbtId, userId, ansValue, utcTimestamp }) => {
        try {
            const env = getEnv();
            const tursoGrpUrl = env.turso_grp_config_URL;
            const tursoGrpToken = env.turso_grp_config_TOKEN;
            const tursoDbtsUrl = env.orbit_dbts_ans_URL;
            const tursoDbtsToken = env.orbit_dbts_ans_TOKEN;

            if (!tursoGrpUrl || !tursoGrpToken) throw new Error('Turso group config credentials missing');
            if (!tursoDbtsUrl || !tursoDbtsToken) throw new Error('orbit-dbts-ans credentials missing from Credentials.env');

            // Generate a 7-character random ans_id
            const ansId = Array.from({ length: 7 }, () =>
                'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[Math.floor(Math.random() * 62)]
            ).join('');

            const ts = typeof utcTimestamp === 'number' ? utcTimestamp : new Date(utcTimestamp).getTime();

            // Answer payload stored in orbit-dbts-ans
            const answerPayload = {
                [ts]: {
                    type: 'ans',
                    dbt_id: dbtId,
                    user_id: userId,
                    ans_id: ansId,
                    ans_value: ansValue
                }
            };

            // --- Step 1: Look up the original doubt locally (needed for human readable) ---
            const localDoubt = networkingDb.getGroupDoubt(dbtId);
            // askerUserId may be null if doubt isn't cached yet — we'll handle gracefully

            // --- Step 2: Save answer to local DB ---
            networkingDb.addGroupAnswer(groupId, ansId, dbtId, ts, userId, ansValue);

            // --- Step 3: Fetch names for both answerer and asker ---
            const idsToFetch = [userId];
            if (localDoubt?.userId) idsToFetch.push(localDoubt.userId);

            let answererName = userId;
            let askerName = localDoubt?.userId || 'someone';

            try {
                const nameMap = await fetchUserNameBatch(idsToFetch);
                if (nameMap) {
                    if (nameMap.has(userId)) answererName = nameMap.get(userId);
                    if (localDoubt?.userId && nameMap.has(localDoubt.userId)) askerName = nameMap.get(localDoubt.userId);
                }
            } catch (_) {}

            // Human readable: only build if doubt is found locally (otherwise it won't be shown)
            const humanReadable = localDoubt
                ? `${answererName} answered ${askerName}'s doubt: ${localDoubt.dbtValue}`
                : null;

            // Local activity object — only shown if both ans_id and dbt_id found locally
            const localActivityPayload = {
                [ts]: {
                    code: '50.2',
                    user_id: userId,
                    meta: { ans_id: ansId, dbt_id: dbtId },
                    human_readable: humanReadable
                }
            };

            // --- Step 4: Sync recent activity to local DB BEFORE Turso writes ---
            networkingDb.syncGroupActivities(groupId, localActivityPayload);

            // --- Step 5: Write answer to orbit-dbts-ans Turso (max 40 objects total) ---
            const dbtsClient = createTursoClient({ url: tursoDbtsUrl, authToken: tursoDbtsToken });
            const dbtsTx = await dbtsClient.transaction('write');
            try {
                const dbtResult = await dbtsTx.execute({
                    sql: 'SELECT doubts_and_answers FROM `group` WHERE grp_id = ?',
                    args: [groupId]
                });

                let dbtsData = [];
                if (dbtResult.rows.length > 0 && dbtResult.rows[0].doubts_and_answers) {
                    dbtsData = JSON.parse(dbtResult.rows[0].doubts_and_answers);
                }
                if (!Array.isArray(dbtsData)) dbtsData = [];

                dbtsData.push(answerPayload);

                if (dbtsData.length > 40) {
                    dbtsData.sort((a, b) => parseInt(Object.keys(a)[0], 10) - parseInt(Object.keys(b)[0], 10));
                    dbtsData = dbtsData.slice(-40);
                }

                if (dbtResult.rows.length > 0) {
                    await dbtsTx.execute({
                        sql: 'UPDATE `group` SET doubts_and_answers = ? WHERE grp_id = ?',
                        args: [JSON.stringify(dbtsData), groupId]
                    });
                } else {
                    await dbtsTx.execute({
                        sql: 'INSERT INTO `group` (grp_id, doubts_and_answers, notices) VALUES (?, ?, ?)',
                        args: [groupId, JSON.stringify(dbtsData), JSON.stringify([])]
                    });
                }

                await dbtsTx.commit();
            } catch (e) {
                await dbtsTx.rollback();
                throw e;
            }

            // --- Step 6: Write lean activity to grp_data Turso recent_activities (max 70) ---
            const grpClient = createTursoClient({ url: tursoGrpUrl, authToken: tursoGrpToken });
            const grpTx = await grpClient.transaction('write');
            try {
                const grpResult = await grpTx.execute({
                    sql: 'SELECT recent_activities FROM grp_data WHERE grp_id = ?',
                    args: [groupId]
                });

                let grpData = JSON.parse((grpResult.rows[0]?.recent_activities) || '[]');
                if (!Array.isArray(grpData)) grpData = [];

                // Lean — only type, user_id, ans_id, dbt_id. No text stored in Turso.
                grpData.push({ [ts]: { code: '50.2', user_id: userId, meta: { ans_id: ansId, dbt_id: dbtId } } });

                if (grpData.length > 70) {
                    grpData.sort((a, b) => parseInt(Object.keys(a)[0], 10) - parseInt(Object.keys(b)[0], 10));
                    grpData = grpData.slice(-70);
                }

                await grpTx.execute({
                    sql: 'UPDATE grp_data SET recent_activities = ? WHERE grp_id = ?',
                    args: [JSON.stringify(grpData), groupId]
                });

                await grpTx.commit();
            } catch (e) {
                await grpTx.rollback();
                throw e;
            }

            return { success: true, ansId };
        } catch (error) {
            console.error('[NetworkingIpc] submit-answer error:', error.message);
            return { success: false, error: error.message };
        }
    });

    /**
     * 'submit-chat-doubt'
     */
    ipcMain.handle('submit-chat-doubt', async (event, { chatUserId, resourceId, userId, dbtValue, citation, utcTimestamp }) => {
        try {
            const env = getEnv();
            const tursoDbtsUrl = env.orbit_dbts_ans_URL;
            const tursoDbtsToken = env.orbit_dbts_ans_TOKEN;

            if (!tursoDbtsUrl || !tursoDbtsToken) throw new Error('orbit-dbts-ans credentials missing');

            const dbtId = Array.from({ length: 8 }, () =>
                'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[Math.floor(Math.random() * 62)]
            ).join('');

            const ts = typeof utcTimestamp === 'number' ? utcTimestamp : new Date(utcTimestamp).getTime();

            // 1: Save locally
            networkingDb.addGroupDoubt(chatUserId, dbtId, ts, resourceId, userId, dbtValue, citation || null);

            // 2: Sync local activity
            networkingDb.syncGroupActivities(chatUserId, {
                [ts + 1]: {
                    code: '50.1', // CODE_DOUBT_ASKED
                    user_id: userId,
                    meta: { dbt_id: dbtId },
                    human_readable: null
                }
            });

            // 3: Write to Turso orbit-dbts-ans channel table
            const doubtPayload = {
                [ts]: {
                    user_id: userId,
                    type: 'dbt',
                    res_id: resourceId,
                    dbt_id: dbtId,
                    dbt_value: dbtValue,
                    ...(citation ? { cit: citation } : {})
                }
            };
            const activityPayload = {
                [ts + 1]: {
                    user_id: userId,
                    type: 'recent_activity',
                    code: '50.1',
                    dbt_id: dbtId
                }
            };

            const dbtsClient = createTursoClient({ url: tursoDbtsUrl, authToken: tursoDbtsToken });
            const dbtsTx = await dbtsClient.transaction('write');
            try {
                const chanResult = await dbtsTx.execute({
                    sql: 'SELECT doubts_and_answers FROM channel WHERE user_id = ?',
                    args: [chatUserId]
                });

                let chanData = [];
                if (chanResult.rows.length > 0 && chanResult.rows[0].doubts_and_answers) {
                    chanData = JSON.parse(chanResult.rows[0].doubts_and_answers);
                }
                if (!Array.isArray(chanData)) chanData = [];

                chanData.push(doubtPayload, activityPayload);

                if (chanData.length > 230) {
                    chanData.sort((a, b) => parseInt(Object.keys(a)[0], 10) - parseInt(Object.keys(b)[0], 10));
                    chanData = chanData.slice(-230);
                }

                if (chanResult.rows.length > 0) {
                    await dbtsTx.execute({
                        sql: 'UPDATE channel SET doubts_and_answers = ? WHERE user_id = ?',
                        args: [JSON.stringify(chanData), chatUserId]
                    });
                } else {
                    await dbtsTx.execute({
                        sql: 'INSERT INTO channel (user_id, doubts_and_answers) VALUES (?, ?)',
                        args: [chatUserId, JSON.stringify(chanData)]
                    });
                }

                await dbtsTx.commit();
            } catch (e) {
                await dbtsTx.rollback();
                throw e;
            }

            return { success: true, dbtId };
        } catch (error) {
            console.error('[NetworkingIpc] submit-chat-doubt error:', error.message);
            return { success: false, error: error.message };
        }
    });

    /**
     * 'submit-chat-answer'
     */
    ipcMain.handle('submit-chat-answer', async (event, { chatUserId, dbtId, userId, ansValue, utcTimestamp }) => {
        try {
            const env = getEnv();
            const tursoDbtsUrl = env.orbit_dbts_ans_URL;
            const tursoDbtsToken = env.orbit_dbts_ans_TOKEN;

            if (!tursoDbtsUrl || !tursoDbtsToken) throw new Error('orbit-dbts-ans credentials missing');

            const ansId = Array.from({ length: 7 }, () =>
                'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[Math.floor(Math.random() * 62)]
            ).join('');

            const ts = typeof utcTimestamp === 'number' ? utcTimestamp : new Date(utcTimestamp).getTime();

            // 1: Save locally
            networkingDb.addGroupAnswer(chatUserId, ansId, dbtId, ts, userId, ansValue);

            // 2: Sync local activity
            networkingDb.syncGroupActivities(chatUserId, {
                [ts + 1]: {
                    code: '50.2', // CODE_ANSWER_GIVEN
                    user_id: userId,
                    meta: { ans_id: ansId },
                    human_readable: null
                }
            });

            // 3: Write to Turso orbit-dbts-ans channel table
            const answerPayload = {
                [ts]: {
                    user_id: userId,
                    type: 'ans',
                    dbt_id: dbtId,
                    ans_id: ansId,
                    ans_value: ansValue
                }
            };
            const activityPayload = {
                [ts + 1]: {
                    user_id: userId,
                    type: 'recent_activity',
                    code: '50.2',
                    ans_id: ansId
                }
            };

            const dbtsClient = createTursoClient({ url: tursoDbtsUrl, authToken: tursoDbtsToken });
            const dbtsTx = await dbtsClient.transaction('write');
            try {
                const chanResult = await dbtsTx.execute({
                    sql: 'SELECT doubts_and_answers FROM channel WHERE user_id = ?',
                    args: [chatUserId]
                });

                let chanData = [];
                if (chanResult.rows.length > 0 && chanResult.rows[0].doubts_and_answers) {
                    chanData = JSON.parse(chanResult.rows[0].doubts_and_answers);
                }
                if (!Array.isArray(chanData)) chanData = [];

                chanData.push(answerPayload, activityPayload);

                if (chanData.length > 230) {
                    chanData.sort((a, b) => parseInt(Object.keys(a)[0], 10) - parseInt(Object.keys(b)[0], 10));
                    chanData = chanData.slice(-230);
                }

                if (chanResult.rows.length > 0) {
                    await dbtsTx.execute({
                        sql: 'UPDATE channel SET doubts_and_answers = ? WHERE user_id = ?',
                        args: [JSON.stringify(chanData), chatUserId]
                    });
                } else {
                    await dbtsTx.execute({
                        sql: 'INSERT INTO channel (user_id, doubts_and_answers) VALUES (?, ?)',
                        args: [chatUserId, JSON.stringify(chanData)]
                    });
                }

                await dbtsTx.commit();
            } catch (e) {
                await dbtsTx.rollback();
                throw e;
            }

            return { success: true, ansId };
        } catch (error) {
            console.error('[NetworkingIpc] submit-chat-answer error:', error.message);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('get-group-notices', async (event, groupId) => {
        try {
            return networkingDb.getGroupNotices(groupId);
        } catch (error) {
            console.error('[NetworkingIpc] get-group-notices error:', error);
            return [];
        }
    });

    ipcMain.handle('submit-notice', async (event, { groupId, userId, heading, body, utcTimestamp, expiration }) => {
        try {
            const env = getEnv();
            const tursoGrpUrl = env.turso_grp_config_URL;
            const tursoGrpToken = env.turso_grp_config_TOKEN;
            const tursoDbtsUrl = env.orbit_dbts_ans_URL;
            const tursoDbtsToken = env.orbit_dbts_ans_TOKEN;

            if (!tursoGrpUrl || !tursoGrpToken) throw new Error('Turso group config credentials missing');
            if (!tursoDbtsUrl || !tursoDbtsToken) throw new Error('orbit-dbts-ans credentials missing from Credentials.env');

            // Validate constraints (safety guard alongside UI validation)
            if (!heading || heading.trim().length === 0) throw new Error('Notice heading is required');
            if (heading.length > 40) throw new Error('Notice heading must not exceed 40 characters');
            if (!body || body.trim().length === 0) throw new Error('Notice body is required');
            if (heading.length + body.length > 180) throw new Error('Total notice length (heading + body) must not exceed 180 characters');

            // Generate an 8-character random notice_id
            const noticeId = Array.from({ length: 8 }, () =>
                'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[Math.floor(Math.random() * 62)]
            ).join('');

            const ts = typeof utcTimestamp === 'number' ? utcTimestamp : new Date(utcTimestamp).getTime();
            const expTs = expiration ? new Date(expiration).getTime() : null;

            // Notice payload stored in orbit-dbts-ans notices column
            const noticePayload = {
                [ts]: {
                    user_id: userId,
                    notice_id: noticeId,
                    heading,
                    body: body || '',
                    expiration: expTs
                }
            };

            // --- Step 1: Save notice to local DB ---
            networkingDb.addGroupNotice(groupId, noticeId, ts, userId, heading, body || '', expTs);

            // --- Step 2: Fetch username for human readable ---
            let userName = userId;
            try {
                const nameMap = await fetchUserNameBatch([userId]);
                if (nameMap && nameMap.has(userId)) userName = nameMap.get(userId);
            } catch (_) {}

            const humanReadable = `${userName} put up a notice: ${heading}`;

            // Local activity — only shown if notice_id resolves locally
            const localActivityPayload = {
                [ts]: {
                    code: '50.3',
                    user_id: userId,
                    meta: { notice_id: noticeId },
                    human_readable: humanReadable
                }
            };

            // --- Step 3: Sync recent activity to local DB BEFORE Turso writes ---
            networkingDb.syncGroupActivities(groupId, localActivityPayload);

            // --- Step 4: Write notice to orbit-dbts-ans Turso notices column (max 12) ---
            const dbtsClient = createTursoClient({ url: tursoDbtsUrl, authToken: tursoDbtsToken });
            const dbtsTx = await dbtsClient.transaction('write');
            try {
                const dbtsResult = await dbtsTx.execute({
                    sql: 'SELECT notices FROM `group` WHERE grp_id = ?',
                    args: [groupId]
                });

                let noticesData = [];
                if (dbtsResult.rows.length > 0 && dbtsResult.rows[0].notices) {
                    noticesData = JSON.parse(dbtsResult.rows[0].notices);
                }
                if (!Array.isArray(noticesData)) noticesData = [];

                noticesData.push(noticePayload);

                if (noticesData.length > 12) {
                    noticesData.sort((a, b) => parseInt(Object.keys(a)[0], 10) - parseInt(Object.keys(b)[0], 10));
                    noticesData = noticesData.slice(-12);
                }

                if (dbtsResult.rows.length > 0) {
                    await dbtsTx.execute({
                        sql: 'UPDATE `group` SET notices = ? WHERE grp_id = ?',
                        args: [JSON.stringify(noticesData), groupId]
                    });
                } else {
                    await dbtsTx.execute({
                        sql: 'INSERT INTO `group` (grp_id, doubts_and_answers, notices) VALUES (?, ?, ?)',
                        args: [groupId, JSON.stringify([]), JSON.stringify(noticesData)]
                    });
                }

                await dbtsTx.commit();
            } catch (e) {
                await dbtsTx.rollback();
                throw e;
            }

            // --- Step 5: Write lean activity to grp_data Turso recent_activities (max 70) ---
            const grpClient = createTursoClient({ url: tursoGrpUrl, authToken: tursoGrpToken });
            const grpTx = await grpClient.transaction('write');
            try {
                const grpResult = await grpTx.execute({
                    sql: 'SELECT recent_activities FROM grp_data WHERE grp_id = ?',
                    args: [groupId]
                });

                let grpData = JSON.parse((grpResult.rows[0]?.recent_activities) || '[]');
                if (!Array.isArray(grpData)) grpData = [];

                // Lean — only notice_id in meta, no heading/body text stored in Turso
                grpData.push({ [ts]: { code: '50.3', user_id: userId, meta: { notice_id: noticeId } } });

                if (grpData.length > 70) {
                    grpData.sort((a, b) => parseInt(Object.keys(a)[0], 10) - parseInt(Object.keys(b)[0], 10));
                    grpData = grpData.slice(-70);
                }

                await grpTx.execute({
                    sql: 'UPDATE grp_data SET recent_activities = ? WHERE grp_id = ?',
                    args: [JSON.stringify(grpData), groupId]
                });

                await grpTx.commit();
            } catch (e) {
                await grpTx.rollback();
                throw e;
            }

            return { success: true, noticeId };
        } catch (error) {
            console.error('[NetworkingIpc] submit-notice error:', error.message);
            return { success: false, error: error.message };
        }
    });

    // ── Group Settings IPC Handlers ────────────────────────────────────────────

    /**
     * 'quick-fetch-group-info'
     * Quick Turso read for latest group permission flags, admin, members, name.
     * Called before any edit/add/remove action to ensure fresh data.
     */
    ipcMain.handle('quick-fetch-group-info', async (event, groupId) => {
        try {
            const env = getEnv();
            const tursoGrpUrl = env.turso_grp_config_URL;
            const tursoGrpToken = env.turso_grp_config_TOKEN;
            if (!tursoGrpUrl || !tursoGrpToken) throw new Error('Turso grp-config credentials missing');

            const grpClient = createTursoClient({ url: tursoGrpUrl, authToken: tursoGrpToken });
            const result = await grpClient.execute({
                sql: 'SELECT grp_id, grp_name, curr_adm_id, memb_ids, can_oth_join_oth, can_oth_rem_oth, can_oth_chng_grp_nam_and_dp FROM grp_data WHERE grp_id = ?',
                args: [groupId]
            });

            if (!result.rows || result.rows.length === 0) {
                return { success: false, error: 'Group not found in Turso' };
            }

            const row = result.rows[0];
            let membIds = [];
            try { membIds = row.memb_ids ? JSON.parse(row.memb_ids) : []; } catch (_) {}

            // Replenish local DB
            networkingDb.updateGroupStatus(
                row.grp_id,
                row.grp_name,
                row.curr_adm_id,
                membIds,
                row.can_oth_join_oth,
                row.can_oth_rem_oth,
                row.can_oth_chng_grp_nam_and_dp
            );

            return {
                success: true,
                groupId: row.grp_id,
                name: row.grp_name,
                currAdmId: row.curr_adm_id,
                members: membIds,
                canOthJoinOth: !!row.can_oth_join_oth,
                canOthRemOth: !!row.can_oth_rem_oth,
                canOthChngGrpNamAndDp: !!row.can_oth_chng_grp_nam_and_dp
            };
        } catch (error) {
            console.error('[NetworkingIpc] quick-fetch-group-info error:', error.message);
            return { success: false, error: error.message };
        }
    });

    /**
     * 'update-group-profile'
     * Updates group DP and/or name. Logs activity. Syncs local DB.
     * Args: { groupId, editorId, newName?, newDpBase64?, oldName, utcTimestamp }
     */
    ipcMain.handle('update-group-profile', async (event, { groupId, editorId, newName, newDpBase64, oldName, utcTimestamp }) => {
        try {
            const env = getEnv();
            const tursoGrpUrl = env.turso_grp_config_URL;
            const tursoGrpToken = env.turso_grp_config_TOKEN;
            const dpConfig = vaultManager.getTursoConfig('dp');
            const tursoDpUrl = dpConfig?.url;
            const tursoDpToken = dpConfig?.token;

            if (!tursoGrpUrl || !tursoGrpToken) throw new Error('Turso grp-config credentials missing');

            const ts = typeof utcTimestamp === 'number' ? utcTimestamp : new Date(utcTimestamp).getTime();

            // Determine what changed
            const nameChanged = newName && newName !== oldName;
            const dpChanged = !!newDpBase64;

            // Fetch editor name
            let editorName = editorId;
            try {
                const nameMap = await fetchUserNameBatch([editorId]);
                if (nameMap && nameMap.has(editorId)) editorName = nameMap.get(editorId);
            } catch (_) {}

            // Build activity code + human_readable
            let actCode, humanReadable;
            if (nameChanged && dpChanged) {
                actCode = '10.3';
                humanReadable = `${editorName} changed the group's name from '${oldName}' to '${newName}' and updated the profile picture`;
            } else if (nameChanged) {
                actCode = '10.1';
                humanReadable = `${editorName} changed the group's name from '${oldName}' to '${newName}'`;
            } else {
                actCode = '10.2';
                humanReadable = `${editorName} changed the group's profile picture`;
            }

            // 1. Update DP in turso_dp_DB if changed
            if (dpChanged && tursoDpUrl && tursoDpToken) {
                const dpClient = createTursoClient({ url: tursoDpUrl, authToken: tursoDpToken });
                const base64Data = newDpBase64.replace(/^data:image\/\w+;base64,/, '');
                const imageBuffer = Buffer.from(base64Data, 'base64');
                try {
                    const existing = await dpClient.execute({
                        sql: 'SELECT group_id FROM group_pictures WHERE group_id = ?',
                        args: [groupId]
                    });
                    if (existing.rows.length > 0) {
                        await dpClient.execute({
                            sql: 'UPDATE group_pictures SET image_data = ? WHERE group_id = ?',
                            args: [imageBuffer, groupId]
                        });
                    } else {
                        await dpClient.execute({
                            sql: 'INSERT INTO group_pictures (group_id, image_data) VALUES (?, ?)',
                            args: [groupId, imageBuffer]
                        });
                    }
                } catch (dpErr) {
                    console.warn('[update-group-profile] DP update to Turso failed:', dpErr.message);
                }
            }

            // 2. Update grp_data (name + recent_activities) in Turso
            const grpClient = createTursoClient({ url: tursoGrpUrl, authToken: tursoGrpToken });
            const tx = await grpClient.transaction('write');
            try {
                const result = await tx.execute({
                    sql: 'SELECT recent_activities, memb_ids, curr_adm_id, can_oth_join_oth, can_oth_rem_oth, can_oth_chng_grp_nam_and_dp FROM grp_data WHERE grp_id = ?',
                    args: [groupId]
                });

                let activities = [];
                try { activities = JSON.parse(result.rows[0]?.recent_activities || '[]'); } catch (_) {}
                if (!Array.isArray(activities)) activities = [];

                activities.push({ [ts]: { code: actCode, user_id: editorId, meta: { old_name: oldName, new_name: newName } } });
                if (activities.length > 70) {
                    activities.sort((a, b) => parseInt(Object.keys(a)[0], 10) - parseInt(Object.keys(b)[0], 10));
                    activities = activities.slice(-70);
                }

                const row = result.rows[0];
                if (nameChanged) {
                    await tx.execute({
                        sql: 'UPDATE grp_data SET grp_name = ?, recent_activities = ? WHERE grp_id = ?',
                        args: [newName, JSON.stringify(activities), groupId]
                    });
                } else {
                    await tx.execute({
                        sql: 'UPDATE grp_data SET recent_activities = ? WHERE grp_id = ?',
                        args: [JSON.stringify(activities), groupId]
                    });
                }
                await tx.commit();

                // 3. Sync local DB
                let membIds = [];
                try { membIds = row?.memb_ids ? JSON.parse(row.memb_ids) : []; } catch (_) {}
                networkingDb.updateGroupStatus(
                    groupId,
                    nameChanged ? newName : oldName,
                    row?.curr_adm_id,
                    membIds,
                    row?.can_oth_join_oth,
                    row?.can_oth_rem_oth,
                    row?.can_oth_chng_grp_nam_and_dp
                );
                networkingDb.syncGroupActivities(groupId, {
                    [ts]: { code: actCode, user_id: editorId, meta: { old_name: oldName, new_name: newName }, human_readable: humanReadable }
                });
            } catch (e) {
                await tx.rollback();
                throw e;
            }

            return { success: true };
        } catch (error) {
            console.error('[NetworkingIpc] update-group-profile error:', error.message);
            return { success: false, error: error.message };
        }
    });

    /**
     * 'update-group-members'
     * Adds or removes members. Logs activity. Syncs local DB.
     * Args: { groupId, actorId, newMemberIds, addedIds?, removedIds?, utcTimestamp }
     */
    ipcMain.handle('update-group-members', async (event, { groupId, actorId, newMemberIds, addedIds, removedIds, utcTimestamp }) => {
        try {
            const env = getEnv();
            const tursoGrpUrl = env.turso_grp_config_URL;
            const tursoGrpToken = env.turso_grp_config_TOKEN;
            if (!tursoGrpUrl || !tursoGrpToken) throw new Error('Turso grp-config credentials missing');

            const ts = typeof utcTimestamp === 'number' ? utcTimestamp : new Date(utcTimestamp).getTime();

            // Fetch names for actor + affected members
            const allIds = [actorId, ...(addedIds || []), ...(removedIds || [])];
            let nameMap = new Map();
            try { nameMap = await fetchUserNameBatch(allIds) || new Map(); } catch (_) {}
            const getName = (id) => nameMap.has(id) ? nameMap.get(id) : id;

            const isAdd = addedIds && addedIds.length > 0;
            const actCode = isAdd ? '10.4' : '10.5';
            const verb = isAdd ? 'added' : 'removed';
            const affectedNames = (isAdd ? addedIds : removedIds).map(getName).join(', ');
            const humanReadable = `${getName(actorId)} ${verb} ${affectedNames}`;

            const grpClient = createTursoClient({ url: tursoGrpUrl, authToken: tursoGrpToken });
            const tx = await grpClient.transaction('write');
            try {
                const result = await tx.execute({
                    sql: 'SELECT recent_activities, curr_adm_id, can_oth_join_oth, can_oth_rem_oth, can_oth_chng_grp_nam_and_dp, grp_name FROM grp_data WHERE grp_id = ?',
                    args: [groupId]
                });

                let activities = [];
                try { activities = JSON.parse(result.rows[0]?.recent_activities || '[]'); } catch (_) {}
                if (!Array.isArray(activities)) activities = [];

                activities.push({ [ts]: { code: actCode, user_id: actorId, meta: { ids: isAdd ? addedIds : removedIds } } });
                if (activities.length > 70) {
                    activities.sort((a, b) => parseInt(Object.keys(a)[0], 10) - parseInt(Object.keys(b)[0], 10));
                    activities = activities.slice(-70);
                }

                await tx.execute({
                    sql: 'UPDATE grp_data SET memb_ids = ?, recent_activities = ? WHERE grp_id = ?',
                    args: [JSON.stringify(newMemberIds), JSON.stringify(activities), groupId]
                });
                await tx.commit();

                const row = result.rows[0];
                networkingDb.updateGroupStatus(
                    groupId,
                    row?.grp_name,
                    row?.curr_adm_id,
                    newMemberIds,
                    row?.can_oth_join_oth,
                    row?.can_oth_rem_oth,
                    row?.can_oth_chng_grp_nam_and_dp
                );
                networkingDb.syncGroupActivities(groupId, {
                    [ts]: { code: actCode, user_id: actorId, meta: { ids: isAdd ? addedIds : removedIds }, human_readable: humanReadable }
                });
            } catch (e) {
                await tx.rollback();
                throw e;
            }

            return { success: true };
        } catch (error) {
            console.error('[NetworkingIpc] update-group-members error:', error.message);
            return { success: false, error: error.message };
        }
    });

    /**
     * 'update-group-settings'
     * Admin-only: updates the 3 permission toggles in Turso and local DB.
     * Args: { groupId, canJoin, canRem, canChng }
     */
    ipcMain.handle('update-group-settings', async (event, { groupId, canJoin, canRem, canChng }) => {
        try {
            const env = getEnv();
            const tursoGrpUrl = env.turso_grp_config_URL;
            const tursoGrpToken = env.turso_grp_config_TOKEN;
            if (!tursoGrpUrl || !tursoGrpToken) throw new Error('Turso grp-config credentials missing');

            const grpClient = createTursoClient({ url: tursoGrpUrl, authToken: tursoGrpToken });

            // Read current data first
            const result = await grpClient.execute({
                sql: 'SELECT grp_name, curr_adm_id, memb_ids FROM grp_data WHERE grp_id = ?',
                args: [groupId]
            });
            if (!result.rows || result.rows.length === 0) throw new Error('Group not found');
            const row = result.rows[0];
            let membIds = [];
            try { membIds = row.memb_ids ? JSON.parse(row.memb_ids) : []; } catch (_) {}

            await grpClient.execute({
                sql: 'UPDATE grp_data SET can_oth_join_oth = ?, can_oth_rem_oth = ?, can_oth_chng_grp_nam_and_dp = ? WHERE grp_id = ?',
                args: [canJoin ? 1 : 0, canRem ? 1 : 0, canChng ? 1 : 0, groupId]
            });

            networkingDb.updateGroupStatus(
                groupId,
                row.grp_name,
                row.curr_adm_id,
                membIds,
                canJoin ? 1 : 0,
                canRem ? 1 : 0,
                canChng ? 1 : 0
            );

            return { success: true };
        } catch (error) {
            console.error('[NetworkingIpc] update-group-settings error:', error.message);
            return { success: false, error: error.message };
        }
    });

}

module.exports = { initNetworkingIpc };
