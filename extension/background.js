'use strict';
const B=browser, pending=new Map(), blocked=new Set(), grants=new Set(), panels=new Set();
const access=new Map(), prepared=new Map();
const tabOps=new Set(['open','activate','back','forward','close','reload','navigate','bookmark','group','ungroup','prepare_fields']);
const pageReason=url=>FoxAccess.reason(url);
function requirePage(url) {
  const code=pageReason(url);
  if(code)throw Error('FOX_'+code.toUpperCase()+': '+FoxAccess.explain(code));
}
function dropPrepared(id) {
  const old=prepared.get(id);
  if(old)clearTimeout(old.timer);
  prepared.delete(id);
}
function storeFields(tab,fields) {
  dropPrepared(tab.id);
  const timer=setTimeout(()=>{dropPrepared(tab.id);sync();},15*60*1000);
  prepared.set(tab.id,{url:tab.url,fields,timer});
  sync();
}
const duration=30*60*1000;
const actions=new Set(['open','navigate','activate','reload','snapshot','frames','captions','seek','scroll','wait','hover','click','double_click','fill','select','press','drag','fill_form']);
let listUntil=0, popupId, opening=false;
function permit(origin) {
  if (!paused && !pageReason(origin) && !blocked.has(origin)) {
    grants.delete(origin);
    access.set(origin, Date.now()+duration);
  }
}
const managed=url=>!!url && (access.get(new URL(url).origin)||0)>Date.now();
function expiry() {
  for (const [origin,end] of access) if (end<=Date.now()) access.delete(origin);
  if (listUntil<=Date.now()) listUntil=0;
}
setInterval(()=>{if(access.size || listUntil){expiry();sync();}},15000);
function requestsFor(panel) {
  return [...pending.values()].map(x=>x.data).filter(r=>FoxAccess.visible(r,panel,panels));
}
const fallback={popup:true};
async function showRequest() {
  if(opening || popupId!=null || !requestsFor(fallback).length)return;
  opening=true;
  try {
    const w=await B.windows.create({type:'popup',width:440,height:490,url:B.runtime.getURL('panel.html#approval')});
    popupId=w.id;
    sync();
  } catch {} finally {opening=false;}
}
B.windows.onRemoved.addListener(id=>{
  if (id!==popupId)return;
  popupId=undefined;
  for (const r of requestsFor(fallback)) pending.get(r.id)?.finish(false);
});
const chats=new Map(), active=new Map(), runs=new Map();
let connected=false, scopedBridge=false, native, timer, paused=false, draft=null;
const good=url=>/^https?:\/\//i.test(url);
const valid=t=>!t.incognito && good(t.url);
const publicTab=t=>({tab:t.id,title:t.title,url:t.url,active:t.active,window:t.windowId,groupId:t.groupId,pageAccess:pageReason(t.url)||'requestable'});
const readable=new Set(['snapshot','frames','captions']);
const labels={
  prepare_fields:'Show draft values in the sidebar without sending them to the site',fill_form:'Fill form fields',
  group:'Group tab',ungroup:'Remove tab from group',tabs:'List tab titles and URLs',history:'Search history',bookmarks:'Search bookmarks',
  bookmark:'Bookmark this page',download:'Download a file',downloads:'View recent downloads',open:'Open a new tab',
  navigate:'Go to URL',back:'Go back',forward:'Go forward',reload:'Reload tab',activate:'Switch to tab',
  close:'Close tab',snapshot:'Read page',screenshot:'Take a screenshot',frames:'List frames',
  captions:'Read captions',seek:'Seek in video',scroll:'Scroll',wait:'Wait for element',
  hover:'Hover',click:'Click',double_click:'Double-click',fill:'Fill field',
  select:'Select option',press:'Press key',drag:'Drag',upload:'Upload selected file'
};
const send=(p,m)=>{try {p.postMessage(m);} catch {panels.delete(p);}};
function chatFor(id) {
  if (!active.has(id)) {
    const key=crypto.randomUUID();
    active.set(id,key);
    chats.set(key,{key,id,title:'New chat',items:[],busy:false,thread:null});
  }
  return chats.get(active.get(id));
}
function sync() {
  expiry();
  if (!requestsFor(fallback).length && popupId!=null) {
    const id=popupId;popupId=undefined;B.windows.remove(id).catch(()=>{});
  }
  showRequest();
  B.browserAction.setBadgeText({text:pending.size?String(pending.size):paused?'II':access.size||listUntil?'ON':''});
  for (const p of panels) {
    if (p.tab==null) continue;
    send(p,{kind:'state',connected,paused,tabId:p.tab,fields:prepared.get(p.tab)?.fields||[],denied:[...FoxAccess.denied],access:[...access],listUntil,blocked:[...blocked],grants:[...grants],requests:requestsFor(p),
      chat:chatFor(p.tab),recent:[...chats.values()].filter(c=>c.items.length).reverse()
        .map(c=>({key:c.key,title:c.title,busy:c.busy})).slice(0,40)});
  }
}
function stopAll() {
  for (const x of [...pending.values()]) x.finish(false);
  grants.clear();access.clear();listUntil=0;
  for(const id of prepared.keys())dropPrepared(id);
  for (const id of runs.keys()) native?.postMessage({kind:'stop',id});
  sync();
}
function connect() {
  clearTimeout(timer);
  if (native) return;
  const port=B.runtime.connectNative('local.foxside.codex');
  native=port;
  port.onDisconnect.addListener(()=>{
    if (native!==port) return;
    native=null; connected=false; stopAll();
    for (const {chat:c} of runs.values()) {
      c.busy=false; c.items.push({role:'error',text:'Lost connection to Codex.'});
    }
    runs.clear(); sync();
    timer=setTimeout(connect,10000);
  });
  port.onMessage.addListener(async m=>{
    if (m.kind==='ready') {connected=true;scopedBridge=m.scopedSidebar===true;sync();return;}
    if (m.kind==='tool') {
      try {
        const scope=m.runId==null?null:runs.get(m.runId);
        if(m.runId!=null && !scope)throw Error('This sidebar request has ended.');
        const value=await tool(m.args,scope);
        if (port===native) port.postMessage({kind:'result',id:m.id,value});
      } catch(e) {
        if (port===native) port.postMessage({kind:'result',id:m.id,error:e.message});
      }
      return;
    }
    const c=runs.get(m.id)?.chat;
    if (!c) return;
    if (m.thread) c.thread=m.thread;
    if (m.text) c.items.push({role:m.error?'error':'assistant',text:m.text});
    if (m.kind==='end') {
      c.busy=false;
      const scope=runs.get(m.id);
      runs.delete(m.id);
      for(const x of [...pending.values()])if(x.scope===scope)x.finish(false);
    }
    sync();
  });
}
function allowed(url) {
  return !url || !blocked.has(new URL(url).origin);
}
function checkAccess(...urls) {
  if (paused || !urls.every(allowed)) throw Error('Control is paused or the site is blocked.');
}
function approve(a,tab,expected,scope) {
  checkAccess(tab?.url,expected,a.url);
  const origin=(expected||a.url) && new URL(expected||a.url).origin;
  const canManage=!!origin && !pageReason(origin) && !a.frame && actions.has(a.action) &&
    (a.action!=='navigate'||new URL(a.url).origin===origin);
  if(a.action==='tabs' && listUntil>Date.now())return Promise.resolve();
  if(canManage && managed(origin))return Promise.resolve();
  const canRemember=readable.has(a.action) && !a.frame && !!origin;
  if (canRemember && grants.has(origin)) return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const id=crypto.randomUUID();
    const data={id,label:labels[a.action],target:tab?.id??scope?.source,title:tab?.title,
      page:tab?.url,expected,origin,canRemember,canManage,args:a};
    function finish(ok,remember,file) {
      clearTimeout(timeout);pending.delete(id);
      if (ok && !paused) {
        if (remember==='read' && canRemember) grants.add(origin);
        if (remember==='manage' && canManage) permit(origin);
        if (remember==='list' && a.action==='tabs') listUntil=Date.now()+duration;
        resolve(file);
      } else reject(Error(ok===null?'Approval expired after 45 seconds.':'Permission denied.'));
      sync();
    }
    const timeout=setTimeout(()=>finish(null),45000);
    pending.set(id,{data,finish,scope});sync();
  });
}
function safeURL(s) {
  const u=new URL(s);
  if (!good(u.href)||u.username||u.password) throw Error('Use an HTTP or HTTPS URL without credentials.');
  return u.href;
}
async function current(id,expected) {
  const t=await B.tabs.get(id);
  checkAccess(t.url);
  if (!valid(t)||expected && t.url!==expected) throw Error('The tab is unavailable or its URL changed.');
  return t;
}
async function attach(tab,expected,frameId=0) {
  requirePage(tab.url);
  requirePage(expected);
  await current(tab.id,tab.url);
  try {
    await B.tabs.executeScript(tab.id,{file:'page.js',frameId,runAt:'document_idle'});
  } catch(e) {
    if(!/missing host permission|permission to access|cannot access contents|restricted domain/i.test(e.message))throw e;
    const origin=new URL(expected).origin;
    FoxAccess.denied.add(origin);access.delete(origin);grants.delete(origin);sync();
    requirePage(expected);
  }
  await current(tab.id,tab.url);
}
async function page(tab,a,expected) {
  const frameId=a.frame||0;
  await attach(tab,expected,frameId);
  const r=await B.tabs.sendMessage(tab.id,{kind:'page',args:{...a,expected}},{frameId});
  if (!r || r.error) throw Error(r?.error||'Page unavailable');
  return r.value;
}
async function settled(id) {
  const end=Date.now()+7000;
  do {
    await new Promise(r=>setTimeout(r,130));
    if(paused)throw Error('Paused');
    const tab=await B.tabs.get(id);
    if(tab.status==='complete' && valid(tab))break;
  } while(Date.now()<end);
  const t=await current(id);
  return {...publicTab(t),loading:t.status!=='complete'};
}
async function tool(a,scope) {
  FoxAccess.scopeTab(a,scope);
  const inScope=t=>!scope||scope.targets.get(t.id)===t.url;
  if (a.action==='status') {
    expiry();
    return {connected,version:B.runtime.getManifest().version,paused,
      sidebarTab:scope?.source,listAccess:listUntil>Date.now(), sharedTabs:paused?[]:(await B.tabs.query({})).filter(t=>
        valid(t)&&inScope(t)&&allowed(t.url)&&managed(t.url)).map(publicTab)};
  }
  if (paused || !Object.hasOwn(labels,a.action)) throw Error('Control is paused or the action is unknown.');
  const op=a.action;
  const global=['tabs','history','bookmarks','downloads','open','download'].includes(op);
  const t=global?null:await current(a.tab,scope?.targets.get(a.tab));
  if(scope && !runs.has(scope.id))throw Error('This sidebar request has ended.');
  if(op==='prepare_fields' && a.url && safeURL(a.url)!==t.url)
    throw Error('The URL changed. Select the intended tab.');
  if (['navigate','open','download'].includes(op)) a.url=safeURL(a.url);
  const expected=a.frame ? safeURL((await B.webNavigation.getFrame({tabId:t.id,frameId:a.frame})).url) : t?.url;
  if (paused) throw Error('Paused');
  if (t && !tabOps.has(op)) {
    requirePage(t.url);
    requirePage(expected);
  }
  if (op==='fill_form'||op==='prepare_fields') {
    a.fields=FoxAccess.validate(a.fields,op);
    if(op==='prepare_fields' && a.frame)throw Error('Specify a tab without a frame.');
  }
  const perm=({group:'tabGroups',ungroup:'tabGroups',download:'downloads',downloads:'downloads',history:'history',bookmarks:'bookmarks',bookmark:'bookmarks'})[op];
  const req={permissions:[perm]};
  if (perm==='bookmarks')req.data_collection=['bookmarksInfo'];
  if (perm && !await B.permissions.contains(req)) throw Error('Enable the '+perm+' permission under Access in the Foxside sidebar.');
  const file=await approve(a,t,expected,scope);
  if(scope && !runs.has(scope.id))throw Error('This sidebar request has ended.');
  checkAccess(t?.url,expected,a.url);
  if (paused) throw Error('Paused');
  if (t) await current(t.id,t.url);
  const afterNavigation=async id=>{
    const result=await settled(id);
    scope?.targets.set(id,result.url);
    return result;
  };
  switch(op) {
    case 'prepare_fields':
      storeFields(t,a.fields);
      return {tab:t.id,prepared:a.fields.length,applied:false,submitted:false,expiresMinutes:15};
    case 'group': {
      if (a.groupId>=0) return B.tabs.group({tabIds:[t.id],groupId:a.groupId});
      const groupId=await B.tabs.group({tabIds:[t.id]});
      if (a.text) await B.tabGroups.update(groupId,{title:a.text.slice(0,80)});
      return groupId;
    }
    case 'ungroup': await B.tabs.ungroup([t.id]);return true;
    case 'tabs': {
      const q=(a.text||'').toLowerCase();
      return (await B.tabs.query({})).filter(t=>valid(t)&&inScope(t)&&allowed(t.url)&&
        (t.title+' '+t.url).toLowerCase().includes(q)).map(publicTab);
    }
    case 'history': return (await B.history.search({text:a.text||'',maxResults:30,startTime:0}))
      .filter(x=>good(x.url)&&allowed(x.url)).map(({title,url,lastVisitTime})=>({title,url,lastVisitTime}));
    case 'bookmarks': return (await B.bookmarks.search(a.text||'')).filter(x=>good(x.url)&&allowed(x.url))
      .slice(0,30).map(({title,url})=>({title,url}));
    case 'bookmark': return (await B.bookmarks.create({title:t.title,url:t.url})).id;
    case 'downloads': return (await B.downloads.search({limit:20,orderBy:['-startTime']}))
      .filter(d=>!d.incognito).map(d=>({name:d.filename.split('/').pop(),state:d.state,id:d.id}));
    case 'download': return B.downloads.download({url:a.url,saveAs:true});
    case 'open': {
      const win=await B.windows.getLastFocused({windowTypes:['normal']});
      const tab=await B.tabs.create({url:a.url,windowId:win.id,active:false});
      return afterNavigation(tab.id);
    }
    case 'navigate':await B.tabs.update(t.id,{url:a.url});return afterNavigation(t.id);
    case 'back':await B.tabs.goBack(t.id);return afterNavigation(t.id);
    case 'forward':await B.tabs.goForward(t.id);return afterNavigation(t.id);
    case 'activate':await B.tabs.update(t.id,{active:true});await B.windows.update(t.windowId,{focused:true});return true;
    case 'close':await B.tabs.remove(t.id);return true;
    case 'reload':await B.tabs.reload(t.id);return afterNavigation(t.id);
    case 'frames':return (await B.webNavigation.getAllFrames({tabId:t.id})).filter(f=>good(f.url)&&allowed(f.url));
    case 'screenshot': {
      const data=await B.tabs.captureTab(t.id,{format:'jpeg',quality:80});
      await current(t.id,t.url); return {jpeg:data.split(',')[1]};
    }
    default:return page(t,{...a,file},expected);
  }
}
async function ask(p,m) {
  if (paused || !connected) throw Error('Check the connection to the local companion.');
  if(!scopedBridge)throw Error('Update the local companion with setup.py and reload Foxside.');
  const sourceTab=p.tab;
  if(!Number.isInteger(sourceTab)||sourceTab!==m.tab||!m.url||p.popup)
    throw Error('The active tab changed. Review your message and send again.');
  const c=chatFor(p.tab);
  if (c.busy || !m.text.trim()) return;
  c.busy=true;sync();
  try {
    const source=await B.tabs.get(sourceTab);
    if(!source.active||source.incognito||source.url!==m.url)
      throw Error('The active tab changed. Review your message and send again.');
    const context=[];
    for (const item of m.pages.slice(0,6)) {
      const t=await current(item.id,item.url);
      const {text,selection}=await page(t,{action:'snapshot'},t.url);
      context.push({tab:t.id,url:t.url,title:t.title,text,selection});
    }
    checkAccess(...context.map(x=>x.url));
    if (paused||!connected) throw Error('Sending was interrupted.');
    const id=crypto.randomUUID();
    const latest=await B.tabs.get(sourceTab);
    if(p.tab!==sourceTab||!latest.active||latest.url!==source.url||paused||!connected)
      throw Error('The active tab changed. Review your message and send again.');
    if (!c.items.length) c.title=m.text.trim().slice(0,54);
    c.items.push({role:'user',text:m.text,pages:context.map(x=>x.title)});
    const targets=new Map(context.map(x=>[x.tab,x.url]));
    targets.set(sourceTab,source.url);
    native.postMessage({kind:'ask',id,thread:c.thread,text:m.text,context,
      source:{tab:sourceTab,pageAccess:pageReason(source.url)||'requestable'}});
    runs.set(id,{id,chat:c,source:sourceTab,targets});
    send(p,{kind:'sent',tab:sourceTab});
  } catch(e) {c.busy=false;throw e;}
  finally {sync();}
}
B.runtime.onConnect.addListener(p=>{
  if (p.name!=='panel'|| p.sender.url.split('#')[0]!==B.runtime.getURL('panel.html')) return;
  p.popup=p.sender.url.endsWith('#approval');
  panels.add(p);p.onDisconnect.addListener(()=>{panels.delete(p);sync();});
  p.onMessage.addListener(async m=>{
    try {
      if (m.kind==='tab') {
        p.tab=m.tab;
        if (draft?.id===p.tab) {send(p,{kind:'draft',...draft});draft=null;}
      }
      if (m.kind==='ask') await ask(p,m);
      if (m.kind==='new') active.delete(p.tab);
      if (m.kind==='choose' && chats.has(m.key)) active.set(p.tab,m.key);
      if (m.kind==='stop') for (const [id,{chat:c}] of runs) if(c===chatFor(p.tab)) native?.postMessage({kind:'stop',id});
      if (m.kind==='retry') connect();
      if (m.kind==='approve') {
        const x=pending.get(m.id);
        if(x && FoxAccess.visible(x.data,p,panels))x.finish(m.ok,m.remember,m.file);
      }
      if (m.kind==='import'&&!p.popup) {
        const t=await current(m.tab,m.url);
        if(p.tab!==t.id||!t.active||!m.url)throw Error('Select the original tab and import again.');
        storeFields(t,FoxAccess.importDraft(m.doc,t.url));
      }
      if (m.kind==='manage' && !paused) {
        const t=await current(p.tab,m.url);
        await attach(t,t.url);
        permit(new URL(t.url).origin);
      }
      if (m.kind==='discard')dropPrepared(p.tab);
      if (m.kind==='retrySite') {
        const t=await current(p.tab,m.url);
        FoxAccess.denied.delete(new URL(t.url).origin);
        await attach(t,t.url);
      }
      if (m.kind==='revoke') access.delete(m.origin);
      if (m.kind==='unlist') listUntil=0;
      if (m.kind==='block') {
        const origin=new URL(safeURL(m.origin)).origin;
        for(const [id,entry] of prepared)if(new URL(entry.url).origin===origin)dropPrepared(id);
        blocked.add(origin);grants.delete(origin);access.delete(origin);
        for (const x of [...pending.values()]) if (x.data.origin===origin) x.finish(false);
      }
      if (m.kind==='unblock') blocked.delete(m.origin);
      if (m.kind==='forget') grants.delete(m.origin);
      if (m.kind==='pause') {paused=!paused;if(paused)stopAll();}
      if (m.kind==='clear') {stopAll();chats.clear();active.clear();runs.clear();draft=null;}
      sync();
    } catch(e) {send(p,{kind:'error',text:e.message});}
  });
});
function invalidate(id) {
  dropPrepared(id);
  for(const x of [...pending.values()])if(x.data.target===id)x.finish(false);
  sync();
}
B.tabs.onRemoved.addListener(id=>{active.delete(id);invalidate(id);});
B.tabs.onUpdated.addListener((id,change)=>{
  if ((change.status==='loading'||change.url) && (prepared.has(id)||pending.size))invalidate(id);
});
B.permissions.onAdded.addListener(()=>{FoxAccess.denied.clear();sync();});
B.browserAction.onClicked.addListener(()=>B.sidebarAction.toggle());
B.contextMenus.create({id:'ask',title:'Ask Codex',contexts:['selection','page','link','video'],documentUrlPatterns:['http://*/*','https://*/*']});
B.contextMenus.onClicked.addListener((info,t)=>{
  if(!valid(t)) return;
  draft={id:t.id,url:t.url,text:info.selectionText||info.linkUrl||''};
  B.sidebarAction.open();
  for (const p of panels) if (p.tab===t.id && draft) {send(p,{kind:'draft',...draft});draft=null;}
});
connect();
