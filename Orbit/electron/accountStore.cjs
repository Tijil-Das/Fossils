const Store = require('electron-store');
const { randomUUID } = require('crypto');

// Create a global store, or a specific named store just for auth
// Sticking to main global Data directory for shared accounts
const store = new Store({
    name: 'accounts',
    cwd: 'Data'
});

const MAX_ACCOUNTS = 10;

function getAllAccounts() {
    let accounts = store.get('orbitAccounts', []);
    // Ensure array
    if (!Array.isArray(accounts)) accounts = [];
    
    // Sort logic
    accounts.sort((a, b) => b.lastUsedAt - a.lastUsedAt);
    return accounts;
}

function getLatestAccount() {
    const accounts = getAllAccounts();
    return accounts.length > 0 ? accounts[0] : null;
}

function upsertAccount(accountData) {
    let accounts = getAllAccounts();
    const existingIndex = accounts.findIndex(a => a.googleUserId === accountData.googleUserId);
    
    if (existingIndex >= 0) {
        // Update existing
        accounts[existingIndex] = {
            ...accounts[existingIndex],
            ...accountData,
            lastUsedAt: Date.now()
        };
    } else {
        // Create new
        const newAccount = {
            id: randomUUID(),
            lastUsedAt: Date.now(),
            isCurrentlyActive: false,
            ...accountData
        };
        accounts.push(newAccount);
    }
    
    // Sort by lastUsedAt desc
    accounts.sort((a, b) => b.lastUsedAt - a.lastUsedAt);
    
    // Trim to MAX_ACCOUNTS
    if (accounts.length > MAX_ACCOUNTS) {
        accounts = accounts.slice(0, MAX_ACCOUNTS);
    }
    
    store.set('orbitAccounts', accounts);
}

function setActiveAccount(googleUserId) {
    let accounts = getAllAccounts();
    let updated = false;
    
    accounts = accounts.map(account => {
        if (account.googleUserId === googleUserId) {
            updated = true;
            return { ...account, isCurrentlyActive: true };
        }
        return { ...account, isCurrentlyActive: false };
    });
    
    if (updated) {
        store.set('orbitAccounts', accounts);
    }
}

function removeAccount(googleUserId) {
    let accounts = getAllAccounts();
    accounts = accounts.filter(a => a.googleUserId !== googleUserId);
    store.set('orbitAccounts', accounts);
}

function refreshLastUsed(googleUserId) {
    let accounts = getAllAccounts();
    const existingIndex = accounts.findIndex(a => a.googleUserId === googleUserId);
    
    if (existingIndex >= 0) {
        accounts[existingIndex].lastUsedAt = Date.now();
        // Re-sort to maintain order
        accounts.sort((a, b) => b.lastUsedAt - a.lastUsedAt);
        store.set('orbitAccounts', accounts);
    }
}

module.exports = {
    getAllAccounts,
    getLatestAccount,
    upsertAccount,
    setActiveAccount,
    removeAccount,
    refreshLastUsed
};
