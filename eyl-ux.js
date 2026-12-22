/* Eyelingo — zachowania dodane po audycie aplikacji (grudzień 2026), tylko web.
   1. Enter/Spacja na kafelkach (role="button"), Esc zamyka okna podglądu.
   2. Wyszukiwarka katalogu: nazwa kategorii albo słowo z fiszki.
   3. Pierwszy krok w pasku bocznym, gdy nie ma czego kontynuować. */
(function(){
  'use strict';
  function esc(s){ return String(s==null?'':s).replace(/[&<>"]/g,function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
  function fold(s){ return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l').trim(); }

  document.addEventListener('keydown',function(e){
    if(e.key==='Escape'){
      var pv=document.getElementById('eylc-preview'); if(pv){ pv.remove(); return; }
      var mm=document.getElementById('mat-modal'); if(mm && mm.offsetParent!==null && typeof closeMatModal==='function') closeMatModal();
      return;
    }
    if(e.key!=='Enter' && e.key!==' ') return;
    var t=e.target; if(!t || !t.getAttribute || t.getAttribute('role')!=='button' || t.tagName==='BUTTON') return;
    e.preventDefault(); e.stopPropagation(); t.click();
  },true);

  var timer=null;
  window.eylFind=function(q){ clearTimeout(timer); timer=setTimeout(function(){ run(q); },90); };
  function run(raw){
    var out=document.getElementById('eylc-found'), all=document.getElementById('eylc-all'); if(!out||!all) return;
    var q=fold(raw);
    if(q.length<2){ out.hidden=true; out.innerHTML=''; all.hidden=false; return; }
    var name=[], word=[];
    (window._eylFind||[]).forEach(function(c){
      if(fold(c.label).indexOf(q)>=0){ name.push(c.html); return; }
      var best=null, rank=9;
      for(var i=0;i<c.keys.length;i++){
        var p=c.keys[i].split('|'), a=fold(p[0]), b=fold(p[1]);
        var r=(a===q||b===q)?0:((a.indexOf(q)===0||b.indexOf(q)===0)?1:((q.length>3&&(a.indexOf(q)>=0||b.indexOf(q)>=0))?2:9));
        if(r<rank){ rank=r; best=p; if(!r) break; }
      }
      if(best) word.push({r:rank,h:c.html.replace('<div class="eylc-cfoot">','<div class="eylc-hit" data-noi18n><b>'+esc(best[0])+'</b> – '+esc(best[1]||'')+'</div><div class="eylc-cfoot">')});
    });
    word.sort(function(a,b){ return a.r-b.r; });
    var list=name.concat(word.map(function(x){ return x.h; })).slice(0,48);
    out.innerHTML=list.length
      ?'<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(224px,1fr));gap:10px">'+list.join('')+'</div>'
      :'<div class="eylc-none">Nie ma takiej kategorii ani słowa. Spróbuj krótszego hasła albo zmień poziom na „Wszystkie”.</div>';
    out.hidden=false; all.hidden=true;
  }

  function hook(){
    var f=window.matRenderContinue; if(typeof f!=='function' || f.__ux) return;
    var g=async function(){
      var r=await f.apply(this,arguments);
      try{
        var w=document.getElementById('mat-sb-continue'), c=window._eylFirstCat;
        if(w && !w.children.length && c && window._matSeg!=='mine' && typeof window.sbContinueTile==='function'){
          window._eylFirstGo=function(){ window.eylOpenCat(c.code,c.level,c.id,c.label); };
          w.innerHTML='<div class="eyl-sbl">'+(c.started?'Następny krok':'Na początek')+'</div>'+window.sbContinueTile({onclick:'_eylFirstGo()',title:c.label,sub:c.started?'Nowy zestaw':'Pierwszy zestaw',accent:true});
        }
      }catch(e){}
      return r;
    };
    g.__ux=true; window.matRenderContinue=g;
  }
  hook(); window.addEventListener('load',hook);
})();
