'use strict';

const APP_KINDS = ['Asset','Cash and Bank','Liability','Person Account','Income','Expense'];
const PERSON_SUBTYPES = ['Debtor','Creditor','Payment payable','Payment receivable','Loan','Capital'];
const state = {
  profiles: [{email:'local-only@browser.invalid', name:localStorage.getItem('hisaabbook_demo_name') || 'Demo user'}],
  activeEmail: 'local-only@browser.invalid', token: 'LOCAL_BROWSER_ONLY', bootstrap: null, workspaceId: '', workspaceData: null,
  page: 'home', historyTab: 'entries', accountView: 'hierarchy', statementType: 'income', statementData: null,
  statementFrom: '', statementTo: '', statementKind: 'Expense', selectedAccountId: '', entryForm: null,
  detail: null, modal: '', toastTimer: null,
  statementRequestId: 0
};

function saveProfiles(){ /* Profile details stay in browser localStorage; books stay in IndexedDB. */ }
function callApi(name, ...args){
  if(!window.HisaabDB) return Promise.reject(new Error('Local database is not ready. Reload this page.'));
  return window.HisaabDB.apiCall(name, ...args);
}
function esc(value){ return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function fmtMoney(value){
  const currency = state.workspaceData && state.workspaceData.workspace ? state.workspaceData.workspace.currency : 'INR';
  try { return new Intl.NumberFormat('en-IN',{style:'currency',currency:currency,maximumFractionDigits:2}).format(Number(value||0)); }
  catch(e){ return currency+' '+Number(value||0).toFixed(2); }
}
function dateToday(){ const d=new Date(); return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'); }
function isValidIsoDate(value){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value||'')))return false;
  const [y,m,d]=String(value).split('-').map(Number);
  const date=new Date(Date.UTC(y,m-1,d));
  return date.getUTCFullYear()===y && date.getUTCMonth()===m-1 && date.getUTCDate()===d;
}
function shiftIsoDate(value,days){
  if(!isValidIsoDate(value))throw new Error('Invalid date.');
  const [y,m,d]=value.split('-').map(Number);
  const date=new Date(Date.UTC(y,m-1,d+Number(days||0)));
  return [date.getUTCFullYear(),String(date.getUTCMonth()+1).padStart(2,'0'),String(date.getUTCDate()).padStart(2,'0')].join('-');
}
function previousDateRange(from,to){
  if(!isValidIsoDate(from)||!isValidIsoDate(to)||from>to)throw new Error('Choose a valid date range.');
  const [fy,fm,fd]=from.split('-').map(Number),[ty,tm,td]=to.split('-').map(Number);
  const days=Math.round((Date.UTC(ty,tm-1,td)-Date.UTC(fy,fm-1,fd))/86400000)+1;
  return [shiftIsoDate(from,-days),shiftIsoDate(from,-1)];
}
function sumMoneyRows(rows,getter){
  return (Array.isArray(rows)?rows:[]).reduce((sum,row)=>sum+Math.round((Number(getter(row))||0)*100),0)/100;
}
function currentMonthStart(){return dateToday().slice(0,7)+'-01';}
function showToast(message,type){
  const root=document.getElementById('toast-root'); if(!root)return;
  const el=document.createElement('div'); el.className='toast '+(type||''); el.textContent=message; root.appendChild(el);
  setTimeout(()=>{el.style.opacity='0';el.style.transform='translateY(6px)';setTimeout(()=>el.remove(),250);},3800);
}
function showError(err){ showToast(err && err.message ? err.message : String(err),'error'); }
function setBusy(button,busy,label){ if(!button)return; if(busy){button.dataset.oldText=button.textContent;button.textContent=label||'Please wait…';button.disabled=true;}else{button.textContent=button.dataset.oldText||button.textContent;button.disabled=false;} }
function currentProfile(){ return state.profiles[0]; }
function workspace(){ return state.bootstrap && state.bootstrap.workspaces.find(w=>w.id===state.workspaceId); }
function canEdit(){ return !!state.workspaceData; }
function isOwner(){ return !!state.workspaceData; }


async function loadProfile(){
  renderLoading('Opening your books on this browser…');
  try{
    state.bootstrap = await callApi('apiBootstrap');
    const savedWorkspace = localStorage.getItem('hisaabbook_selected_workspace') || '';
    state.workspaceId = state.bootstrap.workspaces.some(w=>w.id===savedWorkspace) ? savedWorkspace :
      (state.bootstrap.workspaces[0] ? state.bootstrap.workspaces[0].id : '');
    if(state.workspaceId) await loadWorkspace(); else renderApp();
  }catch(err){
    const root=document.getElementById('app');
    if(root) root.innerHTML='<main class=main><div class="notice error">'+esc(err.message)+'</div><button class="primary-button" onclick="location.reload()">Reload</button></main>';
  }
}
async function loadWorkspace(){
  if(!state.workspaceId){state.workspaceData=null;renderApp();return;}
  try{ state.workspaceData=await callApi('apiGetWorkspaceData',state.token,state.workspaceId); state.statementRequestId++;state.statementData=null; }
  catch(err){showError(err);state.workspaceData=null;}
  renderApp();
}
function renderLoading(label){document.getElementById('app').innerHTML='<div class="loading-screen"><div class="brand-mark">₹</div><div class="loading-title">HisaabBook</div><div class="muted">'+esc(label||'Loading…')+'</div></div>';}
function renderAuth(){ if(state.bootstrap) renderApp(); else renderLoading('Opening local demo…'); }

function renderTopbar(){
  const workspaces=state.bootstrap.workspaces.map(w=>`<option value="${esc(w.id)}" ${w.id===state.workspaceId?'selected':''}>${esc(w.name)}</option>`).join('');
  const accounts=state.workspaceData ? state.workspaceData.accounts.map(a=>`<option value="${esc(a.id)}" ${a.id===state.selectedAccountId?'selected':''}>${esc(a.name)} · ${esc(a.kind)}</option>`).join('') : '';
  return `<header class="topbar"><div class="brand"><div class="brand-mark">₹</div><div><div class="brand-name">HisaabBook</div><div class="brand-sub">Browser demo · by Varenya</div></div></div>
    <div class="top-controls"><select class="top-select" aria-label="Workspace" onchange="switchWorkspace(this.value)"><option value="">Choose workspace</option>${workspaces}</select>${state.workspaceId?'<button class="small-button" onclick="openCreateWorkspace()">＋ Workspace</button>':''}
    ${state.workspaceData?`<select class="top-select" aria-label="Account filter" onchange="selectAccountContext(this.value)"><option value="">All accounts</option>${accounts}</select>`:''}
    <button class="user-chip" onclick="openProfileModal()">Local data & backup</button></div></header>`;
}
function renderApp(){
  if(!state.bootstrap){renderLoading('Opening your books on this browser…');return;}
  const top=renderTopbar();
  let content='';
  if(!state.workspaceId){content=renderNoWorkspace();}
  else if(!state.workspaceData){content='<main class="main"><div class="empty-state">Could not load this workspace. Select another workspace or reload.</div></main>';}
  else if(state.page==='home')content=renderHome();
  else if(state.page==='entry')content=renderNewEntry();
  else if(state.page==='account')content=renderNewAccount();
  else if(state.page==='history')content=renderHistory();
  else if(state.page==='entryDetail')content=renderEntryDetail();
  else if(state.page==='accountDetail')content=renderAccountDetail();
  else content=renderHome();
  document.getElementById('app').innerHTML=top+content+(state.modal?renderModal(): '');
}
function renderNoWorkspace(){
  return `<main class="main"><div class="workspace-empty"><div class="brand-mark">＋</div><h1 class="page-title">Start with a workspace</h1><p class="page-subtitle">Create a workspace for a household, project or personal set of books. Your data stays in this browser.</p>
    <div class="panel" style="text-align:left;margin-top:24px"><h3 class="panel-title">Create a workspace</h3><div class="form-grid" style="margin-top:14px"><div class="field"><label>Workspace name</label><input id="new-workspace-name" placeholder="e.g. Home accounts"></div><div class="field"><label>Currency</label><select id="new-workspace-currency"><option value="INR">INR — Indian Rupee</option><option value="USD">USD — US Dollar</option><option value="GBP">GBP — Pound Sterling</option><option value="EUR">EUR — Euro</option></select></div></div><div class="form-actions"><button class="primary-button" onclick="createWorkspace()">Create workspace</button></div></div>
    </div></main>`;
}
function renderHome(){
  const ws=workspace();
  return `<main class="main"><div class="page-heading"><div><div class="eyebrow">${esc(ws?ws.name:'Workspace')}</div><h1 class="page-title">Workspace overview</h1><p class="page-subtitle">Choose one of the three main actions to continue.</p></div><div class="workspace-tools"><span class="role-pill role-owner">LOCAL</span><button class="ghost-button" onclick="openProfileModal()">Data & backup</button></div></div>
    <div class="notice warn">Public demo: your entries and accounts are saved only in this browser on this device. Do not enter real or sensitive financial information. Use Data & backup to export a copy.</div>
    <div class="cards-grid">
      <button class="action-card" onclick="openNewEntry()" ${canEdit()?'':'disabled'}><div class="action-icon">＋</div><div><h3>New entry</h3><p>Record a transaction using journal lines with Dr. and Cr.</p></div></button>
      <button class="action-card" onclick="openNewAccount()" ${canEdit()?'':'disabled'}><div class="action-icon">▤</div><div><h3>New accounts</h3><p>Create ledger accounts and organize them into up to three category levels.</p></div></button>
      <button class="action-card" onclick="openHistory()"><div class="action-icon">↺</div><div><h3>History</h3><p>Review entries, current account balances and statements.</p></div></button>
    </div>
    <div class="panel" style="margin-top:18px"><div class="panel-header"><div><h3 class="panel-title">Workspace snapshot</h3><div class="panel-note">Current balances across this workspace</div></div><button class="small-button" onclick="openHistory('accounts')">View accounts</button></div><div class="metric-grid"><div class="metric"><div class="metric-label">Accounts</div><div class="metric-value">${state.workspaceData.accounts.length}</div></div><div class="metric"><div class="metric-label">Journal entries</div><div class="metric-value">${state.workspaceData.entries.length}</div></div><div class="metric"><div class="metric-label">Storage</div><div class="metric-value" style="font-size:17px">Browser only</div></div></div>
    ${state.workspaceData.entries.length?`<div class="list">${state.workspaceData.entries.slice(0,3).map(e=>entryRow(e)).join('')}</div>`:'<div class="empty-state">No journal entries yet.</div>'}</div>
  </main>`;
}
function entryRow(e){return `<button class="list-row" style="width:100%;border:0;background:transparent;text-align:left" onclick="viewEntry('${esc(e.id)}')"><div class="list-row-main"><div class="list-row-title">${esc(e.description||'Journal entry')} ${e.edited?'<span class="edited-pill">Edited</span>':''}</div><div class="list-row-sub">${esc(e.date)} · ${e.lineCount} lines</div></div><div class="list-row-end"><span class="muted">Details ›</span></div></button>`;}
async function switchWorkspace(id){state.workspaceId=id;localStorage.setItem('hisaabbook_selected_workspace',id||'');state.page='home';state.selectedAccountId='';state.workspaceData=null;if(id)await loadWorkspace();else renderApp();}
function selectAccountContext(id){state.selectedAccountId=id; if(id){showAccountDetail(id);}else{state.page='home';renderApp();}}
function openNewEntry(){if(!canEdit()){showToast('Your Viewer role cannot create journal entries.','error');return;}state.entryForm={date:dateToday(),description:'',lines:[blankLine(),blankLine()],entryId:''};state.page='entry';renderApp();}
function openNewAccount(){if(!canEdit()){showToast('Your Viewer role cannot create accounts.','error');return;}state.page='account';renderApp();}
function openHistory(tab){state.page='history';state.historyTab=tab||'entries';state.detail=null;renderApp();}
function blankLine(){return {kind:'',c1:'',c2:'',c3:'',accountId:'',side:'DR',amount:'',description:''};}

