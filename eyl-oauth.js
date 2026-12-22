/* Eyelingo — logowanie przez Google i Facebooka (web + PWA).
   Przycisk pokazuje się dopiero, gdy dostawca jest włączony w Supabase (publiczne /auth/v1/settings),
   więc po konfiguracji w panelu nie trzeba nic wdrażać. Google blokuje logowanie w przeglądarkach
   wbudowanych (Instagram, Messenger…), dlatego tam jego przycisku nie ma; Facebook tam działa.
   Ładowany synchronicznie, po SUPABASE_URL/KEY nie musi czekać — czyta je dopiero przy użyciu. */
(function(){
  'use strict';
  var PENDING='eyl_oauth_pending', CACHE='eyl_oauth_on', PWA=/\/app(\.html)?$/i.test(location.pathname), cfg=null;
  var NAME={google:'Google',facebook:'Facebook'};
  var T={
    google:{fail:'Nie udało się połączyć z Google. Spróbuj ponownie albo zaloguj się e-mailem.',stop:'Logowanie przez Google zostało przerwane. Spróbuj ponownie albo zaloguj się e-mailem.',ok:'Zalogowano przez Google ✓'},
    facebook:{fail:'Nie udało się połączyć z Facebookiem. Spróbuj ponownie albo zaloguj się e-mailem.',stop:'Logowanie przez Facebooka zostało przerwane. Spróbuj ponownie albo zaloguj się e-mailem.',ok:'Zalogowano przez Facebooka ✓'}
  };
  var NOMAIL='Facebook nie przekazał nam Twojego adresu e-mail. Zezwól na jego udostępnienie albo załóż konto e-mailem.';
  function $(id){ return document.getElementById(id); }
  function inApp(){ try{ return typeof eylIsInAppBrowser==='function' && eylIsInAppBrowser(); }catch(e){ return false; } }
  function msg(t){ try{ if(PWA) showLoginErr(t); else showMsg('auth-msg',t,'error'); }catch(e){} }
  function trk(n,p){ try{ if(typeof track==='function') track(n,{provider:p,surface:PWA?'mobile':'web'}); }catch(e){} }
  function avail(){
    if(cfg) return cfg;
    cfg=(async function(){
      try{ var c=JSON.parse(sessionStorage.getItem(CACHE)||'null'); if(c&&c.google&&c.facebook) return c; }catch(e){}
      try{
        var r=await fetch(SUPABASE_URL+'/auth/v1/settings',{headers:{apikey:SUPABASE_KEY}}); if(!r.ok) return {};
        var x=((await r.json())||{}).external||{}, o={google:!!x.google,facebook:!!x.facebook};
        try{ sessionStorage.setItem(CACHE,JSON.stringify(o)); }catch(e){}
        return o;
      }catch(e){ return {}; }
    })();
    return cfg;
  }
  window.eylOAuthInit=function(){
    return avail().then(function(c){
      var g=!!c.google&&!inApp(), f=!!c.facebook, a=$('auth-google'), b=$('auth-facebook'), box=$('auth-oauth');
      if(a) a.hidden=!g; if(b) b.hidden=!f; if(box) box.hidden=!(g||f);
      try{ if(!PWA) updateAuthUI(); }catch(e){}
    });
  };
  function pend(){ try{ var s=String(localStorage.getItem(PENDING)||'').split('|'), t=Number(s[0])||0; return (t&&Date.now()-t<900000)?(NAME[s[1]]?s[1]:'google'):''; }catch(e){ return ''; } }
  window.eylOAuthPending=function(){ return !!pend(); };
  window.eylOAuthClear=function(){ var p=pend(); if(p) window._eylOAuthProv=p; try{ localStorage.removeItem(PENDING); }catch(e){} };
  window.eylOAuthText=function(kind,err){ var p=window._eylOAuthProv||'google'; if(kind==='stop'&&p==='facebook'&&/email/i.test(String(err||''))) return NOMAIL; return T[p][kind]; };
  window.eylOAuth=async function(p){
    if(!NAME[p]) return; var b=$('auth-'+p); if(b) b.disabled=true;
    try{ localStorage.setItem(PENDING,Date.now()+'|'+p); }catch(e){}
    trk('oauth_start',p);
    try{
      var o={redirectTo:'https://www.eyelingo.app/'+(PWA?'app.html':'')};
      if(p==='google') o.queryParams={prompt:'select_account'}; else o.scopes='email,public_profile';
      var r=await db.auth.signInWithOAuth({provider:p,options:o}); if(r&&r.error) throw r.error;
    }catch(e){ if(b) b.disabled=false; eylOAuthClear(); msg(T[p].fail); }
  };
  /* „Wstecz” ze strony dostawcy przywraca stronę z pamięci z zablokowanym przyciskiem */
  window.addEventListener('pageshow',function(e){ if(e.persisted) ['google','facebook'].forEach(function(p){ var b=$('auth-'+p); if(b) b.disabled=false; }); });

  /* PWA: supabase-js sam przejmuje sesję z adresu; tu tylko błąd i analityka. Strona robi to w eylHandleAuthCallback. */
  window.eylOAuthReturn=function(){
    try{
      var q=new URLSearchParams(location.hash.replace(/^#/,'')), s=new URLSearchParams(location.search), err=q.get('error_description')||s.get('error_description')||q.get('error')||s.get('error');
      if(err && pend()){ eylOAuthClear(); try{ history.replaceState(null,'',location.pathname); }catch(e){} setTimeout(function(){ msg(eylOAuthText('stop',err)); },400); }
      if(typeof db!=='undefined' && db) db.auth.onAuthStateChange(function(ev){ if(ev==='SIGNED_IN' && pend()){ eylOAuthClear(); trk('oauth_done',window._eylOAuthProv); } });
    }catch(e){}
  };
})();
