'use strict';

const { ipcMain } = require('electron');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { createClient: createTursoClient } = require('@libsql/client');
const networkingDb = require('./networkingDb.cjs');
const { fetchUserNameBatch } = require('./userNameFetcher.cjs');
const { getEnv } = require('./env.cjs');
const vaultManager = require('./vaultManager.cjs');
const { generateRandomInt } = require('./random.cjs');

// Utility to get the path where local syllabus should be stored
function getSyllabusPath(getAccountFn, groupId) {
    const acct = getAccountFn ? getAccountFn() : 'Account 1';
    const acctPath = vaultManager.getAccountPath(acct);
    const groupDir = path.join(acctPath, 'Groups', groupId);
    if (!fs.existsSync(groupDir)) {
        fs.mkdirSync(groupDir, { recursive: true });
    }
    return path.join(groupDir, 'syllabus.json');
}

function initNetworkingIpc(getAccountFn) {
    // Initialize the DB
    networkingDb.init(getAccountFn);

    ipcMain.handle('add-network-chat', async (event, userId) => {
        try {
            networkingDb.addChat(userId);
            return { success: true };
        } catch (error) {
            console.error('[NetworkingIpc] add-network-chat error:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('get-network-chats', async (event) => {
        try {
            return networkingDb.getChats();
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
                if (!reqArray.includes(requesterId)) {
                    reqArray.push(requesterId);
                    await axios.patch(`${cleanUrl}/rest/v1/new_chann_or_grp_reqest?user_id=eq.${userId}`, {
                        requester_id: reqArray
                    }, { headers: { ...headers, 'Prefer': 'return=minimal' } });
                }
            } else {
                await axios.post(`${cleanUrl}/rest/v1/new_chann_or_grp_reqest`, {
                    user_id: userId,
                    requester_id: [requesterId],
                    group_joining_reqs: []
                }, { headers: { ...headers, 'Prefer': 'return=minimal' } });
            }

            return { success: true };
        } catch (error) {
            console.error('[NetworkingIpc] add-chat-request error:', error.message);
            const detail = error.response?.data?.message || error.message;
            return { success: false, error: detail };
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

    ipcMain.handle('submit-doubt', async (event, { groupId, resourceId, userId, dbtValue, utcTimestamp }) => {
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
                    dbt_value: dbtValue
                }
            };

            // --- Step 1: Save doubt to local DB ---
            networkingDb.addGroupDoubt(groupId, dbtId, ts, resourceId, userId, dbtValue);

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

    ipcMain.handle('get-group-notices', async (event, groupId) => {
        try {
            return networkingDb.getGroupNotices(groupId);
        } catch (error) {
            console.error('[NetworkingIpc] get-group-notices error:', error);
            return [];
        }
    });

    ipcMain.handle('submit-notice', async (event, { groupId, userId, heading, body, utcTimestamp }) => {
        try {
            const env = getEnv();
            const tursoGrpUrl = env.turso_grp_config_URL;
            const tursoGrpToken = env.turso_grp_config_TOKEN;
            const tursoDbtsUrl = env.orbit_dbts_ans_URL;
            const tursoDbtsToken = env.orbit_dbts_ans_TOKEN;

            if (!tursoGrpUrl || !tursoGrpToken) throw new Error('Turso group config credentials missing');
            if (!tursoDbtsUrl || !tursoDbtsToken) throw new Error('orbit-dbts-ans credentials missing from Credentials.env');

            // Validate constraints (safety guard alongside UI validation)
            if (!heading || heading.length > 65) throw new Error('Heading must be 1–65 characters');
            if ((heading.length + (body?.length || 0)) > 180) throw new Error('Total notice length (heading + body) must not exceed 180 characters');

            // Generate an 8-character random notice_id
            const noticeId = Array.from({ length: 8 }, () =>
                'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[Math.floor(Math.random() * 62)]
            ).join('');

            const ts = typeof utcTimestamp === 'number' ? utcTimestamp : new Date(utcTimestamp).getTime();

            // Notice payload stored in orbit-dbts-ans notices column
            const noticePayload = {
                [ts]: {
                    user_id: userId,
                    notice_id: noticeId,
                    heading,
                    body: body || ''
                }
            };

            // --- Step 1: Save notice to local DB ---
            networkingDb.addGroupNotice(groupId, noticeId, ts, userId, heading, body || '');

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

}

module.exports = { initNetworkingIpc };
