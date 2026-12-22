/* ═══════════════════════════════════════════════════════════════════════
   Eyelingo — TRYB NAUCZYCIELA (web index.html + PWA app.html)
   Dwa istniejące konta łączą się kodem/QR; jedno występuje jako nauczyciel (PRO).
   Baza: migracja supabase/migrations/20261021_tutor_mode.sql (tutor_links, tutor_link_sets, tutor_link_codes + RPC).
   Zasady:
   • nauka w trybie nauczyciela NIE zapisuje się do powtórek nauczyciela; lekcja z uczniem zapisuje się na KARCIE UCZNIA
     (tutor_lesson_progress, migracja 20261222) i przechodzi na jego konto, gdy je podepnie,
   • uczeń nie musi mieć konta: karta = tutor_links bez student_id; kod można wysłać później,
   • tryb żyje tylko w sesji karty (sessionStorage) — po zamknięciu karty wraca normalny zapis,
   • bez wdrożonej migracji wszystko degraduje się do komunikatu, nic się nie wysypuje.
   ═══════════════════════════════════════════════════════════════════════ */
(function(){
  'use strict';
  if(window.EylTutor) return;
  var T = window.EylTutor = {};
  var SS = 'eyl_tutor_mode';
  var IS_PWA = !!document.getElementById('s-mine') && !document.getElementById('mat-main-content');

  /* ───── narzędzia ───── */
  function DB(){ try{ return (typeof db!=='undefined' && db) ? db : (window.db||null); }catch(e){ return window.db||null; } }
  function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function toast(m,bad){ try{ if(typeof window.eylNote==='function'){ window.eylNote(m,!bad); return; } }catch(e){} try{ if(typeof window.showToast==='function'){ window.showToast(m,bad?'error':'success'); return; } }catch(e){} }
  function $(id){ return document.getElementById(id); }
  async function uid(){ try{ var d=DB(); if(!d) return null; var s=(await d.auth.getSession()).data.session; return s?s.user.id:null; }catch(e){ return null; } }

  /* Kod: 8 znaków A–Z2–9 (bez 0/O/1/I). Akceptuje małe litery, myślnik, spacje, pełny link ?join= */
  T.normCode = function(raw){
    var s = String(raw||'');
    var m = s.match(/[?&]join=([A-Za-z0-9-]+)/);
    if(m) s = m[1];
    return s.toUpperCase().replace(/[^A-Z0-9]/g,'');
  };
  T.fmtCode = function(c){ c=String(c||''); return c.length===8 ? c.slice(0,4)+'-'+c.slice(4) : c; };
  T.joinUrl = function(code){ return location.origin + '/?join=' + encodeURIComponent(code); };

  /* ───── RPC z mapowaniem błędów ───── */
  var ERR = {
    pro_required:'Tryb nauczyciela wymaga konta PRO.',
    too_many_attempts:'Za dużo błędnych prób. Spróbuj ponownie za 10 minut.',
    too_many_codes:'Masz już 20 aktywnych kodów. Poczekaj, aż któryś wygaśnie lub zostanie użyty.',
    not_authenticated:'Zaloguj się, aby kontynuować.',
    not_found:'Nie znaleziono powiązania.',
    bad_label:'Wpisz imię ucznia (do 80 znaków).',
    too_many_students:'Masz już 300 uczniów. Usuń nieaktywnych, aby dodać kolejnych.'
  };
  var CODE_ERR={
    already_linked:'Masz już połączenie z tym nauczycielem.',
    expired_code:'Ten kod wygasł. Poproś nauczyciela o nowy.',
    used_code:'Ten kod został już wykorzystany. Poproś nauczyciela o nowy.',
    own_code:'To Twój własny kod. Wyślij go uczniowi.'
  };
  function codeErr(r){ return CODE_ERR[r&&r.error]||'Nieprawidłowy lub wygasły kod.'; }
  function mapErr(e){
    var m=String((e&&e.message)||e||''), c=String((e&&e.code)||'');
    if(c==='PGRST202' || /Could not find the function|schema cache|does not exist|relation .* does not exist/i.test(m)) return 'Funkcja jest w przygotowaniu (baza nie ma jeszcze migracji trybu nauczyciela).';
    for(var k in ERR){ if(m.indexOf(k)>=0) return ERR[k]; }
    return 'Błąd: '+m;
  }
  async function rpc(name,args){
    var d=DB(); if(!d) throw new Error('Brak połączenia z bazą.');
    var r=await d.rpc(name,args||{});
    if(r.error){
      var er=new Error(mapErr(r.error)); er.raw=r.error;
      if(er.message.indexOf('w przygotowaniu')>=0) window.__tutorNoDb=true;   // migracja nie wdrożona → funkcja niewidoczna
      throw er;
    }
    return r.data;
  }
  async function isPro(){
    try{
      if(typeof window.eylIsPremium==='function') return !!(await window.eylIsPremium());
      var u=await uid(); if(!u) return false;
      var r=await DB().from('profiles').select('is_premium,premium_until').eq('user_id',u).maybeSingle();
      var p=r&&r.data; if(!p) return false;
      var until=p.premium_until?new Date(p.premium_until):null;
      return !!(p.is_premium && (!until || until>new Date()));
    }catch(e){ return false; }
  }

  /* ═══════ 1. STRAŻ ZAPISU — w trybie nauczyciela nic nie trafia do powtórek ═══════ */
  T.on = function(){ return !!window._tutorMode; };
  // tryb nie przeżywa odświeżenia poza „Moje fiszki" (web) i w ogóle nie przeżywa go w aplikacji
  try{ window._tutorMode = !IS_PWA && sessionStorage.getItem(SS)==='1' && /^#(community|strefa)/.test(location.hash); }catch(e){ window._tutorMode=false; }

  /* Lekcja: czyj postęp zapisujemy. null = nic nie zapisujemy (samo oglądanie). */
  var _v3=false, _rawFrom=null, _lesson=null;      // _lesson = {link,name,store:{klucz:{ef,interval,reps,due,word,translation,fc,lang,ts}},dirty:{}}
  function rowToRec(r){ return {ef:+r.ease_factor,interval:r.interval_days,reps:r.repetitions,due:String(r.next_review||'').slice(0,10),word:r.word||'',translation:r.translation||'',fc:(r.flashcard_id!=null?r.flashcard_id:null),lang:r.lang||'',ts:r.updated_at?Date.parse(r.updated_at):Date.now()}; }
  async function probeV3(){
    if(_v3) return true;
    try{ var r=await DB().from('tutor_lesson_progress').select('link_id').limit(1); _v3=!(r&&r.error)&&Array.isArray(r&&r.data); }catch(e){ _v3=false; }
    return _v3;
  }
  async function openLesson(s){
    if(!_v3){ _lesson=null; return; }
    if(_lesson && _lesson.link===s.link_id){ _lesson.name=nm(s); return; }
    var st={}, from=0;
    try{ while(true){ var r=await DB().from('tutor_lesson_progress').select('card_key,word,translation,lang,flashcard_id,ease_factor,repetitions,interval_days,next_review,updated_at').eq('link_id',s.link_id).order('card_key',{ascending:true}).range(from,from+999); var d=(r&&r.data)||[]; d.forEach(function(x){ st[x.card_key]=rowToRec(x); }); if(d.length<1000) break; from+=1000; } }catch(e){}
    _lesson={link:s.link_id,name:nm(s),store:st,dirty:{}};
  }
  T.prog=function(k){ var x=_lesson&&_lesson.store[k]; return x?{r:x.reps,iv:x.interval,ef:x.ef}:null; };
  var _flushing=null, _warned=false;
  function flush(){
    var L=_lesson; if(!L||_flushing) return _flushing||Promise.resolve();
    var ks=Object.keys(L.dirty).slice(0,200); if(!ks.length) return Promise.resolve();
    var rows=ks.map(function(k){ var x=L.store[k]; return {link_id:L.link,card_key:k,word:String(x.word||'').slice(0,300),translation:String(x.translation||'').slice(0,300),lang:x.lang||'',flashcard_id:x.fc,ease_factor:x.ef,repetitions:x.reps,interval_days:x.interval,next_review:x.due,updated_at:new Date(x.ts).toISOString()}; });
    var stamp={}; ks.forEach(function(k){ stamp[k]=L.dirty[k]; });
    _flushing=Promise.resolve(DB().from('tutor_lesson_progress').upsert(rows,{onConflict:'link_id,card_key'})).then(function(r){
      _flushing=null;
      if(r&&r.error) throw r.error;
      ks.forEach(function(k){ if(L.dirty[k]===stamp[k]) delete L.dirty[k]; }); _warned=false;
      if(Object.keys(L.dirty).length) return flush();
    }).catch(function(e){ _flushing=null; console.warn('[lekcja] zapis',e&&e.message); if(!_warned){ _warned=true; toast('Nie udało się zapisać postępu z lekcji. Spróbujemy ponownie przy następnym słowie.',true); } });
    return _flushing;
  }
  function record(rows){
    if(!_lesson||!window._tutorMode) return;
    [].concat(rows||[]).forEach(function(r){
      var k=r&&r.card_key; if(!k||r.repetitions==null) return;
      var o=_lesson.store[k]||{}; r=Object.assign({word:o.word,translation:o.translation,lang:o.lang,flashcard_id:o.fc,ease_factor:o.ef||2.5,interval_days:o.interval||1,next_review:o.due||new Date().toISOString()},r,{updated_at:null});
      _lesson.store[k]=rowToRec(r); _lesson.dirty[k]=(_lesson.dirty[k]||0)+1;
    });
    flush();
  }
  T.isLesson=function(){ return !!(_lesson&&window._tutorMode); };

  var BLOCKED = {srs_progress:1, word_progress:1, grammar_progress:1};
  var WRITES  = {upsert:1, insert:1, update:1, delete:1};
  function nullBuilder(){
    var done=Promise.resolve({data:null,error:null,status:204,count:null});
    var b={};
    ['select','eq','neq','in','is','match','order','limit','single','maybeSingle','not','filter','range','returns'].forEach(function(k){ b[k]=function(){ return b; }; });
    b.then=function(a,r){ return done.then(a,r); };
    b['catch']=function(r){ return done['catch'](r); };
    b['finally']=function(f){ return done['finally'](f); };
    return b;
  }
  function guardDb(){
    var d=DB(); if(!d || d.__tutorGuard || typeof d.from!=='function') return !!(d&&d.__tutorGuard);
    var orig=d.from.bind(d); _rawFrom=orig;
    d.from=function(t){
      var q=orig(t);
      if(window._tutorMode && BLOCKED[t]){
        return new Proxy(q,{ get:function(tg,p){
          if(WRITES[p]) return function(v){ if(t==='srs_progress' && (p==='upsert'||p==='insert')) record(v); return nullBuilder(); };
          var v=tg[p]; return (typeof v==='function') ? v.bind(tg) : v;
        }});
      }
      return q;
    };
    d.__tutorGuard=true; return true;
  }
  // lokalny cache powtórek (web: usrsRecord/_usrsSaveAll; PWA: nazwy z app.html poniżej)
  function guardFns(){
    ['usrsRecord','_usrsSaveAll','_pwSaveSRS','pwSaveSRS','_pwRecord'].forEach(function(n){
      var f=window[n]; if(typeof f!=='function' || f.__tutorGuard) return;
      var w=function(card,ns){ if(window._tutorMode && n==='usrsRecord' && card && ns) lessonFromCard(card,ns); if(window._tutorMode) return (n==='usrsRecord'||/Record|Save/.test(n)) ? Promise.resolve() : undefined; return f.apply(this,arguments); };
      w.__tutorGuard=true; window[n]=w;
    });
  }
  // web: usrsRecord(card,newSRS) → karta ucznia; kształt jak w srs_progress
  function lessonFromCard(card,ns){
    if(!_lesson) return;
    var w=String(card.word||card.front||'').trim(), tr=String(card.translation||card.back||'').trim(); if(!w||!tr) return;
    var k=(typeof window._usrsCK==='function')?window._usrsCK(w,tr):(w+'|'+tr).toLowerCase(), o=_lesson.store[k]||{};
    try{ if(window._trybSessionActive && window._trybKnowBefore && !(k in window._trybKnowBefore)) window._trybKnowBefore[k]={ef:o.ef,reps:o.reps,interval:o.interval,word:w,translation:tr}; }catch(e){}
    record({card_key:k,word:w,translation:tr,lang:card.lang||window._trybStudyLang||'',flashcard_id:(card.id!=null?card.id:null),ease_factor:ns.ease_factor,repetitions:ns.repetitions,interval_days:ns.interval_days,next_review:ns.next_review});
  }
  // odczyt: w trybie nauczyciela silnik nauki liczy od postępu ucznia, nigdy od postępu nauczyciela
  function guardLoad(){
    var f=window._usrsLoad; if(typeof f!=='function'||f.__tutorGuard) return;
    var w=function(){ return window._tutorMode ? ((_lesson&&_lesson.store)||{}) : f.apply(this,arguments); };
    w.__tutorGuard=true; window._usrsLoad=w;
  }
  (function installGuards(){
    var tries=0;
    (function tick(){
      var okDb=guardDb(); guardFns(); guardLoad();
      if(!okDb && tries++<200) setTimeout(tick,100);
      else if(tries++<30) setTimeout(tick,500);    // funkcje mogą pojawić się po załadowaniu skryptów strony
    })();
  })();

  /* ═══════ 2. MODALE ═══════ */
  function css(){
    if($('tmd-css')) return;
    var s=document.createElement('style'); s.id='tmd-css';
    s.textContent=
      '.tmd-ov{position:fixed;inset:0;z-index:100001;background:rgba(26,35,64,.45);display:flex;align-items:center;justify-content:center;padding:18px}'
     +'.tmd{width:100%;max-width:440px;max-height:88vh;overflow:auto;background:#fff;border-radius:18px;box-shadow:0 18px 60px rgba(26,35,64,.25);padding:22px;font-family:"DM Sans",system-ui,sans-serif;color:var(--navy,#1a2340)}'
     +'.tmd h3{margin:0 0 6px;font-size:18px;font-weight:600}.tmd p{margin:0 0 14px;font-size:14px;line-height:1.5;color:var(--dim,#5b6478)}'
     +'.tmd-in{width:100%;box-sizing:border-box;padding:12px 14px;border:1.5px solid var(--border2,#d8d2c0);border-radius:12px;font-size:20px;letter-spacing:3px;text-transform:uppercase;text-align:center;font-family:inherit}'
     +'.tmd-in.tmd-txt{letter-spacing:0;text-transform:none;text-align:left;font-size:15px}'
     +'.tmd-row{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:14px}'
     +'.tmd-b{padding:10px 18px;border-radius:100px;font-size:14px;font-weight:500;cursor:pointer;font-family:inherit;border:1.5px solid var(--border2,#d8d2c0);background:transparent;color:var(--navy,#1a2340)}'
     +'.tmd-b.p{background:var(--navy,#1a2340);color:#fff;border-color:var(--navy,#1a2340)}.tmd-b.o{background:var(--orange,#c96a2a);color:#fff;border-color:var(--orange,#c96a2a)}.tmd-b.d{color:#b3261e;border-color:#e3b4b0}'
     +'.tmd-b[disabled]{opacity:.5;cursor:default}'
     +'.tmd-code{font-size:32px;font-weight:700;letter-spacing:5px;text-align:center;padding:12px;border-radius:14px;background:rgba(26,35,64,.06);margin:8px 0;user-select:all}'
     +'#tutor-scan{position:fixed;inset:0;z-index:100000;background:#0b1020;display:flex;flex-direction:column;color:#fff}'
     +'.tsc-top{display:flex;align-items:center;justify-content:space-between;padding:calc(env(safe-area-inset-top,0px) + 14px) 18px 12px;font-size:16px}'
     +'.tsc-x{width:40px;height:40px;border-radius:50%;border:0;background:rgba(255,255,255,.14);color:#fff;font-size:24px;line-height:1;cursor:pointer}'
     +'.tsc-view{position:relative;flex:1;min-height:0;overflow:hidden}.tsc-view video{width:100%;height:100%;object-fit:cover}'
     +'.tsc-frame{position:absolute;left:50%;top:50%;width:min(68vw,320px);aspect-ratio:1;transform:translate(-50%,-50%);border:3px solid #fff;border-radius:22px;box-shadow:0 0 0 100vmax rgba(5,8,18,.55)}'
     +'.tsc-msg{margin:0;padding:16px 20px calc(env(safe-area-inset-bottom,0px) + 18px);text-align:center;font-size:14px;color:rgba(255,255,255,.85)}'
     +'#mat-sidebar.tutor-on #mat-sb-continue,#mat-sidebar.tutor-on #mat-sb-catalogs{display:none!important}'
     +'#tutor-sb .tsb-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}#tutor-sb .tsb-head .eyl-sbl{margin:0!important}'
     +'#tutor-sb .tsb-plus{width:24px;height:24px;border-radius:50%;border:0;background:var(--orange,#c96a2a);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0}#tutor-sb .tsb-plus svg{width:13px;height:13px}'
     +'#tutor-sb .eyl-sbt{font:inherit}#tutor-sb .tsb-av{font-size:13px;font-weight:700;color:var(--navy,#1a2340)}#tutor-sb .eyl-sbt.is-accent .tsb-av{color:#fff}'
     +'#tutor-sb .eyl-sbt-ic svg{width:15px;height:15px}'
     +'#tutor-sb .tsb-empty{font-size:12.5px;line-height:1.5;color:var(--dim2,#646c80);margin:10px 2px 0}'
     +'@media(max-width:768px){#tutor-sb .tsb-list{display:flex;gap:8px;overflow-x:auto;padding-bottom:4px;scrollbar-width:none}#tutor-sb .tsb-list::-webkit-scrollbar{display:none}#tutor-sb .eyl-sbt{flex:0 0 auto;width:auto!important;min-width:150px;max-width:200px;margin:0!important}}'
     +'.tmd-qr{display:flex;justify-content:center;margin:10px 0}.tmd-qr svg{width:190px;height:190px}'
     +'.tmd-err{color:#b3261e;font-size:13px;margin-top:8px;min-height:16px}'
     +'.tmd-chk{display:flex;align-items:center;gap:10px;padding:10px 6px;border-bottom:1px solid rgba(26,35,64,.08);font-size:14px;cursor:pointer}'
     +'.tmd-chk input{width:18px;height:18px}.tmd-chk small{color:var(--dim2,#646c80);margin-left:auto}'
     +'.tmd-menu{display:flex;flex-direction:column;gap:8px;margin-top:10px}.tmd-menu .tmd-b{width:100%;text-align:center;padding:13px}'
     +'@media (max-width:600px){.tmd-ov{align-items:flex-end;padding:0}.tmd{max-width:none;border-radius:20px 20px 0 0;padding-bottom:calc(22px + env(safe-area-inset-bottom,0px))}}'
     +'#tutor-panel{display:none}'
     /* nagłówek „Moje fiszki”: rząd 1 = tytuł + przełącznik, rząd 2 = pasek narzędzi (szukaj po lewej, tworzenie po prawej) */
     +'#mat-main-content > .page-head{display:grid!important;grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"t s" "a a";align-items:start!important;column-gap:24px;row-gap:20px}'
     +'#mat-main-content > .page-head > div:first-child{grid-area:t;min-width:0}'
     +'#mat-main-content > .page-head > .tsw{grid-area:s;align-self:start;margin-top:6px}'
     +'#mat-main-content > .page-head > div:nth-child(2){grid-area:a;display:flex!important;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}'
     +'#mat-main-content > .page-head #mat-search{flex:0 1 340px;width:auto!important;min-width:180px;margin-right:auto}'
     +'#mat-main-content.tutor-on > .page-head > div:nth-child(2){display:none!important}'
     +'#mat-main-content.tutor-on > *:not(.page-head):not(#tutor-panel){display:none !important}'
     +'#mat-main-content.tutor-on #tutor-panel{display:block}'
     +'#mat-main-content.tutor-on #mat-search,#mat-main-content.tutor-on #mat-create-btn,#mat-main-content.tutor-on #mat-create-ai-btn{display:none !important}'
     +'#s-mine.tutor-on #tutor-panel{display:block}'
     +'#s-mine.tutor-on #mine-list,#s-mine.tutor-on #ns-entry,#s-mine.tutor-on #tutor-student-bar{display:none !important}'
     /* przełącznik (web) */
     +'.tsw{display:inline-flex;align-items:center;gap:10px;padding:7px 8px 7px 16px;border-radius:100px;border:1.5px solid var(--border2,#d8d2c0);background:#fff;cursor:pointer;font:500 14px "DM Sans",system-ui,sans-serif;color:var(--navy,#1a2340);white-space:nowrap;transition:.2s}'
     +'.tsw:hover{border-color:var(--navy,#1a2340)}.tsw.on{border-color:var(--orange,#c96a2a);background:rgba(201,106,42,.08)}'
     +'.tsw-track{position:relative;width:46px;height:26px;border-radius:100px;background:#cfc9b8;transition:.2s;flex-shrink:0}'
     +'.tsw-knob{position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.28);transition:.22s cubic-bezier(.3,1.3,.5,1)}'
     +'.tsw.on .tsw-track{background:var(--orange,#c96a2a)}.tsw.on .tsw-knob{left:23px}'
     /* przełącznik (aplikacja) */
     +'.tseg{position:relative;display:grid;grid-template-columns:1fr 1fr;padding:4px;border-radius:14px;background:rgba(26,35,64,.07);margin:0 0 18px}'
     +'.tseg-ind{position:absolute;top:4px;bottom:4px;left:4px;width:calc(50% - 4px);border-radius:11px;background:#fff;box-shadow:0 1px 6px rgba(26,35,64,.16);transition:transform .25s cubic-bezier(.3,1.2,.5,1)}'
     +'.tseg.on .tseg-ind{transform:translateX(100%);background:var(--orange,#c96a2a)}'
     +'.tseg button{position:relative;z-index:1;border:0;background:transparent;padding:11px 6px;font-weight:600;font-size:14px;font-family:inherit;color:var(--dim,#5b6478);cursor:pointer;border-radius:11px;transition:color .2s}'
     +'.tseg:not(.on) button[data-m="0"],.tseg.on button[data-m="1"]{color:var(--navy,#1a2340)}.tseg.on button[data-m="1"]{color:#fff}'
     /* panel */
     +'.tp-note{display:flex;align-items:flex-start;gap:9px;padding:11px 14px;border-radius:12px;background:rgba(201,106,42,.09);color:var(--navy,#1a2340);font-size:13.5px;line-height:1.45;margin:0 0 18px}.tp-note svg{flex-shrink:0;margin-top:2px;color:var(--orange,#c96a2a)}'
     +'.tp-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 14px;flex-wrap:wrap}'
     +'.tp-h{font-size:20px;font-weight:600;color:var(--navy,#1a2340);line-height:1.2}.tp-sub{font-size:13px;color:var(--dim2,#646c80);margin-top:3px}'
     +'.tb{display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:10px 18px;border-radius:100px;border:1.5px solid var(--border2,var(--line2,#d8d2c0));background:#fff;color:var(--navy,#1a2340);font:500 14px "DM Sans",system-ui,sans-serif;font-family:inherit;cursor:pointer;transition:.15s;white-space:nowrap}'
     +'.tb:hover{border-color:var(--navy,#1a2340)}.tb.pri{background:var(--orange-btn,var(--orange,#c96a2a));border-color:transparent;color:#fff}.tb.navy{background:var(--navy,#1a2340);border-color:transparent;color:#fff}.tb.orange{border-color:var(--orange,#c96a2a);color:var(--orange,#c96a2a);background:transparent}'
     +'.tb.ghost{background:transparent}.tb.icon{padding:9px 11px}.tb.sm{padding:7px 13px;font-size:13px}.tb.big{width:100%;padding:15px;font-size:15px;margin-top:6px}.tb.back{padding:7px 14px;font-size:13px;margin:0 0 14px}'
     +'.tp-list{display:flex;flex-direction:column;gap:10px}'
     +'.sr{display:flex;align-items:center;gap:14px;width:100%;box-sizing:border-box;text-align:left;padding:14px 16px;border-radius:16px;border:1.5px solid var(--border,var(--line,#e6e0d0));background:#fff;cursor:pointer;font-family:inherit;color:var(--navy,#1a2340);transition:.15s}.sr:hover{border-color:var(--navy,#1a2340);transform:translateY(-1px)}'
     +'.sr-av{width:42px;height:42px;border-radius:50%;background:rgba(26,35,64,.09);color:var(--navy,#1a2340);display:inline-flex;align-items:center;justify-content:center;font-weight:600;font-size:17px;flex-shrink:0}.sr-av.big{width:52px;height:52px;font-size:21px}'
     +'.sr-tx{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}.sr-tx b{font-size:15.5px;font-weight:600}.sr-tx small{font-size:13px;color:var(--dim2,#646c80)}.sr-ch{color:var(--dim2,#646c80);display:flex}'
     +'.tp-steps{display:flex;flex-direction:column;gap:12px;max-width:560px}'
     +'.tp-step{display:flex;gap:14px;align-items:flex-start;padding:14px 16px;border-radius:16px;background:#fff;border:1.5px solid var(--border,var(--line,#e6e0d0))}'
     +'.tp-step>span{width:28px;height:28px;border-radius:50%;background:var(--navy,#1a2340);color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:13px;font-weight:600;flex-shrink:0}.tp-step b{display:block;font-size:14.5px}.tp-step small{display:block;font-size:13px;color:var(--dim2,#646c80);margin-top:2px;line-height:1.45}'
     +'.th{display:flex;align-items:center;gap:14px;margin:0 0 14px}.th-tx{flex:1;min-width:0}.th-tx .tp-h{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
     +'.tp-actions{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 22px}'
     +'.tgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:14px}'
     +'.tc{display:flex;flex-direction:column;border:1.5px solid var(--border,#e6e0d0);border-radius:16px;background:#fff;overflow:hidden}'
     +'.tc-top{display:flex;align-items:center;gap:12px;padding:15px 16px 10px;cursor:pointer}.tc-fl{width:38px;height:38px;border-radius:10px;background:rgba(26,35,64,.06);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;color:var(--navy,#1a2340)}'
     +'.tc-tx{min-width:0;display:flex;flex-direction:column;gap:2px}.tc-tx b{font-size:15px;font-weight:600;color:var(--navy,#1a2340);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tc-tx small{font-size:12.5px;color:var(--dim2,#646c80)}'
     +'.tc-act{display:flex;gap:7px;flex-wrap:wrap;padding:6px 16px 14px}'
     +'.tc-ft{margin-top:auto;border-top:1px solid rgba(26,35,64,.08);padding:8px 12px;display:flex;justify-content:flex-end}'
     +'.tc-un{border:0;background:transparent;color:#b3261e;font:500 12.5px "DM Sans",system-ui,sans-serif;font-family:inherit;cursor:pointer;padding:6px 8px;border-radius:8px}.tc-un:hover{background:rgba(179,38,30,.08)}'
     +'.trows{display:flex;flex-direction:column;gap:10px}'
     +'.trow{display:flex;align-items:center;gap:12px;padding:12px 10px 12px 14px;border-radius:16px;background:#fff;border:.5px solid var(--line,#e6e0d0);cursor:pointer}'
     +'.trow-ic{width:40px;height:40px;border-radius:12px;background:var(--paper2,rgba(26,35,64,.06));display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;color:var(--navy,#1a2340)}'
     +'.trow-tx{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}.trow-tx b{font-size:15px;font-weight:600;color:var(--navy,#1a2340);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.trow-tx small{font-size:12.5px;color:var(--dim2,#646c80)}'
     +'.trow-b{width:40px;height:40px;border-radius:12px;border:0;background:transparent;color:var(--dim,#5b6478);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0}.trow-b:active{background:rgba(26,35,64,.08)}.trow-b.d{color:#b3261e}'
     +'#s-mine .tp-actions .tb{flex:1 1 calc(50% - 8px)}#s-mine .tp-actions .tb:last-child{flex-basis:100%}#s-mine .tp-bar .tb{width:100%}'
     +'.tp-empty{padding:26px 10px;text-align:center;color:var(--dim2,#646c80);font-size:14px;line-height:1.6}'
     +'#tutor-pill.pwa{white-space:nowrap;left:50%;transform:translateX(-50%);bottom:calc(env(safe-area-inset-bottom,0px) + 90px);max-width:calc(100% - 28px);font-size:12px;padding:8px 8px 8px 14px}'
     +'#tutor-pill{position:fixed;left:14px;bottom:14px;z-index:100000;display:none;align-items:center;gap:10px;padding:9px 14px;border-radius:100px;background:var(--orange,#c96a2a);color:#fff;font:500 13px "DM Sans",system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.2)}'
     +'#tutor-pill button{border:0;background:rgba(255,255,255,.25);color:#fff;border-radius:100px;padding:4px 10px;font:inherit;cursor:pointer}'
     +'.tp-inv{display:flex;align-items:center;justify-content:space-between;gap:18px;flex-wrap:wrap;padding:16px 18px;border-radius:16px;background:var(--navy,#1a2340);color:#fff;margin:0 0 18px}.tp-inv>div{flex:1 1 300px}.tp-inv b{font-weight:600}.tp-inv>div>b{display:block;font-size:16px}.tp-inv span{display:block;margin-top:3px;font-size:14px;line-height:1.5;color:rgba(255,255,255,.84)}.tp-inv span b{color:#fff}'
     +'.tut-tag{font-size:12.5px;font-weight:500;line-height:1.4;color:var(--orange,#a94c13);margin:0 0 3px}'
     +'.tmd-lab{display:block;font-size:14px;font-weight:500;margin:0 0 6px}.tmd-wait{padding:11px 14px;border-radius:12px;background:rgba(26,35,64,.06);color:var(--navy,#1a2340)!important}'
     +'.tut-inv{padding:13px 15px;margin:0 0 16px;border-radius:12px;background:var(--navy,#1a2340);color:#fff;font-size:14px;line-height:1.5;text-align:left}.tut-inv b{display:block;font-weight:600}'
     +'#tutor-student-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 14px;font-size:13px;color:var(--dim2,#646c80)}'
     +'.tsb-chip{display:inline-flex;align-items:center;gap:6px;padding:5px 6px 5px 12px;border-radius:100px;background:rgba(26,35,64,.07);color:var(--navy,#1a2340)}'
     +'.tsb-chip button{border:0;background:transparent;cursor:pointer;color:var(--dim2,#646c80);font-size:15px;line-height:1;padding:0 6px}'
     +'.tsb-join{padding:6px 14px;border-radius:100px;border:1.5px solid var(--navy,#1a2340);background:transparent;color:var(--navy,#1a2340);font:500 12.5px "DM Sans",system-ui,sans-serif;cursor:pointer}';
    document.head.appendChild(s);
  }
  function modal(inner){
    css();
    var ov=document.createElement('div'); ov.className='tmd-ov';
    ov.innerHTML='<div class="tmd" role="dialog" aria-modal="true">'+inner+'</div>';
    document.body.appendChild(ov);
    function close(){ try{ document.removeEventListener('keydown',key,true); ov.remove(); }catch(e){} }
    function key(e){ if(e.key==='Escape'){ e.preventDefault(); close(); } }
    document.addEventListener('keydown',key,true);
    ov.addEventListener('mousedown',function(e){ if(e.target===ov) close(); });
    return {ov:ov, box:ov.firstChild, close:close, q:function(s){ return ov.querySelector(s); }};
  }
  function confirmBox(title,body,okLabel,danger){
    return new Promise(function(res){
      var m=modal('<h3>'+esc(title)+'</h3><p>'+esc(body)+'</p><div class="tmd-row"><button class="tmd-b" data-x="0">Anuluj</button><button class="tmd-b '+(danger?'d':'p')+'" data-x="1">'+esc(okLabel||'OK')+'</button></div>');
      m.ov.addEventListener('click',function(e){ var b=e.target.closest&&e.target.closest('[data-x]'); if(b){ m.close(); res(b.getAttribute('data-x')==='1'); } });
      m.ov.addEventListener('mousedown',function(e){ if(e.target===m.ov) res(false); });
    });
  }
  function infoBox(title,body){ var m=modal('<h3>'+esc(title)+'</h3><p>'+esc(body)+'</p><div class="tmd-row"><button class="tmd-b p" data-x="1">OK</button></div>'); m.ov.addEventListener('click',function(e){ if(e.target.closest&&e.target.closest('[data-x]')) m.close(); }); }

  /* ═══════ 3. NAUCZYCIEL ═══════ */
  var _students=[];            // [{link_id,student_id,label,student_name,sets:[ids]}]
  var _view='list', _cur=null; // 'list' | 'student'
  var _curSets=[], _pending=null, _target=null, _studyAt=0;

  var IC={
    chev:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>',
    eye:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>',
    plus:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    spark:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9z"/></svg>',
    more:'<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
    unlink:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    info:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/></svg>',
    users:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.4"/><path d="M2.5 20c.6-3.6 3.2-5.6 6.5-5.6s5.9 2 6.5 5.6M16 4.8a3.2 3.2 0 010 6.2M18.5 14.6c1.7.7 2.8 2.4 3 5.4"/></svg>',
    card:'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/></svg>'
  };

  function root(){ return IS_PWA ? $('s-mine') : $('mat-main-content'); }
  function syncSwitch(){
    var on=T.on();
    var b=$('tutor-toggle-btn'); if(b){ b.classList.toggle('on',on); b.setAttribute('aria-checked',on?'true':'false'); }
    var sg=$('tutor-seg'); if(sg){
      sg.classList.toggle('on',on);
      [].slice.call(sg.querySelectorAll('button')).forEach(function(x){ x.setAttribute('aria-selected',(x.getAttribute('data-m')==='1')===on?'true':'false'); });
    }
  }

  /* Tryb nauczyciela żyje tylko w „Moje fiszki" (web) / „Moje zestawy" (aplikacja). */
  function titles(){
    if(IS_PWA) return; var on=T.on();
      var t=$('mat-main-title'); if(t) t.textContent = on ? 'Tryb nauczyciela' : 'Ucz się z fiszek';
      var sb=$('mat-main-sub'); if(sb) sb.textContent = on ? 'Katalogi uczniów — materiały, które dla nich przygotowujesz.' : 'Wybierz zestaw — przeglądaj słówka i ćwicz w czterech trybach.';
  }
  T.setMode = function(on,opts){
    opts=opts||{};
    window._tutorMode=!!on; if(!on){ flush(); _lesson=null; }
    try{ sessionStorage.setItem(SS,on?'1':'0'); }catch(e){}
    var mc=root(); if(mc) mc.classList.toggle('tutor-on',!!on);
    if(IS_PWA){
      var h=document.querySelector('#s-mine .scroll .h1');
      if(h){ if(!h.getAttribute('data-orig')) h.setAttribute('data-orig',h.textContent); h.textContent = on ? 'Tryb nauczyciela' : h.getAttribute('data-orig'); }
    } else {
      titles();
    }
    syncSwitch();
    var p=$('tutor-pill'); if(p) p.style.display = on ? 'flex' : 'none';
    if(on){ if(opts.link){ _view='student'; _cur=opts.link; } else { _view='list'; _cur=null; } renderPanel(); }
    else {
      _pending=null; renderSb();
      if(!opts.silent && !IS_PWA){ try{ if(typeof window.switchMatTab==='function') window.switchMatTab(window._matTab||'mine'); }catch(e){} }
    }
  };
  T.toggle = async function(){
    if(T.on()){ T.setMode(false); return; }
    if(!(await uid())){ infoBox('Tryb nauczyciela','Zaloguj się, aby korzystać z trybu nauczyciela.'); syncSwitch(); return; }
    if(!(await isPro())){
      infoBox('Tryb nauczyciela jest w PRO','Jako nauczyciel prowadzisz katalogi uczniów i udostępniasz im zestawy fiszek. Uczniowie nie potrzebują PRO. Włącz PRO, aby korzystać z trybu nauczyciela.');
      syncSwitch(); return;
    }
    T.setMode(true);
  };

  function pillText(){
    var p=$('tutor-pill'); p=p&&p.querySelector('span'); if(!p) return;
    p.innerHTML=_lesson ? 'Lekcja: <b data-noi18n>'+esc(_lesson.name)+'</b> · <span>Twój postęp się nie zmienia</span>' : (IS_PWA?'Tryb nauczyciela · bez zapisu postępu':'Tryb nauczyciela · nauka nie zapisuje postępu');
  }
  function ensurePill(){
    css();
    if(!$('tutor-pill')){
      var pill=document.createElement('div'); pill.id='tutor-pill';
      if(IS_PWA) pill.className='pwa';
      pill.innerHTML='<span>'+(IS_PWA?'Tryb nauczyciela · bez zapisu postępu':'Tryb nauczyciela · nauka nie zapisuje postępu')+'</span><button type="button" id="tutor-pill-off">Wyłącz</button>';
      document.body.appendChild(pill);
      pill.querySelector('#tutor-pill-off').addEventListener('click',function(){ T.setMode(false); });
    }
    $('tutor-pill').style.display = T.on() ? 'flex' : 'none';
  }
  function ensureChrome(){
    css(); ensurePill();
    if(IS_PWA){
      var sc=document.querySelector('#s-mine .scroll'); if(!sc) return false;
      if(!$('tutor-seg')){
        var sg=document.createElement('div'); sg.id='tutor-seg'; sg.className='tseg'; sg.setAttribute('role','tablist');
        sg.innerHTML='<span class="tseg-ind"></span><button type="button" role="tab" data-m="0">Moje zestawy</button><button type="button" role="tab" data-m="1">Tryb nauczyciela</button>';
        var h=sc.querySelector('.h1'); if(h&&h.parentNode===sc) sc.insertBefore(sg,h.nextSibling); else sc.insertBefore(sg,sc.firstChild);
        sg.querySelector('[data-m="0"]').addEventListener('click',function(){ if(T.on()) T.setMode(false); });
        sg.querySelector('[data-m="1"]').addEventListener('click',function(){ if(!T.on()) T.toggle(); });
      }
      if(!$('tutor-panel')){ var p=document.createElement('div'); p.id='tutor-panel'; var ml=$('mine-list'); if(ml&&ml.parentNode) ml.parentNode.insertBefore(p,ml.nextSibling); else sc.appendChild(p); }
    } else {
      var mc=$('mat-main-content'); if(!mc) return false;
      if(!$('tutor-panel')){ var p2=document.createElement('div'); p2.id='tutor-panel'; mc.appendChild(p2); }
      if(!$('tutor-toggle-btn')){
        var host=($('mat-create-btn')||{}).parentNode, head=host&&host.parentNode;
        if(host){
          var b=document.createElement('button'); b.id='tutor-toggle-btn'; b.type='button'; b.className='tsw'; b.setAttribute('role','switch'); b.setAttribute('aria-checked','false');
          b.innerHTML='<span class="tsw-lbl">Tryb nauczyciela</span><span class="tsw-track"><span class="tsw-knob"></span></span>';
          b.addEventListener('click',T.toggle); (head||host).appendChild(b);   // 1. rząd nagłówka, po prawej — to samo miejsce w obu trybach
        }
      }
    }
    syncSwitch();
    return true;
  }

  async function loadStudents(){
    await probeV3();
    var list=await rpc('tutor_list_students');
    var out=(list||[]).map(function(r){ return {link_id:r.link_id,student_id:r.student_id,label:r.label,student_name:r.student_name,sets:[],
      connected:(r.connected!==false),code:r.code||null,codeEnd:r.code_expires_at||null,words:r.lesson_words||0,due:r.lesson_due||0}; });
    if(out.length){
      var r=await DB().from('tutor_link_sets').select('link_id,set_id').in('link_id',out.map(function(s){return s.link_id;}));
      ((r&&r.data)||[]).forEach(function(x){ var s=out.filter(function(y){return y.link_id===x.link_id;})[0]; if(s && s.sets.indexOf(x.set_id)<0) s.sets.push(x.set_id); });
    }
    _students=out;      // podmiana dopiero gotowej listy — równoległe odświeżenia nie mieszają się
  }
  function nm(s){ return s.label || s.student_name || 'Uczeń'; }
  function day(d){ try{ return new Date(d).toLocaleDateString(window.eylIsEnNative&&window.eylIsEnNative()?'en-GB':'pl-PL',{day:'numeric',month:'long'}); }catch(e){ return ''; } }
  function status(s){ return s.connected?'':(s.code?'czeka na wpisanie kodu':'bez konta'); }
  function plWords(n){ var d=n%10,h=n%100; return n+' '+(n===1?'słowo':(d>=2&&d<=4&&!(h>=12&&h<=14))?'słowa':'słów'); }
  function meta(s){ return [plSets(s.sets.length)].concat(s.words?[plWords(s.words)+' z lekcji']:[],status(s)?[status(s)]:[]).map(function(x){ return '<span>'+x+'</span>'; }).join(' · '); }
  function ini(s){ var n=String(nm(s)).trim(); return esc((n.charAt(0)||'U').toUpperCase()); }
  function plSets(n){ var d=n%10,h=n%100; return n+' '+(n===1?'zestaw':(d>=2&&d<=4&&!(h>=12&&h<=14))?'zestawy':'zestawów'); }
  function plCards(n){ var d=n%10,h=n%100; return n+' '+(n===1?'fiszka':(d>=2&&d<=4&&!(h>=12&&h<=14))?'fiszki':'fiszek'); }
  function note(t){ return '<div class="tp-note">'+IC.info+'<span>'+t+'</span></div>'; }

  // ── sidebar (web): w trybie nauczyciela zamiast katalogów — lista uczniów ──
  function renderSb(){
    if(IS_PWA) return;
    var sb=$('mat-sidebar'), inner=$('mat-sidebar-inner'); if(!sb||!inner) return;
    var on=T.on();
    sb.classList.toggle('tutor-on',on);
    var box=$('tutor-sb');
    if(!on){ if(box) box.remove(); return; }
    css();
    if(!box){ box=document.createElement('div'); box.id='tutor-sb'; inner.insertBefore(box,inner.firstChild);
      box.addEventListener('click',function(ev){
        var el=ev.target.closest&&ev.target.closest('[data-sb]'); if(!el) return;
        var a=el.getAttribute('data-sb');
        if(a==='add') return T.addStudent();
        if(a==='all'){ _view='list'; _cur=null; _pending=null; return renderPanel(); }
        _view='student'; _cur=el.getAttribute('data-l'); _studyAt=Date.now();
        try{ var m=$('mat-main-content'); if(m&&m.scrollIntoView&&window.innerWidth<=768) m.scrollIntoView({behavior:'smooth',block:'start'}); }catch(e){}
        return renderPanel();
      });
    }
    var tot=_students.length;
    var h='<div class="tsb-head"><div class="eyl-sbl">Uczniowie</div><button type="button" class="tsb-plus" data-sb="add" title="Dodaj ucznia" aria-label="Dodaj ucznia">'+IC.plus+'</button></div>'
      +'<div class="tsb-list">'
      +'<button type="button" class="eyl-sbt'+(_view==='list'?' is-accent':'')+'" data-sb="all"><span class="eyl-sbt-ic">'+IC.users+'</span><span class="eyl-sbt-tx"><span class="eyl-sbt-t">Wszyscy uczniowie</span><span class="eyl-sbt-s">'+(tot?tot+' '+(tot===1?'osoba':(tot%10>=2&&tot%10<=4&&!(tot%100>=12&&tot%100<=14))?'osoby':'osób'):'brak połączonych')+'</span></span></button>'
      +_students.map(function(x){
        var act=_view==='student'&&_cur===x.link_id;
        return '<button type="button" class="eyl-sbt'+(act?' is-accent':'')+'" data-sb="student" data-l="'+esc(x.link_id)+'"><span class="eyl-sbt-ic tsb-av">'+ini(x)+'</span><span class="eyl-sbt-tx"><span class="eyl-sbt-t">'+esc(nm(x))+'</span><span class="eyl-sbt-s">'+(status(x)||plSets(x.sets.length))+'</span></span></button>';
      }).join('')
      +'</div>'
      +(tot?'':'<p class="tsb-empty">Dodaj pierwszego ucznia. Konto może założyć później.</p>');
    box.innerHTML=h;
  }

  async function renderPanel(){
    if(!ensureChrome()) return;
    var p=$('tutor-panel'); if(!p || !T.on()) return;
    p.onclick=onPanelClick;
    if(!p.firstChild) p.innerHTML='<div class="tp-empty">Ładuję…</div>';
    try{ await loadStudents(); }catch(e){ p.innerHTML=note(esc(e.message)); return; }
    renderSb();
    if(_view==='student' && _cur){ var c=_students.filter(function(s){return s.link_id===_cur;})[0]; if(c){ return renderStudent(c); } _view='list'; _cur=null; _pending=null; }
    var html=note(_v3?'Lekcja zapisuje się na karcie ucznia. Twoje powtórki <b>nie zmieniają się</b>.':'Nauka i przeglądanie w trybie nauczyciela <b>nie zapisują się</b> do Twoich powtórek.')
      +'<div class="tp-bar"><div><div class="tp-h">Twoi uczniowie</div>'+(_students.length?'<div class="tp-sub">'+_students.length+' '+(_students.length===1?'uczeń':(_students.length%10>=2&&_students.length%10<=4&&!(_students.length%100>=12&&_students.length%100<=14))?'uczniów':'uczniów')+'</div>':'')+'</div>'
      +(_students.length?'<button class="tb pri" data-a="add">'+IC.plus+' Dodaj ucznia</button>':'')+'</div>';
    if(!_students.length){
      if(_v3) html+='<div class="tp-steps">'
        +'<div class="tp-step"><span>1</span><div><b>Wpisz imię ucznia</b><small>Dostaje własny katalog od razu, nawet bez konta.</small></div></div>'
        +'<div class="tp-step"><span>2</span><div><b>Dodaj zestawy i ćwiczcie na lekcji</b><small>Postęp zapisuje się na karcie ucznia, a nie u Ciebie.</small></div></div>'
        +'<div class="tp-step"><span>3</span><div><b>Wyślij kod, kiedy zechcesz</b><small>Po wpisaniu kodu uczeń zobaczy zestawy na swoim koncie, a słowa z lekcji trafią do jego powtórek.</small></div></div>'
        +'<button class="tb pri big" data-a="add">'+IC.plus+' Dodaj pierwszego ucznia</button></div>';
      else html+='<div class="tp-steps">'
        +'<div class="tp-step"><span>1</span><div><b>Wygeneruj kod</b><small>Kliknij „Dodaj ucznia” — dostaniesz kod i kod QR.</small></div></div>'
        +'<div class="tp-step"><span>2</span><div><b>Wyślij go uczniowi</b><small>Na czacie, mailem albo pokaż QR na lekcji online.</small></div></div>'
        +'<div class="tp-step"><span>3</span><div><b>Uczeń wpisuje kod</b><small>W swojej aplikacji: Moje zestawy → „Mam kod od nauczyciela”. Konta się łączą.</small></div></div>'
        +'<button class="tb pri big" data-a="add">'+IC.plus+' Dodaj pierwszego ucznia</button></div>';
    } else {
      html+='<div class="tp-list">'+_students.map(function(s){
        return '<button class="sr" data-a="student" data-l="'+esc(s.link_id)+'"><span class="sr-av">'+ini(s)+'</span><span class="sr-tx"><b data-noi18n>'+esc(nm(s))+'</b><small>'+meta(s)+(s.connected&&s.label&&s.student_name&&s.label!==s.student_name?' · '+esc(s.student_name):'')+'</small></span><span class="sr-ch">'+IC.chev+'</span></button>';
      }).join('')+'</div>';
    }
    p.innerHTML=html;
  }

  function onPanelClick(ev){
    var el=ev.target.closest&&ev.target.closest('[data-a]'); if(!el) return;
    _studyAt=Date.now();                       // nauka uruchomiona z panelu może przejść na inną stronę — to dozwolone
    var a=el.getAttribute('data-a'), s=_students.filter(function(x){return x.link_id===_cur;})[0];
    var sid=parseInt(el.getAttribute('data-s'),10), set=_curSets.filter(function(x){return x.id===sid;})[0];
    if(a==='add') return T.addStudent();
    if(a==='invite'&&s) return T.newCode(s);
    if(a==='lesson'&&s) return lessonReview(s);
    if(a==='student'){ _view='student'; _cur=el.getAttribute('data-l'); return renderPanel(); }
    if(a==='back'){ _view='list'; _cur=null; _pending=null; return renderPanel(); }
    if(!s) return;
    if(a==='assign') return assignDialog(s);
    if(a==='new') return startCreate(s,'manual');
    if(a==='ai') return startCreate(s,'ai');
    if(a==='more') return moreMenu(s);
    if(!set) return;
    var nmv=String(set.name||'Zestaw'), lg=set.lang||'';
    if(a==='unpin') return unpinSet(s,set);
    if(_v3 && (a==='srs'||a==='open')){ var go=function(){ pillText(); launch(); }, launch=function(){ _studyAt=Date.now(); openSetAs(a,set,nmv,lg); }; openLesson(s).then(go,go); return; }
    if(IS_PWA){
      if(a==='eye' && typeof window.previewSet==='function') return window.previewSet(String(set.id),nmv,lg||'en');
      if(a==='open' && typeof window.openSet==='function'){ var n=(set.user_set_cards&&set.user_set_cards[0]&&set.user_set_cards[0].count)||0; return window.openSet(String(set.id),nmv,n,lg||'en'); }
      return;
    }
    if(a==='eye' && typeof window.eylPreviewSet==='function') return window.eylPreviewSet(set.id);
    if(a==='srs' && typeof window.matCardStartSRS==='function') return window.matCardStartSRS(set.id,nmv);
    if(a==='lex' && typeof window.matCardLexModal==='function') return window.matCardLexModal(set.id,nmv,lg);
    if(a==='open' && typeof window.openSet==='function') return window.openSet(set.id);
  }

  function openSetAs(a,set,nmv,lg){
    if(IS_PWA){ var n=(set.user_set_cards&&set.user_set_cards[0]&&set.user_set_cards[0].count)||0; if(typeof window.openSet==='function') window.openSet(String(set.id),nmv,n,lg||'en'); return; }
    if(a==='srs' && typeof window.matCardStartSRS==='function') return window.matCardStartSRS(set.id,nmv);
    if(typeof window.openSet==='function') window.openSet(set.id);
  }
  /* Powtórka słów z poprzednich lekcji (web): to, co wypada dziś lub wcześniej, najtrudniejsze na początku. */
  async function lessonReview(s){
    await openLesson(s); if(!_lesson) return;
    var t=new Date(), today=t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-'+String(t.getDate()).padStart(2,'0');
    var w=Object.keys(_lesson.store).map(function(k){ return _lesson.store[k]; }).filter(function(r){ return r.word&&r.translation&&r.due<=today; }).sort(function(a,b){ return a.ef-b.ef; }).slice(0,30);
    if(!w.length){ toast('Nie ma dziś słów do powtórki z tym uczniem.'); return; }
    pillText(); _studyAt=Date.now();
    window._trybReviewNext=false; window._trybStudyLang=w[0].lang||''; window._trybSource='strefa'; window._trybExternalName='Powtórka z lekcji';
    window._trybExternalCards=w.map(function(r){ return {word:r.word,translation:r.translation,lang:r.lang,flashcard_id:r.fc}; });
    window._trybExtraPool=Object.keys(_lesson.store).map(function(k){ return _lesson.store[k]; });
    window.showPage('tryb'); await window.startSession('set_external'); window.startTrybMode('write');
  }

  /* — nowy uczeń: najpierw karta, kod później — */
  T.addStudent=async function(){
    if(!_v3) return T.newCode();
    var m=modal('<h3>Nowy uczeń</h3><p>Uczeń dostaje własny katalog od razu. Kod do połączenia konta możesz wysłać teraz albo później.</p>'
      +'<label class="tmd-lab" for="tmd-nm">Imię ucznia</label><input class="tmd-in tmd-txt" id="tmd-nm" maxlength="80" autocomplete="off" placeholder="np. Kasia"><div class="tmd-err" id="tmd-e" role="alert"></div>'
      +'<div class="tmd-row"><button class="tmd-b" id="tmd-no">Anuluj</button><button class="tmd-b o" id="tmd-go">Dodaj ucznia</button></div>');
    var i=m.q('#tmd-nm'); setTimeout(function(){ i.focus(); },30);
    m.q('#tmd-no').addEventListener('click',m.close);
    i.addEventListener('keydown',function(e){ if(e.key==='Enter') go(); }); m.q('#tmd-go').addEventListener('click',go);
    async function go(){
      var v=i.value.trim(), b=m.q('#tmd-go'); if(b.disabled) return;
      if(!v){ m.q('#tmd-e').textContent='Wpisz imię ucznia.'; i.focus(); return; }
      if(_students.some(function(x){ return nm(x).toLowerCase()===v.toLowerCase(); }) && m.dup!==v){ m.dup=v; m.q('#tmd-e').textContent='Masz już ucznia o tym imieniu. Dopisz coś, np. pierwszą literę nazwiska, albo kliknij jeszcze raz, aby dodać mimo to.'; return; }
      b.disabled=true;
      try{ var id=await rpc('tutor_create_student',{p_label:v}); m.close(); _view='student'; _cur=id; renderPanel(); }
      catch(e){ m.q('#tmd-e').textContent=e.message; b.disabled=false; }
    }
  };

  /* — kod zaproszenia + QR — */
  T.newCode = async function(st,fresh){
    var code=(st&&!fresh&&st.code)||null, end=(st&&!fresh&&st.codeEnd)||null;
    if(!code){
      try{ code=await rpc('tutor_create_link_code',st?{p_link:st.link_id}:{}); }catch(e){ infoBox('Nie udało się wygenerować kodu',e.message); return; }
      end=new Date(Date.now()+(_v3?7:1)*864e5).toISOString();
    }
    var url=T.joinUrl(code), qr='', who=st?nm(st):'';
    try{ var q=window.qrcode(0,'M'); q.addData(url); q.make(); qr=q.createSvgTag({cellSize:6,margin:2,scalable:true}); }catch(e){ qr=''; }
    var m=modal('<h3>'+(who?'Zaproszenie: <span data-noi18n>'+esc(who)+'</span>':'Kod dla ucznia')+'</h3><p>Najprościej wyślij gotową wiadomość z linkiem. Uczeń zakłada konto lub się loguje, a kod wpisuje się sam. Działa raz, do: <b data-noi18n>'+esc(day(end))+'</b>.</p>'
      +'<div class="tmd-code" id="tmd-code" data-noi18n>'+esc(T.fmtCode(code))+'</div>'
      +(qr?'<div class="tmd-qr">'+qr+'</div>':'')
      +'<div class="tmd-menu"><button class="tmd-b o" id="tmd-cp0">Kopiuj wiadomość dla ucznia</button></div>'
      +'<div class="tmd-row"><button class="tmd-b" id="tmd-cp1">Kopiuj kod</button><button class="tmd-b" id="tmd-cp2">Kopiuj link</button>'+(st?'<button class="tmd-b" id="tmd-new">Nowy kod</button>':'')+'<button class="tmd-b p" id="tmd-ok">Gotowe</button></div>');
    function cp(txt,btn){ function sel(){ btn.textContent='Zaznacz i skopiuj'; } try{ navigator.clipboard.writeText(txt).then(function(){ btn.textContent='Skopiowano'; },sel); }catch(e){ sel(); } }
    var en=window.eylIsEnNative&&window.eylIsEnNative();
    m.q('#tmd-cp0').addEventListener('click',function(){ cp(en?'Hi! I have prepared words for you in Eyelingo. Open this link and create a free account: '+url+'\nIf the app asks for a code, type: '+T.fmtCode(code):'Cześć! Mam dla Ciebie słówka w Eyelingo. Otwórz link i załóż darmowe konto: '+url+'\nGdyby aplikacja poprosiła o kod, wpisz: '+T.fmtCode(code),this); });
    m.q('#tmd-cp1').addEventListener('click',function(){ cp(T.fmtCode(code),this); });
    m.q('#tmd-cp2').addEventListener('click',function(){ cp(url,this); });
    if(m.q('#tmd-new')) m.q('#tmd-new').addEventListener('click',async function(){ if(!(await confirmBox('Wygenerować nowy kod?','Poprzedni kod i link przestaną działać.','Nowy kod'))) return; m.close(); T.newCode(st,true); });
    m.q('#tmd-ok').addEventListener('click',function(){ m.close(); renderPanel(); });
    // uczeń wpisuje kod w trakcie lekcji → okno samo to zauważa
    if(st) (function watch(n){ setTimeout(async function(){
      if(!document.body.contains(m.ov)||n>120) return;
      try{ await loadStudents(); var x=_students.filter(function(y){ return y.link_id===st.link_id; })[0]; if(!x||x.connected){ m.close(); toast(x?'Połączono: '+nm(x):'Połączono.'); renderPanel(); return; } }catch(e){}
      watch(n+1);
    },5000); })(0);
  };

  /* — katalog ucznia — */
  async function fetchSets(ids){
    if(!ids.length) return [];
    if(IS_PWA){
      var q=await DB().from('user_sets').select('id,name,lang,user_set_cards(count)').in('id',ids).order('name',{ascending:true});
      return (q&&q.data)||[];
    }
    var sel='id,name,lang,user_id,is_public,likes_count,source,user_set_cards(id,word,translation)';
    var r=await DB().from('user_sets').select(sel).in('id',ids);
    if(r.error){ r=await DB().from('user_sets').select('id,name,lang,user_id,is_public,likes_count,user_set_cards(id,word,translation)').in('id',ids); }
    return (r&&r.data)||[];
  }
  function mergeIntoMat(sets,tag){
    try{
      var cur=window._matSets||[]; var ids={}; cur.forEach(function(s){ ids[s.id]=1; });
      sets.forEach(function(s){ if(tag) s._tutor=tag; if(!ids[s.id]) cur.push(s); });
      window._matSets=cur;
    }catch(e){}
  }
  function langInfo(l){ try{ if(l && typeof LEX_LANG_MAP!=='undefined' && LEX_LANG_MAP[l]) return LEX_LANG_MAP[l]; }catch(e){} return null; }
  function flag(l,sz){ try{ if(l && typeof window.eylFlagSvg==='function') return window.eylFlagSvg(l,sz); }catch(e){} return ''; }
  function cntOf(s){ var c=s.user_set_cards||[]; return (c.length===1&&c[0]&&typeof c[0].count==='number')?c[0].count:c.length; }

  function setItem(x){
    var pr=''; if(_v3&&!IS_PWA&&_lesson&&_lesson.link===_cur){ var cs=x.user_set_cards||[], dn=cs.filter(function(c){ return _lesson.store[(c.word+'|'+c.translation).toLowerCase().trim()]; }).length; if(dn) pr=' · '+'<span>na lekcji: '+dn+' z '+cs.length+'</span>'; }
    var n=cntOf(x), li=langInfo(x.lang), lname=li?(li.name||String(x.lang).toUpperCase()):(x.lang?String(x.lang).toUpperCase():'Język nieustawiony');
    var meta=esc(lname)+' · '+plCards(n)+pr;
    if(IS_PWA){
      return '<div class="trow" data-a="open" data-s="'+x.id+'"><span class="trow-ic">'+(flag(x.lang,20)||IC.card)+'</span>'
        +'<span class="trow-tx"><b>'+esc(x.name||'Bez nazwy')+'</b><small>'+meta+'</small></span>'
        +'<button class="trow-b" data-a="eye" data-s="'+x.id+'" aria-label="Podgląd słów">'+IC.eye+'</button>'
        +'<button class="trow-b d" data-a="unpin" data-s="'+x.id+'" aria-label="Odepnij od ucznia">'+IC.unlink+'</button></div>';
    }
    return '<div class="tc"><div class="tc-top" data-a="open" data-s="'+x.id+'"><span class="tc-fl">'+(flag(x.lang,22)||IC.card)+'</span>'
      +'<span class="tc-tx"><b>'+esc(x.name||'Bez nazwy')+'</b><small>'+meta+'</small></span></div>'
      +'<div class="tc-act"><button class="tb sm" data-a="eye" data-s="'+x.id+'" title="Podejrzyj słowa">'+IC.eye+' Podgląd</button>'
      +'<button class="tb sm navy" data-a="srs" data-s="'+x.id+'">Ucz się</button>'
      +'<button class="tb sm orange" data-a="lex" data-s="'+x.id+'">Ailex</button></div>'
      +'<div class="tc-ft"><button class="tc-un" data-a="unpin" data-s="'+x.id+'">Odepnij od ucznia</button></div></div>';
  }

  async function renderStudent(s){
    var p=$('tutor-panel'); renderSb();
    var sets=[]; try{ sets=await fetchSets(s.sets); }catch(e){}
    _curSets=sets;
    if(_v3){ await openLesson(s); pillText(); }
    if(_view!=='student'||_cur!==s.link_id) return;
    if(!IS_PWA){ try{ var u=await uid(); window._matMyUid=u; }catch(e){} mergeIntoMat(sets,null); }
    var html=(s.connected
        ?note('Uczeń widzi te zestawy <b>na żywo</b>. '+(_v3?'Wspólna nauka na lekcji zapisuje się na tej karcie, nie w Twoich powtórkach. Samodzielnej nauki ucznia nie widzisz.':'Twoje zmiany pojawiają się u niego od razu. Nie widzisz jego postępów.'))
        :'<div class="tp-inv"><div><b>'+(s.code?'Kod czeka na ucznia':'Uczeń nie ma jeszcze konta')+'</b><span>'+(s.code?'Ważny do: <b data-noi18n>'+esc(day(s.codeEnd))+'</b>. Lekcje możecie prowadzić już teraz.':'To nie przeszkadza: dodaj zestawy i ćwiczcie na lekcji. Postęp zapisuje się na tej karcie i przejdzie na konto ucznia, gdy je podepnie.')+'</span></div><button class="tb pri" data-a="invite">'+(s.code?'Pokaż kod':'Zaproś ucznia')+'</button></div>')
      +'<button class="tb ghost back" data-a="back">← Wszyscy uczniowie</button>'
      +'<div class="th"><span class="sr-av big">'+ini(s)+'</span><div class="th-tx"><div class="tp-h" data-noi18n>'+esc(nm(s))+'</div><div class="tp-sub">'+meta(s)+(s.connected&&s.label&&s.student_name&&s.label!==s.student_name?' · konto: '+esc(s.student_name):'')+'</div></div>'
      +'<button class="tb ghost icon" data-a="more" aria-label="Więcej opcji">'+IC.more+'</button></div>'
      +'<div class="tp-actions">'+(s.due&&!IS_PWA?'<button class="tb navy" data-a="lesson">Powtórka z lekcji ('+s.due+')</button>':'')+'<button class="tb pri" data-a="new">'+IC.plus+' Nowy zestaw</button><button class="tb navy" data-a="ai">'+IC.spark+' Z AI</button><button class="tb" data-a="assign">Przypisz istniejący</button></div>';
    if(!sets.length) html+='<div class="tp-empty">Ten uczeń nie ma jeszcze zestawów.<br>Utwórz nowy — trafi od razu do jego katalogu — albo przypisz jeden z istniejących.</div>';
    else html+='<div class="'+(IS_PWA?'trows':'tgrid')+'">'+sets.map(setItem).join('')+'</div>';
    p.innerHTML=html;
  }

  /* — nowy zestaw prosto do katalogu ucznia (ręcznie / z AI) — */
  async function startCreate(s,kind){
    var u=await uid(); if(!u) return;
    /* Jawny cel: kreator po zapisie woła window.eylTutorSetCreated(id) — bez zgadywania po liście. */
    _target={link:s.link_id,t:Date.now(),name:nm(s)};
    try{
      if(IS_PWA){
        if(typeof window.eylNewSetOpen!=='function'){ toast('Kreator zestawów niedostępny.',true); return; }
        await window.eylNewSetOpen();
        if(kind==='ai' && typeof window._nsGo==='function') window._nsGo('topic');
      } else if(kind==='ai' && typeof window.openCreateSetAI==='function') window.openCreateSetAI();
      else if(typeof window.openCreateSet==='function') window.openCreateSet();
      else toast('Kreator zestawów niedostępny.',true);
    }catch(e){}
  }
  async function autoAssign(){ /* zastąpione przez eylTutorSetCreated (v8) */ }
  /* Wywoływane przez kreator (web: saveNewSet, PWA: zapis nowego zestawu) zaraz po insercie user_sets. */
  window.eylTutorSetCreated=async function(setId){
    var tg=_target; _target=null;
    if(!tg || !setId) return false;
    if(Date.now()-tg.t>60*60*1000) return false;
    try{
      var ins=await DB().from('tutor_link_sets').insert({link_id:tg.link,set_id:Number(setId)});
      if(ins.error){ infoBox('Zestaw zapisany, ale nie trafił do ucznia',mapErr(ins.error)+' Przypnij go ręcznie: „Przypisz istniejący”.'); return false; }
      toast('Dodano do katalogu: '+tg.name);
      return true;
    }catch(e){ infoBox('Zestaw zapisany, ale nie trafił do ucznia','Przypnij go ręcznie: „Przypisz istniejący”.'); return false; }
  };
  /* Zamknięcie kreatora bez zapisu anuluje cel (zapis woła hook przed zamknięciem). */
  window.eylTutorCancelTarget=function(){ _target=null; };
  /* Kreator otwarty spoza panelu ucznia (zwykły „Nowy zestaw”) kasuje stary cel. */
  function guardCreators(){
    ['openCreateSet','openCreateSetAI','eylNewSetOpen'].forEach(function(k){
      var f=window[k]; if(typeof f!=='function' || f.__tutorGuard) return;
      var g=function(){ if(_target && Date.now()-_target.t>5000) _target=null; return f.apply(this,arguments); };
      g.__tutorGuard=true; window[k]=g;
    });
    var c=window.eylNewSetClose;
    if(typeof c==='function' && !c.__tutorGuard){ var gc=function(){ _target=null; return c.apply(this,arguments); }; gc.__tutorGuard=true; window.eylNewSetClose=gc; }
  }
  (function waitG(){ var n=0; (function tick(){ guardCreators(); if(n++<60) setTimeout(tick,1000); })(); })();
  async function unpinSet(s,set){
    if(!(await confirmBox('Odpiąć zestaw od ucznia?','„'+(set.name||'Zestaw')+'” zniknie z aplikacji ucznia. Zestaw zostaje na Twoim koncie.','Odepnij',true))) return;
    var r=await DB().from('tutor_link_sets').delete().eq('link_id',s.link_id).eq('set_id',set.id);
    if(r.error){ infoBox('Błąd',mapErr(r.error)); return; }
    renderPanel();
  }
  function moreMenu(s){
    var others=_v3&&!s.connected?_students.filter(function(x){ return x.link_id!==s.link_id; }):[];
    var m=modal('<h3 data-noi18n>'+esc(nm(s))+'</h3><div class="tmd-menu"><button class="tmd-b" id="mm-ren">Zmień nazwę ucznia</button>'
      +(others.length?'<button class="tmd-b" id="mm-mg">To ta sama osoba co inny uczeń…</button>':'')
      +(_v3&&s.connected?'<button class="tmd-b" id="mm-dt">Odłącz konto, zostaw katalog</button>':'')
      +'<button class="tmd-b d" id="mm-un">'+(_v3?'Usuń ucznia i katalog':'Rozłącz z uczniem')+'</button><button class="tmd-b" id="mm-x">Zamknij</button></div>');
    m.q('#mm-x').addEventListener('click',m.close);
    m.q('#mm-ren').addEventListener('click',function(){ m.close(); renameDialog(s); });
    if(m.q('#mm-mg')) m.q('#mm-mg').addEventListener('click',function(){ m.close(); mergeDialog(s,others); });
    if(m.q('#mm-dt')) m.q('#mm-dt').addEventListener('click',async function(){
      m.close();
      if(!(await confirmBox('Odłączyć konto ucznia?','Uczeń przestanie widzieć Twoje zestawy. Katalog i postęp z lekcji zostają u Ciebie, a konto możesz podpiąć ponownie nowym kodem.','Odłącz konto',true))) return;
      try{ await rpc('tutor_detach_student',{p_link:s.link_id}); toast('Konto odłączone.'); renderPanel(); }catch(e){ infoBox('Błąd',e.message); }
    });
    m.q('#mm-un').addEventListener('click',async function(){
      m.close();
      if(!(await confirmBox(_v3?'Usunąć ucznia?':'Rozłączyć z uczniem?',_v3?'Usuniesz kartę, przypisania i postęp z lekcji. Tego nie da się cofnąć. Zestawy zostają na Twoim koncie, a uczeń zachowuje własny postęp.':'Uczeń straci dostęp do Twoich zestawów. Jego własny postęp w nauce zostaje.',_v3?'Usuń ucznia':'Rozłącz',true))) return;
      try{ await rpc('tutor_unlink',{p_link:s.link_id}); _lesson=null; _view='list'; _cur=null; _pending=null; toast(_v3?'Usunięto ucznia.':'Rozłączono.'); renderPanel(); }catch(e){ infoBox('Błąd',e.message); }
    });
  }
  function mergeDialog(s,others){
    var m=modal('<h3>Z kim połączyć tę kartę?</h3><p>Zestawy i postęp z lekcji przejdą do wybranego ucznia, a ta karta zniknie. Tego nie da się cofnąć.</p><div class="tmd-menu">'
      +others.map(function(x){ return '<button class="tmd-b" data-l="'+esc(x.link_id)+'"><span data-noi18n>'+esc(nm(x))+'</span>'+(status(x)?' ('+status(x)+')':'')+'</button>'; }).join('')+'</div><div class="tmd-row"><button class="tmd-b" id="tmd-no">Anuluj</button></div>');
    m.q('#tmd-no').addEventListener('click',m.close);
    m.ov.addEventListener('click',async function(e){
      var b=e.target.closest&&e.target.closest('[data-l]'); if(!b||b.disabled) return; b.disabled=true;
      var to=b.getAttribute('data-l');
      try{ await flush(); await rpc('tutor_merge_students',{p_from:s.link_id,p_to:to}); m.close(); _lesson=null; _view='student'; _cur=to; toast('Karty połączone.'); renderPanel(); }catch(x){ m.close(); infoBox('Błąd',x.message); }
    });
  }

  async function assignDialog(s){
    var u=await uid(); if(!u) return;
    var r=await DB().from('user_sets').select('id,name,user_set_cards(count)').eq('user_id',u).order('created_at',{ascending:false});
    var mine=((r&&r.data)||[]).filter(function(x){ return s.sets.indexOf(x.id)<0; });
    if(!mine.length){ infoBox('Brak zestawów','Nie masz zestawów do przypisania. Utwórz nowy zestaw przyciskiem „Nowy zestaw”.'); return; }
    var m=modal('<h3>Przypisz zestawy uczniowi</h3><p>Zaznacz zestawy, które uczeń ma widzieć w swojej aplikacji.</p>'
      +mine.map(function(x){ var n=(x.user_set_cards&&x.user_set_cards[0]&&x.user_set_cards[0].count)||0; return '<label class="tmd-chk"><input type="checkbox" value="'+x.id+'"><span>'+esc(x.name)+'</span><small>'+n+' fiszek</small></label>'; }).join('')
      +'<div class="tmd-err" id="tmd-e"></div><div class="tmd-row"><button class="tmd-b" id="tmd-no">Anuluj</button><button class="tmd-b o" id="tmd-go">Przypisz</button></div>');
    m.q('#tmd-no').addEventListener('click',m.close);
    m.q('#tmd-go').addEventListener('click',async function(){
      var ids=[].slice.call(m.ov.querySelectorAll('input:checked')).map(function(i){return parseInt(i.value,10);});
      if(!ids.length){ m.q('#tmd-e').textContent='Zaznacz co najmniej jeden zestaw.'; return; }
      var ins=await DB().from('tutor_link_sets').insert(ids.map(function(id){ return {link_id:s.link_id,set_id:id}; }));
      if(ins.error){ m.q('#tmd-e').textContent=mapErr(ins.error); return; }
      m.close(); toast('Przypisano.'); renderPanel();
    });
  }
  function renameDialog(s){
    var m=modal('<h3>Nazwa ucznia</h3><p>Widoczna tylko dla Ciebie. '+(s.connected?'Zostaw puste, by używać nazwy z konta ucznia ('+esc(s.student_name||'Uczeń')+').':'')+'</p>'
      +'<input class="tmd-in tmd-txt" id="tmd-nm" maxlength="80" value="'+esc(s.label||'')+'"><div class="tmd-err" id="tmd-e"></div>'
      +'<div class="tmd-row"><button class="tmd-b" id="tmd-no">Anuluj</button><button class="tmd-b p" id="tmd-go">Zapisz</button></div>');
    m.q('#tmd-no').addEventListener('click',m.close);
    m.q('#tmd-go').addEventListener('click',async function(){
      var v=(m.q('#tmd-nm').value||'').trim()||null;
      if(!v && !s.connected){ m.q('#tmd-e').textContent='Wpisz imię ucznia.'; return; }
      var r=await DB().from('tutor_links').update({label:v}).eq('id',s.link_id);
      if(r.error){ m.q('#tmd-e').textContent=mapErr(r.error); return; }
      if(_lesson&&_lesson.link===s.link_id) _lesson=null;
      m.close(); renderPanel();
    });
  }

  /* ═══════ 4. UCZEŃ ═══════ */
  var _myTutors=[];
  async function loadMyTutors(){
    if(window.__tutorNoDb){ _myTutors=[]; return _myTutors; }
    try{ _myTutors=(await rpc('tutor_my_tutors'))||[]; }catch(e){ _myTutors=[]; }
    return _myTutors;
  }
  // do czasu wdrożenia migracji funkcja jest niewidoczna (brak przycisków i paska)
  function hideFeature(){
    ['tutor-toggle-btn','tutor-seg','tutor-student-bar','tutor-panel','tutor-pill','tutor-sb'].forEach(function(id){ var el=$(id); if(el) el.remove(); });
    var mc=root(); if(mc) mc.classList.remove('tutor-on'); var msb=$('mat-sidebar'); if(msb) msb.classList.remove('tutor-on');
    window._tutorMode=false; try{ sessionStorage.setItem(SS,'0'); }catch(e){}
  }

  T.join = function(prefill){
    var m=modal('<h3>Kod od nauczyciela</h3><p>Wpisz kod otrzymany od nauczyciela. Po połączeniu zobaczysz materiały, które dla Ciebie przygotował.</p>'
      +'<input class="tmd-in" id="tmd-c" maxlength="12" placeholder="XXXX-XXXX" autocomplete="off" autocapitalize="characters" inputmode="text">'
      +'<div class="tmd-err" id="tmd-e"></div>'
      +'<div class="tmd-row"><button class="tmd-b" id="tmd-scan" style="display:none">&#128247; Skanuj QR</button><button class="tmd-b" id="tmd-no">Anuluj</button><button class="tmd-b p" id="tmd-go">Dalej</button></div>');
    var inp=m.q('#tmd-c'), err=m.q('#tmd-e');
    if(prefill) inp.value=T.fmtCode(T.normCode(prefill));
    inp.addEventListener('input',function(){ var c=T.normCode(inp.value).slice(0,8); inp.value=T.fmtCode(c); err.textContent=''; });
    setTimeout(function(){ try{ inp.focus(); }catch(e){} },30);
    m.q('#tmd-no').addEventListener('click',function(){ forgetJoin(); m.close(); });
    inp.addEventListener('keydown',function(e){ if(e.key==='Enter') go(); });
    m.q('#tmd-go').addEventListener('click',go);
    if(navigator.mediaDevices && navigator.mediaDevices.getUserMedia){
      var sb=m.q('#tmd-scan'); sb.style.display='inline-block'; sb.addEventListener('click',function(){ scan(m,function(code){ inp.value=T.fmtCode(T.normCode(code)); go(); }); });
    }
    async function go(){
      var code=T.normCode(inp.value);
      if(code.length!==8){ err.textContent='Kod ma 8 znaków.'; return; }
      var btn=m.q('#tmd-go'); btn.disabled=true;
      try{
        var pv=await rpc('tutor_preview_code',{p_code:code});
        if(!pv||!pv.ok){ err.textContent=codeErr(pv); if(pv&&pv.error) forgetJoin(); btn.disabled=false; return; }
        m.box.innerHTML='<h3>Połączyć z: '+esc(pv.tutor_name)+'?</h3><p>Nauczyciel będzie mógł udostępniać Ci zestawy fiszek, a Ty zobaczysz je w „Moje fiszki”. Nauczyciel <b>nie widzi</b> Twoich postępów. Możesz się rozłączyć w każdej chwili.</p>'
          +(pv.sets||pv.words?'<p class="tmd-wait">Czeka na Ciebie: <b>'+plSets(pv.sets||0)+'</b>'+(pv.words?' i <b>'+plWords(pv.words)+'</b> z lekcji. Te słowa trafią do Twoich powtórek':'')+'.</p>':'')
          +'<div class="tmd-err" id="tmd-e2"></div><div class="tmd-row"><button class="tmd-b" id="tmd-no2">Anuluj</button><button class="tmd-b o" id="tmd-ok2">Połącz</button></div>';
        m.q('#tmd-no2').addEventListener('click',function(){ forgetJoin(); m.close(); });
        m.q('#tmd-ok2').addEventListener('click',async function(){
          this.disabled=true;
          try{
            var r=await rpc('tutor_redeem_code',{p_code:code});
            if(!r||!r.ok){ m.q('#tmd-e2').textContent=codeErr(r); this.disabled=false; return; }
            m.close(); toast('Połączono z: '+r.tutor_name); forgetJoin(); try{ if(r.words&&typeof window.usrsSync==='function') window.usrsSync().then(function(){ if(window.refreshNavDueBadge) window.refreshNavDueBadge(); }); }catch(e){}
            reloadSets();
          }catch(e){ m.q('#tmd-e2').textContent=e.message; this.disabled=false; }
        });
      }catch(e){ err.textContent=e.message; btn.disabled=false; }
    }
  };

  // skaner QR: BarcodeDetector (Chrome/Android), a gdy go brak (iOS Safari, Firefox) — jsQR z vendor/
  var _jsqrP=null;
  function loadJsQR(){
    if(window.jsQR) return Promise.resolve(window.jsQR);
    if(_jsqrP) return _jsqrP;
    _jsqrP=new Promise(function(res,rej){
      var s=document.createElement('script'); s.src='vendor/jsqr.min.js';
      s.onload=function(){ window.jsQR?res(window.jsQR):rej(); }; s.onerror=function(){ _jsqrP=null; rej(); };
      document.head.appendChild(s);
    });
    return _jsqrP;
  }
  function scan(m,onCode){
    css();
    var ov=document.createElement('div'); ov.id='tutor-scan';
    ov.innerHTML='<div class="tsc-top"><b>Zeskanuj kod QR</b><button type="button" class="tsc-x" aria-label="Zamknij">×</button></div>'
      +'<div class="tsc-view"><video playsinline muted autoplay></video><div class="tsc-frame"></div></div>'
      +'<p class="tsc-msg">Skieruj aparat na kod QR od nauczyciela.</p>';
    document.body.appendChild(ov);
    var v=ov.querySelector('video'), msg=ov.querySelector('.tsc-msg'), stream=null, stop=false, det=null, cv=document.createElement('canvas'), cx=cv.getContext('2d',{willReadFrequently:true});
    function end(){ stop=true; try{ if(stream) stream.getTracks().forEach(function(t){t.stop();}); }catch(e){} try{ v.srcObject=null; }catch(e){} try{ ov.remove(); }catch(e){} }
    ov.querySelector('.tsc-x').addEventListener('click',end);
    function fail(t){ end(); toast(t,true); }
    function hit(raw){ var c=T.normCode(raw); if(c.length===8){ end(); onCode(c); return true; } return false; }
    if(!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia)){ return fail('Ta przeglądarka nie udostępnia aparatu — wpisz kod ręcznie.'); }
    if(window.BarcodeDetector){ try{ det=new window.BarcodeDetector({formats:['qr_code']}); }catch(e){ det=null; } }
    navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false}).then(function(s){
      if(stop){ s.getTracks().forEach(function(t){t.stop();}); return; }
      stream=s; v.srcObject=s; var pl=v.play(); if(pl&&pl.catch) pl.catch(function(){});
      var ready = det ? Promise.resolve() : loadJsQR();
      ready.then(function(){
        (function loop(){
          if(stop) return;
          if(v.readyState<2||!v.videoWidth){ return setTimeout(loop,150); }
          if(det){
            det.detect(v).then(function(r){ if(r&&r.length&&hit(r[0].rawValue)) return; setTimeout(loop,200); },function(){ det=null; setTimeout(loop,100); if(!window.jsQR) loadJsQR(); });
          } else if(window.jsQR){
            var w=v.videoWidth, h=v.videoHeight, k=Math.min(1,640/Math.max(w,h));
            cv.width=Math.round(w*k); cv.height=Math.round(h*k);
            cx.drawImage(v,0,0,cv.width,cv.height);
            var id=cx.getImageData(0,0,cv.width,cv.height), r=window.jsQR(id.data,id.width,id.height,{inversionAttempts:'dontInvert'});
            if(r&&r.data&&hit(r.data)) return;
            setTimeout(loop,120);
          } else setTimeout(loop,200);
        })();
      },function(){ fail('Nie udało się uruchomić skanera — wpisz kod ręcznie.'); });
    },function(e){
      fail(e&&(e.name==='NotAllowedError'||e.name==='SecurityError') ? 'Brak zgody na aparat. Zezwól na dostęp w ustawieniach przeglądarki lub wpisz kod ręcznie.' : 'Nie znaleziono aparatu — wpisz kod ręcznie.');
    });
  }

  // odśwież listę zestawów (web: loadMySets, PWA: loadMine)
  function reloadSets(){
    try{
      if(typeof window.loadMySets==='function' && $('mat-main-content')) return window.loadMySets();
      if(typeof window.loadMine==='function') return window.loadMine();
    }catch(e){}
    return renderStudentBar();
  }
  async function renderStudentBar(){
    if(!$('mat-main-content') && !$('mine-list')) return;
    css();
    var bar=$('tutor-student-bar');
    if(!bar){
      bar=document.createElement('div'); bar.id='tutor-student-bar';
      var anchor=$('mat-continue-wrap')||$('mine-list'); var mc=$('mat-main-content');
      if(anchor&&anchor.parentNode) anchor.parentNode.insertBefore(bar,anchor); else if(mc) mc.appendChild(bar);
    }
    var tt=await loadMyTutors();
    bar.innerHTML='<button type="button" class="tsb-join" id="tsb-join">Mam kod od nauczyciela</button>'
      +tt.map(function(t){ return '<span class="tsb-chip">Nauczyciel: '+esc(t.tutor_name)+'<button type="button" data-l="'+esc(t.link_id)+'" title="Rozłącz" aria-label="Rozłącz z nauczycielem">×</button></span>'; }).join('');
    $('tsb-join').addEventListener('click',function(){ T.join(); });
    bar.querySelectorAll('.tsb-chip button').forEach(function(b){ b.addEventListener('click',async function(){
      if(!(await confirmBox('Rozłączyć z nauczycielem?','Przestaniesz widzieć jego zestawy, a słowa z nich nie będą wracać w powtórkach. Gdy połączysz się ponownie, wrócą z zachowanym postępem.','Rozłącz',true))) return;
      try{ await rpc('tutor_unlink',{p_link:b.getAttribute('data-l')}); toast('Rozłączono.'); reloadSets(); }catch(e){ infoBox('Błąd',e.message); }
    }); });
  }

  // zestawy nauczycieli doklejone do listy „Moje fiszki” ucznia
  async function appendShared(){
    try{
      var u=await uid(); if(!u) return;
      var tt=_myTutors.length?_myTutors:await loadMyTutors(); if(!tt.length) return;
      var r=await DB().from('tutor_link_sets').select('link_id,set_id').in('link_id',tt.map(function(t){return t.link_id;}));
      var rows=(r&&r.data)||[]; if(!rows.length) return;
      var sets=await fetchSets(rows.map(function(x){return x.set_id;}));
      var byTutor={}; tt.forEach(function(t){ byTutor[t.tutor_id]=t.tutor_name; });
      sets=sets.filter(function(s){ return s.user_id!==u; });
      sets.forEach(function(s){ s._tutor=byTutor[s.user_id]||'Nauczyciel'; s.username=s._tutor; });
      var cur=window._matSets||[], have={}; cur.forEach(function(s){ have[s.id]=1; });
      sets.forEach(function(s){ if(!have[s.id]) cur.push(s); });
      window._matSets=cur;
      if(typeof window.matRenderMine==='function') window.matRenderMine(); else if(typeof matRenderMine==='function') matRenderMine();
    }catch(e){}
  }

  /* ═══════ 5. WPIĘCIE W STRONĘ (web) ═══════ */
  function hook(){
    // lista „Moje fiszki”: po załadowaniu dokleja zestawy nauczycieli i pasek ucznia
    var lm=window.loadMySets;
    if(typeof lm==='function' && !lm.__tutor){
      var w=async function(){
        var r=await lm.apply(this,arguments);
        try{
          if(!(await uid())) return r;
          await loadMyTutors();                                   // sonda: czy migracja jest wdrożona
          if(window.__tutorNoDb){ hideFeature(); return r; }
          ensureChrome();
          if(T.on()){ if(!root()||!root().classList.contains('tutor-on')) T.setMode(true); else { await autoAssign(); renderPanel(); } }
          else { await renderStudentBar(); await appendShared(); await loadAssign(); if(Object.keys(_assign).length&&typeof window.matRenderMine==='function') window.matRenderMine(); }
        }catch(e){}
        return r;
      };
      w.__tutor=true; window.loadMySets=w;
    }
    // plakietka „od nauczyciela” na karcie
    var sc=window.setCard;
    if(typeof sc==='function' && !sc.__tutor){
      var w2=function(s){
        var h=sc.apply(this,arguments);
        var tag=(s&&s._tutor)?'<span>od nauczyciela:</span> <span data-noi18n>'+esc(s._tutor)+'</span>':(s&&_assign[s.id])?'<span>dla ucznia:</span> <span data-noi18n>'+esc(names(_assign[s.id]))+'</span>':'';
        if(tag) h=h.replace(/<div class="(ms-meta|mat-card-count)"/,function(x){ return '<div class="tut-tag">'+tag+'</div>'+x; });
        return h;
      };
      w2.__tutor=true; window.setCard=w2;
    }
    // w modalu zestawu nauczyciela: bez „Dodaj do moich” (materiał zostaje u nauczyciela)
    var sm=window.showSetModal;
    if(typeof sm==='function' && !sm.__tutor){
      var w3=function(s){
        var r=sm.apply(this,arguments);
        try{ if(s&&s._tutor){ [].slice.call(document.querySelectorAll('#mat-modal-body button')).forEach(function(b){ if((b.getAttribute('onclick')||'').indexOf('addSetToMine')>=0) b.remove(); }); } }catch(e){}
        return r;
      };
      w3.__tutor=true; window.showSetModal=w3;
    }
    // PWA (app.html): lista „Moje zestawy” = loadMine; tylko strona ucznia (nauczyciel zarządza uczniami w wersji web)
    var lmn=window.loadMine;
    if(typeof lmn==='function' && !lmn.__tutor){
      var w4=async function(){
        var r=await lmn.apply(this,arguments);
        try{
          if(!(await uid())) return r;
          await loadMyTutors();
          if(window.__tutorNoDb){ hideFeature(); return r; }
          ensureChrome();
          if(T.on()){ if(!root()||!root().classList.contains('tutor-on')) T.setMode(true); else { await autoAssign(); renderPanel(); } }
          else { await renderStudentBar(); await pwaShared(); }
        }catch(e){}
        return r;
      };
      w4.__tutor=true; window.loadMine=w4;
    }
    return typeof lm==='function' || typeof lmn==='function';
  }
  function mc_on(){ var mc=root(); if(mc) mc.classList.toggle('tutor-on',T.on()); }
  async function pwaShared(){
    try{
      var list=$('mine-list'); if(!list) return;
      var tt=_myTutors; if(!tt.length) return;
      var r=await DB().from('tutor_link_sets').select('link_id,set_id').in('link_id',tt.map(function(t){return t.link_id;}));
      var rows=(r&&r.data)||[]; if(!rows.length) return;
      var q=await DB().from('user_sets').select('id,name,lang,user_id,user_set_cards(count)').in('id',rows.map(function(x){return x.set_id;}));
      var sets=(q&&q.data)||[]; if(!sets.length) return;
      var byTutor={}; tt.forEach(function(t){ byTutor[t.tutor_id]=t.tutor_name; });
      if(list.querySelector('.empty')) list.innerHTML='';
      var pl=(typeof window.plural==='function')?window.plural:function(n,a,b,c){ return n===1?a:(n%10>=2&&n%10<=4&&(n%100<10||n%100>=20))?b:c; };
      var html=sets.map(function(s){
        var cnt=(s.user_set_cards&&s.user_set_cards[0]&&s.user_set_cards[0].count)||0, lg=s.lang||'en', nmx=String(s.name||'Bez nazwy');
        var onc="openSet('"+s.id+"','"+esc(nmx).replace(/&#39;/g,"\\'")+"',"+cnt+",'"+esc(lg)+"')";
        return '<div class="row" onclick="'+onc+'"><div class="ic"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/></svg></div>'
          +'<div class="body"><div class="t">'+esc(nmx)+'</div><div class="m">'+cnt+' '+pl(cnt,'fiszka','fiszki','fiszek')+' · <span style="color:var(--orange,#c96a2a)">od nauczyciela: '+esc(byTutor[s.user_id]||'Nauczyciel')+'</span></div></div>'
          +'<svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6"/></svg></div>';
      }).join('');
      list.insertAdjacentHTML('beforeend',html);
    }catch(e){}
  }
  /* Tryb nauczyciela obowiązuje tylko w „Moje fiszki" (web) / „Moje zestawy" (aplikacja).
     Wyjście do innej sekcji wyłącza go — chyba że to nauka uruchomiona z panelu (kilka sekund po kliknięciu). */
  function hookNav(){
    var fn=IS_PWA?window.go:window.showPage;
    if(typeof fn!=='function') return false;
    if(fn.__tutorNav) return true;
    var w=function(name){
      var keep=IS_PWA ? (name==='mine'||name==='set') : (name==='community'||name==='strefa');
      // poza katalogiem tryb zostaje wyłącznie w samej nauce uruchomionej z panelu; panel, konto itd. to już dane nauczyciela
      var study=!IS_PWA && (name==='tryb'||name==='teacher') && Date.now()-_studyAt<=6000;
      if(T.on() && !keep && !study) T.setMode(false,{silent:true});
      var r=fn.apply(this,arguments);
      if(keep && T.on()){ setTimeout(function(){ mc_on(); titles(); renderPanel(); },30); }
      return r;
    };
    w.__tutorNav=true;
    if(IS_PWA) window.go=w; else window.showPage=w;
    return true;
  }
  (function waitNav(){ var n=0; (function tick(){ if(!hookNav() && n++<120) setTimeout(tick,250); })(); })();
  (function wait(){ var n=0; (function tick(){ var ok=hook(); if(!ok && n++<120) setTimeout(tick,250); else if(n++<40) setTimeout(tick,1000); })(); })();

  /* ═══════ 6. LINK ?join=KOD (QR zeskanowany aparatem telefonu) ═══════ */
  /* Kod czeka w localStorage do 7 dni: nowy uczeń zakłada konto, potwierdza e-mail (często w innej karcie)
     i dopiero wtedy się łączy. Znika po połączeniu, anulowaniu albo gdy kod jest nieważny. */
  var JK='eyl_join_code';
  function savedJoin(){ try{ var o=JSON.parse(localStorage.getItem(JK)||'null'); if(o&&o.c&&Date.now()-o.t<7*864e5) return o.c; }catch(e){} return null; }
  function forgetJoin(){ try{ localStorage.removeItem(JK); sessionStorage.removeItem(JK); }catch(e){} var b=$('tutor-invite'); if(b) b.remove(); }
  function inviteBanner(){
    if($('tutor-invite')) return;
    var host=IS_PWA?document.querySelector('#s-login #auth-oauth'):$('auth-msg'); if(!host||!host.parentNode) return;
    css(); var d=document.createElement('div'); d.id='tutor-invite'; d.className='tut-inv'; d.setAttribute('role','status');
    d.innerHTML='<b>Masz zaproszenie od nauczyciela.</b> <span>Załóż konto albo zaloguj się, a potem potwierdzisz połączenie jednym kliknięciem.</span>';
    host.parentNode.insertBefore(d,host);
  }
  (function joinLink(){
    var fromLink=false;
    try{
      var p=new URLSearchParams(location.search), c=p.get('join');
      if(c){
        c=T.normCode(c); if(c.length===8){ localStorage.setItem(JK,JSON.stringify({c:c,t:Date.now()})); fromLink=true; }
        p.delete('join'); var q=p.toString();
        history.replaceState(null,'',location.pathname+(q?'?'+q:'')+location.hash);
      }
    }catch(e){}
    var tries=0, shown=false;
    (function poll(){
      var code=savedJoin(); if(!code || shown || tries++>1200) return;
      uid().then(function(u){
        if(!u){
          if(tries===2 && fromLink && !IS_PWA && typeof window.showAuth==='function') window.showAuth('register');
          if(tries>=2) inviteBanner();
          setTimeout(poll,1500); return;
        }
        shown=true; var b=$('tutor-invite'); if(b) b.remove();
        try{
          if($('mine-list') && typeof window.go==='function'){ window.go('mine'); if(typeof window.loadMine==='function') window.loadMine(); }   // PWA
          else if(typeof window.showPage==='function') window.showPage('community');                                                         // web
        }catch(e){}
        setTimeout(function(){ T.join(code); },400);
      });
    })();
  })();

  /* ═══════ 7. MOJE ZESTAWY NAUCZYCIELA (web): dla kogo jest zestaw i czyj to postęp ═══════ */
  var _assign={};                         // set_id → [{link_id,name}]
  async function loadAssign(){
    _assign={}; if(IS_PWA) return;
    try{ if(!(await isPro())) return; await loadStudents(); _students.forEach(function(s){ s.sets.forEach(function(id){ (_assign[id]=_assign[id]||[]).push({link_id:s.link_id,name:nm(s)}); }); }); }catch(e){}
  }
  function names(l){ return l.slice(0,2).map(function(x){ return x.name; }).join(', ')+(l.length>2?' +'+(l.length-2):''); }
  function askWho(l){
    return new Promise(function(res){
      var m=modal('<h3>Kto się teraz uczy?</h3><p>Ten zestaw należy do katalogu ucznia. Wybierz, gdzie zapisać postęp.</p><div class="tmd-menu">'
        +l.map(function(x,i){ return '<button class="tmd-b o" data-i="'+i+'">Lekcja: <span data-noi18n>'+esc(x.name)+'</span></button>'; }).join('')
        +'<button class="tmd-b" data-i="me">Ja, do moich powtórek</button></div>');
      m.ov.addEventListener('click',function(e){ var b=e.target.closest&&e.target.closest('[data-i]'); if(b){ m.close(); var i=b.getAttribute('data-i'); res(i==='me'?'me':l[+i]); } else if(e.target===m.ov) res(null); });
    });
  }
  function hookOwn(){
    ['matCardStartSRS','startStudyFromModal'].forEach(function(n){
      var f=window[n]; if(typeof f!=='function'||f.__tutorWho) return;
      var g=async function(id){
        var self=this,a=arguments,l=_assign[id];
        if(T.on()){ // z okna zestawu w katalogu ucznia
          _studyAt=Date.now(); return f.apply(self,a);
        }
        if(!_v3||!l||!l.length) return f.apply(self,a);
        var w=await askWho(l); if(!w) return;
        if(w!=='me'){ var s=_students.filter(function(x){ return x.link_id===w.link_id; })[0]; if(!s) return; T.setMode(true,{link:s.link_id}); await openLesson(s); pillText(); _studyAt=Date.now(); }
        return f.apply(self,a);
      };
      g.__tutorWho=true; window[n]=g;
    });
    var d=window.deleteSetConfirm;
    if(typeof d==='function'&&!d.__tutorWho){
      var h=async function(id){
        var l=_assign[id]; if(!l||!l.length) return d.apply(this,arguments);
        if(await confirmBox('Usunąć zestaw uczniowi?','Z tego zestawu korzysta: '+names(l)+'. Zniknie także u ucznia. Tej operacji nie można cofnąć.','Usuń zestaw',true)) window.deleteSet(id);
      };
      h.__tutorWho=true; window.deleteSetConfirm=h;
    }
  }
  (function waitO(){ var n=0; (function tick(){ hookOwn(); if(n++<40) setTimeout(tick,1000); })(); })();

  /* wylogowanie zawsze wyłącza tryb nauczyciela (żeby kolejne konto w tej karcie uczyło się normalnie) */
  T.reset = function(){
    window._tutorMode=false; _lesson=null; _assign={}; try{ sessionStorage.setItem(SS,'0'); }catch(e){}
    var mc=root(); if(mc) mc.classList.remove('tutor-on');
    var p=$('tutor-pill'); if(p) p.style.display='none';
    syncSwitch(); _pending=null; _curSets=[];
    _students=[]; _view='list'; _cur=null; _myTutors=[];
  };
  (function watchAuth(){
    var n=0;
    (function tick(){
      var d=DB();
      if(d && d.auth && typeof d.auth.onAuthStateChange==='function'){
        try{ d.auth.onAuthStateChange(function(ev){ if(ev==='SIGNED_OUT') T.reset(); }); }catch(e){}
        return;
      }
      if(n++<100) setTimeout(tick,200);
    })();
  })();
  if(T.on() && document.body) ensurePill();

  /* narzędzia do testów */
  T._test={record:record, lesson:function(){ return _lesson; }, flush:flush, openLesson:openLesson, nullBuilder:nullBuilder, mapErr:mapErr, forgetStudy:function(){ _studyAt=0; }};
})();
