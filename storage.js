/* HisaabBook Browser Demo — local-only IndexedDB storage. */
(function () {
  'use strict';

  const DB_NAME = 'HisaabBookBrowserDemo';
  const DB_VERSION = 1;
  const STORES = ['workspaces', 'accounts', 'entries', 'lines', 'comments'];
  let dbPromise;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('This browser does not support IndexedDB. Try a recent version of Chrome, Firefox, Edge or Safari.'));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('workspaces')) db.createObjectStore('workspaces', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('accounts')) {
          const store = db.createObjectStore('accounts', { keyPath: 'id' });
          store.createIndex('workspaceId', 'workspaceId', { unique: false });
        }
        if (!db.objectStoreNames.contains('entries')) {
          const store = db.createObjectStore('entries', { keyPath: 'id' });
          store.createIndex('workspaceId', 'workspaceId', { unique: false });
        }
        if (!db.objectStoreNames.contains('lines')) {
          const store = db.createObjectStore('lines', { keyPath: 'id' });
          store.createIndex('workspaceId', 'workspaceId', { unique: false });
          store.createIndex('entryId', 'entryId', { unique: false });
          store.createIndex('accountId', 'accountId', { unique: false });
        }
        if (!db.objectStoreNames.contains('comments')) {
          const store = db.createObjectStore('comments', { keyPath: 'id' });
          store.createIndex('entryId', 'entryId', { unique: false });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      request.onerror = () => reject(request.error || new Error('Could not open local database.'));
      request.onblocked = () => reject(new Error('The HisaabBook database is busy in another tab. Close other HisaabBook tabs and reload.'));
    });
    return dbPromise;
  }

  async function all(storeName) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const request = tx.objectStore(storeName).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error || new Error('Could not read local data.'));
    });
  }

  async function put(storeName, value) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve(value);
      tx.onerror = () => reject(tx.error || new Error('Could not save local data.'));
      tx.onabort = () => reject(tx.error || new Error('The save was cancelled.'));
    });
  }

  async function remove(storeName, key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Could not delete local data.'));
      tx.onabort = () => reject(tx.error || new Error('The delete was cancelled.'));
    });
  }

  async function replaceAll(data) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORES, 'readwrite');
      STORES.forEach(name => {
        const store = tx.objectStore(name);
        store.clear();
        (data[name] || []).forEach(row => store.put(row));
      });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error('Could not restore the backup.'));
      tx.onabort = () => reject(tx.error || new Error('The backup restore was cancelled.'));
    });
  }

  function makeId(prefix) {
    const random = window.crypto && crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') :
      Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
    return prefix + '_' + random.slice(0, 20);
  }

  function clean(value, maxLength) {
    return String(value == null ? '' : value).trim().slice(0, maxLength || 500);
  }

  function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
    const [y, m, d] = String(value).split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  }

  function normalizeCategories(data) {
    const cats = Array.isArray(data.categories) ? data.categories.slice(0, 3).map(v => clean(v, 60)) : [];
    while (cats.length && !cats[cats.length - 1]) cats.pop();
    if (cats.some((v, i) => !v && cats.slice(i + 1).some(Boolean))) throw new Error('Fill category levels in order.');
    return [cats[0] || '', cats[1] || '', cats[2] || ''];
  }

  function validateAccount(data) {
    const kinds = ['Asset', 'Cash and Bank', 'Liability', 'Person Account', 'Income', 'Expense'];
    const subtypes = ['Debtor', 'Creditor', 'Payment payable', 'Payment receivable', 'Loan', 'Capital'];
    const kind = clean(data.kind, 30);
    const name = clean(data.name, 100);
    if (!kinds.includes(kind)) throw new Error('Select a valid account kind.');
    if (!name) throw new Error('Enter an account name.');
    const categories = normalizeCategories(data);
    const personSubtype = kind === 'Person Account' ? clean(data.personSubtype, 40) : '';
    const partyName = kind === 'Person Account' ? clean(data.partyName, 100) : '';
    if (kind === 'Person Account' && !subtypes.includes(personSubtype)) throw new Error('Select a person-account subtype.');
    return { kind, name, category1: categories[0], category2: categories[1], category3: categories[2], personSubtype, partyName };
  }

  function accountPath(account) {
    return [account.category1, account.category2, account.category3].filter(Boolean).join(' › ');
  }

  async function apiBootstrap() {
    const workspaces = (await all('workspaces')).map(w => ({ id: w.id, name: w.name, currency: w.currency || 'INR', role: 'OWNER' }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return {
      person: { personId: 'local-browser-user', displayName: localStorage.getItem('hisaabbook_demo_name') || 'Demo user' },
      email: 'local-only@browser.invalid', emails: [], workspaces, invitations: []
    };
  }

  async function apiCreateWorkspace(_token, nameValue, currencyValue) {
    const name = clean(nameValue, 100);
    const currency = clean(currencyValue || 'INR', 3).toUpperCase();
    if (!name) throw new Error('Enter a workspace name.');
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error('Currency must be a three-letter code, such as INR.');
    const workspace = { id: makeId('ws'), name, currency, createdAt: new Date().toISOString() };
    await put('workspaces', workspace);
    return { ok: true, workspaceId: workspace.id };
  }

  async function apiUpdatePersonName(_token, displayName) {
    const name = clean(displayName, 80);
    if (!name) throw new Error('Enter a name.');
    localStorage.setItem('hisaabbook_demo_name', name);
    return { ok: true, person: { personId: 'local-browser-user', displayName: name } };
  }

  async function apiGetWorkspaceData(_token, workspaceId) {
    const workspaces = await all('workspaces');
    const workspace = workspaces.find(w => w.id === workspaceId);
    if (!workspace) throw new Error('Workspace not found in this browser.');
    const [allAccounts, allEntries, allLines] = await Promise.all([all('accounts'), all('entries'), all('lines')]);
    const accounts = allAccounts.filter(a => a.workspaceId === workspaceId && a.active !== false);
    const entries = allEntries.filter(e => e.workspaceId === workspaceId && e.status !== 'DELETED');
    const lines = allLines.filter(l => l.workspaceId === workspaceId);
    const balanceByAccount = {};
    const lineCountByEntry = {};
    lines.forEach(line => {
      balanceByAccount[line.accountId] = (balanceByAccount[line.accountId] || 0) + (line.side === 'DR' ? 1 : -1) * Number(line.amount || 0);
      lineCountByEntry[line.entryId] = (lineCountByEntry[line.entryId] || 0) + 1;
    });
    const accountData = accounts.map(a => ({
      id: a.id, name: a.name, kind: a.kind, category1: a.category1 || '', category2: a.category2 || '', category3: a.category3 || '',
      personSubtype: a.personSubtype || '', partyName: a.partyName || '',
      balance: Math.round((balanceByAccount[a.id] || 0) * 100) / 100
    })).sort((a, b) => (a.kind + a.category1 + a.category2 + a.category3 + a.name).localeCompare(b.kind + b.category1 + b.category2 + b.category3 + b.name));
    const entryData = entries.map(e => ({
      id: e.id, date: e.date, description: e.description || '', createdAt: e.createdAt, updatedAt: e.updatedAt,
      edited: !!e.edited, lineCount: lineCountByEntry[e.id] || 0
    })).sort((a, b) => b.date.localeCompare(a.date) || String(b.createdAt).localeCompare(String(a.createdAt)));
    return { workspace: { id: workspace.id, name: workspace.name, currency: workspace.currency || 'INR' }, role: 'OWNER', accounts: accountData, entries: entryData, members: [] };
  }

  async function apiCreateAccount(_token, workspaceId, data) {
    const workspaces = await all('workspaces');
    if (!workspaces.some(w => w.id === workspaceId)) throw new Error('Workspace not found.');
    const account = validateAccount(data || {});
    const accounts = (await all('accounts')).filter(a => a.workspaceId === workspaceId && a.active !== false);
    const duplicate = accounts.some(a => a.name.toLowerCase() === account.name.toLowerCase() && a.kind === account.kind && a.category1 === account.category1 && a.category2 === account.category2 && a.category3 === account.category3);
    if (duplicate) throw new Error('An account with the same name and category already exists.');
    const row = { id: makeId('acc'), workspaceId, ...account, active: true, createdAt: new Date().toISOString() };
    await put('accounts', row);
    return { ok: true, accountId: row.id };
  }

  async function apiUpdateAccount(_token, workspaceId, accountId, data) {
    const accounts = await all('accounts');
    const account = accounts.find(a => a.id === accountId && a.workspaceId === workspaceId && a.active !== false);
    if (!account) throw new Error('Account not found.');
    const next = validateAccount(data || {});
    const lines = await all('lines');
    const hasEntries = lines.some(l => l.accountId === accountId && l.workspaceId === workspaceId);
    if (hasEntries && (next.kind !== account.kind || next.personSubtype !== (account.personSubtype || ''))) {
      throw new Error('This account already has journal entries. Its account kind and person-account subtype cannot be changed, because that would reclassify past transactions. You can still edit its name and categories.');
    }
    const duplicate = accounts.some(a => a.workspaceId === workspaceId && a.id !== accountId && a.active !== false && a.name.toLowerCase() === next.name.toLowerCase() && a.kind === next.kind && (a.category1 || '') === next.category1 && (a.category2 || '') === next.category2 && (a.category3 || '') === next.category3);
    if (duplicate) throw new Error('An account with the same name and category already exists.');
    await put('accounts', { ...account, ...next });
    return { ok: true };
  }

  async function apiSaveEntry(_token, workspaceId, payload) {
    payload = payload || {};
    const entryDate = clean(payload.date, 10);
    if (!validDate(entryDate)) throw new Error('Select a valid entry date.');
    const description = clean(payload.description, 500);
    const rawLines = Array.isArray(payload.lines) ? payload.lines : [];
    if (rawLines.length < 2) throw new Error('A journal entry needs at least two lines.');
    if (rawLines.length > 30) throw new Error('A journal entry can have up to 30 lines.');
    const accounts = (await all('accounts')).filter(a => a.workspaceId === workspaceId && a.active !== false);
    let debit = 0, credit = 0;
    const lines = rawLines.map((line, index) => {
      const account = accounts.find(a => a.id === line.accountId);
      if (!account) throw new Error('Line ' + (index + 1) + ': choose an account from this workspace.');
      const side = clean(line.side, 3).toUpperCase();
      if (side !== 'DR' && side !== 'CR') throw new Error('Line ' + (index + 1) + ': choose Dr. or Cr.');
      const amount = Number(line.amount);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000000000) throw new Error('Enter a valid positive amount.');
      const rounded = Math.round(amount * 100) / 100;
      if (side === 'DR') debit += rounded; else credit += rounded;
      return { id: makeId('line'), entryId: '', workspaceId, accountId: account.id, side, amount: rounded, description: clean(line.description, 250), lineOrder: index + 1 };
    });
    debit = Math.round(debit * 100) / 100;
    credit = Math.round(credit * 100) / 100;
    if (Math.abs(debit - credit) > 0.009) throw new Error('This journal entry is not balanced. Debits: ' + debit.toFixed(2) + ' | Credits: ' + credit.toFixed(2) + '.');

    const entries = await all('entries');
    const now = new Date().toISOString();
    let entryId = clean(payload.entryId, 80);
    let entry;
    if (entryId) {
      entry = entries.find(e => e.id === entryId && e.workspaceId === workspaceId && e.status !== 'DELETED');
      if (!entry) throw new Error('The entry you are trying to edit was not found.');
      entry = { ...entry, date: entryDate, description, updatedAt: now, edited: true };
    } else {
      entryId = makeId('entry');
      entry = { id: entryId, workspaceId, date: entryDate, description, createdAt: now, updatedAt: now, edited: false, status: 'ACTIVE' };
    }
    lines.forEach(line => { line.entryId = entryId; });
    const oldLines = (await all('lines')).filter(l => l.entryId === entryId);
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['entries', 'lines'], 'readwrite');
      tx.objectStore('entries').put(entry);
      const lineStore = tx.objectStore('lines');
      oldLines.forEach(line => lineStore.delete(line.id));
      lines.forEach(line => lineStore.put(line));
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error('Could not save journal entry.'));
      tx.onabort = () => reject(tx.error || new Error('The journal entry save was cancelled.'));
    });
    return { ok: true, entryId, debit, credit };
  }

  async function apiGetEntryDetail(_token, workspaceId, entryId) {
    const [entries, accounts, lines, comments] = await Promise.all([all('entries'), all('accounts'), all('lines'), all('comments')]);
    const entry = entries.find(e => e.id === entryId && e.workspaceId === workspaceId && e.status !== 'DELETED');
    if (!entry) throw new Error('Entry not found.');
    const entryLines = lines.filter(l => l.entryId === entryId).sort((a, b) => a.lineOrder - b.lineOrder).map(line => {
      const account = accounts.find(a => a.id === line.accountId);
      return { accountId: line.accountId, accountName: account ? account.name : 'Account removed', kind: account ? account.kind : '', category: account ? accountPath(account) : '', side: line.side, amount: Number(line.amount), description: line.description || '' };
    });
    const entryComments = comments.filter(c => c.entryId === entryId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(c => ({ name: c.name || 'Demo user', text: c.text, date: c.createdAt }));
    return { id: entry.id, date: entry.date, description: entry.description || '', edited: !!entry.edited, lines: entryLines, comments: entryComments, canEdit: true };
  }

  async function apiGetAccountHistory(_token, workspaceId, accountId) {
    const [accounts, entries, lines] = await Promise.all([all('accounts'), all('entries'), all('lines')]);
    const account = accounts.find(a => a.id === accountId && a.workspaceId === workspaceId);
    if (!account) throw new Error('Account not found.');
    const entryMap = new Map(entries.filter(e => e.workspaceId === workspaceId && e.status !== 'DELETED').map(e => [e.id, e]));
    const history = lines.filter(l => l.workspaceId === workspaceId && l.accountId === accountId && entryMap.has(l.entryId)).map(line => {
      const entry = entryMap.get(line.entryId);
      return { entryId: entry.id, date: entry.date, description: entry.description || '', side: line.side, amount: Number(line.amount), accountName: account.name };
    }).sort((a, b) => b.date.localeCompare(a.date));
    return {
      account: { id: account.id, name: account.name, kind: account.kind, category: accountPath(account), category1: account.category1 || '', category2: account.category2 || '', category3: account.category3 || '', personSubtype: account.personSubtype || '', partyName: account.partyName || '' },
      lines: history
    };
  }

  async function apiAddComment(_token, workspaceId, entryId, commentValue) {
    const text = clean(commentValue, 1000);
    if (!text) throw new Error('Write a comment first.');
    const entries = await all('entries');
    if (!entries.some(e => e.id === entryId && e.workspaceId === workspaceId && e.status !== 'DELETED')) throw new Error('Entry not found.');
    await put('comments', { id: makeId('comment'), entryId, workspaceId, name: localStorage.getItem('hisaabbook_demo_name') || 'Demo user', text, createdAt: new Date().toISOString() });
    return { ok: true };
  }

  async function apiGetStatementData(_token, workspaceId, fromDate, toDate, previousFromDate, previousToDate) {
    const from = clean(fromDate, 10) || '1900-01-01';
    const to = clean(toDate, 10) || '2100-01-01';
    if (!validDate(from) || !validDate(to) || from > to) throw new Error('Select a valid date range.');
    const hasPrevious = !!(previousFromDate && previousToDate);
    const prevFrom = hasPrevious ? clean(previousFromDate, 10) : '';
    const prevTo = hasPrevious ? clean(previousToDate, 10) : '';
    if (hasPrevious && (!validDate(prevFrom) || !validDate(prevTo) || prevFrom > prevTo)) throw new Error('Invalid previous-period date range.');
    const [accounts, entries, lines] = await Promise.all([all('accounts'), all('entries'), all('lines')]);
    const currentAccounts = accounts.filter(a => a.workspaceId === workspaceId && a.active !== false);
    const accountMap = new Map(currentAccounts.map(a => [a.id, { id: a.id, name: a.name, kind: a.kind, category1: a.category1 || '', category2: a.category2 || '', category3: a.category3 || '', personSubtype: a.personSubtype || '', partyName: a.partyName || '' }]));
    const entryMap = new Map(entries.filter(e => e.workspaceId === workspaceId && e.status !== 'DELETED').map(e => [e.id, e]));
    const currentLines = [], previousLines = [];
    lines.filter(l => l.workspaceId === workspaceId).forEach(line => {
      const entry = entryMap.get(line.entryId);
      const account = accountMap.get(line.accountId) || null;
      if (!entry || !account) return;
      if (entry.date >= from && entry.date <= to) currentLines.push({ entryId: line.entryId, date: entry.date, accountId: line.accountId, account, side: line.side, amount: Number(line.amount), description: line.description || '' });
      if (hasPrevious && entry.date >= prevFrom && entry.date <= prevTo) previousLines.push({ entryId: line.entryId, date: entry.date, accountId: line.accountId, account, side: line.side, amount: Number(line.amount), description: line.description || '' });
    });
    return { accounts: Array.from(accountMap.values()), lines: currentLines, previousLines };
  }

  const methods = {
    apiBootstrap, apiCreateWorkspace, apiGetWorkspaceData, apiCreateAccount, apiUpdateAccount,
    apiSaveEntry, apiGetEntryDetail, apiGetAccountHistory, apiAddComment, apiGetStatementData, apiUpdatePersonName
  };

  async function apiCall(name, ...args) {
    const method = methods[name];
    if (!method) throw new Error('This feature is not available in the browser-only demo: ' + name);
    return method(...args);
  }

  async function exportBackup() {
    const data = { format: 'HisaabBook browser backup', version: 1, exportedAt: new Date().toISOString() };
    for (const name of STORES) data[name] = await all(name);
    return data;
  }

  async function importBackup(data) {
    if (!data || data.format !== 'HisaabBook browser backup' || data.version !== 1) throw new Error('This is not a supported HisaabBook browser backup.');
    for (const name of STORES) {
      if (!Array.isArray(data[name])) throw new Error('The backup is missing a valid ' + name + ' list.');
      if (data[name].length > 50000) throw new Error('The backup contains too many ' + name + ' records.');
    }
    await replaceAll(data);
  }

  async function clearAllData() {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORES, 'readwrite');
      STORES.forEach(name => tx.objectStore(name).clear());
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error('Could not clear local data.'));
      tx.onabort = () => reject(tx.error || new Error('Clearing data was cancelled.'));
    });
  }

  window.HisaabDB = { apiCall, exportBackup, importBackup, clearAllData, ready: openDb };
})();
