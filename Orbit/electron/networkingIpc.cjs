'use strict';

const { ipcMain } = require('electron');
const axios = require('axios');
const { createClient: createTursoClient } = require('@libsql/client');
const networkingDb = require('./networkingDb.cjs');
const { fetchUserNameBatch } = require('./userNameFetcher.cjs');
const { getEnv } = require('./env.cjs');
const vaultManager = require('./vaultManager.cjs');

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
                const recentActivities = { [utcTimestamp]: { code: 1, data: requesterId } };
                
                await grpClient.execute({
                    sql: \`INSERT INTO grp_data (
                        grp_id, grp_name, syllabus, curr_adm_id, memb_ids,
                        can_oth_join_oth, can_oth_rem_oth, can_oth_chng_grp_nam_and_dp, recent_activities
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)\`,
                    args: [
                        groupId, groupName, null, requesterId, JSON.stringify(memberIds),
                        0, 0, 0, JSON.stringify(recentActivities)
                    ]
                });
            }

            // 3. Supabase Requests for each member
            for (const userId of memberIds) {
                const reqString = \`{\${requesterId}}{\${groupId}}{\${groupName}}\`;
                
                let existingRow = null;
                try {
                    const getResp = await axios.get(\`\${cleanUrl}/rest/v1/new_chann_or_grp_reqest?user_id=eq.\${userId}\`, { headers: supabaseHeaders });
                    if (getResp.data && getResp.data.length > 0) {
                        existingRow = getResp.data[0];
                    }
                } catch (e) {
                    console.warn(\`[NetworkingIpc] Failed to fetch existing request row for \${userId}\`);
                }

                if (existingRow) {
                    let groupReqs = existingRow.group_joining_reqs || [];
                    if (!groupReqs.includes(reqString)) {
                        groupReqs.push(reqString);
                        await axios.patch(\`\${cleanUrl}/rest/v1/new_chann_or_grp_reqest?user_id=eq.\${userId}\`, {
                            group_joining_reqs: groupReqs
                        }, { headers: { ...supabaseHeaders, 'Prefer': 'return=minimal' } });
                    }
                } else {
                    await axios.post(\`\${cleanUrl}/rest/v1/new_chann_or_grp_reqest\`, {
                        user_id: userId,
                        requester_id: [],
                        group_joining_reqs: [reqString]
                    }, { headers: { ...supabaseHeaders, 'Prefer': 'return=minimal' } });
                }
            }

            // 4. Update local Groups DB
            networkingDb.addGroup(groupId, groupName, memberIds);

            return { success: true };
        } catch (error) {
            console.error('[NetworkingIpc] create-group error:', error.message);
            return { success: false, error: error.message };
        }
    });
}

module.exports = { initNetworkingIpc };
