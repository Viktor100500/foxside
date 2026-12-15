'use strict';
// Firefox Content scripts / Restricted domains. Runtime checks handle policies and additional domains.
const FoxAccess=(()=>{
  const restricted=new Set([
    'accounts-static.cdn.mozilla.net','accounts.firefox.com','addons.cdn.mozilla.net',
    'addons.mozilla.org','api.accounts.firefox.com','content.cdn.mozilla.net',
    'discovery.addons.mozilla.org','install.mozilla.org','oauth.accounts.firefox.com',
    'profile.accounts.firefox.com','support.mozilla.org','sync.services.mozilla.com'
  ]);
  const denied=new Set();
  const reason=url=>{
    let u;
    try { u=new URL(url); } catch {return 'unsupported';}
    if(!['https:','http:'].includes(u.protocol))return 'unsupported';
    if(restricted.has(u.hostname.replace(/\.$/,'')))return 'protected';
    if(denied.has(u.origin))return 'permission';
    return null;
  };
  function explain(code) {
    if(code==='protected')return 'Firefox protects this page. Foxside can prepare text in the sidebar, but cannot read or fill the page.';
    if(code==='permission')return 'Firefox denied access. Check site permissions for Foxside or prepare text in the sidebar.';
    if(code==='unsupported')return 'Choose an HTTP or HTTPS page.';
    return '';
  }
  function validate(fields,mode) {
    if(!Array.isArray(fields)||fields.length<1||fields.length>20)throw Error('Provide 1 to 20 fields.');
    let total=0;
    const seen=new Set();
    return fields.map(x=>{
      const key=mode==='fill_form'?x?.ref:x?.label;
      if(typeof key!=='string'||!key.trim()||key.length>140||seen.has(key)||typeof x.text!=='string')
        throw Error('Check the field labels, references and values.');
      seen.add(key);
      total+=x.text.length;
      if(total>24000)throw Error('The limit is 24,000 characters.');
      return mode==='fill_form'?{ref:key,text:x.text}:{label:key,text:x.text};
    });
  }
  return {reason,explain,validate,denied};
})();