function renderNewEntry(){
  const f=state.entryForm||{date:dateToday(),description:'',lines:[blankLine(),blankLine()]};
  return `<main class="main"><div class="page-heading"><div><div class="eyebrow">${esc(workspace().name)}</div><h1 class="page-title">${f.entryId?'Edit journal entry':'New journal entry'}</h1><p class="page-subtitle">Every journal entry must have equal total debits and credits.</p></div><button class="ghost-button" onclick="goHome()">Cancel</button></div>
    <div class="panel"><div class="form-grid"><div class="field"><label for="entry-date">Entry date</label><input id="entry-date" type="date" value="${esc(f.date)}" onchange="state.entryForm.date=this.value"></div><div class="field"><label for="entry-description">Entry description (optional)</label><input id="entry-description" maxlength="500" placeholder="Brief note for this transaction" value="${esc(f.description)}" oninput="state.entryForm.description=this.value"></div></div>
    <div class="panel-header" style="margin-top:20px"><div><h3 class="panel-title">Journal lines</h3><div class="panel-note">Select kind and category path, then choose the account.</div></div><span class="small-muted">${f.lines.length} lines</span></div>
    ${f.lines.map((line,i)=>renderJournalLine(line,i)).join('')}
    <div class="form-actions" style="justify-content:space-between"><button class="ghost-button" onclick="addEntryLine()">＋ Add line</button><button class="primary-button" onclick="saveEntry(this)">${f.entryId?'Save changes':'Done · Save entry'}</button></div>
    <div id="entry-balance-preview" class="balance-preview"><span>Debit total <strong>${fmtMoney(sumLines('DR'))}</strong></span><span>Credit total <strong>${fmtMoney(sumLines('CR'))}</strong></span><span class="${isEntryBalanced()?'':'unbalanced'}">${isEntryBalanced()?'Balanced':'Difference '+fmtMoney(Math.abs(sumLines('DR')-sumLines('CR')))}</span></div>
    </div></main>`;
}
function getLineAccounts(line){return (state.workspaceData.accounts||[]).filter(a=>a.kind===line.kind);}
function uniqueVals(accounts,key){return [...new Set(accounts.map(a=>a[key]).filter(Boolean))].sort((a,b)=>a.localeCompare(b));}
function renderJournalLine(line,i){
  const accKind=getLineAccounts(line), lvl1=uniqueVals(accKind,'category1');
  const acc1=accKind.filter(a=>a.category1===line.c1),lvl2=uniqueVals(acc1,'category2');
  const acc2=acc1.filter(a=>a.category2===line.c2),lvl3=uniqueVals(acc2,'category3');
  const leaf=acc2.filter(a=>(a.category3||'')===(line.c3||''));
  const accounts=leaf;
  const hasCats=accKind.some(a=>a.category1);
  return `<section class="entry-line"><div class="entry-line-head"><div class="entry-line-title">LINE ${i+1}</div>${i>1?`<button class="small-button" onclick="removeEntryLine(${i})">Remove</button>`:''}</div>
    <div class="line-fields">
      <div class="field"><label>Account kind</label><select onchange="changeLine(${i},'kind',this.value)"><option value="">Select kind</option>${APP_KINDS.map(k=>`<option ${line.kind===k?'selected':''}>${esc(k)}</option>`).join('')}</select></div>
      <div class="field"><label>Category level 1</label><select ${!line.kind?'disabled':''} onchange="changeLine(${i},'c1',this.value)"><option value="">${hasCats?'Select level 1':'No category'}</option>${lvl1.map(v=>`<option value="${esc(v)}" ${line.c1===v?'selected':''}>${esc(v)}</option>`).join('')}</select></div>
      <div class="field"><label>Category level 2</label><select ${!line.c1?'disabled':''} onchange="changeLine(${i},'c2',this.value)"><option value="">Select level 2</option>${lvl2.map(v=>`<option value="${esc(v)}" ${line.c2===v?'selected':''}>${esc(v)}</option>`).join('')}</select></div>
      <div class="field"><label>Category level 3</label><select ${!line.c2?'disabled':''} onchange="changeLine(${i},'c3',this.value)"><option value="">Select level 3</option>${lvl3.map(v=>`<option value="${esc(v)}" ${line.c3===v?'selected':''}>${esc(v)}</option>`).join('')}</select></div>
      <div class="field"><label>Account</label><select ${!line.kind?'disabled':''} onchange="changeLine(${i},'accountId',this.value)"><option value="">Choose account</option>${accounts.map(a=>`<option value="${esc(a.id)}" ${line.accountId===a.id?'selected':''}>${esc(a.name)}</option>`).join('')}</select></div>
    </div>
    <div class="line-bottom"><div class="field"><label>Debit / Credit</label><div class="side-toggle"><button class="${line.side==='DR'?'active dr':''}" onclick="setLineSide(${i},'DR')" type="button">Dr.</button><button class="${line.side==='CR'?'active cr':''}" onclick="setLineSide(${i},'CR')" type="button">Cr.</button></div></div>
      <div class="field"><label>Amount</label><input type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(line.amount)}" oninput="changeLineValue(${i},'amount',this.value)"></div>
    </div><div class="field" style="margin-top:9px"><label>Description for this line (optional)</label><input maxlength="250" placeholder="Optional detail" value="${esc(line.description)}" oninput="changeLineValue(${i},'description',this.value)"></div>
  </section>`;
}
function changeLine(i,key,value){const l=state.entryForm.lines[i];l[key]=value;if(key==='kind'){l.c1='';l.c2='';l.c3='';l.accountId='';}if(key==='c1'){l.c2='';l.c3='';l.accountId='';}if(key==='c2'){l.c3='';l.accountId='';}if(key==='c3'){l.accountId='';}renderApp();}
function setLineSide(i,side){state.entryForm.lines[i].side=side;renderApp();}
function changeLineValue(i,key,value){state.entryForm.lines[i][key]=value;const el=document.getElementById('entry-balance-preview');if(el)el.innerHTML=`<span>Debit total <strong>${fmtMoney(sumLines('DR'))}</strong></span><span>Credit total <strong>${fmtMoney(sumLines('CR'))}</strong></span><span class="${isEntryBalanced()?'':'unbalanced'}">${isEntryBalanced()?'Balanced':'Difference '+fmtMoney(Math.abs(sumLines('DR')-sumLines('CR')))}</span>`;}
function addEntryLine(){if(state.entryForm.lines.length>=30){showToast('Maximum 30 lines per entry.','error');return;}state.entryForm.lines.push(blankLine());renderApp();}
function removeEntryLine(i){state.entryForm.lines.splice(i,1);renderApp();}
function sumLines(side){return Math.round(state.entryForm.lines.filter(l=>l.side===side).reduce((s,l)=>s+(Number(l.amount)||0),0)*100)/100;}
function isEntryBalanced(){return Math.abs(sumLines('DR')-sumLines('CR'))<0.005 && sumLines('DR')>0;}
async function saveEntry(button){
  const f=state.entryForm;const date=document.getElementById('entry-date').value;const desc=document.getElementById('entry-description').value;
  const payload={date:date,description:desc,entryId:f.entryId||'',lines:f.lines.map(l=>({accountId:l.accountId,side:l.side,amount:l.amount,description:l.description}))};
  const btn=button;setBusy(btn,true,'Saving…');
  try{await callApi('apiSaveEntry',state.token,state.workspaceId,payload);showToast('Journal entry saved.','success');await loadWorkspace();state.page='history';state.historyTab='entries';renderApp();}
  catch(err){showError(err);if(btn)setBusy(btn,false);}
}

