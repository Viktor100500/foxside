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
    if(code==='protected')return 'Firefox защищает эту страницу. Автоматическое чтение и ввод недоступны. Для формы можно подготовить текст в панели.';
    if(code==='permission')return 'Firefox запретил доступ. Проверьте разрешения Foxside на сайт или подготовьте текст в панели.';
    if(code==='unsupported')return 'Выберите обычную страницу HTTP или HTTPS.';
    return '';
  }
  function validate(fields,mode) {
    if(!Array.isArray(fields)||fields.length<1||fields.length>20)throw Error('Нужно от 1 до 20 полей.');
    let total=0;
    const seen=new Set();
    return fields.map(x=>{
      const key=mode==='fill_form'?x?.ref:x?.label;
      if(typeof key!=='string'||!key.trim()||key.length>140||seen.has(key)||typeof x.text!=='string')
        throw Error('Проверьте названия, ссылки и значения полей.');
      seen.add(key);
      total+=x.text.length;
      if(total>24000)throw Error('Максимум 24 000 символов.');
      return mode==='fill_form'?{ref:key,text:x.text}:{label:key,text:x.text};
    });
  }
  return {reason,explain,validate,denied};
})();
