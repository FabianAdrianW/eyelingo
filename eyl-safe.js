/* Eyelingo — bezpieczny zapis postępu + komunikaty (web + PWA).
   1. Postęp nauki (srs_progress): gdy zapis nie dojdzie (brak sieci, wygasła sesja, awaria serwera),
      wiersz czeka na tym urządzeniu i wychodzi sam, gdy połączenie wróci. Dotąd błąd był połykany,
      a następna synchronizacja nadpisywała lokalny postęp starszym stanem z bazy.
   2. showToast: ok. 30 miejsc na stronie woła tę funkcję, a nikt jej nie definiował — komunikaty
      („Zapisano!”, „Błąd…”) po cichu przepadały.
   Ładowany PRZED utworzeniem klienta Supabase (supabase-js zapamiętuje fetch). */
(function(){
  'use strict';
  if(window.eylSafe) return;
  var S=window.eylSafe={}, PRE='eyl_outbox_', MAX_TRY=6;
  var raw=window.fetch, base='', apikey='', flushing=null, timer=null;

  /* ── kolejka na urządzeniu: {card_key:{row,ts,n}} osobno dla każdego konta ── */
  function load(uid){ try{ return JSON.parse(localStorage.getItem(PRE+uid)||'{}')||{}; }catch(e){ return {}; } }
  function save(uid,q){ try{ if(Object.keys(q).length) localStorage.setItem(PRE+uid,JSON.stringify(q)); else localStorage.removeItem(PRE+uid); return true; }catch(e){ return false; } }
  function put(rows){
    var ok=true;
    rows.forEach(function(r){ var q=load(r.user_id); q[r.card_key]={row:r,ts:Date.now(),n:0}; ok=save(r.user_id,q)&&ok; });
    paint(); arm(); return ok;
  }
  S.pending=function(uid){ return uid?load(uid):{}; };
  S.drop=function(uid,keys){ if(!uid) return; var q=load(uid), hit=false; [].concat(keys||[]).forEach(function(k){ if(q[k]){ delete q[k]; hit=true; } }); if(hit){ save(uid,q); paint(); } };
  /* nałóż czekające zapisy na stan pobrany z bazy (web: _usrsLoad) */
  S.overlay=function(uid,store){
    var q=load(uid); Object.keys(q).forEach(function(k){ var r=q[k].row;
      store[k]={ef:r.ease_factor,interval:r.interval_days,reps:r.repetitions,due:r.next_review,word:r.word||'',translation:r.translation||'',fc:(r.flashcard_id!=null?r.flashcard_id:null),lang:r.lang||'',ts:q[k].ts}; });
    return store;
  };

  function rowsOf(init){
    try{ var b=JSON.parse(init.body); b=[].concat(b); return b.length && b.every(function(r){ return r&&r.user_id&&r.card_key&&r.next_review; }) ? b : null; }catch(e){ return null; }
  }
  function lost(st){ return st===0||st===401||st===408||st===429||st>=500; }
  function done(){ return new Response(null,{status:201}); }

  window.fetch=function(input,init){
    var url=(typeof input==='string')?input:(input&&(input.url||input.href))||'';
    var m=((init&&init.method)||'GET').toUpperCase();
    if(url.indexOf('/rest/v1/srs_progress')<0 || m==='GET' || m==='HEAD') return raw.apply(this,arguments);
    try{ base=url.split('/rest/v1/')[0]; var h=new Headers((init&&init.headers)||{}); apikey=h.get('apikey')||apikey; }catch(e){}
    var rows=(m==='POST'&&init)?rowsOf(init):null;
    if(!rows) return raw.apply(this,arguments);
    return raw.apply(this,arguments).then(function(res){
      if(lost(res.status)) return put(rows)?done():res;
      if(res.ok){ var u=rows[0].user_id; S.drop(u,rows.map(function(r){ return r.card_key; })); if(Object.keys(load(u)).length) S.flush(); }
      return res;
    },function(err){ if(put(rows)) return done(); throw err; });
  };

  async function session(){ try{ var d=(typeof db!=='undefined')?db:null; return d?(await d.auth.getSession()).data.session:null; }catch(e){ return null; } }
  /* Wysyłka. Zapis nowszy w bazie (np. nauka na telefonie w międzyczasie) wygrywa ze starszym z kolejki. */
  S.flush=function(){
    if(flushing) return flushing;
    flushing=(async function(){
      var s=await session(); if(!s) return;
      var uid=s.user.id, q=load(uid), keys=Object.keys(q); if(!keys.length) return;
      var b=base||(typeof SUPABASE_URL!=='undefined'?SUPABASE_URL:''), H={apikey:apikey||(typeof SUPABASE_KEY!=='undefined'?SUPABASE_KEY:''),Authorization:'Bearer '+s.access_token,'Content-Type':'application/json'};
      if(!b) return;
      for(var i=0;i<keys.length;i+=60){
        var part=keys.slice(i,i+60), newer={}, r;
        try{
          var list='('+part.map(function(k){ return '"'+k.replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"'; }).join(',')+')';
          r=await raw.call(window,b+'/rest/v1/srs_progress?select=card_key,updated_at&user_id=eq.'+uid+'&card_key=in.'+encodeURIComponent(list),{headers:H});
          if(!r.ok) break;
          (await r.json()).forEach(function(x){ if(x.updated_at && q[x.card_key] && Date.parse(x.updated_at)>q[x.card_key].ts) newer[x.card_key]=1; });
          var send=part.filter(function(k){ return !newer[k]; });
          if(send.length){
            r=await raw.call(window,b+'/rest/v1/srs_progress?on_conflict=user_id,card_key',{method:'POST',headers:Object.assign({Prefer:'resolution=merge-duplicates,return=minimal'},H),body:JSON.stringify(uniform(send.map(function(k){ return q[k].row; })))});
            if(lost(r.status)) break;
          }
          var now=load(uid);                                   // w trakcie wysyłki mogła dojść nowa odpowiedź
          part.forEach(function(k){
            if(!now[k] || now[k].ts!==q[k].ts) return;
            if(newer[k] || r.ok) delete now[k]; else if(++now[k].n>=MAX_TRY) delete now[k];
          });
          save(uid,now);
          if(!r.ok) break;
        }catch(e){ break; }
      }
      paint();
    })().then(function(){ flushing=null; arm(); },function(){ flushing=null; arm(); });
    return flushing;
  };
  /* PostgREST wymaga tych samych kolumn w każdym wierszu paczki */
  function uniform(rows){
    var ks={}; rows.forEach(function(r){ Object.keys(r).forEach(function(k){ ks[k]=1; }); });
    return rows.map(function(r){ var o={}; Object.keys(ks).forEach(function(k){ o[k]=r[k]===undefined?null:r[k]; }); return o; });
  }
  function count(){ var n=0; try{ for(var i=0;i<localStorage.length;i++){ var k=localStorage.key(i); if(k&&k.indexOf(PRE)===0) n+=Object.keys(load(k.slice(PRE.length))).length; } }catch(e){} return n; }
  function arm(){ clearTimeout(timer); if(count()) timer=setTimeout(S.flush,20000); }

  /* ── pasek „czeka na wysłanie” ── */
  function css(){
    if(document.getElementById('eyl-safe-css')) return;
    var st=document.createElement('style'); st.id='eyl-safe-css';
    st.textContent='#eyl-off{position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 74px);transform:translateX(-50%);z-index:1900;background:#1a2340;color:#fff;padding:9px 16px;border-radius:12px;font:500 13.5px/1.45 "DM Sans",system-ui,sans-serif;box-shadow:0 8px 28px rgba(26,35,64,.24);width:max-content;max-width:min(92vw,460px);text-align:center;pointer-events:none}'
      +'.eyl-tst{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 28px);transform:translate(-50%,16px);z-index:100200;background:#1a2340;color:#fff;padding:12px 20px;border-radius:12px;font:500 14px/1.45 "DM Sans",system-ui,sans-serif;width:max-content;max-width:min(92vw,520px);text-align:center;box-shadow:0 10px 32px rgba(26,35,64,.24);opacity:0;transition:opacity .2s ease,transform .2s ease;pointer-events:none}'
      +'.eyl-tst.on{opacity:1;transform:translate(-50%,0)}.eyl-tst.good{background:#17693b}.eyl-tst.bad{background:#a9281f}.eyl-tst small{display:block;font-size:12.5px;opacity:.85}'
      +'@media(prefers-reduced-motion:reduce){.eyl-tst{transition:none}}';
    (document.head||document.documentElement).appendChild(st);
  }
  function paint(){
    if(!document.body) return;
    var n=count(), el=document.getElementById('eyl-off');
    if(!n){ if(el){ el.remove(); S.toast('Postęp wysłany.','success'); } return; }
    css();
    if(!el){ el=document.createElement('div'); el.id='eyl-off'; el.setAttribute('role','status'); el.setAttribute('data-nosettle',''); document.body.appendChild(el); }
    el.textContent='Brak połączenia. Postęp zapisany na tym urządzeniu, wyślemy go, gdy sieć wróci.';
  }

  /* ── komunikaty ── */
  var tEl=null, tT=null;
  function human(m){
    m=String(m==null?'':m);
    if(/failed to fetch|load failed|networkerror|network request failed/i.test(m)) return 'Brak połączenia. Sprawdź internet i spróbuj ponownie.';
    if(/jwt expired|invalid jwt|row-level security/i.test(m)) return 'Sesja wygasła. Zaloguj się ponownie.';
    return m;
  }
  S.toast=function(msg,type){
    msg=human(msg); if(!msg||!document.body) return; css();
    var bad=type==='error'||/^Błąd|^Nie udało|^Brak połączenia|^Sesja wygasła/.test(msg), good=type==='success'&&!bad;
    var sub=(type&&!/^(success|error|info|warn|warning)$/.test(type))?String(type):'';
    if(!tEl){ tEl=document.createElement('div'); tEl.setAttribute('aria-live','polite'); tEl.setAttribute('role','status'); tEl.setAttribute('data-nosettle',''); }
    document.body.appendChild(tEl);
    tEl.className='eyl-tst'+(good?' good':bad?' bad':''); tEl.textContent=msg;
    if(sub){ var sm=document.createElement('small'); sm.textContent=sub; tEl.appendChild(sm); }
    void tEl.offsetWidth; tEl.classList.add('on');
    clearTimeout(tT); tT=setTimeout(function(){ tEl.classList.remove('on'); },bad?6000:3400);
  };
  if(typeof window.showToast!=='function') window.showToast=S.toast;

  window.addEventListener('online',function(){ S.flush(); });
  document.addEventListener('visibilitychange',function(){ if(!document.hidden && count()) S.flush(); });
  window.addEventListener('load',function(){ if(count()){ paint(); setTimeout(S.flush,1500); } });
})();