function renderNewAccount(){
  return `<main class="main"><div class="page-heading"><div><div class="eyebrow">${esc(workspace().name)}</div><h1 class="page-title">New account</h1><p class="page-subtitle">Add the account details first, then organize it under a category hierarchy.</p></div><button class="ghost-button" onclick="goHome()">Cancel</button></div>
    <div class="panel">
      <div class="tabs" role="tablist" aria-label="New account sections">
        <button type="button" class="tab-button active" id="new-account-tab-details" role="tab" aria-selected="true" aria-controls="new-account-details-panel" onclick="setNewAccountTab('details')">Account details</button>
        <button type="button" class="tab-button" id="new-account-tab-category" role="tab" aria-selected="false" aria-controls="new-account-category-panel" onclick="setNewAccountTab('category')">Category creation</button>
      </div>
      <section id="new-account-details-panel" role="tabpanel" aria-labelledby="new-account-tab-details">
        <div class="form-grid">
          <div class="field"><label for="new-account-kind">Account kind</label><select id="new-account-kind" onchange="togglePersonAccountFields()"><option value="">Select a kind</option>${APP_KINDS.map(k=>`<option value="${esc(k)}">${esc(k)}</option>`).join('')}</select></div>
          <div class="field"><label for="new-account-name">Account name</label><input id="new-account-name" maxlength="100" placeholder="e.g. Bank account / Grocery"></div>
          <div class="field" id="person-subtype-field" style="display:none"><label for="new-person-subtype">Person account subtype</label><select id="new-person-subtype"><option value="">Choose subtype</option>${PERSON_SUBTYPES.map(s=>`<option>${esc(s)}</option>`).join('')}</select></div>
          <div class="field" id="party-name-field" style="display:none"><label for="new-party-name">Person / party name</label><input id="new-party-name" maxlength="100" placeholder="e.g. Supplier / family member"></div>
        </div>
        <div class="notice">Asset means non-person, non-cash assets; Liability means non-person liabilities. Use Person Account for debtors, creditors, payables, receivables, loans and capital. Use Cash and Bank for cash or bank ledgers.</div>
      </section>
      <section id="new-account-category-panel" role="tabpanel" aria-labelledby="new-account-tab-category" style="display:none">
        <div class="panel-header"><div><h3 class="panel-title">Create category path</h3><div class="panel-note">Add up to three levels to classify this account.</div></div></div>
        <div class="form-grid">
          <div class="field"><label for="new-cat-1">Category level 1</label><input id="new-cat-1" maxlength="60" placeholder="e.g. Essential"></div>
          <div class="field"><label for="new-cat-2">Category level 2</label><input id="new-cat-2" maxlength="60" placeholder="e.g. Grocery"></div>
          <div class="field"><label for="new-cat-3">Category level 3</label><input id="new-cat-3" maxlength="60" placeholder="e.g. Dairy"></div>
        </div>
        <div class="notice">Categories are optional. Fill them from level 1 onwards without skipping a level. For example: Essential › Grocery › Dairy. The category path will be saved with this account.</div>
      </section>
      <div class="form-actions"><button class="ghost-button" onclick="goHome()">Cancel</button><button class="primary-button" onclick="saveAccount()">Create account</button></div>
    </div></main>`;
}
function setNewAccountTab(tab){
  const category=tab==='category';
  const detailsPanel=document.getElementById('new-account-details-panel');
  const categoryPanel=document.getElementById('new-account-category-panel');
  const detailsTab=document.getElementById('new-account-tab-details');
  const categoryTab=document.getElementById('new-account-tab-category');
  if(!detailsPanel||!categoryPanel||!detailsTab||!categoryTab)return;
  detailsPanel.style.display=category?'none':'block';
  categoryPanel.style.display=category?'block':'none';
  detailsTab.classList.toggle('active',!category);
  categoryTab.classList.toggle('active',category);
  detailsTab.setAttribute('aria-selected',String(!category));
  categoryTab.setAttribute('aria-selected',String(category));
}
function togglePersonAccountFields(){const visible=document.getElementById('new-account-kind').value==='Person Account';document.getElementById('person-subtype-field').style.display=visible?'flex':'none';document.getElementById('party-name-field').style.display=visible?'flex':'none';}
async function saveAccount(){
  const data={kind:document.getElementById('new-account-kind').value,name:document.getElementById('new-account-name').value,categories:[document.getElementById('new-cat-1').value,document.getElementById('new-cat-2').value,document.getElementById('new-cat-3').value],personSubtype:document.getElementById('new-person-subtype').value,partyName:document.getElementById('new-party-name').value};
  try{await callApi('apiCreateAccount',state.token,state.workspaceId,data);showToast('Account created.','success');await loadWorkspace();state.page='history';state.historyTab='accounts';renderApp();}
  catch(err){showError(err);}
}
function goHome(){state.page='home';state.detail=null;renderApp();}

