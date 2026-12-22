/* Eyelingo — „Sesja na dziś", trudne słowa i zgłaszanie błędów w fiszkach (web).
   Sesja na dziś = zaległe powtórki, a potem kilka nowych słów z kursu, którego uczeń się trzyma.
   Kurs = ostatnio wybrany język i poziom w katalogu, a gdy go brak — język, w którym ma najwięcej słów.
   Liczniki pochodzą z srs_progress, więc zgadzają się z telefonem. */
(function(){
  'use strict';
  function $(id){ return document.getElementById(id); }
  function esc(s){ return String(s==null?'':s).replace(/[&<>"]/g,function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
  function key(k){ try{ return (typeof uk==='function')?uk(k):k; }catch(e){ return k; } }
  function goal(){ var n=5; try{ n=+localStorage.getItem(key('eyl_daily_goal'))||5; }catch(e){} return [5,10,15].indexOf(n)>=0?n:5; }
  function store(uid){ try{ return _usrsLoad(uid)||{}; }catch(e){ return {}; } }
  function langName(c){ try{ var m=LEX_LANG_MAP[c]; return (window.eylT?window.eylT(m.label):m.label)||c; }catch(e){ return c; } }
  function wait(ok,ms){ return new Promise(function(res){ var t=Date.now(); (function f(){ if(ok()) return res(true); if(Date.now()-t>ms) return res(false); setTimeout(f,60); })(); }); }

  function course(st){
    var p=null; try{ p=JSON.parse(localStorage.getItem(key('eyl_cat_pick'))||'null'); }catch(e){}
    if(p&&p.lang) return {lang:p.lang,level:p.level||''};
    var n={}, best='';
    Object.keys(st).forEach(function(k){ var l=st[k]&&st[k].lang; if(l){ n[l]=(n[l]||0)+1; if(!best||n[l]>n[best]) best=l; } });
    return best?{lang:best,level:''}:null;
  }

  /* Wybór nowych słów: najpierw kończymy zaczętą kategorię, potem kolejna z katalogu. */
  async function pick(uid,n){
    var st=store(uid), c=course(st); if(!c) return null;
    var r=await db.rpc('catalog_categories',{p_lang:c.lang}), rows=(r&&!r.error&&r.data)||[];
    if(c.level) rows=rows.filter(function(x){ return (x.all_levels||[]).indexOf(c.level)>=0; });
    else { var R={A1:1,A2:2,B1:3,B2:4,C1:5,C2:6}; rows=rows.map(function(x,i){ return [x,i]; }).sort(function(a,b){ return (R[a[0].level]||9)-(R[b[0].level]||9)||a[1]-b[1]; }).map(function(x){ return x[0]; }); }
    var started=[], fresh=[];
    rows.forEach(function(x){
      var keys=x.keys||[], left=keys.filter(function(k){ return !st[k]; }); if(!left.length) return;
      (left.length<keys.length?started:fresh).push({id:x.id,label:x.label,left:left});
    });
    // Klucze kategorii obejmują wszystkie poziomy, więc o tym, które słowa wejdą, decyduje dopiero cardsFor.
    var cats=started.concat(fresh), total=0; cats.some(function(x){ total=Math.min(n,total+x.left.length); return total>=n; });
    return {lang:c.lang,level:c.level,cats:cats,store:st,n:n,total:total};
  }

  async function cardsFor(p){
    var L=await db.from('languages').select('id').eq('code',p.lang).limit(1), lid=L&&L.data&&L.data[0]&&L.data[0].id; if(lid==null) return [];
    var out=[], seen={};
    for(var i=0;i<p.cats.length&&out.length<p.n&&i<25;i++){
      var q=db.from('flashcards').select('id,word,translation').eq('language_id',lid).eq('category_id',p.cats[i].id).eq('active',true);
      if(p.level){ var V=await db.from('levels').select('id').eq('code',p.level).limit(1); if(V&&V.data&&V.data[0]) q=q.eq('level_id',V.data[0].id); }
      var r=await q.order('sort_order',{ascending:true}).limit(1000);
      ((r&&r.data)||[]).forEach(function(c){ var k=_usrsCK(c.word,c.translation); if(out.length<p.n&&!p.store[k]&&!seen[k]){ seen[k]=1; out.push({word:c.word,translation:c.translation,flashcard_id:c.id,lang:p.lang}); } });
      // pełna kategoria służy też jako pula odpowiedzi w Multiwyborze
      window._trybExtraPool=((r&&r.data)||[]).map(function(c){ return {word:c.word,translation:c.translation,lang:p.lang}; });
    }
    return out;
  }

  async function run(cards,name,lang,mode){
    window._trybReviewNext=false; window._trybStudyLang=lang||''; window._trybExternalCards=cards; window._trybExternalName=name; window._trybSource='eyelingo';
    showPage('tryb'); await startSession('set_external'); window.startTrybMode(mode);
  }

  var busy=false;
  async function startNew(){
    if(busy) return; busy=true;
    try{
      var uid=await _usrsUid(); if(!uid) return;
      try{ await usrsSync(); }catch(e){}
      var p=await pick(uid,goal());
      if(!p){ switchTab('community',$('ntab-community')); return; }
      var cards=p.total?await cardsFor(p):[];
      if(!cards.length){ if(typeof showToast==='function') showToast('Nie ma już nowych słów na tym poziomie. Wybierz inny poziom albo język.',''); switchTab('community',$('ntab-community')); return; }
      window._eylDaily={step:'new'};
      try{ track('daily_new',{surface:'web',lang:p.lang,n:cards.length}); }catch(e){}
      var keep=window._eylDaily; await run(cards,'Nowe słowa na dziś',p.lang,'memorize'); window._eylDaily=keep;
    }finally{ busy=false; }
  }
  async function start(){
    var due=0; try{ due=await usrsDueCount(); }catch(e){}
    if(!due) return startNew();
    try{ track('daily_start',{surface:'web',due:due}); }catch(e){}
    document.querySelectorAll('.nav-tab').forEach(function(t){ t.classList.remove('active'); });
    powtorkiEnter();
    var ok=await wait(function(){ return window._trybIsReview && $('tryb-mode-picker'); },9000);
    if(ok){ window._eylDaily={step:'rev'}; window.startTrybMode('write'); }
  }
  window.eylDaily={start:start,startNew:startNew};

  /* ── panel ── */
  function plus(n,a,b,c){ return plWord(n,a,b,c); }
  async function dash(uid){
    var st=store(uid), total=Object.keys(st).length, g=goal(), G=$('dash-goal'), btn=$('dash-next-btn'), alt=$('dash-next-alt'), num=$('dash-next-num');
    if(!btn||!num) return;
    hard(st);
    if(!course(st)){ if(G) G.hidden=true; return; }
    var due=0, today=0, p=null, d=new Date(); d.setHours(0,0,0,0);
    try{ due=await usrsDueCount(); }catch(e){}
    try{ var r=await db.from('srs_progress').select('card_key',{count:'exact',head:true}).eq('user_id',uid).gte('created_at',d.toISOString()); today=r.count||0; }catch(e){}
    try{ p=await pick(uid,g); }catch(e){}
    var where=(p&&p.cats[0])?(p.cats[0].label+' · '+langName(p.lang)+(p.level?' '+p.level:'')):'';
    if(due>0){
      btn.textContent='Zacznij dzisiejszą sesję'; btn.onclick=start;
      alt.hidden=false; alt.textContent='Tylko nowe słowa'; alt.onclick=startNew;
      $('dash-next-sub').innerHTML='<span>Potem nowe słowa:</span> <span data-noi18n>'+esc(where)+'</span>';
    } else if(today<g && p && p.total){
      num.hidden=false; num.textContent=p.total;
      setText('dash-next-title',plus(p.total,'nowe słowo na dziś','nowe słowa na dziś','nowych słów na dziś'));
      $('dash-next-sub').innerHTML='<span data-noi18n>'+esc(where)+'</span>';
      btn.textContent='Zacznij'; btn.onclick=startNew;
      if(!total) alt.hidden=true;
    } else {
      num.hidden=true; setText('dash-next-title','Na dziś gotowe');
      btn.textContent='Ucz się dalej'; btn.onclick=startNew;
    }
    if(G){
      G.hidden=false;
      G.innerHTML='<span>Nowe słowa dziennie:</span>'+[5,10,15].map(function(n){ return '<button type="button" aria-pressed="'+(n===g)+'" data-g="'+n+'">'+n+'</button>'; }).join('');
      G.onclick=function(e){ var b=e.target.closest('button[data-g]'); if(!b) return; try{ localStorage.setItem(key('eyl_daily_goal'),b.getAttribute('data-g')); }catch(x){} dash(uid); };
    }
  }

  /* Trudne = pomylone i jeszcze nieodzyskane (ease spadł, najwyżej jedna dobra odpowiedź od pomyłki). */
  function hard(st){
    var box=$('dash-hard'); if(!box) return;
    var all=Object.keys(st).map(function(k){ return st[k]; }).filter(function(r){ return r&&r.word&&r.translation; });
    var w=all.filter(function(r){ return (r.reps||0)<=1 && (r.ef||2.5)<2.45; }).sort(function(a,b){ return (a.ef||0)-(b.ef||0); }).slice(0,15);
    box.hidden=w.length<3; if(box.hidden){ box.innerHTML=''; return; }
    box.innerHTML='<div class="dcard-t">Trudne słowa</div><div class="dash-hard-l">'+w.map(function(r){ return '<span class="ty-hard" data-noi18n><b>'+esc(r.word)+'</b> '+esc(r.translation)+'</span>'; }).join('')+'</div><button type="button" class="btn btn-navy">Poćwicz trudne słowa</button>';
    box.querySelector('button').onclick=function(){
      window._trybExtraPool=all.map(function(r){ return {word:r.word,translation:r.translation,lang:r.lang||''}; });
      run(w.map(function(r){ return {word:r.word,translation:r.translation,lang:r.lang||'',flashcard_id:r.fc}; }),'Trudne słowa',w[0].lang,'memorize');
    };
  }

  /* ── karta „co dalej" w podsumowaniu ── */
  function nextCard(){
    var old=$('eyl-next'); if(old) old.remove();
    try{ refreshNavDueBadge(); }catch(e){}
    var D=window._eylDaily, host=$('tryb-summary'); if(!D||!host) return; window._eylDaily=null;
    var el=document.createElement('div'); el.id='eyl-next'; el.className='ty-next';
    el.innerHTML=D.step==='rev'
      ?'<div><b>Teraz nowe słowa</b><span>Powtórki masz za sobą. To drugi i ostatni krok na dziś.</span></div><button type="button" class="btn btn-orange btn-lg">Zacznij</button>'
      :'<div><b>Na dziś gotowe</b><span>Wszystkie zostały zapisane do powtórek.</span></div><button type="button" class="btn btn-orange btn-lg">Wróć do panelu</button>';
    el.querySelector('button').onclick=D.step==='rev'?startNew:function(){ showPage('dash'); };
    host.insertBefore(el,$('tryb-mastery')||null);
  }

  /* ── zgłoszenie błędu w fiszce katalogowej ── */
  function report(){
    var sc=$('tryb-card-scene'); if(!sc) return;
    var el=$('ty-report'); if(!el){ el=document.createElement('div'); el.id='ty-report'; el.className='ty-report'; sc.parentNode.insertBefore(el,sc.nextSibling); }
    var c=null; try{ c=_trybCards[_trybIdx]; }catch(e){}
    el.hidden=!(c&&c.id!=null&&window._eylLoggedIn);
    el.innerHTML='<button type="button">Zgłoś błąd w tej fiszce</button>';
    if(el.hidden) return;
    el.firstChild.onclick=function(){
      el.innerHTML='<span>Co jest nie tak?</span>'+['Złe tłumaczenie','Literówka','Zła wymowa'].map(function(t){ return '<button type="button" class="is-opt" data-t="'+t+'">'+t+'</button>'; }).join('')+'<button type="button">Anuluj</button>';
      el.onclick=async function(e){
        var b=e.target.closest('button'); if(!b||!el.contains(b)) return; var t=b.getAttribute('data-t'); el.onclick=null; if(!t){ report(); return; }
        try{
          var s=(await db.auth.getSession()).data.session;
          var r=await db.from('bug_reports').insert({user_id:s.user.id,email:s.user.email,category:'Fiszki',description:'[fiszka #'+c.id+'] '+t+': '+c.word+' | '+c.translation+' ('+(c.lang||'?')+')'});
          if(r&&r.error) throw r.error;
          el.innerHTML='<span role="status">Dziękujemy, sprawdzimy tę fiszkę.</span>';
        }catch(x){ el.innerHTML='<span role="status">Nie udało się wysłać. Spróbuj ponownie.</span>'; }
      };
    };
  }

  function after(name,fn){
    var f=window[name]; if(typeof f!=='function'||f.__dy) return;
    var g=function(){ var r=f.apply(this,arguments); try{ fn.apply(this,arguments); }catch(e){ console.warn('[daily]',name,e); } return r; };
    g.__dy=true; window[name]=g;
  }
  function install(){
    var f=window.loadDashNext;
    if(typeof f==='function'&&!f.__dy){ var g=async function(uid){ var r=await f(uid); try{ await dash(uid); }catch(e){ console.warn('[daily] panel',e); } return r; }; g.__dy=true; window.loadDashNext=g; }
    after('showTrybSessionSummary',nextCard);
    ['loadTrybFlipCard','loadTrybMCCard','loadTrybCard','loadTrybMemorizeMCPhase'].forEach(function(n){ after(n,report); });
    after('showTrybModePicker',function(){ var e=$('ty-report'); if(e) e.hidden=true; });
    after('showPage',function(n){ if(n!=='tryb') window._eylDaily=null; });
  }
  install(); window.addEventListener('load',install);
})();
