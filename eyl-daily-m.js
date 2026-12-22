/* Eyelingo — „Sesja na dziś" i trudne słowa w aplikacji mobilnej (odpowiednik eyl-daily.js ze strony).
   Sesja = zaległe powtórki, a potem kilka nowych słów z kursu, którego uczeń się trzyma.
   Kurs = ostatnio wybrany język i poziom, a gdy go brak — język, w którym ma najwięcej słów. */
(function(){
  'use strict';
  function $(id){ return document.getElementById(id); }
  function E(s){ return escapeHtml(s); }
  function gk(){ return 'eyl_daily_goal_'+(UID||'anon'); }                  // ten sam klucz co uk() na stronie
  function goal(){ var n=5; try{ n=+localStorage.getItem(gk())||5; }catch(e){} return [5,10,15].indexOf(n)>=0?n:5; }
  var RANK={A1:1,A2:2,B1:3,B2:4,C1:5,C2:6}, busy=false, D=null, P=null, CAT={};   // CAT: katalog języka, raz na uruchomienie

  function course(){
    var p=null; try{ p=eylPrefLoad(); }catch(e){}
    if(!(p&&p.lang)){ try{ p=JSON.parse(localStorage.getItem('eyl_cat_pick_'+UID)||'null'); }catch(e){} }
    if(p&&p.lang) return {lang:p.lang,level:p.level||''};
    var n={}, best=''; Object.keys(PROG).forEach(function(k){ var l=PROG[k].lg; if(l){ n[l]=(n[l]||0)+1; if(!best||n[l]>n[best]) best=l; } });
    return best?{lang:best,level:''}:null;
  }
  /* Kategorie, w których są jeszcze nowe słowa: najpierw zaczęte, potem kolejne z katalogu. */
  async function plan(){
    if(!PROG_READY) await loadProg();
    var c=course(); if(!c) return null;
    var r=CAT[c.lang]; if(!r){ r=await db.rpc('catalog_categories',{p_lang:c.lang}); if(!r||r.error) throw (r&&r.error)||new Error('katalog'); CAT[c.lang]=r; }
    var rows=(r.data||[]).filter(function(x){ return !c.level||(x.all_levels||[]).indexOf(c.level)>=0; });
    if(!c.level) rows=rows.map(function(x,i){ return [x,i]; }).sort(function(a,b){ return (RANK[a[0].level]||9)-(RANK[b[0].level]||9)||a[1]-b[1]; }).map(function(x){ return x[0]; });
    var st=[], fr=[];
    rows.forEach(function(x){ var k=x.keys||[], left=k.filter(function(y){ return !PROG[y]; }).length; if(left) (left<k.length?st:fr).push({id:x.id,label:x.label}); });
    return {lang:c.lang,level:c.level,cats:st.concat(fr)};
  }
  async function cardsFor(p,n){
    var lid=await _eylLangId(p.lang), lv=null, out=[], seen={}; if(lid==null) return {cards:out,pool:[]};
    if(p.level){ var V=await db.from('levels').select('id').eq('code',p.level).limit(1); lv=V&&V.data&&V.data[0]&&V.data[0].id; }
    var pool=[];
    for(var i=0;i<p.cats.length&&out.length<n&&i<25;i++){
      var q=db.from('flashcards').select('id,word,translation,romaji').eq('language_id',lid).eq('category_id',p.cats[i].id).eq('active',true); if(lv!=null) q=q.eq('level_id',lv);
      var r=await q.order('sort_order',{ascending:true}).limit(1000); if(r.error) throw r.error;
      var cs=(r.data||[]).filter(function(c){ return c.word&&c.translation; }).map(function(c){ return {word:c.word,translation:c.translation,romaji:c.romaji||'',flashcard_id:c.id,lang:p.lang}; });
      var had=out.length;
      cs.forEach(function(c){ var k=_usrsCK(c.word,c.translation); if(out.length<n&&!PROG[k]&&!seen[k]){ seen[k]=1; out.push(c); } });
      if(out.length>had){ pool=pool.concat(cs); if(!had) p.first=p.cats[i].label; }
    }
    return {cards:out,pool:pool};
  }

  async function startNew(){
    if(busy) return; busy=true; stLoading('Nowe słowa na dziś');
    var shut=function(){ closeImm('imm-study'); };
    try{
      await loadProg(); var p=await plan(); if(!p){ shut(); openEyl(); return; }
      var c=await cardsFor(p,goal());
      if(!$('imm-study').classList.contains('active')) return;          // zamknięte w trakcie wczytywania
      if(!c.cards.length){ shut(); eylToast('Nie ma już nowych słów na tym poziomie. Wybierz inny poziom albo język.'); openEyl(); return; }
      try{ track('daily_new',{surface:'pwa',lang:p.lang,n:c.cards.length}); }catch(e){}
      stRun({name:'Nowe słowa na dziś',cards:c.cards,pool:c.pool,mode:'memorize',keep:true,done:{h:'Na dziś gotowe',t:'Nowe słowa są już w powtórkach. Wrócą, zanim zdążysz je zapomnieć.'}});
    }catch(e){ shut(); eylToast('Nie udało się wczytać słów. Sprawdź internet i spróbuj ponownie.','err'); }
    finally{ busy=false; }
  }
  function start(){ D='rev'; try{ track('daily_start',{surface:'pwa'}); }catch(e){} openPowt(); }
  function setGoal(n){ try{ localStorage.setItem(gk(),n); }catch(e){} paint(true); }
  window.eylDaily={start:start,startNew:startNew,goal:setGoal};

  /* ── karta dnia na ekranie głównym ── */
  function where(p){ var c=p&&p.cats[0]; return c?eylCleanCat(c.label)+' · '+eylLangLabel(p.lang)+(p.level?' '+p.level:''):''; }
  async function paint(cached){
    var box=$('day-state'); if(!box||!UID) return;
    var R=window._eylRevLast||{total:0,portion:0}, g=goal(), today=0, d=new Date(); d.setHours(0,0,0,0);
    if(!(cached&&P)){
      try{ var r=await db.from('srs_progress').select('card_key',{count:'exact',head:true}).eq('user_id',UID).gte('created_at',d.toISOString()); if(r.error) return; today=r.count||0; P={p:await plan(),today:today}; }catch(e){ return; }
    }
    var p=P.p; today=P.today; if(!p && !R.total){                 // nowe konto: zamiast pustych powtórek pierwszy krok
      box.className='day due';
      box.innerHTML='<div class="day-t" style="color:#fff">Zacznij od pierwszych słów</div><div class="day-sub">Wybierz język i poziom. Potem codziennie podamy Ci kilka nowych słów i przypomnimy te, które zaczynasz zapominać.</div><button class="btn btn-orange day-cta" onclick="openEyl()">Wybierz język</button>';
      return;
    }
    if(!p||!p.cats.length) return;
    var w='<span data-noi18n>'+E(where(p))+'</span>', old=$('day-new'); if(old) old.remove();
    var chips='<div class="dn-goal" role="group" aria-label="Nowe słowa dziennie"><span>Nowe słowa dziennie:</span>'+[5,10,15].map(function(n){ return '<button type="button" aria-pressed="'+(n===g)+'" onclick="eylDaily.goal('+n+')">'+n+'</button>'; }).join('')+'</div>';
    var el=document.createElement('div'); el.id='day-new';
    if(R.portion>0){
      var b=box.querySelector('.btn.day-cta'); if(b){ b.textContent='Zacznij dzisiejszą sesję'; b.setAttribute('onclick','eylDaily.start()'); }
      el.innerHTML='<button type="button" class="dn-alt" onclick="eylDaily.startNew()">Tylko nowe słowa</button><div class="dn-next"><span>Potem nowe słowa:</span> '+w+'</div>'+chips;
    } else if(today<g){
      if(!R.total){
        box.className='day due';
        box.innerHTML='<div class="day-head"><span class="day-n">'+g+'</span><span class="day-lb">nowych słów<br>na dziś</span></div><div class="day-sub">'+w+'</div><button class="btn btn-orange day-cta" onclick="eylDaily.startNew()">Zacznij</button>';
        el.innerHTML=chips;
      } else el.innerHTML='<button type="button" class="btn btn-orange day-cta" onclick="eylDaily.startNew()">Nowe słowa na dziś</button><div class="dn-next">'+w+'</div>'+chips;
    } else {
      if(!R.total) box.innerHTML='<div class="day-head"><span class="day-ic"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6L9 17l-5-5"/></svg></span><div class="day-t">Na dziś gotowe</div></div><div class="day-sub">Powtórki i nowe słowa masz za sobą.</div>';
      el.innerHTML='<button type="button" class="btn btn-ghost day-cta" onclick="eylDaily.startNew()">Ucz się dalej</button>'+chips;
    }
    box.appendChild(el);
  }

  /* ── trudne = pomylone i jeszcze nieodzyskane (ease spadł, najwyżej jedna dobra odpowiedź od pomyłki) ── */
  async function hard(){
    var day=$('day-state'); if(!day||!UID) return;
    var r=await db.from('srs_progress').select('card_key,word,translation,lang,flashcard_id,ease_factor,repetitions').eq('user_id',UID).lte('repetitions',1).lt('ease_factor',2.45).order('ease_factor',{ascending:true}).order('card_key',{ascending:true}).limit(60);
    if(r.error) return;
    var all=(await _pwFilterOrphans((r.data||[]).filter(function(x){ return x.word&&x.translation; }))).map(function(x){ return {word:x.word,translation:x.translation,flashcard_id:x.flashcard_id,lang:_eylTrueLang({word:x.word,lang:x._alang||x.lang})}; });
    var w=all.slice(0,15), old=$('day-hard'); if(old) old.remove(); if(w.length<3) return;
    var el=document.createElement('div'); el.id='day-hard'; el.className='day';
    el.innerHTML='<div class="day-t">Trudne słowa</div><div class="dh-l">'+w.slice(0,6).map(function(x){ return '<span class="dh-w" data-noi18n><b>'+E(x.word)+'</b> '+E(x.translation)+'</span>'; }).join('')+(w.length>6?'<span class="dh-w">+'+(w.length-6)+'</span>':'')+'</div><button type="button" class="btn btn-ghost day-cta">Poćwicz trudne słowa</button>';
    el.querySelector('button').onclick=async function(){
      var pool=all; if(all.length<6){ try{ var q=await db.from('srs_progress').select('word,translation,lang').eq('user_id',UID).eq('lang',w[0].lang).limit(40); pool=all.concat((q.data||[]).filter(function(x){ return x.word&&x.translation; })); }catch(e){} }
      stRun({name:'Trudne słowa',cards:w,pool:pool,mode:'memorize'});
    };
    day.parentNode.insertBefore(el,day.nextSibling);
  }

  /* ── po powtórkach: drugi krok sesji ── */
  function next(){
    var st=$('pw-stage'); if(D!=='rev'||!st||!$('imm-powt').classList.contains('active')) return; D=null;
    if(!P||!P.p||!P.p.cats.length) return;
    var btn=st.querySelector('.btn-orange'); if(btn){ btn.className='btn btn-ghost'; }
    var el=document.createElement('div'); el.className='day due dn-step';
    el.innerHTML='<div class="day-t">Teraz nowe słowa</div><div class="day-sub">Powtórki masz za sobą. To drugi i ostatni krok na dziś.</div><button type="button" class="btn btn-orange day-cta">Zacznij</button>';
    el.querySelector('button').onclick=function(){ closePowt(); startNew(); };
    (st.firstElementChild||st).insertBefore(el,(st.firstElementChild||st).children[1]||null);
  }

  var css=document.createElement('style'); css.id='eyl-daily-m';
  css.textContent='.dn-goal{display:flex;align-items:center;gap:8px;margin-top:16px;font-size:13px;color:var(--dim);flex-wrap:wrap}'
    +'.dn-goal button{min-width:44px;min-height:44px;border-radius:12px;border:1px solid var(--line2,#d8d2c0);background:transparent;color:var(--navy);font:600 14px/1 inherit;font-family:inherit;cursor:pointer}'
    +'.dn-goal button[aria-pressed=true]{background:var(--navy);border-color:var(--navy);color:#fff}'
    +'.dn-next{font-size:13px;line-height:1.5;color:var(--dim);margin-top:10px}'
    +'.dn-alt{width:100%;min-height:46px;margin-top:8px;border:1px solid var(--line2,#d8d2c0);border-radius:14px;background:transparent;color:var(--navy);font:600 14.5px/1.2 inherit;font-family:inherit;cursor:pointer}'
    +'#s-ucz .day.due .dn-goal,#s-ucz .day.due .dn-next{color:rgba(255,255,255,.8)}#s-ucz .day.due .dn-alt,#s-ucz .day.due .dn-goal button{border-color:rgba(255,255,255,.35);color:#fff}'
    +'#s-ucz .day.due .dn-goal button[aria-pressed=true]{background:#fff;border-color:#fff;color:var(--navy)}'
    +'.dh-l{display:flex;flex-wrap:wrap;gap:7px;margin-top:12px}.dh-w{font-size:13px;line-height:1.35;padding:6px 11px;border-radius:10px;background:var(--paper2);color:var(--dim)}.dh-w b{color:var(--navy);font-weight:600}'
    +'.dn-step{text-align:left;margin:14px 0 4px}';
  document.head.appendChild(css);

  function wrap(n,f){ var o=window[n]; if(typeof o!=='function'||o.__dm) return; var g=async function(){ var r=await o.apply(this,arguments); try{ await f(); }catch(e){ console.warn('[daily]',n,e); } return r; }; g.__dm=true; window[n]=g; }
  wrap('refreshDueBadge',async function(){ await paint(); await hard(); });
  wrap('pwRenderDone',next); wrap('pwRenderEmpty',next);
  var cp=window.closePowt; window.closePowt=function(){ D=null; return cp.apply(this,arguments); };
  if(UID) refreshDueBadge();
})();