function renderHistory(){
  let body='';if(state.historyTab==='entries')body=renderEntriesHistory();else if(state.historyTab==='accounts')body=renderAccountsHistory();else body=renderStatements();
  return `<main class="main"><div class="page-heading"><div><div class="eyebrow">${esc(workspace().name)}</div><h1 class="page-title">History</h1><p class="page-subtitle">Entries, account balances and financial statements.</p></div><button class="ghost-button" onclick="goHome()">Back to workspace</button></div><div class="panel"><div class="tabs"><button class="tab-button ${state.historyTab==='entries'?'active':''}" onclick="setHistoryTab('entries')">Entries</button><button class="tab-button ${state.historyTab==='accounts'?'active':''}" onclick="setHistoryTab('accounts')">Accounts</button><button class="tab-button ${state.historyTab==='statements'?'active':''}" onclick="setHistoryTab('statements')">Statements</button></div>${body}</div></main>`;
}
function setHistoryTab(tab){state.historyTab=tab;renderApp();}
function renderEntriesHistory(){
  const entries=state.workspaceData.entries;
  if(!entries.length)return '<div class="empty-state">No entries recorded yet.</div>';
  return `<div class="filter-row"><div class="field"><label>Filter by account</label><select onchange="filterEntriesByAccount(this.value)"><option value="">All accounts</option>${state.workspaceData.accounts.map(a=>`<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select></div></div><div class="list" id="entry-list">${entries.map(entryRow).join('')}</div>`;
}
function filterEntriesByAccount(accountId){
  if(!accountId){document.getElementById('entry-list').innerHTML=state.workspaceData.entries.map(entryRow).join('');return;}
  const list=document.getElementById('entry-list');list.innerHTML='<div class="empty-state">Loading matching entries…</div>';
  callApi('apiGetAccountHistory',state.token,state.workspaceId,accountId).then(result=>{const ids=[...new Set(result.lines.map(l=>l.entryId))];const rows=state.workspaceData.entries.filter(e=>ids.includes(e.id));list.innerHTML=rows.length?rows.map(entryRow).join(''):'<div class="empty-state">No entries found for this account.</div>';}).catch(showError);
}
function renderAccountTreeNode(node){
  const childHtml=[...node.children.values()].sort((a,b)=>a.name.localeCompare(b.name)).map(renderAccountTreeNode).join('');
  const accountHtml=node.accounts.slice().sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''))).map(a=>{
    const rawBalance=Number(a.balance);
    const balance=Number.isFinite(rawBalance)?rawBalance:0;
    const balanceSide=Math.abs(balance)<0.005?'Zero balance':(balance>0?'Dr balance':'Cr balance');
    const meta=[a.kind==='Cash and Bank'?'Cash and Bank':'',a.personSubtype||'',a.partyName||''].filter(Boolean).join(' · ');
    return `<button class="account-tree-account" type="button" onclick="showAccountDetail('${esc(a.id)}')"><span class="account-tree-account-main"><strong>${esc(a.name)}</strong>${meta?`<small>${esc(meta)}</small>`:''}</span><span class="account-tree-balance"><strong>${fmtMoney(Math.abs(balance))}</strong><small>${balanceSide}</small></span></button>`;
  }).join('');
  return `<div class="account-tree-node account-tree-level-${node.level}"><div class="account-tree-category"><span class="account-tree-level-tag">L${node.level}</span><strong>${esc(node.name)}</strong></div>${childHtml}${accountHtml}</div>`;
}
function renderAccountsHistory(){
  const accounts=Array.isArray(state.workspaceData.accounts)?state.workspaceData.accounts:[];
  const groups=[
    {title:'Asset',kinds:['Asset','Cash and Bank']},
    {title:'Liability',kinds:['Liability']},
    {title:'Person Account',kinds:['Person Account']},
    {title:'Income',kinds:['Income']},
    {title:'Expense',kinds:['Expense']}
  ];
  const sections=groups.map(group=>{
    const groupAccounts=accounts.filter(a=>group.kinds.includes(a.kind));
    const root={name:'',level:0,children:new Map(),accounts:[]};
    groupAccounts.forEach(account=>{
      const c1=String(account.category1||'').trim();
      const c2=String(account.category2||'').trim();
      const c3=String(account.category3||'').trim();
      const hasAnyCategory=!!(c1||c2||c3);
      const path=hasAnyCategory?[c1||'Uncategorised']:[ 'Uncategorised' ];
      if(c2||c3)path.push(c2||'Uncategorised');
      if(c3)path.push(c3);
      let parent=root;
      path.forEach((label,index)=>{
        if(!parent.children.has(label))parent.children.set(label,{name:label,level:index+1,children:new Map(),accounts:[]});
        parent=parent.children.get(label);
      });
      parent.accounts.push(account);
    });
    const tree=[...root.children.values()].sort((a,b)=>a.name.localeCompare(b.name)).map(renderAccountTreeNode).join('');
    return `<section class="account-kind-section"><div class="account-kind-heading"><h3>${group.title}</h3><span>${groupAccounts.length} ${groupAccounts.length===1?'account':'accounts'}</span></div>${tree||'<div class="account-kind-empty">No accounts in this kind.</div>'}</section>`;
  }).join('');
  return `<div class="account-list-toolbar"><div><strong>Account list</strong><div class="small-muted">Kind → Level 1 → Level 2 → Level 3 → Account · Current balances</div></div>${canEdit()?'<button class="primary-button" onclick="openNewAccount()">＋ New account</button>':''}</div><div class="account-kind-list">${sections}</div>`;
}
async function showAccountDetail(id){
  state.selectedAccountId=id;state.page='accountDetail';state.detail=null;renderApp();
  try{state.detail=await callApi('apiGetAccountHistory',state.token,state.workspaceId,id);renderApp();}catch(err){showError(err);state.page='history';renderApp();}
}
function renderAccountDetail(){
  if(!state.detail)return `<main class="main"><div class="empty-state">Loading account history…</div></main>`;
  const d=state.detail;
  return `<main class="main"><div class="page-heading"><div><div class="eyebrow">${esc(d.account.kind)} · ${esc(d.account.category||'Uncategorised')}</div><h1 class="page-title">${esc(d.account.name)}</h1><p class="page-subtitle">Every journal line posted to this account.</p></div><div class="workspace-tools">${canEdit()?'<button class="primary-button" onclick="openEditAccount()">Edit account</button>':''}<button class="ghost-button" onclick="openHistory('accounts')">Back to accounts</button></div></div><div class="panel"><div class="list">${d.lines.length?d.lines.map(l=>`<button class="list-row" style="width:100%;border:0;background:transparent;text-align:left" onclick="viewEntry('${esc(l.entryId)}')"><div class="list-row-main"><div class="list-row-title">${esc(l.description||'Journal entry')}</div><div class="list-row-sub">${esc(l.date)}</div></div><div class="list-row-end"><strong class="${l.side==='DR'?'amount-dr':'amount-cr'}">${l.side} ${fmtMoney(l.amount)}</strong></div></button>`).join(''):'<div class="empty-state">No journal lines for this account yet.</div>'}</div></div></main>`;
}

async function viewEntry(id){
  state.page='entryDetail';state.detail=null;renderApp();
  try{state.detail=await callApi('apiGetEntryDetail',state.token,state.workspaceId,id);renderApp();}catch(err){showError(err);state.page='history';state.historyTab='entries';renderApp();}
}
function renderEntryDetail(){
  if(!state.detail)return `<main class="main"><div class="empty-state">Loading entry details…</div></main>`;
  const d=state.detail;const debit=d.lines.filter(l=>l.side==='DR').reduce((s,l)=>s+l.amount,0);const credit=d.lines.filter(l=>l.side==='CR').reduce((s,l)=>s+l.amount,0);
  return `<main class="main"><div class="page-heading"><div><div class="eyebrow">Journal entry · ${esc(d.date)}</div><h1 class="page-title">${esc(d.description||'Journal entry')}</h1><p class="page-subtitle">Complete entry details ${d.edited?'<span class="edited-pill">Edited</span>':''}</p></div><button class="ghost-button" onclick="openHistory('entries')">Back to entries</button></div>
    <div class="panel"><div class="panel-header"><h3 class="panel-title">Journal lines</h3>${d.canEdit?'<button class="small-button" onclick="editCurrentEntry()">Edit entry</button>':''}</div>
      ${d.lines.map(l=>`<div class="detail-line"><div><strong>${esc(l.accountName)}</strong><div class="small-muted">${esc(l.kind)} · ${esc(l.category||'No category')}${l.description?' · '+esc(l.description):''}</div></div><div class="${l.side==='DR'?'amount-dr':'amount-cr'}"><strong>${l.side}</strong></div><div style="text-align:right;font-variant-numeric:tabular-nums">${fmtMoney(l.amount)}</div></div>`).join('')}
      <div class="balance-preview"><span>Debit <strong>${fmtMoney(debit)}</strong></span><span>Credit <strong>${fmtMoney(credit)}</strong></span></div>
    </div><div class="panel"><h3 class="panel-title">Comments</h3><div>${d.comments.length?d.comments.map(c=>`<div class="comment"><div class="comment-author">${esc(c.name)}</div><div class="comment-text">${esc(c.text)}</div><div class="comment-date">${esc(c.date)}</div></div>`).join(''):'<div class="small-muted" style="margin-top:10px">No comments yet.</div>'}</div><div class="comment-input-row"><textarea id="entry-comment" placeholder="Add a comment…" maxlength="1000"></textarea><button class="primary-button" onclick="addComment('${esc(d.id)}')">Comment</button></div></div>
    </main>`;
}
async function addComment(id){const text=document.getElementById('entry-comment').value.trim();try{await callApi('apiAddComment',state.token,state.workspaceId,id,text);state.detail=await callApi('apiGetEntryDetail',state.token,state.workspaceId,id);renderApp();showToast('Comment added.','success');}catch(err){showError(err);}}
function editCurrentEntry(){
  if(!state.detail||!state.detail.canEdit)return;
  const d=state.detail;
  state.entryForm={entryId:d.id,date:d.date,description:d.description||'',lines:d.lines.map(l=>{const a=state.workspaceData.accounts.find(x=>x.id===l.accountId);return {kind:a?a.kind:l.kind,c1:a?a.category1:'',c2:a?a.category2:'',c3:a?a.category3:'',accountId:l.accountId,side:l.side,amount:String(l.amount),description:l.description||''};})};
  if(state.entryForm.lines.length<2)while(state.entryForm.lines.length<2)state.entryForm.lines.push(blankLine());
  state.page='entry';renderApp();
}

function renderStatements(){
  const tabs=[['balance','Balance sheet'],['income','Income–expense'],['nonperson','Trial balance · Non-person'],['person','Trial balance · Person']];
  const income=state.statementType==='income';
  return `<div class="tabs" style="border:0;margin-bottom:10px;flex-wrap:wrap">${tabs.map(([id,label])=>`<button class="tab-button ${state.statementType===id?'active':''}" onclick="selectStatement('${id}')">${label}</button>`).join('')}</div>
    <div class="filter-row">${income?`<div class="field"><label for="statement-from">From</label><input id="statement-from" type="date" min="1900-01-01" value="${esc(state.statementFrom||currentMonthStart())}"></div>`:''}<div class="field"><label for="statement-to">${income?'To':'As at date'}</label><input id="statement-to" type="date" min="1900-01-01" value="${esc(state.statementTo||dateToday())}"></div><button class="primary-button" onclick="loadStatement()">Generate</button></div>
    <div id="statement-output">${renderStatementOutput()}</div>`;
}
function selectStatement(type){state.statementRequestId++;state.statementType=type;state.statementData=null;renderApp();}
function renderStatementOutput(){
  if(!state.statementData)return `<div class="empty-state">${state.statementType==='income'?'Choose a date range':'Choose an as-at date'} and select Generate to view this statement.</div>`;
  const data=state.statementData;
  if(state.statementType==='income')return renderIncomeStatement(data);
  if(state.statementType==='balance')return renderBalanceSheet(data);
  if(state.statementType==='nonperson')return renderTrialBalance(data.current,false);
  return renderTrialBalance(data.current,true);
}
async function loadStatement(){
  const requestId=++state.statementRequestId;
  const requestedType=state.statementType,requestedWorkspace=state.workspaceId;
  const to=document.getElementById('statement-to')?.value||'';
  const from=requestedType==='income'?(document.getElementById('statement-from')?.value||''):'1900-01-01';
  if(!isValidIsoDate(to)||!isValidIsoDate(from)||from>to){showToast('Choose a valid date range.','error');return;}
  state.statementFrom=from;state.statementTo=to;
  const out=document.getElementById('statement-output');if(!out)return;
  out.innerHTML='<div class="empty-state">Calculating statement…</div>';
  try{
    let previousRange=null;
    if(requestedType==='income')previousRange=previousDateRange(from,to);
    const result=await callApi('apiGetStatementData',state.token,state.workspaceId,from,to,...(previousRange||[]));
    if(requestId!==state.statementRequestId||requestedType!==state.statementType||requestedWorkspace!==state.workspaceId)return;
    const current={accounts:result.accounts||[],lines:result.lines||[]};
    const previous=previousRange?{accounts:result.accounts||[],lines:result.previousLines||[]}:null;
    state.statementData={current:current,previous:previous,asAt:to,from:from,to:to,previousFrom:previousRange?previousRange[0]:'',previousTo:previousRange?previousRange[1]:''};
    const currentOutput=document.getElementById('statement-output');
    if(currentOutput)currentOutput.innerHTML=renderStatementOutput();
  }catch(err){if(requestId===state.statementRequestId&&requestedWorkspace===state.workspaceId)out.innerHTML=`<div class="notice error">${esc(err.message||String(err))}</div>`;}
}
function isoDate(d){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
function accountBalances(data){
  const map=Object.create(null);
  const lines=Array.isArray(data&&data.lines)?data.lines:[];
  const accounts=new Map((Array.isArray(data&&data.accounts)?data.accounts:[]).map(a=>[String(a.id),a]));
  lines.forEach(line=>{
    if(!line)return;
    const id=String(line.accountId||(line.account&&line.account.id)||'');
    const account=line.account||accounts.get(id);
    const amount=Number(line.amount);
    const side=String(line.side||'').toUpperCase();
    if(!id||!account||!Number.isFinite(amount)||amount<=0||(side!=='DR'&&side!=='CR'))return;
    const row=map[id]||(map[id]={account:account,netCents:0,drCents:0,crCents:0});
    const cents=Math.round(amount*100);
    if(side==='DR'){row.netCents+=cents;row.drCents+=cents;}else{row.netCents-=cents;row.crCents+=cents;}
  });
  return Object.values(map).map(row=>({account:row.account,netCents:row.netCents,drCents:row.drCents,crCents:row.crCents,net:row.netCents/100,dr:row.drCents/100,cr:row.crCents/100}));
}
function totalByKind(data,kind){return sumMoneyRows(accountBalances(data).filter(x=>x.account.kind===kind),x=>kind==='Income'?-x.net:x.net);}
function getIncomeExpenseAccountRows(data,kind){
  const currentBalances=accountBalances(data&&data.current?data.current:{lines:[]}).filter(x=>x.account.kind===kind);
  const previousBalances=accountBalances(data&&data.previous?data.previous:{lines:[]}).filter(x=>x.account.kind===kind);
  const previousMap=new Map(previousBalances.map(x=>[String(x.account.id),kind==='Expense'?x.net:-x.net]));
  const accountRows=currentBalances.map(x=>({account:x.account,value:kind==='Expense'?x.net:-x.net,previous:previousMap.get(String(x.account.id))||0}));
  const seen=new Set(accountRows.map(r=>String(r.account.id)));
  previousBalances.forEach(x=>{if(!seen.has(String(x.account.id)))accountRows.push({account:x.account,value:0,previous:kind==='Expense'?x.net:-x.net});});
  return accountRows.sort((a,b)=>(a.account.category1||'').localeCompare(b.account.category1||'')||(a.account.category2||'').localeCompare(b.account.category2||'')||(a.account.category3||'').localeCompare(b.account.category3||'')||(a.account.name||'').localeCompare(b.account.name||''));
}
function signedMoney(value){const n=Math.round((Number(value)||0)*100)/100;return (n>0?'+':n<0?'−':'')+fmtMoney(Math.abs(n));}
function signedPercent(value){const n=Number(value);return (n>0?'+':'')+(Number.isFinite(n)?n:0).toFixed(1)+'%';}
function renderComparisonRows(accountRows,kind){
  const total=sumMoneyRows(accountRows,r=>r.value);
  const tree={label:kind,level:0,value:0,previous:0,children:[]};
  function getChild(parent,label,level,isAccount,account){
    let node=parent.children.find(n=>n.label===label&&n.isAccount===!!isAccount&&(!isAccount||n.accountId===account.id));
    if(!node){node={label,level,value:0,previous:0,children:[],isAccount:!!isAccount,accountId:isAccount?account.id:null};parent.children.push(node);}
    return node;
  }
  accountRows.forEach(row=>{
    const path=[row.account.category1,row.account.category2,row.account.category3].map(v=>String(v||'').trim()).filter(Boolean);
    if(!path.length)path.push('Uncategorised');
    let parent=tree;
    path.forEach((label,index)=>{parent=getChild(parent,label,index+1,false,null);parent.value+=row.value;parent.previous+=row.previous;});
    const leaf=getChild(parent,row.account.name||'Unnamed account',path.length+1,true,row.account);
    leaf.value+=row.value;leaf.previous+=row.previous;tree.value+=row.value;tree.previous+=row.previous;
  });
  function metrics(node){
    const delta=node.value-node.previous;
    const ofTotal=Math.abs(total)>0.000001?delta/Math.abs(total)*100:null;
    const ofPrevious=Math.abs(node.previous)>0.000001?delta/Math.abs(node.previous)*100:null;
    return `<td class="num category-change-amount">${signedMoney(delta)}</td><td class="num">${ofTotal===null?'—':signedPercent(ofTotal)}</td><td class="num">${ofPrevious===null?(Math.abs(node.value)>0.000001?'New':'—'):signedPercent(ofPrevious)}</td>`;
  }
  function renderNode(node){
    const depth=node.level,cls=node.isAccount?'category-account':'category-group';
    const suffix=node.isAccount?' (acc)':` (lev ${depth})`;
    const children=node.children.slice().sort((a,b)=>Math.abs(b.value-b.previous)-Math.abs(a.value-a.previous)||a.label.localeCompare(b.label));
    return `<tr class="${cls}"><td><span class="category-tree-label" style="--tree-depth:${depth}">${node.isAccount?'↳ ':''}${esc(node.label+suffix)}</span></td>${metrics(node)}</tr>`+children.map(renderNode).join('');
  }
  const rootLabel=`${kind} (type)`;
  const children=tree.children.slice().sort((a,b)=>Math.abs(b.value-b.previous)-Math.abs(a.value-a.previous)||a.label.localeCompare(b.label));
  return `<tr class="category-root"><td><strong>${esc(rootLabel)}</strong></td>${metrics(tree)}</tr>`+children.map(renderNode).join('');
}
function renderIncomeStatement(data){
  const kind=state.statementKind==='Income'?'Income':'Expense';
  const accountRows=getIncomeExpenseAccountRows(data,kind);
  const total=sumMoneyRows(accountRows,r=>r.value),prevTotal=sumMoneyRows(accountRows,r=>r.previous);
  const totalChange=total-prevTotal;
  const totalChangePct=Math.abs(prevTotal)>0.000001?signedPercent(totalChange/Math.abs(prevTotal)*100):(Math.abs(total)>0.000001?'New':'—');
  const table=renderComparisonRows(accountRows,kind);
  const period=data.from&&data.to?`Period ${esc(data.from)} to ${esc(data.to)}`:'';
  return `<div class="metric-grid"><div class="metric"><div class="metric-label">${kind} total · current period</div><div class="metric-value">${fmtMoney(total)}</div></div><div class="metric"><div class="metric-label">Previous period</div><div class="metric-value">${fmtMoney(prevTotal)}</div></div><div class="metric"><div class="metric-label">Change</div><div class="metric-value" style="font-size:17px">${signedMoney(totalChange)} · ${totalChangePct}</div></div></div>
    <div class="filter-row"><div class="field"><label>Show</label><select onchange="state.statementKind=this.value;document.getElementById('statement-output').innerHTML=renderIncomeStatement(state.statementData)"><option value="Expense" ${kind==='Expense'?'selected':''}>Expense</option><option value="Income" ${kind==='Income'?'selected':''}>Income</option></select></div><span class="small-muted">${period}. The comparison period is the immediately preceding period of equal length.</span></div>
    <div class="statement-grid"><div><div class="ring-wrap">${renderHierarchyRings(accountRows.filter(r=>r.value>0.0001),kind)}</div><div class="small-muted">The chart displays positive account balances. Reversed balances remain visible in the comparison list.</div></div>
    <div><div class="panel-note" style="margin-bottom:8px">Category-wise change comparison · ${esc(kind)}</div><div class="table-wrap"><table class="data-table category-comparison"><thead><tr><th>Category / account</th><th class="num">Change (±)</th><th class="num">Change / total</th><th class="num">Change / previous</th></tr></thead><tbody>${accountRows.length?table:'<tr><td colspan="4">No income or expense entries in either period.</td></tr>'}</tbody></table></div><div class="small-muted" style="margin-top:7px">Change = current period − previous period. Change / total = change as a share of the current-period total. Change / previous = percentage change against the previous-period amount.</div></div></div>`;
}
function renderHierarchyRings(rows,kind){
  const validRows=(Array.isArray(rows)?rows:[]).filter(r=>r&&r.account&&Number.isFinite(Number(r.value))&&Number(r.value)>0);
  if(!validRows.length)return '<div class="small-muted">No chart data</div>';
  const kindLabel=String(kind||'Income / expense').trim()||'Income / expense';
  const typeLabel=kindLabel+' (type)';
  const root={label:'',level:0,value:0,path:[],children:[],childrenMap:new Map(),isAccount:false};
  function cleanLabel(value,fallback){const label=String(value===undefined||value===null?'':value).trim();return label||fallback;}
  const typeNode={label:typeLabel,level:1,value:0,path:[typeLabel],children:[],childrenMap:new Map(),isAccount:false,isType:true};
  root.children.push(typeNode);
  validRows.forEach(row=>{
    const account=row.account,value=Math.round(Number(row.value)*100)/100;
    const labels=[cleanLabel(account.category1,'Uncategorised'),cleanLabel(account.category2,'Uncategorised'),cleanLabel(account.category3,'Uncategorised'),cleanLabel(account.name,'Unnamed account')];
    root.value+=value;typeNode.value+=value;
    let parent=typeNode;
    labels.forEach((label,index)=>{
      const level=index+2,isAccount=level===5;
      const identity=isAccount?String(account.id||account.name||label):label;
      const key=(isAccount?'account:':'category:')+identity;
      let node=parent.childrenMap.get(key);
      if(!node){node={label,level,value:0,path:parent.path.concat(label),children:[],childrenMap:new Map(),isAccount};parent.childrenMap.set(key,node);parent.children.push(node);}
      node.value+=value;parent=node;
    });
  });
  if(!(root.value>0)||!Number.isFinite(root.value))return '<div class="small-muted">No chart data</div>';
  const cx=150,cy=115,outerRadii=[28,46,64,82,100],innerRadii=[12,30,48,66,84],parts=[];
  function hashText(value){let hash=2166136261;const str=String(value);for(let i=0;i<str.length;i++){hash^=str.charCodeAt(i);hash=Math.imul(hash,16777619);}return hash>>>0;}
  function sliceColor(node){
    if(node.isType)return `hsl(${hashText(kindLabel)%360},22%,75%)`;
    const rootCategory=node.path[1]||'Uncategorised',baseHue=hashText(rootCategory)%360;
    const detailHue=(hashText(node.path.join(' › '))%25)-12,hue=(baseHue+detailHue+360)%360;
    const lightness=[75,64,55,47,59][node.level-1];
    return `hsl(${hue},58%,${lightness}%)`;
  }
  function numberPoint(point){return `${point.x.toFixed(3)} ${point.y.toFixed(3)}`;}
  function annularPath(startAngle,endAngle,outerRadius,innerRadius){
    const span=endAngle-startAngle;if(!(span>0)||!Number.isFinite(span))return '';
    const startOuter=polar(cx,cy,outerRadius,startAngle),endOuter=polar(cx,cy,outerRadius,endAngle);
    const startInner=polar(cx,cy,innerRadius,startAngle),endInner=polar(cx,cy,innerRadius,endAngle);
    if(span>=Math.PI*2-1e-7){
      const outerMid=polar(cx,cy,outerRadius,startAngle+Math.PI),innerMid=polar(cx,cy,innerRadius,endAngle-Math.PI);
      return `M ${numberPoint(startOuter)} A ${outerRadius} ${outerRadius} 0 0 1 ${numberPoint(outerMid)} A ${outerRadius} ${outerRadius} 0 0 1 ${numberPoint(endOuter)} L ${numberPoint(endInner)} A ${innerRadius} ${innerRadius} 0 0 0 ${numberPoint(innerMid)} A ${innerRadius} ${innerRadius} 0 0 0 ${numberPoint(startInner)} Z`;
    }
    const largeArc=span>Math.PI?1:0;
    return `M ${numberPoint(startOuter)} A ${outerRadius} ${outerRadius} 0 ${largeArc} 1 ${numberPoint(endOuter)} L ${numberPoint(endInner)} A ${innerRadius} ${innerRadius} 0 ${largeArc} 0 ${numberPoint(startInner)} Z`;
  }
  function addSlices(parent,startAngle,endAngle){
    const children=parent.children.slice().sort((a,b)=>b.value-a.value||a.label.localeCompare(b.label));
    let cursor=startAngle;
    children.forEach((node,index)=>{
      const childEnd=index===children.length-1?endAngle:cursor+(node.value/parent.value)*(endAngle-startAngle);
      const outer=outerRadii[node.level-1],inner=innerRadii[node.level-1];
      const d=annularPath(cursor,childEnd,outer,inner);
      if(d){
        const percent=node.value/root.value*100;
        const title=node.isType?node.label:(node.isAccount?`Account: ${node.label}`:`Category level ${node.level-1}: ${node.label}`);
        const pathText=node.path.join(' › '),shareText=percent.toFixed(1)+'%',valueText=fmtMoney(node.value);
        const accessible=`${title}. ${pathText}. ${valueText}. ${shareText} of ${kindLabel} total.`;
        parts.push(`<path class="ring-slice" d="${d}" fill="${sliceColor(node)}" stroke="#fff" stroke-width="1.25" tabindex="0" role="button" aria-label="${esc(accessible)}" data-ring-title="${esc(title)}" data-ring-path="${esc(pathText)}" data-ring-value="${esc(valueText)}" data-ring-share="${esc(shareText)}" data-ring-kind="${esc(kindLabel)}" onmouseenter="showRingDetail(this)" onfocus="showRingDetail(this)" onclick="showRingDetail(this)" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();showRingDetail(this)}"><title>${esc(accessible)}</title></path>`);
        if(node.children.length)addSlices(node,cursor,childEnd);
      }
      cursor=childEnd;
    });
  }
  addSlices(root,-Math.PI/2,Math.PI*1.5);
  const aria=`${kindLabel} breakdown: inner to outer rings show type, category level one, category level two, category level three, and individual accounts`;
  const svg=`<svg class="ring-chart" viewBox="0 0 300 230" role="group" aria-label="${esc(aria)}"><desc>Inner to outer: type, category levels one to three, then accounts. Hover, focus, or select a segment for its name, hierarchy, amount, and share.</desc>${parts.join('')}<circle cx="150" cy="115" r="10.5" fill="#f4f6f8" stroke="#dfe5ea" stroke-width=".8"/><text x="150" y="113" text-anchor="middle" font-size="6.5" font-weight="700" fill="#65717d">${esc(kindLabel.toUpperCase().slice(0,9))}</text><text x="150" y="121" text-anchor="middle" font-size="5.5" fill="#65717d">BREAKDOWN</text></svg>`;
  return `${svg}<div id="ring-chart-detail" class="ring-chart-detail" aria-live="polite"><strong>Explore the ring</strong><span>Inner → outer: ${esc(typeLabel)}, category level 1, category level 2, category level 3, then individual accounts. Hover, focus, or tap a segment to see its details.</span></div>`;
}
function showRingDetail(segment){
  if(!segment)return;
  const detail=document.getElementById('ring-chart-detail');if(!detail)return;
  const svg=segment.ownerSVGElement;
  if(svg)svg.querySelectorAll('.ring-slice.is-active').forEach(path=>path.classList.remove('is-active'));
  segment.classList.add('is-active');
  const title=segment.getAttribute('data-ring-title')||'Category / account';
  const path=segment.getAttribute('data-ring-path')||'',value=segment.getAttribute('data-ring-value')||'';
  const share=segment.getAttribute('data-ring-share')||'',kind=segment.getAttribute('data-ring-kind')||'total';
  detail.innerHTML=`<strong>${esc(title)}</strong><span>${esc(path)}</span><div class="ring-chart-detail-meta"><b>${esc(value)}</b><span>${esc(share)} of ${esc(kind)} total</span></div>`;
}
function polar(cx,cy,r,a){return {x:cx+r*Math.cos(a),y:cy+r*Math.sin(a)};}
function renderTrialBalance(data,personOnly){
  const allRows=accountBalances(data);
  const rows=allRows.filter(x=>{
    const kind=x.account.kind;
    const inScope=personOnly
      ? kind==='Person Account'
      : ['Asset','Cash and Bank','Liability'].includes(kind);
    return inScope&&Math.abs(x.netCents)>0;
  });
  const totalDr=sumMoneyRows(rows,x=>Math.max(0,x.net)),totalCr=sumMoneyRows(rows,x=>Math.max(0,-x.net));
  const difference=Math.abs(Math.round((totalDr-totalCr)*100)/100);
  const allDr=sumMoneyRows(allRows,x=>Math.max(0,x.net)),allCr=sumMoneyRows(allRows,x=>Math.max(0,-x.net));
  const overallDifference=Math.abs(Math.round((allDr-allCr)*100)/100);
  const overallCheck=`<div class="notice ${overallDifference<0.01?'success':'warn'}">All-account trial-balance check (including Asset, Cash and Bank, Liability, Person Account, Income and Expense): Debit ${fmtMoney(allDr)} · Credit ${fmtMoney(allCr)} · Difference ${fmtMoney(overallDifference)}</div>`;
  const scopeNotice=personOnly
    ? 'Person view: includes Person Account ledgers only. This section may not balance on its own.'
    : 'Non-person view: includes Asset, Cash and Bank, and Liability accounts only. Income and Expense accounts are excluded from this view. This section may not balance on its own.';
  return `${overallCheck}<div class="notice">${scopeNotice} The all-account check above still includes every account kind.</div><div class="metric-grid"><div class="metric"><div class="metric-label">Debit balances</div><div class="metric-value">${fmtMoney(totalDr)}</div></div><div class="metric"><div class="metric-label">Credit balances</div><div class="metric-value">${fmtMoney(totalCr)}</div></div><div class="metric"><div class="metric-label">Difference</div><div class="metric-value">${fmtMoney(difference)}</div></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Account</th><th>Kind</th><th class="num">Debit</th><th class="num">Credit</th></tr></thead><tbody>${rows.map(x=>`<tr><td>${esc(x.account.name)}<div class="hierarchy">${esc([x.account.category1,x.account.category2,x.account.category3].filter(Boolean).join(' › '))}</div></td><td>${esc(x.account.kind)}</td><td class="num">${x.net>0?fmtMoney(x.net):'—'}</td><td class="num">${x.net<0?fmtMoney(-x.net):'—'}</td></tr>`).join('')||'<tr><td colspan="4">No balances as at this date.</td></tr>'}</tbody><tfoot><tr><th colspan="2">Total</th><th class="num">${fmtMoney(totalDr)}</th><th class="num">${fmtMoney(totalCr)}</th></tr></tfoot></table></div>`;
}
function renderBalanceSheet(data){
  const rows=accountBalances(data.current);
  const nonPersonAssets=[],cash=[],cashOverdraft=[],personAssets=[],nonPersonLiabilities=[],personLiabilities=[],capital=[];
  let incomeCents=0,expenseCents=0;
  rows.forEach(x=>{
    const a=x.account;
    if(a.kind==='Asset' && Math.abs(x.net)>0.0001) nonPersonAssets.push({name:a.name,value:x.net});
    else if(a.kind==='Cash and Bank' && x.netCents>0) cash.push({name:a.name,value:x.net});
    else if(a.kind==='Cash and Bank' && x.netCents<0) cashOverdraft.push({name:a.name,value:-x.net});
    else if(a.kind==='Liability' && Math.abs(x.net)>0.0001) nonPersonLiabilities.push({name:a.name,value:-x.net});
    else if(a.kind==='Person Account'){
      const name=a.partyName||a.name;
      if(a.personSubtype==='Capital' && Math.abs(x.net)>0.0001) capital.push({name:name,value:-x.net});
      else if(x.net>0.0001) personAssets.push({name:name+' · '+a.personSubtype,value:x.net});
      else if(x.net< -0.0001) personLiabilities.push({name:name+' · '+a.personSubtype,value:-x.net});
    }else if(a.kind==='Income') incomeCents-=x.netCents;
    else if(a.kind==='Expense') expenseCents+=x.netCents;
  });
  const income=incomeCents/100,expense=expenseCents/100;
  const totalNonPersonAssets=sumMoneyRows(nonPersonAssets,x=>x.value);
  const totalCash=sumMoneyRows(cash,x=>x.value);
  const totalPersonAssets=sumMoneyRows(personAssets,x=>x.value);
  const totalAssets=Math.round((totalNonPersonAssets+totalCash+totalPersonAssets)*100)/100;
  const totalLiab=sumMoneyRows(nonPersonLiabilities,x=>x.value)+sumMoneyRows(personLiabilities,x=>x.value)+sumMoneyRows(cashOverdraft,x=>x.value);
  const totalCapital=sumMoneyRows(capital,x=>x.value);
  const retained=(incomeCents-expenseCents)/100;
  const totalRight=Math.round((totalLiab+totalCapital+retained)*100)/100;
  const balanceDifference=Math.round((totalAssets-totalRight)*100)/100;
  function section(label,arr){const total=sumMoneyRows(arr,x=>x.value);return `<div class="panel-note" style="margin:13px 0 6px">${label}</div>${arr.length?arr.map(x=>`<div class="list-row"><div class="list-row-main">${esc(x.name)}</div><div class="list-row-end">${fmtMoney(x.value)}</div></div>`).join(''):'<div class="small-muted">No balance</div>'}<div class="list-row"><strong>Total ${label.toLowerCase()}</strong><strong>${fmtMoney(total)}</strong></div>`;}
  return `<div class="notice">Balance sheet as at ${esc(data.asAt)}. Accounts are grouped into non-person, cash and bank, and person-account sections.</div>
    <div class="metric-grid"><div class="metric"><div class="metric-label">Total assets</div><div class="metric-value">${fmtMoney(totalAssets)}</div></div><div class="metric"><div class="metric-label">Liabilities</div><div class="metric-value">${fmtMoney(totalLiab)}</div></div><div class="metric"><div class="metric-label">Capital + result</div><div class="metric-value">${fmtMoney(totalCapital+retained)}</div></div></div>
    <div class="statement-grid"><div><h3 class="panel-title">ASSETS</h3>${section('Non-person assets',nonPersonAssets)}${section('Cash and bank',cash)}${section('Person receivables / debit balances',personAssets)}</div>
    <div><h3 class="panel-title">LIABILITIES AND EQUITY</h3>${section('Non-person liabilities',nonPersonLiabilities)}${section('Cash / bank overdrafts',cashOverdraft)}${section('Person payables / credit balances',personLiabilities)}${section('Capital',capital)}<div class="list-row"><div class="list-row-main">Current surplus / deficit</div><div class="list-row-end">${fmtMoney(retained)}</div></div><div class="list-row"><strong>Total liabilities and equity</strong><strong>${fmtMoney(totalRight)}</strong></div></div></div>
    <div class="notice ${Math.abs(balanceDifference)<0.01?'success':'warn'}">Balance difference: <strong>${fmtMoney(balanceDifference)}</strong></div>`;
}

