(() => {
  if (globalThis.foxsideInstalled) return;
  globalThis.foxsideInstalled = true;
  const tidy = s => (s || '').replace(/\s+/g,' ').trim().slice(0,220);
  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  const interactive = 'a[href],button,textarea,input,select,summary,video,audio,[contenteditable=true],[role],[tabindex]';
  const refs = new Map();
  const ids = new WeakMap();
  let seq = 0;
  const pageId = crypto.getRandomValues(new Uint32Array(1))[0].toString(36);
  function describe(el) {
    if (!ids.has(el)) ids.set(el,pageId+'-'+ ++seq);
    const ref = ids.get(el);
    refs.set(ref,el);
    const box=el.getBoundingClientRect();
    return {ref,role:el.getAttribute('role') || el.localName,type:el.getAttribute('type')||undefined,
      name:tidy(el.getAttribute('aria-label') || el.labels?.[0]?.innerText || el.innerText || el.placeholder || el.title || el.alt),
      checked:el.checked, disabled:el.disabled,
      href:el.localName==='a' && /^https?:/.test(el.href)?el.href.slice(0,1200):undefined,
      selected:el.localName==='select'?tidy(el.selectedOptions[0]?.textContent):undefined,
      expanded:el.getAttribute('aria-expanded')||undefined,pressed:el.getAttribute('aria-pressed')||undefined, options:el.options && Array.from(el.options,x=>[x.value,x.label]).slice(0,80),
      x:Math.round(box.x+box.width/2),y:Math.round(box.y+box.height/2)};
  }
  function captions() {
    const lines=[];
    for (const track of document.querySelector('video')?.textTracks || []) {
      for (const c of track.cues || []) lines.push([Math.floor(c.startTime),c.text]);
      if (lines.length) break;
    }
    if (!lines.length) {
      const rows = document.querySelectorAll('ytd-transcript-segment-renderer, transcript-segment-view-model, [data-start-ms]');
      for (const row of rows) {
        const t = row.querySelector('.segment-timestamp, .ytwTranscriptSegmentViewModelTimestamp')?.textContent?.trim();
        const seconds = t ? t.split(':').reduce((n,p)=>60*n+Number(p),0) : Number(row.dataset.startMs)/1000;
        lines.push([Number.isFinite(seconds)?Math.floor(seconds):null, tidy(row.innerText)]);
      }
    }
    if (!lines.length) throw Error('Open the transcript or enable captions and try again.');
    return lines.slice(0,1500);
  }
  function target(a) {
    let el;
    if (a.ref) el=refs.get(a.ref);
    else if (a.selector) el=document.querySelector(a.selector);
    else if (Number.isFinite(a.x) && Number.isFinite(a.y)) el=document.elementFromPoint(a.x,a.y);
    else if (a.action==='press') el=document.activeElement;
    if (!el?.isConnected) throw Error('Element not found. Request a fresh snapshot.');
    if (el.matches('input[type=password],input[autocomplete*=cc-],input[autocomplete*=one-time-code]')) throw Error('Enter sensitive information manually.');
    return el;
  }
  function mouse(el,name,transfer) {
    const r=el.getBoundingClientRect();
    const init={bubbles:true,cancelable:true,composed:true,clientX:r.x+r.width/2,clientY:r.y+r.height/2, dataTransfer:transfer};
    const EventClass=transfer?DragEvent:name.startsWith('pointer')?PointerEvent:MouseEvent;
    el.dispatchEvent(new EventClass(name,init));
  }
  function checkField(el,text) {
    if(!visible(el) || el.matches(':disabled,[readonly],[aria-disabled=true]') ||
        !el.matches('textarea,select,input:not([type]),input:is([type=text],[type=search],[type=url],[type=email],[type=tel],[type=number])'))
      throw Error('This form field is unavailable.');
    if (el.matches('select') && !Array.from(el.options).some(o=>o.value===text&&!o.matches(':disabled')))
      throw Error('This option is unavailable.');
    if (el.maxLength>=0 && text.length>el.maxLength)throw Error('The value is too long.');
  }
  function fill(el,value) {
    el.focus();
    if(el.isContentEditable)el.textContent=value;
    else {
      if (!el.matches('input:not([type=file]),textarea,select')||el.readOnly)throw Error('This field cannot be edited.');
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,value);
    }
    el.dispatchEvent(new InputEvent('input',{bubbles:true,composed:true,inputType:'insertText',data:value}));
    el.dispatchEvent(new Event('change',{bubbles:true}));
  }
  function fillForm(a) {
    const pending=a.fields.map(({ref,text})=>{
      const el=target({ref});
      checkField(el,text);
      return {el,text,ref};
    });
    const applied=[];
    for (const {el,text,ref} of pending) {
      try {
        if(location.href!==a.expected || target({ref})!==el)throw Error('The form changed.');
        checkField(el,text);
        fill(el,text);
        if (!el.isConnected || el.value!==text)throw Error('Check the field that changed.');
        applied.push(ref);
      } catch(e) {return {verified:applied,failed:ref,reason:e.message,submitRequested:false};}
    }
    return {verified:applied,submitRequested:false};
  }
  async function run(a) {
    if (location.href!==a.expected) throw Error('The page changed. Try again.');
    let pos=Math.max(0,Number(a.offset)||0);
    switch(a.action) {
      case 'fill_form': return fillForm(a);
      case 'snapshot': {
        refs.clear();
        const all=Array.from(document.querySelectorAll(interactive)).filter(visible);
        const body=document.body?.innerText||'';
        return {title:document.title,url:location.href,selection:String(getSelection()).slice(0,8000),
          text:body.slice(pos,pos+24000),textLength:body.length,
          controls:all.slice(a.start||0,(a.start||0)+120).map(describe),controlCount:all.length,
          viewport:[innerWidth,innerHeight],scroll:[scrollX,scrollY]};
      }
      case 'captions': return captions();
      case 'seek': {
        const v=document.querySelector('video,audio');
        if (!v) throw Error('No video or audio found.');
        v.currentTime=Math.max(0,a.seconds||0); return v.currentTime;
      }
      case 'scroll': {
        const obj=a.selector||a.ref?target(a):window;
        obj.scrollBy({left:a.dx||0,top:a.dy??Math.round(innerHeight*.8),behavior:'instant'}); return true;
      }
      case 'wait': {
        const stop=Date.now()+Math.min(10000, Math.max(0,a.ms??3000));
        do {
          if (a.selector && document.querySelector(a.selector)) return true;
          await new Promise(r=>setTimeout(r,100));
        } while(Date.now()<stop);
        return !a.selector;
      }
    }
    const el=target(a);
    el.scrollIntoView({block:'nearest',inline:'nearest'});
    if (el.disabled) throw Error('This element is unavailable.');
    switch(a.action) {
      case 'hover': for (const t of ['pointerover','mouseover','mouseenter','mousemove']) mouse(el,t); break;
      case 'click': case 'double_click':
        if (el.matches('input[type=file]')) throw Error('Use upload to choose a file.');
        for (let i=0;i<(a.action==='click'?1:2);i++) {
          mouse(el,'pointerdown');mouse(el,'mousedown');el.focus();mouse(el,'pointerup');mouse(el,'mouseup');el.click();
        }
        if (a.action==='double_click') mouse(el,'dblclick');
        break;
      case 'drag': {
        const to=target({ref:a.to});
        const d=new DataTransfer();
        for (const t of ['dragstart','drag']) mouse(el,t,d);
        for (const t of ['dragenter','dragover','drop']) mouse(to,t,d);
        mouse(el,'dragend',d); break;
      }
      case 'upload': {
        if (!el.matches('input[type=file]') || !a.file) throw Error('Select an upload field and choose a file in the sidebar.');
        const dt=new DataTransfer();
        dt.items.add(new File([Uint8Array.from(atob(a.file.data),ch=>ch.charCodeAt(0))],a.file.name,{type:a.file.type}));
        el.files=dt.files;
        el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true})); break;
      }
      case 'fill': case 'select': fill(el,String(a.text??''));break;
      case 'press': {
        el.focus();
        const init={key:a.key,bubbles:true,cancelable:true,ctrlKey:!!a.ctrl,shiftKey:!!a.shift,altKey:!!a.alt};
        if (el.dispatchEvent(new KeyboardEvent('keydown',init)) && a.key==='Enter') {
          if (el.matches('button,a')) el.click();
          else if (el.form && !el.matches('textarea')) el.form.requestSubmit();
        }
        el.dispatchEvent(new KeyboardEvent('keyup',init));break;
      }
      default: throw Error('Unknown action');
    }
    return true;
  }
  browser.runtime.onMessage.addListener(m=>{
    if (m.kind==='page') return run(m.args).then(value=>({value}),e=>({error:e.message}));
  });
})();
