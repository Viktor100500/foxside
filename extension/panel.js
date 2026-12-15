'use strict';
const $=id=>document.getElementById(id);
const popup=location.hash==='#approval';
if(popup)document.body.classList.add('popup');
document.querySelector('header strong').textContent='Foxside '+browser.runtime.getManifest().version;
const port=browser.runtime.connect({name:'panel'});
const emit=(kind,extra={})=>port.postMessage({kind,...extra});
const elem=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
function button(label,fn,cls) {
  const b=elem('button',label,cls);b.type='button';b.onclick=fn;return b;
}
let tab, state, lastFeed='', lastRequests='', win, revision=0;
const drafts=new Map();
const valid=t=>t&&!t.incognito&&/^https?:\/\//i.test(t.url);
function notice(text) {$('notice').textContent=text;$('notice').hidden=!text;}
$('notice').onclick=()=>notice('');
function draft() {
  if(!drafts.has(tab.id))drafts.set(tab.id,{text:'',pages:[]});
  return drafts.get(tab.id);
}
const normalScope=$('scope').textContent;
let previousFields='';
function showFields(fields){
  const fingerprint=JSON.stringify([tab?.id,fields]);
  if(previousFields===fingerprint)return;
  previousFields=fingerprint;
  $('prepared').hidden=!fields.length;
  $('fields').replaceChildren(...fields.map(({label,text})=>{
    const row=elem('div',null,'field-item');
    const preview=elem('textarea');preview.value=text;preview.readOnly=true;preview.rows=2;
    preview.setAttribute('aria-label',label);
    const copy=button('Copy',async()=>{
      preview.select();
      try {await navigator.clipboard.writeText(text);copy.textContent='Copied';}
      catch {preview.focus();preview.select();notice('Press Ctrl+C, then paste into the field on the site.');}
    });
    const handle=elem('b',label);handle.draggable=true;
    handle.ondragstart=e=>{e.dataTransfer.setData('text/plain',text);e.dataTransfer.effectAllowed='copy';};
    row.append(handle,copy,preview);return row;
  }));
}
$('loadDraft').onclick=() => {
  const {id,url}=tab;
  const input=$('draftFile');
  input.value='';
  input.onchange=async()=>{
    try {
      const file=input.files[0];
      if(!file)return;
      if(file.size>150000)throw Error('Choose a JSON draft smaller than 150 KB.');
      const doc=JSON.parse(await file.text());
      if(tab.id!==id||tab.url!==url)throw Error('The tab changed. Import again.');
      FoxAccess.importDraft(doc,url);
      notice('');
      emit('import',{tab:id,url,doc});
    } catch(e){notice(e instanceof SyntaxError?'Choose a valid JSON draft.':e.message);}
  };
  input.click();
};
$('discard').onclick=()=>emit('discard');
$('retrySite').onclick=()=>emit('retrySite',{url:tab.url});
function permissionsView(){
  if(!tab||!state||popup)return;
  const origin=valid(tab)?new URL(tab.url).origin:null;
  FoxAccess.denied.clear();
  for(const site of state.denied)FoxAccess.denied.add(site);
  const reason=FoxAccess.reason(tab.url);
  $('scope').textContent=FoxAccess.explain(reason)||normalScope;
  $('retrySite').hidden=reason!=='permission';
  $('current').disabled=!!reason||!valid(tab);
  $('manage').hidden=!!reason;
  $('target').textContent='Tab '+tab.id+' · '+(tab.title||origin||'Browser page');
  $('target').title=tab.url;
  $('loadDraft').hidden=!origin;
  $('loadDraft').disabled=state.paused||state.blocked.includes(origin);
  const active=state.access.some(([o])=>o===origin);
  $('site').textContent=origin||'Open a website';
  $('manage').disabled=!!reason||!origin||state.paused||!state.connected||state.blocked.includes(origin);
  $('manage').textContent=active?'Revoke control':'Allow control for 30 minutes';
  $('manage').onclick=()=>active?emit('revoke',{origin}):emit('manage',{url:tab.url});
  const lease=(o,end,fn)=>button('×  '+o+' · '+Math.max(1,Math.ceil((end-Date.now())/60000))+' min',fn,'chip');
  $('leases').replaceChildren(...state.access.map(([o,end])=>lease(o,end,()=>emit('revoke',{origin:o}))));
  if(state.listUntil)$('leases').append(lease('Tab list',state.listUntil,()=>emit('unlist')));
}
function pages() {
  permissionsView();
  $('pages').replaceChildren(...draft().pages.map((p,i)=>{
    const b=button('×  '+(p.title||p.url),()=>{draft().pages.splice(i,1);pages();},'chip');
    b.title=p.url;return b;
  }));
  $('current').disabled=!valid(tab)||!!FoxAccess.reason(tab.url);$('block').disabled=!valid(tab);
}
function add(t) {
  if (FoxAccess.reason(t.url))return notice(FoxAccess.explain(FoxAccess.reason(t.url)));
  if (!valid(t)) return notice('Open a regular web page.');
  const list=draft().pages;
  if (list.length>=6) return notice('You can attach up to six tabs.');
  if(!list.some(x=>x.id===t.id))list.push({id:t.id,title:t.title,url:t.url});
  pages();$('picker').hidden=true;$('prompt').focus();
}
async function refresh(){
  const n=++revision;
  const [t]=await browser.tabs.query({windowId:win,active:true});
  if(!t||n!==revision)return;
  if(tab?.id!==t.id||tab?.url!==t.url){
    showFields([]);
    lastRequests='';$('requests').replaceChildren();
    $('picker').hidden=true;
    $('go').disabled=true;
    notice('');
  }
  tab=t;$('prompt').value=draft().text;pages();emit('tab',{tab:t.id});
}
browser.windows.getCurrent().then(w=>{win=w.id;refresh();});
browser.tabs.onActivated.addListener(a=>{if(a.windowId===win)refresh();});
browser.tabs.onUpdated.addListener((id,d)=>{if(id===tab?.id&&(d.url||d.title))refresh();});
$('prompt').oninput=()=>{draft().text=$('prompt').value;if(draft().text.endsWith('@'))showPicker();};
$('current').onclick=()=>add(tab);
async function filter(){
  const q=$('filter').value.toLowerCase();
  const tabs=(await browser.tabs.query({})).filter(t=>valid(t)&&!FoxAccess.reason(t.url)&&(t.title+' '+t.url).toLowerCase().includes(q));
  $('choices').replaceChildren(...tabs.map(t=>{
    const b=button(t.title||t.url,()=>{
      $('prompt').value=draft().text=draft().text.replace(/@$/,'');add(t);
    });b.title=t.url;return b;
  }));
}
function showPicker(){$('picker').hidden=false;$('filter').value='';filter();$('filter').focus();}
$('attach').onclick=()=>{if($('picker').hidden)showPicker();else $('picker').hidden=true;};
$('filter').oninput=filter;
$('filter').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('choices').firstChild?.click();}if(e.key==='Escape')$('picker').hidden=true;};
$('block').onclick=()=>{if(valid(tab))emit('block',{origin:new URL(tab.url).origin});};
$('new').onclick=()=>emit('new');
$('pause').onclick=()=>emit('pause');
$('clear').onclick=()=>{drafts.clear();$('prompt').value='';pages();emit('clear');};
$('recent').onchange=e=>emit('choose',{key:e.target.value});
$('settings').onclick=()=>{$('controls').hidden=!$('controls').hidden;extras();};
const permissions={history:'History',bookmarks:'Bookmarks',downloads:'Downloads',tabGroups:'Tab groups'};
async function extras(){
  const buttons=[];
  for(const [key,name] of Object.entries(permissions)){
    const req={permissions:[key]};
    if(key==='bookmarks')req.data_collection=['bookmarksInfo'];
    const enabled=await browser.permissions.contains(req);
    buttons.push(button((enabled?'✓ ':'+ ')+name,async()=>{
      try{if(enabled)await browser.permissions.remove(req);else await browser.permissions.request(req);await extras();}
      catch(e){notice(e.message);}
    }));
  }
  $('extras').replaceChildren(...buttons);
}
function approval(r) {
  const box=elem('div',null,'request');
  box.append(elem('b',r.label));
  box.append(elem('div',r.target!=null?'Tab '+r.target+(r.title?' · '+r.title:''):'Browser-wide request','target-label'));
  const desc=[r.page,r.page===r.expected?null:r.expected,JSON.stringify(r.args,null,2)].filter(Boolean).join('\n');
  box.append(elem('small',desc));
  let upload;
  if(r.args.action==='upload'){upload=elem('input');upload.type='file';box.append(upload);}
  const respond=async (ok,remember=false)=>{
    let file;
    if(ok&&upload) {
      const f=upload.files[0];if(!f||f.size>8*1024*1024)return notice('Choose a file up to 8 MB.');
      const reader=new FileReader();
      const data=await new Promise((res,rej)=>{reader.onload=()=>res(reader.result.split(',')[1]);reader.onerror=rej;reader.readAsDataURL(f);});
      file={name:f.name,type:f.type,data};
    }
    emit('approve',{id:r.id,ok,remember,file});
  };
  box.append(button('Deny',()=>respond(false)),button('Allow',()=>respond(true),'main'));
  if(r.args.action==='prepare_fields')box.append(elem('p','After approval, open Foxside on the form tab. Copy or drag each value into its field.'));
  if(r.canManage) {
    box.append(elem('p','The agent can read pages, click buttons and submit forms across all tabs on this site.'));
    box.append(button('Allow control for 30 minutes · '+r.origin,()=>respond(true,'manage'),'suggestion'));
  }
  if(r.args.action==='tabs')box.append(button('Share all tab titles and URLs for 30 minutes',()=>respond(true,'list'),'suggestion'));
  if(r.origin)box.append(button('Block '+r.origin,()=>emit('block',{origin:r.origin})));
  if(r.canRemember)box.append(button('Allow reading '+r.origin+' for this session',()=>respond(true,'read')));
  return box;
}
function renderFeed(c) {
  const key=[c.key,c.items.length,c.busy,c.thread,state.connected,state.paused].join('/');
  if(key===lastFeed)return;
  lastFeed=key;
  const feed=$('feed');feed.replaceChildren();
  if(!c.items.length && !c.busy){
    const intro=elem('div',null,'welcome');
    intro.append(elem('h2','Chat in Firefox'),elem('p','Attach a page or use @ to select multiple tabs. Page text is shared when you attach it or grant access.'));
    for (const [name,value] of [['Summarize this page','Summarize the main points of this page.'],['Find key details','Which details on this page should I check first?'],['Compare tabs','Compare the attached tabs and show the differences in a table.']]) {
      intro.append(button(name,()=>{
        if(valid(tab))add(tab);
        draft().text=$('prompt').value=value;
        if(name==='Compare tabs')showPicker();else $('prompt').focus();
      },'suggestion'));
    }
    feed.append(intro);
  }
  for(const item of c.items) {
    const el=elem('article',item.text,item.role);
    if(item.pages?.length)el.append(elem('small',item.pages.join(' · ')));
    if(item.role==='assistant')el.append(button('Copy',async e=>{
      const b=e.currentTarget;
      try{await navigator.clipboard.writeText(item.text);b.textContent='Copied';}catch{notice('Select the text and press Ctrl+C.');}
    }));
    feed.append(el);
  }
  if(c.busy)feed.append(elem('p','Codex is working…'));
  if(c.thread){
    const link=elem('a','Open in Codex');
    link.href='codex://threads/'+encodeURIComponent(c.thread);link.target='_blank';feed.append(link);
  }
  feed.scrollTop=feed.scrollHeight;
}
port.onMessage.addListener(m=>{
  if(m.kind==='error')return notice(m.text);
  if(m.kind==='draft'){
    if(!tab||tab.id!==m.id||tab.url!==m.url)return;
    if(m.text) $('prompt').value=draft().text='“'+m.text+'”\n';
    else if(m.url===tab.url)add(tab);
    $('prompt').focus();return;
  }
  if(m.kind==='sent'){drafts.delete(m.tab);if(m.tab===tab.id){$('prompt').value='';pages();}return;}
  if(m.kind!=='state')return;
  if(!popup && tab && tab.id!==m.tabId)return;
  state=m;permissionsView();if(!popup)showFields(m.fields);
  $('status').textContent=m.paused?'Paused':m.connected?'● Codex connected':'Codex disconnected';
  $('pause').textContent=m.paused?'Resume':'Pause';
  $('go').disabled=m.paused||!m.connected;
  $('go').textContent=m.chat.busy?'■':'↑';
  $('go').title=m.chat.busy?'Stop':'Send';
  $('go').setAttribute('aria-label',$('go').title);
  if(!m.connected) notice('Run setup.py and click here to reconnect.');
  else if($('notice').textContent.startsWith('Run setup'))notice('');
  const recent=m.recent.map(r=>new Option((r.busy?'● ':'')+r.title,r.key));
  if(!recent.some(x=>x.value===m.chat.key))recent.unshift(new Option(m.chat.title,m.chat.key));
  $('recent').replaceChildren(...recent);$('recent').value=m.chat.key;
  $('blocked').replaceChildren(...m.blocked.map(o=>button('Unblock · '+o,()=>emit('unblock',{origin:o}),'chip')));
  $('grants').replaceChildren(...m.grants.map(o=>button('× '+o,()=>emit('forget',{origin:o}),'chip')));
  const ids=m.requests.map(r=>r.id).join();
  if(ids!==lastRequests){lastRequests=ids;$('requests').replaceChildren(...m.requests.map(approval));}
  renderFeed(m.chat);
});
$('notice').onclick=()=>{notice('');emit('retry');};
document.querySelector('form').onsubmit=e=>{
  e.preventDefault();
  if(state?.chat.busy)return emit('stop');
  if(!draft().text.trim())return;
  if(!tab||state?.tabId!==tab.id)return;
  notice('');emit('ask',{...draft(),tab:tab.id,url:tab.url});
};
$('prompt').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(!state?.chat.busy)$('go').click();}};