function openCreateWorkspace(){state.modal='newWorkspace';renderApp();}
function renderNewWorkspaceModal(){
  return `<div class="modal-backdrop" onclick="closeModal(event)"><div class="modal" onclick="event.stopPropagation()"><div class="modal-head"><div><h2 class="modal-title">Create a workspace</h2><div class="panel-note">You will become an Owner of this workspace.</div></div><button class="modal-close" onclick="closeModal()">×</button></div><div class="form-grid"><div class="field"><label>Workspace name</label><input id="new-workspace-name" placeholder="e.g. Home accounts"></div><div class="field"><label>Currency</label><select id="new-workspace-currency"><option value="INR">INR — Indian Rupee</option><option value="USD">USD — US Dollar</option><option value="GBP">GBP — Pound Sterling</option><option value="EUR">EUR — Euro</option></select></div></div><div class="form-actions"><button class="ghost-button" onclick="closeModal()">Cancel</button><button class="primary-button" onclick="createWorkspace()">Create workspace</button></div></div></div>`;
}

function openProfileModal(){state.modal='profile';renderApp();}
function renderModal(){
  if(state.modal==='profile')return renderProfileModal();
  if(state.modal==='editAccount')return renderEditAccountModal();
  if(state.modal==='newWorkspace')return renderNewWorkspaceModal();
  return '';
}

function openEditAccount(){if(!state.detail||!canEdit())return;state.modal='editAccount';renderApp();}
function renderEditAccountModal(){
  const a=state.detail.account;
  return `<div class="modal-backdrop" onclick="closeModal(event)"><div class="modal" onclick="event.stopPropagation()"><div class="modal-head"><div><h2 class="modal-title">Edit account</h2><div class="panel-note">Changing an account kind is blocked once journal lines have been posted to it.</div></div><button class="modal-close" onclick="closeModal()">×</button></div>
    <div class="form-grid"><div class="field"><label>Account kind</label><select id="edit-account-kind" onchange="toggleEditPersonFields()">${APP_KINDS.map(k=>`<option value="${esc(k)}" ${a.kind===k?'selected':''}>${esc(k)}</option>`).join('')}</select></div><div class="field"><label>Account name</label><input id="edit-account-name" maxlength="100" value="${esc(a.name)}"></div>
    <div class="field"><label>Category level 1</label><input id="edit-cat-1" maxlength="60" value="${esc(a.category1)}"></div><div class="field"><label>Category level 2</label><input id="edit-cat-2" maxlength="60" value="${esc(a.category2)}"></div><div class="field"><label>Category level 3</label><input id="edit-cat-3" maxlength="60" value="${esc(a.category3)}"></div>
    <div class="field" id="edit-person-subtype-field" style="display:${a.kind==='Person Account'?'flex':'none'}"><label>Person-account subtype</label><select id="edit-person-subtype">${PERSON_SUBTYPES.map(x=>`<option ${a.personSubtype===x?'selected':''}>${esc(x)}</option>`).join('')}</select></div><div class="field" id="edit-party-name-field" style="display:${a.kind==='Person Account'?'flex':'none'}"><label>Person / party name</label><input id="edit-party-name" value="${esc(a.partyName)}" maxlength="100"></div></div>
    <div class="form-actions"><button class="ghost-button" onclick="closeModal()">Cancel</button><button class="primary-button" onclick="saveAccountChanges()">Save changes</button></div></div></div>`;
}
function toggleEditPersonFields(){const visible=document.getElementById('edit-account-kind').value==='Person Account';document.getElementById('edit-person-subtype-field').style.display=visible?'flex':'none';document.getElementById('edit-party-name-field').style.display=visible?'flex':'none';}
async function saveAccountChanges(){
  const a=state.detail.account;
  const data={kind:document.getElementById('edit-account-kind').value,name:document.getElementById('edit-account-name').value,categories:[document.getElementById('edit-cat-1').value,document.getElementById('edit-cat-2').value,document.getElementById('edit-cat-3').value],personSubtype:document.getElementById('edit-person-subtype')?document.getElementById('edit-person-subtype').value:'',partyName:document.getElementById('edit-party-name')?document.getElementById('edit-party-name').value:''};
  try{await callApi('apiUpdateAccount',state.token,state.workspaceId,a.id,data);state.modal='';await loadWorkspace();await showAccountDetail(a.id);showToast('Account updated.','success');}catch(err){showError(err);}
}

function renderProfileModal(){
  const displayName=state.bootstrap.person.displayName || 'Demo user';
  return `<div class="modal-backdrop" onclick="closeModal(event)"><div class="modal" onclick="event.stopPropagation()"><div class="modal-head"><div><h2 class="modal-title">Browser data & backup</h2><div class="panel-note">No account, email sign-in or cloud database is used in this demo.</div></div><button class="modal-close" onclick="closeModal()">×</button></div>
    <div class="field"><label>Local display name</label><input id="person-display-name" maxlength="80" value="${esc(displayName)}"></div><div class="form-actions"><button class="small-button" onclick="savePersonName()">Save name</button></div>
    <div class="notice warn" style="margin-top:14px">Your books are stored in this browser's local IndexedDB. They are not visible to other visitors or to the site owner. Clearing this site's browser data can erase them. This demo does not encrypt records or sync between devices.</div>
    <div class="panel" style="margin-top:14px"><h3 class="panel-title">Backup and restore</h3><p class="panel-note">Export a JSON backup regularly. Keep the downloaded file somewhere safe.</p><div class="form-actions" style="justify-content:flex-start"><button class="primary-button" onclick="downloadBackup()">Export JSON backup</button><label class="small-button" for="backup-file" style="display:inline-flex;align-items:center;cursor:pointer">Import JSON backup</label><input id="backup-file" type="file" accept=".json,application/json" style="display:none" onchange="importBackupFromInput(this)"></div></div>
    <div class="form-actions" style="justify-content:space-between"><button class="danger-button" onclick="clearBrowserData()">Delete all local demo data</button><button class="ghost-button" onclick="closeModal()">Close</button></div>
  </div></div>`;
}
function closeModal(event){if(event && event.target!==event.currentTarget)return;state.modal='';renderApp();}
async function savePersonName(){
  try{
    const result=await callApi('apiUpdatePersonName',state.token,document.getElementById('person-display-name').value);
    state.bootstrap.person=result.person;state.modal='';renderApp();showToast('Name updated on this browser.','success');
  }catch(err){showError(err);}
}
async function downloadBackup(){
  try{
    const data=await window.HisaabDB.exportBackup();
    const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob);const link=document.createElement('a');
    link.href=url;link.download='hisaabbook-browser-backup-'+dateToday()+'.json';document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);
    showToast('Backup exported.','success');
  }catch(err){showError(err);}
}
async function importBackupFromInput(input){
  const file=input.files&&input.files[0];if(!file)return;
  if(file.size>10*1024*1024){showToast('Backup file is larger than 10 MB.','error');input.value='';return;}
  if(!confirm('Importing this backup will replace all HisaabBook data currently saved in this browser. Continue?')){input.value='';return;}
  try{
    const data=JSON.parse(await file.text());await window.HisaabDB.importBackup(data);
    state.bootstrap=await callApi('apiBootstrap');
    const saved=localStorage.getItem('hisaabbook_selected_workspace')||'';
    state.workspaceId=state.bootstrap.workspaces.some(w=>w.id===saved)?saved:(state.bootstrap.workspaces[0]?state.bootstrap.workspaces[0].id:'');
    state.modal='';state.page='home';state.detail=null;if(state.workspaceId)await loadWorkspace();else{state.workspaceData=null;renderApp();}
    showToast('Backup restored.','success');
  }catch(err){showError(err);}finally{input.value='';}
}
async function clearBrowserData(){
  if(!confirm('Delete every workspace, account, journal entry and comment saved by this demo in this browser? This cannot be undone unless you exported a backup.'))return;
  try{
    await window.HisaabDB.clearAllData();localStorage.removeItem('hisaabbook_selected_workspace');
    state.bootstrap=await callApi('apiBootstrap');state.workspaceId='';state.workspaceData=null;state.detail=null;state.modal='';state.page='home';renderApp();
    showToast('Local demo data deleted.','success');
  }catch(err){showError(err);}
}
async function createWorkspace(){
  const name=document.getElementById('new-workspace-name').value;
  const currency=document.getElementById('new-workspace-currency').value;
  try{
    const result=await callApi('apiCreateWorkspace',state.token,name,currency);
    state.bootstrap=await callApi('apiBootstrap');state.workspaceId=result.workspaceId;
    localStorage.setItem('hisaabbook_selected_workspace',state.workspaceId);state.modal='';
    await loadWorkspace();showToast('Workspace created.','success');
  }catch(err){showError(err);}
}

// Start directly in the browser-only demo. No sign-in is required.
async function startBrowserDemo(){
  try{
    await window.HisaabDB.ready();
    await loadProfile();
  }catch(startupError){
    const root=document.getElementById('app');
    if(root) root.innerHTML=`<div class="boot-fallback"><div class="boot-card"><div class="boot-brand">HisaabBook</div><div class="boot-sub">Browser-only demonstration</div><div class="boot-error">${esc(startupError.message||startupError)}</div><button onclick="location.reload()">Reload page</button></div></div>`;
    console.error('HisaabBook local startup error:',startupError);
  }
}
startBrowserDemo();
