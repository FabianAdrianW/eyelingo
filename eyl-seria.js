/* Eyelingo — Seria: część zestawu fiszek w JEDNEJ strukturze gramatycznej, w trzech krótkich rundach.
   Jeden moduł dla strony (index.html) i telefonu (app.html). Zasady: claude/EYELINGO_SERIA_PROJEKT.md.
     Wybierz → Wpisz (albo Uzupełnij z kafelków) → Przekształć, obok Tablica: struktura, fiszki, poprawki.
   Zdania układa funkcja „seria" (Supabase) i zapisuje na stałe. Ocenia kod w przeglądarce.
   Bez AI (limit, brak sieci) seria działa dalej: na samych słowach i na przykładach z banku gramatyki.
   Pierwsza część pliku to czysta logika (testy: tests/seria.test.mjs), druga to ekran. */
(function(root){
'use strict';
/* ═════════ LOGIKA ═════════ */
var LANGS={
  en:{n:'angielski',b:'en'}, de:{n:'niemiecki',b:'de',k:'äöüß'}, es:{n:'hiszpański',b:'es',k:'áéíóúñü'}, fr:{n:'francuski',b:'fr',k:'éèêëàâçîïôùûœ'},
  it:{n:'włoski',b:'it',k:'àèéìòù'}, pt:{n:'portugalski',b:'pt',k:'ãõáâàéêíóôúç'}, nl:{n:'niderlandzki',b:'nl',k:'éëïö'}, no:{n:'norweski',b:'nb',k:'åæø'},
  ru:{n:'rosyjski',b:'ru',scr:1}, uk:{n:'ukraiński',b:'uk',scr:1}, jp:{n:'japoński',b:'ja',scr:1}, zh:{n:'chiński',b:'zh',scr:1}, ko:{n:'koreański',b:'ko',scr:1}, ar:{n:'arabski',b:'ar',scr:1,rtl:1}
};
/* wymowa cyrylicy z reguł; pozostałe pisma mają ją w danych */
var CY={а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'yo',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'kh',ц:'ts',ч:'ch',ш:'sh',щ:'shch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya'};
var UK=Object.assign({},CY,{г:'h',ґ:'g',е:'e',є:'ye',и:'y',і:'i',ї:'yi',"'":'','’':''});
var shuf=function(a){a=a.slice();for(var i=a.length-1;i>0;i--){var j=Math.random()*(i+1)|0,t=a[i];a[i]=a[j];a[j]=t}return a};
var nat=function(s){return String(s).split(' ').map(function(x){return x.split('^')[0]}).join(' ')};
var read=function(s){return String(s).split(' ').map(function(x){return(x.split('^')[1]||x).replace(/_/g,' ')}).join(' ')};
function X(s,lang){ if(lang!=='ru'&&lang!=='uk')return s; var m=lang==='uk'?UK:CY;
  return String(s).replace(/([\u0400-\u04ff]+(?:['’-][\u0400-\u04ff]+)*)([.,?!;:…»”"]*)/g,function(_,w,p){return w+p+'^'+w.toLowerCase().split('').map(function(c){return m[c]!=null?m[c]:c}).join('')})}
var PUN=/[.,?!;:„”"“«»¿¡。、？！，；：؟،؛…]/g;
var ONLYPUN=/^[.,?!;:。？！؟،؛…，、；：]+$/;
var base=function(s){return nat(s).normalize('NFC').toLowerCase().replace(/[’`´ʼ]/g,"'").replace(PUN,' ').replace(/\s+/g,' ').trim()};
var bare=function(s){return s.replace(/ß/g,'ss').replace(/ø/g,'o').replace(/æ/g,'ae').replace(/œ/g,'oe').replace(/ł/g,'l').replace(/đ/g,'d').normalize('NFD').replace(/[\u0300-\u036f]/g,'')};
var plain=function(s){return bare(s.replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/ø/g,'oe').replace(/å/g,'aa'))};
/* wymowa wpisana łacinką: bez znaków, spacji i apostrofów */
var roma=function(s){return bare(String(s).toLowerCase()).replace(/[ʿʾʼ'‘’`-]/g,'').replace(PUN,'').replace(/\s/g,'')};
var arab=function(s){return s.replace(/[\u064b-\u065f\u0670\u0640]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي')};
/* angielskie skróty; „'s" i „'d" mają po dwa rozwinięcia, sprawdzamy oba */
function forms(s,lang){ s=base(s); if(lang!=='en')return[s];
  s=s.replace(/\bcan't\b|\bcan not\b/g,'cannot').replace(/\bwon't\b/g,'will not').replace(/\bshan't\b/g,'shall not').replace(/\blet's\b/g,'let us').replace(/n't\b/g,' not').replace(/'ve\b/g,' have').replace(/'re\b/g,' are').replace(/'m\b/g,' am').replace(/'ll\b/g,' will').replace(/\bco-workers?\b/g,function(m){return m.replace('-','')});
  var out=[s]; [["'s\\b",[' has',' is']],["'d\\b",[' had',' would']]].forEach(function(r){ out=[].concat.apply([],out.map(function(x){ return new RegExp(r[0]).test(x)?r[1].map(function(y){return x.replace(new RegExp(r[0],'g'),y)}):[x]; })); });
  return out.map(function(x){return x.replace(/\s+/g,' ').trim()})}
function lev(a,b){var p=[],i,j;for(j=0;j<=b.length;j++)p[j]=j;for(i=1;i<=a.length;i++){var c=[i];for(j=1;j<=b.length;j++)c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]!==b[j-1]?1:0));p=c}return p[b.length]}
/* W językach romańskich akcent na końcu słowa zmienia czas albo osobę (hablo / habló, parle / parlé). */
function endAccent(u,f){ var p=u.split(' '),q=f.split(' '); if(p.length!==q.length)return false;
  return q.some(function(w,i){var a=p[i].slice(-1),b=w.slice(-1);return a!==b&&bare(a)===bare(b)&&/[aeiou]/.test(bare(b))}) }
/* → {ok, note}; o.typo dopuszcza literówkę w długim słowie fiszki, o.gram pilnuje akcentów w formie gramatycznej */
function grade(user,answers,lang,o){ o=o||{}; var L=LANGS[lang]||{}, u=forms(user,lang); if(!u[0])return{ok:false};
  var i,j,k,a,f; for(i=0;i<answers.length;i++){f=forms(answers[i],lang);for(j=0;j<f.length;j++)if(u.indexOf(f[j])>=0)return{ok:true}}
  if(L.scr){ var sq=function(s){return s.replace(/\s/g,'')}, uu=sq(u[0]), ru=roma(user);
    for(i=0;i<answers.length;i++){ a=sq(base(answers[i])); if(a===uu)return{ok:true};
      if(lang==='ar'&&arab(a)===arab(uu))return{ok:true};
      if((lang==='ru'||lang==='uk')&&a.replace(/ё/g,'е').replace(/ґ/g,'г')===uu.replace(/ё/g,'е').replace(/ґ/g,'г'))return{ok:true};
      if(/[a-zāēīōūǎěǐǒǔ]/i.test(user)&&ru&&roma(read(X(answers[i],lang)))===ru)return{ok:true};
      if(o.typo&&(lang==='ru'||lang==='uk')&&a.length>=6&&lev(a,uu)<=1)return{ok:true,note:'Prawie. Dokładnie: '+nat(answers[i])};
    } return{ok:false}; }
  for(i=0;i<answers.length;i++){f=forms(answers[i],lang);for(j=0;j<f.length;j++)for(k=0;k<u.length;k++){var x=u[k],y=f[j];
    if(plain(x)===plain(y)||bare(x)===bare(y)||bare(x)===plain(y)){
      if(o.gram&&/^(es|fr|it|pt)$/.test(lang)&&endAccent(x,y))return{ok:false,note:'Zabrakło akcentu, a tu zmienia on formę.'};
      return{ok:true,note:'Uwaga na znaki: '+nat(answers[i])}}
    if(o.typo){var p=x.split(' '),q=y.split(' '),n=0;
      if(p.length===q.length&&p.every(function(t,z){if(t===q[z])return true;n++;return q[z].length>=5&&lev(t,q[z])<=1})&&n===1)return{ok:true,note:'Prawie. Dokładnie: '+nat(answers[i])}}}}
  return{ok:false}}
var parse=function(s){return String(s).split(/(\{[^}]+\})/).filter(function(x){return x}).map(function(x){if(x[0]!=='{')return{txt:x};var p=x.slice(1,-1).split('~');return{ans:p[0].split('/').map(function(y){return y.trim()}),hint:(p[1]||'').trim()}})};
var fill=function(s){return parse(s).map(function(p){return p.txt!=null?p.txt:p.ans[0]}).join('')};
var toks=function(s){return String(s).trim().split(/ +/).filter(Boolean)};
/* zapis + wymowa jako jeden token, gdy nie da się ich połączyć słowo po słowie */
function pair(n,r){ n=String(n||'').trim(); r=String(r||'').replace(/[{}~^|]/g,'').trim(); if(!r)return n.replace(/ +/g,' ');
  var a=n.split(/\s+/),b=r.split(/\s+/); if(a.length===b.length)return a.map(function(w,i){return w+'^'+b[i]}).join(' ');
  return a.join('\u00a0')+'^'+b.join('_')}
var clean=function(s){return String(s==null?'':s).replace(/[{}~^|<>]/g,' ').replace(/\s+/g,' ').trim()};
/* fiszka „the boss / the manager (US)" → poprawne odpowiedzi, gdy ćwiczymy samo słowo */
function wordForms(w){ var s=clean(w), out=[s]; var np=s.replace(/\([^)]*\)|\[[^\]]*\]/g,' ').replace(/\s+/g,' ').trim(); if(np&&np!==s)out.push(np);
  if(/[\/;,]/.test(np))np.split(/\s*[\/;,]\s*/).forEach(function(x){x=x.trim();if(x)out.push(x)}); return out.filter(function(x,i){return x&&out.indexOf(x)===i})}
var ART={en:/^(the|an?|to)\s+/i,de:/^(der|die|das|den|dem|des|ein(?:e[nmrs]?)?)\s+/i,es:/^(el|la|los|las|unas?|unos?)\s+/i,fr:/^(?:(?:les?|la|une?|des|du)\s+|l['’])/i,it:/^(?:(?:il|lo|la|i|gli|le|un[oa]?)\s+|(?:l|un)['’])/i,pt:/^(os?|as?|uma?|uns|umas)\s+/i,nl:/^(de|het|een)\s+/i,no:/^(en|ei|et|å)\s+/i};
var hasArt=function(w,lang){return!!(ART[lang]&&ART[lang].test(nat(w)))};
var senses=function(t){return clean(t).toLowerCase().replace(/\([^)]*\)/g,' ').split(/[,;\/]/).map(function(x){return x.trim()}).filter(Boolean)};
var sameSense=function(a,b){var y=senses(b);return senses(a).some(function(x){return y.indexOf(x)>=0})};
/* zadania z samego słowa: działają zawsze, także bez AI */
function wordItem(c,lang){ var f=wordForms(c.word), w=LANGS[lang].scr&&c.romaji?pair(f[0],c.romaji):f[0]; f=f.filter(function(x){return!/\//.test(x)}); if(!f.length)f=[clean(c.word).replace(/\//g,' ')];
  var one=/\//.test(w)?f[0]:w; return{plain:1,r1:{s:'{'+one+'}',pl:clean(c.translation)},r2:{s:'{'+[one].concat(f.filter(function(x){return base(x)!==base(one)})).join('/')+'}',pl:clean(c.translation),x:[]}}}
/* przykłady z banku gramatyki: zdanie do ułożenia z kafelków; jest dla każdej struktury */
function bankTasks(point,all,lang){ var pool=[], side=function(s,k){return String(s||'').split(/\s*[→=]\s*/)[k]||''};
  var T=function(e){ var ar=/→/.test(e.target_native||''), k=ar?1:0, t=side(e.target,k).trim(), n=side(e.target_native,k).trim(), a=t.split(/\s+/), b=n.split(/\s+/), base_=ar?pair(side(e.target_native,0),side(e.target,0)):'';
    if(!n)return{tiles:a,full:t}; if(a.length===b.length){var z=a.map(function(r,i){return b[i]+'^'+r});return{tiles:z,full:z.join(' '),from:base_}} return{tiles:a,full:n.replace(/\s+/g,'\u00a0')+'^'+a.join('_')} };
  var strip=function(x){return x.split('^').map(function(y){return y.replace(/^[¿¡„"«]+|[.,?!;:…。？！，、；：،؛؟"”»]+$/g,'')}).join('^')}, ex=function(p){return((p.teach||{}).examples||[]).filter(function(e){return e.target&&e.pl})};
  var add=function(to,e){T(e).tiles.forEach(function(x){x=strip(x);if(x&&!/^\d/.test(x))to.push(x)})};
  (all||[]).forEach(function(p){if(p.id!==point.id)ex(p).forEach(function(e){add(pool,e)})});
  return ex(point).map(function(e){ var t=T(e), tl=t.tiles.map(strip).filter(Boolean), has=tl.map(base), x=[], own=[], lim=tl.length<4?3:2;
    /* przykład z jednego słowa: wybór formy, obok forma wyjściowa i inne przykłady tej reguły */
    if(tl.length===1){if(t.from)own.push(t.from);ex(point).forEach(function(o){if(o!==e)add(own,o)})}
    own.concat(shuf(pool)).some(function(w){ if(has.indexOf(base(w))<0&&!x.some(function(y){return base(y)===base(w)}))x.push(w); return x.length>=lim });
    return{pl:clean(e.pl),full:t.full,tiles:tl,x:x} }).filter(function(t){return t.tiles.length>1||(t.tiles.length===1&&t.x.length)}) }
function parts(n){ var k=Math.max(1,Math.ceil(n/15)), out=[], at=0; for(var i=0;i<k;i++){var s=Math.floor(n/k)+(i<n%k?1:0);out.push([at,at+s]);at+=s} return out}
/* do czego pasuje struktura: po rodzinie z przepisów i po tym, co jest na fiszkach */
var VERBF=/^(verb|modal|inf|refl|reg|cond|pass|report|imp|neg|choice)$/, NOUNF=/^(art|plur|case|exist|have|poss|dem|prep|num|part|agr|quant)$/;
function isVerb(c,lang){ var w=nat(c.word||''),t=senses(c.translation||'')[0]||''; if(lang==='en'&&/^to\s/i.test(w))return true; return/^[^\s]*(ć|c)( się)?$/.test(t)&&/(ać|eć|ić|yć|uć|ąć|ść|źć|ec)( się)?$/.test(t)}
function fit(fam,cards,lang){ var v=cards.filter(function(c){return isVerb(c,lang)}).length/(cards.length||1); return VERBF.test(fam)?(v>=.4?2:v>0?1.2:.8):NOUNF.test(fam)?(v<=.6?1.6:.6):1.1}
/* ocena słowa do powtórek: raz na serię */
function wordQ(s){ if(!s)return null; if(s.n2){ if(s.e2)return 1; return(s.soft||s.e1)?3:4 } if(s.n1)return s.e1?1:3; return null }
function gramQ(ok,n){ if(n<2)return null; var a=ok/n; return a>=.85?5:a>=.65?4:a>=.45?3:2 }
/* która luka jest fiszką, a która formą gramatyczną */
function kinds(gaps,word,noPoint){ if(noPoint)return gaps.map(function(){return'w'}); if(gaps.length===1)return['wg']; var h=gaps.map(function(g){return!!g.hint});
  if(h[0]!==h[1])return h.map(function(x){return x?'g':'w'});
  var w=bare(base(word)).split(' '), sc=gaps.map(function(g){var a=bare(base(g.ans[0])).split(' '),m=0;a.forEach(function(x){w.forEach(function(y){var i=0;while(i<x.length&&x[i]===y[i])i++;if(y.length>2)m=Math.max(m,i/y.length)})});return m});
  return sc[0]>=sc[1]?['w','g']:['g','w']}
/* ostatnie sito przed ekranem: luka musi mieć odpowiedź, a pytanie różnić się od zdania czymś więcej niż znakiem zapytania */
function sane(it){ if(it&&[it.r1,it.r2].some(function(r){return r&&parse(r.s).some(function(g){return g.ans&&g.ans.some(function(a){return!base(a)})})}))return null; if(it&&it.r2&&it.r2.x)it.r2.x=it.r2.x.filter(function(x){return!/\/|\.\.\./.test(x)}); if(it&&it.r3){var q=base(it.r3.q);it.r3.a=(it.r3.a||[]).filter(function(x){return base(x)!==q});if(!it.r3.a.length)delete it.r3} return it }
var CORE={sane:sane,LANGS:LANGS,X:X,nat:nat,read:read,base:base,bare:bare,forms:forms,grade:grade,parse:parse,fill:fill,toks:toks,pair:pair,clean:clean,wordForms:wordForms,hasArt:hasArt,sameSense:sameSense,wordItem:wordItem,bankTasks:bankTasks,parts:parts,fit:fit,isVerb:isVerb,wordQ:wordQ,gramQ:gramQ,kinds:kinds,shuf:shuf,ONLYPUN:ONLYPUN};
if(typeof module!=='undefined'&&module.exports){ module.exports=CORE; return; }
if(root.EylSeria)return;

/* ═════════ EKRAN ═════════ */
var W=window, D=document, PWA=!!D.querySelector('.phone'), SURF=PWA?'mobile':'web', FN='https://sntlgkhktscezxpxrchl.supabase.co/functions/v1/seria';
var CSS=[
'.esr{--i:#1a2340;--d:#5b6478;--l:#d9d4c8;--p:#f8f7f4;--s:#f0eee9;--a:#a94c13;--ok:#0b5a46;--okb:#e1f5ee;--bad:#fbefe6;position:fixed;inset:0;z-index:9000;background:var(--p);color:var(--i);font:400 16px/1.55 Inter,system-ui,sans-serif;display:flex;flex-direction:column;text-align:left}',
'.esr.pwa{position:absolute;z-index:60}@keyframes srIn{from{opacity:0}}@keyframes srSl{from{transform:translateX(32px);opacity:0}}',
'.esr *{box-sizing:border-box;min-width:0}.esr h1,.esr h2,.esr h3,.esr p,.esr ul{margin:0;padding:0}.esr [hidden]{display:none!important}',
'.esr h1,.esr h2,.esr h3{font-family:"DM Sans",Inter,sans-serif;font-weight:600;line-height:1.2;color:var(--i);letter-spacing:0;text-wrap:balance}.esr h1{font-size:clamp(26px,5vw,34px)}.esr h2{font-size:20px}.esr h3{font-size:17px}',
'.esr button,.esr input,.esr textarea{font:inherit;color:inherit;margin:0}.esr button{cursor:pointer;min-height:44px;border-radius:12px;border:1px solid var(--l);background:#fff;padding:8px 14px;text-align:center;transition:border-color .15s}',
'.esr button:hover{border-color:var(--i)}.esr button:disabled{cursor:default}.esr :focus{outline:0}.esr :focus-visible{outline:2px solid var(--a);outline-offset:2px}',
'.esr .m{background:var(--a);border-color:var(--a);color:#fff;font-weight:600;min-height:52px;border-radius:99px;flex:1 1 200px}.esr .m:hover{background:#8f3d0c}',
'.esr .g{background:none;border-color:transparent;color:var(--d)}.esr .g:hover{color:var(--i);border-color:transparent;text-decoration:underline}.esr .dm{color:var(--d)}.esr .sm{font-size:14px}',
'.esr [aria-pressed=true]{background:var(--i);border-color:var(--i);color:#fff}',
'.sr-top{flex:none;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--l)}.esr.pwa .sr-top{padding-top:calc(var(--safe-top,0px) + 10px)}.sr-top>:last-child{justify-self:end}.sr-top>:first-child{justify-self:start}.sr-top b{font:600 16px/1.2 "DM Sans",Inter,sans-serif;text-align:center}',
'.sr-sc{animation:srIn .18s ease-out;flex:1;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}.sr-in{max-width:680px;margin:0 auto;padding:22px 16px calc(var(--safe-bot,0px) + 40px);display:grid;gap:22px}.sr-in section{display:grid;gap:10px}',
'.sr-r{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.sr-b{justify-content:space-between}',
'.sr-c{background:#fff;border:1px solid var(--l);border-radius:18px;padding:16px 18px;display:grid;gap:6px}',
'.sr-ws{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}.esr .sr-ws button{text-align:start;display:grid;line-height:1.35;padding:10px 12px;align-content:start;overflow-wrap:anywhere}.sr-ws b{font-weight:600}.sr-ws span{font-size:14px;color:var(--d)}.sr-ws [aria-pressed=true] span{color:#dfe3ee}',
'.sr-foot{position:sticky;bottom:0;background:linear-gradient(transparent,var(--p) 22%);padding:18px 0 4px;display:grid;gap:8px}',
'.sr-ls{list-style:none;display:grid;border-top:1px solid var(--l)}.sr-ls li{border-bottom:1px solid var(--l)}.esr .sr-ls button{width:100%;text-align:start;background:none;border:0;border-radius:0;padding:12px 4px;display:grid;grid-template-columns:1fr auto;gap:2px 12px;align-items:baseline}.sr-ls button:hover b{text-decoration:underline}.sr-ls b{font-weight:600}.sr-ls i{font-style:normal;font-size:13px;color:var(--d);white-space:nowrap}.sr-ls span{grid-column:1/-1;font-size:14px;color:var(--d);overflow-wrap:anywhere}.sr-ls [aria-current] b{color:var(--a)}',
'.sr-map{display:flex;gap:4px;align-items:end}.sr-map i{flex:1;display:grid;gap:3px}.sr-map u{height:7px;border-radius:3px;background:var(--l);transition:background .25s}.sr-map u.on{background:var(--i)}.sr-map .now u:not(.on){background:#d9a07c}',
'.sr-ex{background:#fff;border:1px solid var(--l);border-radius:22px;padding:clamp(18px,5vw,30px);display:grid;gap:16px}',
'.sr-s{font:500 clamp(20px,4.6vw,24px)/1.9 "DM Sans",Inter,sans-serif;display:flex;flex-wrap:wrap;gap:2px .3em;align-items:baseline;overflow-wrap:anywhere}.sr-s.scr{line-height:1.5;gap:8px .3em;align-items:start}.sr-t{display:inline-grid;text-align:center;line-height:1.3}.sr-t small{font:400 13px/1.3 Inter,sans-serif;color:var(--d);direction:ltr;unicode-bidi:isolate}.sr-p{margin-inline-start:-.28em}',
'.sr-q{font:600 clamp(22px,5vw,26px)/1.3 "DM Sans",Inter,sans-serif}',
'.sr-g{display:inline-grid;grid-template-columns:minmax(0,max-content);justify-items:center;line-height:1.35;vertical-align:top;max-width:100%}.sr-g small{margin-top:4px;font:400 13px/1.4 Inter,sans-serif;color:var(--d);text-align:center}.esr .sr-g input,.sr-sl{border:0;border-bottom:2px solid var(--a);background:var(--s);border-radius:8px 8px 0 0;padding:4px 10px;min-height:44px;font-size:20px;text-align:center;max-width:100%}',
'.sr-sl{display:grid;place-items:center;min-width:84px}.sr-sl.cur{outline:2px solid var(--a)}.esr .sr-sl button{color:inherit;padding:0 6px;background:none;border:0}.sr-so{color:var(--a);font-weight:600;box-shadow:inset 0 -2px 0 var(--a)}.sr-so small{color:var(--a)}',
'.sr-o{display:grid;gap:8px}.esr .sr-o button{text-align:start;display:flex;gap:12px;align-items:center;min-height:52px;font-size:17px;border-radius:14px;overflow-wrap:anywhere}.sr-o kbd{font:500 13px Inter;color:var(--d);border:1px solid var(--l);border-radius:6px;padding:0 7px;background:none;box-shadow:none}.esr .sr-o .y{background:var(--okb);border-color:var(--ok);color:var(--ok)}.esr .sr-o .n{background:var(--bad);border-color:var(--a)}',
'.esr .sr-ti button{font-size:18px;display:grid;text-align:center;line-height:1.25;padding:8px 14px}.sr-ti button:disabled{opacity:.25}.esr .sr-k button{min-width:44px;padding:4px 10px;font-size:18px}',
'.esr .sr-big{width:100%;border:1px solid var(--l);background:var(--s);border-radius:14px;padding:12px 14px;font-size:18px;min-height:56px;line-height:1.45;resize:none}',
'.sr-fb{border-radius:14px;padding:14px 16px;display:grid;gap:4px}.sr-fb:empty{display:none}.sr-fb.y{background:var(--okb);color:var(--ok)}.sr-fb.n{background:var(--bad)}.sr-fb .sr-s{font-size:19px;color:var(--i)}',
'.sr-bd{position:absolute;inset:0;background:rgba(15,23,41,.35);z-index:2;display:flex;justify-content:flex-end}.sr-bo{width:min(440px,100%);background:var(--p);display:flex;flex-direction:column;animation:srSl .2s ease-out}.sr-bo header{display:grid;gap:10px;padding:14px 18px 12px;border-bottom:1px solid var(--l)}.esr.pwa .sr-bo header{padding-top:calc(var(--safe-top,0px) + 14px)}.sr-bb{overflow-y:auto;flex:1;padding:16px 18px 32px;display:grid;gap:12px;align-content:start}',
'.esr .sr-fl button{display:flex;justify-content:space-between;gap:12px;align-items:center;width:100%;text-align:start;background:none;border:0;border-top:1px solid var(--l);border-radius:0;padding:8px 0;min-height:48px;overflow-wrap:anywhere}.sr-fl i{font-style:normal;font-size:14px;color:var(--d);background:var(--s);border-radius:8px;padding:3px 10px;white-space:nowrap}.sr-fx{border-top:1px solid var(--l);padding-top:12px}.sr-fx .sr-s{font-size:18px;line-height:1.5}',
'.sr-en ul{list-style:none;display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:0 16px}.sr-en li{padding:8px 0;border-top:1px solid var(--l);line-height:1.35;overflow-wrap:anywhere}.sr-en li b{display:block;font-weight:600}.sr-en li span{color:var(--d);font-size:14px}',
'.sr-act{display:grid;gap:8px}.sr-act button{width:100%}.esr .gram-card{border-left:1px solid var(--l);margin:0}',
'.sr-ch{position:fixed;inset:0;z-index:9000;background:rgba(15,23,41,.45);display:grid;place-items:center;padding:16px}.sr-ch>div{background:#f8f7f4;border-radius:22px;padding:24px;width:min(460px,100%);display:grid;gap:12px}',
'.esr .sr-chb,.sr-ch .sr-chb{display:grid;gap:3px;text-align:start;padding:16px 18px;border-radius:16px}.sr-chb b{font:600 17px/1.3 "DM Sans",Inter,sans-serif}.sr-chb span{font-size:14px;color:#5b6478}',
'@media(pointer:coarse){.sr-k{display:none}}@media(max-width:480px){.sr-o kbd{display:none}.sr-ws{grid-template-columns:1fr 1fr}}@media(prefers-reduced-motion:reduce){.esr,.esr *{animation:none!important;transition:none!important}}'
].join('\n');
var esc=function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return'&#'+c.charCodeAt(0)+';'})};
var plu=function(n,a,b,c){var m=n%10,h=n%100;return n===1?a:(m>1&&m<5&&!(h>11&&h<15))?b:c};
/* numer przebiegu jest wspólny dla całej strony: spóźniona odpowiedź nie trafi do innej serii */
var RUN=0;
var S=null, rootEl=null, seen={}, recipes=null, inerted=[];
var $=function(id){return rootEl&&rootEl.querySelector('#sr-'+id)};
var L=function(){return LANGS[S.lang]};
var ev=function(n,p){try{if(typeof track==='function')track(n,Object.assign({surface:PWA?'pwa':'web',lang:S&&S.lang,point:S&&S.point},p||{}))}catch(e){}};
var sb=function(){try{if(typeof db!=='undefined'&&db)return db}catch(e){}return W.db||null};
var ck=function(c){return(typeof W._usrsCK==='function')?W._usrsCK(c.word,c.translation):(c.word+'|'+c.translation).trim().toLowerCase()};
var normL=function(l){try{if(typeof W._eylNormLang==='function')return W._eylNormLang(l)}catch(e){}return LANGS[l]?l:''};
var trueL=function(c,hint){var l=normL(c.lang)||normL(hint);try{if(typeof W._eylTrueLang==='function')l=W._eylTrueLang({word:c.word,lang:l})||l}catch(e){}return LANGS[l]?l:''};
var LS={get:function(k,d){try{var v=JSON.parse(localStorage.getItem(k)||'null');return v==null?d:v}catch(e){return d}},set:function(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
async function uid(){ if(PWA){try{if(typeof UID!=='undefined'&&UID)return UID}catch(e){}} try{var s=(await sb().auth.getSession()).data.session;return s?s.user.id:null}catch(e){return null} }
function blocked(){ try{if(typeof W.eylNative==='function'&&W.eylNative()==='en')return true}catch(e){} try{if(typeof eylDemoGuest==='function'&&eylDemoGuest())return true}catch(e){} return false }
/* fiszki, na których da się zrobić serię; null = zestaw w języku bez gramatyki (np. polski) */
function usable(cards,hint){ return(cards||[]).filter(function(c){return c&&clean(c.word)&&clean(c.translation)}).map(function(c){return{word:String(c.word).trim(),translation:String(c.translation).trim(),romaji:c.romaji||'',id:c.flashcard_id!=null?c.flashcard_id:(c.id!=null?c.id:null),lang:trueL(c,hint)}}) }
function can(cards,hint){ if(blocked())return false; var raw=(cards||[]).filter(function(c){return c&&c.word&&c.translation}); if(!raw.length)return false; var h=String(hint||raw[0].lang||'').toLowerCase(); if(h==='pl')return false; return true }

/* ── sieć ── */
async function api(body,ms){ body=Object.assign({surface:SURF,lang:S.lang,point:S.point},body); var s=(await sb().auth.getSession()).data.session; if(!s)throw new Error('no_auth'); var key='';try{key=SUPABASE_KEY}catch(e){}
  var c=new AbortController(), t=setTimeout(function(){c.abort()},ms||60000);
  try{var r=await fetch(FN,{method:'POST',signal:c.signal,headers:{'Content-Type':'application/json',Authorization:'Bearer '+s.access_token,apikey:key},body:JSON.stringify(body)}); var j=await r.json().catch(function(){return{}}); if(!r.ok)throw new Error(j.error||('http '+r.status)); return j}finally{clearTimeout(t)} }
async function loadItems(ids){ var run=S.run, ask=function(a,x,ms){return api(Object.assign({action:'items',level:S.level||(point()||{}).level||'A2',cards:a.map(function(i){return{w:clean(S.cards[i].word),t:clean(S.cards[i].translation)}})},x),ms)};
  var put=function(a,r){(r.items||[]).forEach(function(x,k){if(x&&S.items[a[k]]===undefined)S.items[a[k]]=sane(x)})};
  S.load='wait'; status();
  try{ var need=ids.filter(function(i){return!S.items[i]}); if(!need.length){S.load='ok';status();return}
    var r=await ask(need,{cached:true},15000).catch(function(){return{}}); if(!S||S.run!==run)return; put(need,r);
    need=need.filter(function(i){return!S.items[i]});
    if(need.length){ r=await ask(need,{},75000); if(!S||S.run!==run)return; put(need,r); S.load=r.reason||'ok' } else S.load='ok';
  }catch(e){ if(!S||S.run!==run)return; S.load=/limit/.test(e.message)?'limit':'ai' }
  ev('seria_items',{asked:ids.length,got:ids.filter(function(i){return S.items[i]}).length,load:S.load}); status() }
var NOTE={wait:'Układam zdania z Twoich fiszek. Możesz już ćwiczyć.',limit:'Dzisiejszy limit nowych zdań się skończył. Ćwiczysz same słowa i przykłady z reguły.',ai:'Nie udało się ułożyć nowych zdań. Ćwiczysz same słowa i przykłady z reguły.'};
function status(){ var e=$('st'); if(!e)return; var t=NOTE[S.load]||(S.load==='account'?NOTE.ai:''); e.textContent=t; e.hidden=!t }

/* ── otwarcie i zamknięcie ── */
function css(){ if(D.getElementById('sr-css'))return; var s=D.createElement('style'); s.id='sr-css'; s.textContent=CSS; D.head.appendChild(s) }
function mount(){ css(); if(rootEl)unmount(); rootEl=D.createElement('div'); rootEl.className='esr'+(PWA?' pwa':''); rootEl.setAttribute('role','dialog'); rootEl.setAttribute('aria-modal','true'); rootEl.setAttribute('aria-label','Seria'); rootEl.setAttribute('data-noi18n','');rootEl.setAttribute('data-nosettle','');
  rootEl.innerHTML='<div class="sr-top" id="sr-top"></div><div class="sr-sc" id="sr-sc"><div class="sr-in" id="sr-m"></div></div><div id="sr-bw"></div>';
  var host=PWA?D.querySelector('.phone'):D.body; host.appendChild(rootEl);
  inerted=[].filter.call(host.children,function(e){return e!==rootEl&&!e.inert&&!/^(SCRIPT|STYLE)$/.test(e.tagName)}); inerted.forEach(function(e){e.inert=true});
  if(!PWA){S.ov=D.documentElement.style.overflow;D.documentElement.style.overflow='hidden'}
  rootEl.addEventListener('click',onClick); rootEl.addEventListener('focusin',function(e){if(e.target.id==='sr-say')clearTimeout(S.timer);if(e.target.matches('.sr-ex input,.sr-ex textarea'))S.lastIn=e.target});
  ['touchstart','touchend','wheel','pointerdown'].forEach(function(t){rootEl.addEventListener(t,function(e){e.stopPropagation()},{passive:true})});
}
function unmount(){ if(!rootEl)return; rootEl.remove(); rootEl=null; inerted.forEach(function(e){e.inert=false}); inerted=[]; if(!PWA)D.documentElement.style.overflow=(S&&S.ov)||'' }
async function open(o){ if(blocked())return false; var cards=usable(o.cards,o.lang); if(!cards.length)return false;
  if(S)close(true);
  var back=D.activeElement;
  S={run:0,name:o.name||'Zestaw',level:o.level||'',all:cards,next:o.next||null,onClose:o.onClose||null,saved:o.saved||null,back:back,items:{},load:'',g:{had:'_lexLang'in W,l:W._lexLang,v:W._gramLevel}};
  try{if(W.speechSynthesis)speechSynthesis.cancel()}catch(e){}
  mount(); top('Seria'); $('m').innerHTML='<p class="dm" role="status">Wczytuję zestaw…</p>'; S.uid=await uid(); if(!S)return true;
  var n={}; cards.forEach(function(c){if(c.lang)n[c.lang]=(n[c.lang]||0)+1}); S.langs=Object.keys(n).sort(function(a,b){return n[b]-n[a]});
  if(S.langs.length)await setLang(S.langs[0]); else drawLang();
  return true }
function close(silent){ if(!S)return; clearTimeout(S.timer); var s=S; try{if(typeof W.eylAudioStop==='function')W.eylAudioStop()}catch(e){}
  if(s.phase==='done')s.pos++; if(s.phase&&s.phase!=='end')snap();
  unmount(); if(s.g.had)W._lexLang=s.g.l;else try{delete W._lexLang}catch(e){W._lexLang=undefined} W._gramLevel=s.g.v; try{W.gramStateReload&&W.gramStateReload()}catch(e){}
  S=null; if(!silent){try{s.onClose&&s.onClose(s)}catch(e){}} try{s.back&&s.back.focus&&s.back.focus({preventScroll:true})}catch(e){} }
/* zestaw w jednym języku: bank gramatyki, postęp, podział na części */
async function setLang(l){ S.lang=l; S.cardsAll=S.all.filter(function(c){return!c.lang||c.lang===l}); var a=S.cardsAll, k={}; a=a.filter(function(c){var x=ck(c);if(k[x])return false;k[x]=1;return true});
  if(a.every(function(c){return typeof c.id==='number'}))a.sort(function(x,y){return x.id-y.id}); S.cardsAll=a; S.parts=parts(a.length);
  var h=0; a.map(ck).sort().join('\n').split('').forEach(function(c){h=(h*31+c.charCodeAt(0))|0}); S.key=l+(h>>>0).toString(36);
  W._lexLang=l; if(S.level)W._gramLevel=S.level;
  var b={list:[]}; try{if(typeof W.gramBankLoad==='function')b=await W.gramBankLoad(l)}catch(e){} if(!S)return;
  S.bank=(b&&b.list)||[];
  if(!recipes)try{var r=await fetch('data/grammar/seria-recipes.json');if(r.ok)recipes=await r.json()}catch(e){} if(!S)return;
  S.done=LS.get('eyl_seria_done_'+S.uid,{}); var d=S.done[S.key]||{};
  S.point=(d.last&&d.last!=='none'&&byId(d.last)&&(d[d.last]||[]).length<S.parts.length)?d.last:suggest(); if(!S.point)S.point='none'; pickPart(); drawSetup() }
var byId=function(id){return S.bank.filter(function(p){return p.id===id})[0]||null};
var point=function(){return byId(S.point)};
var famOf=function(id){var p=recipes&&recipes.points[id];return p?p.f:''};
var st=function(id){try{return W.gramStatus(id)}catch(e){return''}};
function suggest(){ try{ var s=W.gramStalePoint(); if(s)return s;
    var f=W.gramFrontier(6); if(f.length)return f.map(function(id,i){return[id,fit(famOf(id),S.cardsAll,S.lang)-i*.12]}).sort(function(a,b){return b[1]-a[1]})[0][0];
    var g=W.gramState(), u=S.bank.filter(function(p){return st(p.id)==='unlocked'}).sort(function(a,b){return((g[a.id]||{}).exposures||0)-((g[b.id]||{}).exposures||0)}); if(u.length)return u[0].id }catch(e){}
  return S.bank.length?S.bank[0].id:'none' }
function pickPart(i){ var d=(S.done[S.key]||{})[S.point]||[]; if(i==null){for(i=0;i<S.parts.length&&d.indexOf(i)>=0;)i++;if(i>=S.parts.length)i=0} S.part=i; S.cards=S.cardsAll.slice(S.parts[i][0],S.parts[i][1]); S.items={}; S.run=++RUN; S.load='';
  var pr=progress(); S.known=S.cards.map(function(c,k){return pr(c)>=2?k:-1}).filter(function(k){return k>=0}) }
/* powtórki: ile razy słowo już trafiło (strona: _usrsLoad, telefon: PROG; w trybie nauczyciela postęp ucznia) */
function progress(){ if(PWA)return function(c){try{var p=W._tutorMode?(W.EylTutor&&W.EylTutor.prog(ck(c))):PROG[ck(c)];return p?(p.r||0):0}catch(e){return 0}};
  var s={};try{s=W._usrsLoad(S.uid)||{}}catch(e){} return function(c){var p=s[ck(c)];return p?(p.reps||0):0} }

/* ── ekrany przed serią ── */
function top(t,left,right){ $('top').innerHTML=(left||'<button class="g" data-a="close" aria-label="Zamknij serię">Zamknij</button>')+'<b>'+esc(t)+'</b>'+(right||'<span></span>') }
function main(h,focus){ $('m').className='sr-in'; $('m').innerHTML=h; $('sc').scrollTop=0; var f=focus&&$('m').querySelector(focus); if(f)f.focus({preventScroll:true}) }
var cap=function(s){return s.charAt(0).toUpperCase()+s.slice(1)};
function drawLang(){ S.phase=''; top('Seria'); main('<header><h1>W jakim języku są te fiszki?</h1></header><div class="sr-r">'+Object.keys(LANGS).map(function(k){return'<button data-l="'+k+'">'+cap(LANGS[k].n)+'</button>'}).join('')+'</div>','button') }
var STT={stale:'pora powtórzyć',teachable:'następna w kolejce',unlocked:'ćwiczona',presumed:'raczej znana',locked:'jeszcze przed Tobą'};
function snapGet(){ var a=LS.get('eyl_seria_snap_'+S.uid,{}); return a[S.key]||null }
function wordBtn(c,i){ var on=S.known.indexOf(i)>=0, r=rd(c); return'<button data-w="'+i+'" aria-pressed="'+on+'"><b lang="'+L().b+'">'+esc(clean(c.word))+'</b><span>'+(r?esc(r)+' · ':'')+esc(c.translation).replace(/\//g,'/\u200b')+'</span></button>' }
var rd=function(c){ if(!L().scr)return''; if(c.romaji)return c.romaji; return(S.lang==='ru'||S.lang==='uk')?read(X(clean(c.word),S.lang)):'' };
function drawSetup(focus){ S.phase=''; var p=point(), n=S.cards.length, sn=snapGet(), d=(S.done[S.key]||{})[S.point]||[], new_=n-S.known.length, r3=p?Math.min(6,n):Math.min(4,n), min=Math.max(1,Math.round((new_*7+n*15+r3*18)/60)), ex=p&&((p.teach||{}).examples||[])[0]; top('Seria');
  main('<header style="display:grid;gap:8px"><h1>'+esc(S.name)+'</h1><p class="dm">Ćwiczysz słowa z zestawu w jednej strukturze: najpierw wybierasz, potem wpisujesz, na końcu zmieniasz zdania.</p></header>'
  +(sn?'<div class="sr-c"><h3>Masz niedokończoną serię</h3><p class="dm">'+esc(sn.title)+'. '+(plu(sn.left,'Zostało','Zostały','Zostało'))+' '+sn.left+' '+plu(sn.left,'zadanie','zadania','zadań')+'.</p><div class="sr-r"><button data-a="resume" style="border-color:var(--i)">Kontynuuj</button><button class="g" data-a="drop">Porzuć</button></div></div>':'')
  +(S.langs.length>1?'<section><h3>Język</h3><div class="sr-r">'+S.langs.map(function(k){return'<button data-l="'+k+'" aria-pressed="'+(k===S.lang)+'">'+cap(LANGS[k].n)+'</button>'}).join('')+'</div></section>':'')
  +'<section><h3>Struktura</h3><div class="sr-c"><div class="sr-r sr-b" style="flex-wrap:nowrap"><h2>'+(p?esc(p.name_pl):'Bez struktury')+'</h2><button data-a="list">Zmień</button></div>'
  +(p?(ex?'<p lang="'+L().b+'" dir="auto">'+esc(ex.target_native||ex.target)+'</p><p class="dm sm">'+esc(ex.pl)+'</p>':'')+'<p class="dm sm">Poziom '+esc(p.level)+', '+(STT[st(p.id)]||'')+'.</p>':'<p class="dm sm">Same słowa w prostych zdaniach.</p>')+'</div></section>'
  +'<section><h3>'+n+' '+plu(n,'fiszka','fiszki','fiszek')+'</h3>'+(S.parts.length>1?'<div class="sr-r" role="group" aria-label="Część zestawu">'+S.parts.map(function(x,i){return'<button data-p="'+i+'" aria-pressed="'+(i===S.part)+'" aria-label="Część '+(i+1)+' z '+S.parts.length+(d.indexOf(i)>=0?', zrobiona':'')+'">Część '+(i+1)+(d.indexOf(i)>=0?' ✓':'')+'</button>'}).join('')+'</div>':'')
  +'<p class="dm sm">Zaznaczone już znasz, więc pominą pierwszą rundę. Dotknij, żeby zmienić.</p><div class="sr-ws">'+S.cards.map(wordBtn).join('')+'</div></section>'
  +'<div class="sr-foot"><button class="m" data-a="go">Zacznij, około '+min+' '+plu(min,'minuty','minut','minut')+'</button></div>',focus||(sn?'[data-a=resume]':'[data-a=go]')) }
function drawList(){ top('Struktury','<button class="g" data-a="setup">Wróć</button>'); var by={}; S.bank.forEach(function(p){(by[p.level]=by[p.level]||[]).push(p)});
  var row=function(id,name,sub,s){return'<li data-f="'+esc(bare((name+' '+sub).toLowerCase()))+'"><button data-g="'+esc(id)+'"'+(id===S.point?' aria-current="true"':'')+'><b>'+esc(name)+'</b><i>'+esc(s)+'</i><span dir="auto">'+esc(sub)+'</span></button></li>'};
  main('<header style="display:grid;gap:12px"><h1>Wybierz strukturę</h1><input class="sr-big" id="sr-fi" type="search" placeholder="Szukaj, na przykład czas przeszły" aria-label="Szukaj struktury" autocomplete="off"></header>'
  +'<ul class="sr-ls">'+row('none','Bez struktury','Same słowa w prostych zdaniach.','')+'</ul>'
  +Object.keys(by).sort().map(function(v){return'<section><h2>Poziom '+esc(v)+'</h2><ul class="sr-ls">'+by[v].map(function(p){var e=((p.teach||{}).examples||[])[0]||{};return row(p.id,p.name_pl,e.target_native||e.target||'',STT[st(p.id)]||'')}).join('')+'</ul></section>'}).join('')+'<p class="dm" id="sr-no" hidden>Nie ma takiej struktury.</p>');
  $('fi').addEventListener('input',function(){var q=bare(this.value.trim().toLowerCase()),any=0;[].forEach.call($('m').querySelectorAll('li'),function(li){var on=!q||li.getAttribute('data-f').indexOf(q)>=0;li.hidden=!on;any+=on});[].forEach.call($('m').querySelectorAll('section'),function(s){s.hidden=!s.querySelector('li:not([hidden])')});$('no').hidden=!!any});
  var c=$('m').querySelector('[aria-current]'); if(c){c.scrollIntoView({block:'center'});c.focus({preventScroll:true})} }
function drawRule(){ S.phase='rule'; seen[S.point]=1; top('Struktura','<button class="g" data-a="setup">Wróć</button>'); var h='';try{h=W.gramCardHTML(S.point,{eyebrow:'Struktura tej serii'})}catch(e){}
  main(h+'<p class="dm sm">Tę kartę znajdziesz w każdej chwili pod przyciskiem Tablica.</p><div class="sr-foot"><button class="m" data-a="run">Dalej</button></div>','[data-a=run]') }

/* ── seria ── */
function begin(only){ var n=S.cards.length, ids=only||S.cards.map(function(_,i){return i}), kn=only?[]:S.known; S.run=++RUN; S.only=only||null; S.ids=ids; clearSnap();
  S.w=S.cards.map(function(){return{n1:0,e1:0,n2:0,e2:0,soft:0,m:[0,0,0]}}); kn.forEach(function(i){S.w[i].m[0]=1}); S.gr={ok:0,n:0}; S.fixes=[]; S.pos=0; S.spent=0; S.r3=null; S.t0=Date.now(); S.saved_=false; S.big=null;
  S.tile=L().scr?LS.get('eyl_seria_tile_s',true):LS.get('eyl_seria_tile_l',false);
  S.q=shuf(ids.filter(function(i){return kn.indexOf(i)<0&&distract(i,wordItem(S.cards[i],S.lang).r1,true).length})).map(function(i){return{r:1,i:i}}).concat(shuf(ids).map(function(i){return{r:2,i:i}}));
  ev('seria_start',{n:ids.length,known:kn.length,part:S.part,again:!!only}); loadItems(ids);
  if(!only&&S.point!=='none'&&!seen[S.point]&&point())drawRule(); else run() }
function run(){ S.phase='ask'; S.t0=Date.now(); top('','<button class="g" data-a="stop">Zakończ</button>','<button data-a="board">Tablica</button>');
  main('<div style="display:grid;gap:6px"><div class="sr-map" id="sr-map" role="img"></div><p class="dm sm" id="sr-leg">Każda kolumna to jedno słowo.</p><p class="dm sm" id="sr-st" role="status" hidden></p></div><div class="sr-ex" id="sr-ex"></div><div class="sr-r sr-b"><button class="g sm" data-a="mode" id="sr-mode"></button><span class="dm sm" id="sr-left"></span></div>'); status(); next() }
function item(i){ return S.items[i]||wordItem(S.cards[i],S.lang) }
/* trzecia runda powstaje na końcu, z tego, co przyszło od AI; braki uzupełniają przykłady z reguły */
function planThird(){ var a=shuf(S.ids.filter(function(i){return S.items[i]&&S.items[i].r3})).slice(0,S.point==='none'?4:6); S.r3=a; var q=a.map(function(i){return{r:3,i:i}}), p=point();
  if(p&&a.length<3&&!S.only){ S.bankT=bankTasks(p,S.bank,S.lang); S.bankT.slice(0,3-a.length+(a.length?0:1)).forEach(function(_,b){q.push({r:3,b:b})}) }
  S.q=S.q.concat(shuf(q)) }
var RN=['','Wybierz','Wpisz','Przekształć'];
function map(){ var c=S.cur; $('map').innerHTML=S.ids.map(function(i){var k=[1,0];if(S.r3&&S.r3.indexOf(i)>=0)k.unshift(2);return'<i class="'+(c&&c.i===i?'now':'')+'">'+k.map(function(x){return'<u class="'+(S.w[i].m[x]?'on':'')+'"></u>'}).join('')+'</i>'}).join('');
  $('map').setAttribute('aria-label','Słowa przećwiczone we wpisywaniu: '+S.ids.filter(function(i){return S.w[i].m[1]}).length+' z '+S.ids.length); var n=S.q.length-S.pos; $('left').textContent=n>0&&S.r3?plu(n,'Zostało','Zostały','Zostało')+' '+n:n>0?'Zadanie '+(S.pos+1):'' }
function next(){ clearTimeout(S.timer); if(S.pos>=S.q.length&&!S.r3)planThird(); if(S.pos>=S.q.length){finish(true);return}
  var c=S.cur=Object.assign({},S.q[S.pos]); S.phase='ask'; S.peek=false; S.shown=[]; snap(); map(); $('leg').hidden=S.pos>2;
  $('top').children[1].textContent=c.r===2&&S.tile?'Uzupełnij':c.b!=null?'Ułóż':RN[c.r];
  var m=$('mode'); m.hidden=c.r===1||c.b!=null; m.textContent=S.tile?'Wolę pisać na klawiaturze':'Wolę układać z kafelków';
  if(c.r===1)ask1(c); else if(c.r===2)ask2(c); else ask3(c); $('sc').scrollTop=0 }
var cls=function(){return'sr-s'+(L().scr?' scr':'')}, dir=function(){return'lang="'+L().b+'" dir="'+(L().rtl?'rtl':'ltr')+'"'};
var tok=function(x){var p=String(x).split('^');return L().scr&&p[1]?'<span class="sr-t"><span>'+esc(p[0])+'</span><small>'+esc(p[1].replace(/_/g,' '))+'</small></span>':esc(p[0])};
var XX=function(s){return X(s,S.lang)};
var row=function(s,c){return toks(XX(s)).map(function(x){return ONLYPUN.test(x)?'<span class="sr-p">'+esc(x)+'</span>':'<span'+(c?' class="'+c+'"':'')+'>'+tok(x)+'</span>'}).join('')};
/* rozpraszacze w pierwszej rundzie: inne fiszki z tego zestawu, bez synonimów */
function distract(i,r1,word){ var a=S.cards[i], ans=base(parse(r1.s).filter(function(p){return p.ans})[0].ans[0]), out=[], got=[ans], v=isVerb(a,S.lang);
  var o=S.cardsAll.map(function(c,k){return[c,k-S.parts[S.part][0]]}).filter(function(x){return x[1]!==i&&!sameSense(x[0].translation,a.translation)});
  o=shuf(o).sort(function(x,y){return(isVerb(y[0],S.lang)===v)-(isVerb(x[0],S.lang)===v)||(!!(S.items[y[1]]))-(!!(S.items[x[1]]))});
  o.some(function(x){var it=!word&&S.items[x[1]]||wordItem(x[0],S.lang), f=parse(it.r1.s).filter(function(p){return p.ans})[0].ans[0], b=base(f); if(b&&got.indexOf(b)<0){got.push(b);out.push(f)} return out.length>=3}); return out }
function ask1(c){ var it=item(c.i), ps=parse(it.r1.s), a=ps.filter(function(p){return p.ans})[0].ans[0]; c.it=it; c.a=a; c.full=fill(it.r1.s); c.o=shuf([a].concat(distract(c.i,it.r1,it.plain)));
  if(c.o.length<2){S.pos++;next();return}
  $('ex').innerHTML=(it.plain?'<p class="dm">Które słowo to:</p><p class="sr-q">'+esc(it.r1.pl)+'</p>':'<div class="'+cls()+'" '+dir()+'>'+ps.map(function(p){return p.ans?'<span class="sr-sl" id="sr-sl"></span>':row(p.txt)}).join('')+'</div><p class="dm">'+esc(it.r1.pl)+'</p>')
  +'<div class="sr-o">'+c.o.map(function(o,i){return'<button data-o="'+i+'" lang="'+L().b+'"><kbd>'+(i+1)+'</kbd>'+(L().scr?'<span class="sr-r">'+row(o)+'</span>':esc(o))+'</button>'}).join('')+'</div><div class="sr-fb" id="sr-fb" aria-live="polite"></div>'; }
function pick(k){ var c=S.cur; if(S.phase!=='ask'||!c.o||k>=c.o.length)return; var ok=c.o[k]===c.a, w=S.w[c.i];
  [].forEach.call($('ex').querySelectorAll('[data-o]'),function(b,j){b.disabled=true;if(c.o[j]===c.a)b.classList.add('y');else if(j===k)b.classList.add('n')});
  var s=$('sl'); if(s)s.outerHTML='<span class="sr-r sr-so" style="gap:0 .3em">'+row(c.a)+'</span>';
  if(!c.n){w.n1=1;if(!ok)w.e1=1} if(ok)w.m[0]=1; settle(ok,'',{}) }
/* podpis pod luką: co tu wpisać */
function label(p,k,c){ if(p.hint)return p.hint; var card=S.cards[c.i], w=base(p.ans[0]), t='fiszka'; if(hasArt(card.word,S.lang)&&hasArt(p.ans[0],S.lang)&&S.lang!=='en')t='fiszka z rodzajnikiem';
  if(S.cardsAll.some(function(o){return ck(o)!==ck(card)&&sameSense(o.translation,card.translation)}))t+=', zaczyna się na „'+w.replace(ART[S.lang]||/^$/,'').charAt(0)+'”'; return t }
function ask2(c){ var it=item(c.i), ps=parse(it.r2.s), n=0; c.it=it; c.full=fill(it.r2.s); c.g=ps.filter(function(p){return p.ans}); c.k=kinds(c.g,S.cards[c.i].word,S.point==='none'||it.plain);
  var body=ps.map(function(p){ if(!p.ans)return row(p.txt); var i=n++, len=Math.max(5,Math.min(22,nat(p.ans[0]).length+2)), lb=label(p,i,c), lh=L().scr&&p.hint?nat(lb)+(lb.indexOf('^')>0?' '+read(lb):''):lb;
    return'<span class="sr-g">'+(S.tile?'<span class="sr-sl" data-s="'+i+'"></span>':'<input id="sr-g'+i+'" style="width:calc('+len+'ch + 20px)" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="'+esc(lh)+'" enterkeyhint="'+(i<c.g.length-1?'next':'done')+'">')+(it.plain?'':'<small dir="ltr">'+esc(lh)+'</small>')+'</span>'}).join('');
  if(S.tile){ var ans=c.g.map(function(g){return g.ans[0]}), all=[].concat.apply([],c.g.map(function(g){return g.ans.map(base)})), x=(it.r2.x||[]).slice(), o=shuf(S.cardsAll.map(function(_,k){return k}).filter(function(k){return k-S.parts[S.part][0]!==c.i&&!sameSense(S.cardsAll[k].translation,S.cards[c.i].translation)}));
    o.some(function(k){ if(x.length>=(it.plain?3:(it.r2.x||[]).length+2))return true; var z=S.items[k-S.parts[S.part][0]]; x.push(it.plain||!z?wordItem(S.cardsAll[k],S.lang).r2.s.slice(1,-1).split('/')[0]:parse(z.r1.s).filter(function(p){return p.ans})[0].ans[0]); return false });
    var b=[]; x=x.filter(function(y){var z=base(y);if(!z||all.indexOf(z)>=0||b.indexOf(z)>=0)return false;b.push(z);return true}); c.t=shuf(ans.concat(x)); c.put=[] }
  $('ex').innerHTML='<p class="'+(it.plain?'sr-q':'')+'">'+esc(it.r2.pl)+'</p><div class="'+cls()+'" '+dir()+'>'+body+'</div>'+(S.tile?tiles(c):keys())+acts(); ready() }
function ask3(c){ if(c.b!=null){ if(!S.bankT)S.bankT=bankTasks(point(),S.bank,S.lang); var t=S.bankT[c.b]; if(!t){S.pos++;next();return} c.bk=t; c.full=t.full; c.ans=[t.tiles.join(' '),t.full]; c.t=shuf(t.tiles.concat(t.x)); c.put=[]; c.tl=true;
    $('ex').innerHTML='<p class="dm">Przykład z reguły</p><p class="sr-q">'+esc(t.pl)+'</p><div class="sr-big '+cls()+'" '+dir()+' id="sr-ln"></div>'+tiles(c)+acts(); ready(); return }
  var it=item(c.i), r=it.r3; if(!r){S.pos++;next();return} c.it=it; c.full=r.a[0]; c.ans=r.a; c.tl=S.tile;
  if(S.tile){ var st_=function(x){return ONLYPUN.test(x)?'':x.split('^').map(function(y){return y.replace(/^[¿¡„"«]+|[.,?!;:…。？！，、；：،؛؟"”»]+$/g,'')}).join('^')}; c.t=shuf(toks(r.a[0]).concat(r.x||[]).map(st_).filter(Boolean)); c.put=[] }
  $('ex').innerHTML='<div class="'+cls()+'" '+dir()+'>'+row(r.q)+'</div><p><b>'+esc(r.c)+'</b></p>'+(S.tile?'<div class="sr-big '+cls()+'" '+dir()+' id="sr-ln"></div>'+tiles(c):'<textarea class="sr-big" id="sr-g0" rows="2" '+dir()+' autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Twoje zdanie" enterkeyhint="done"'+(L().scr?' placeholder="Możesz pisać też łacinką"':'')+'>'+(L().scr?'':esc(nat(r.q)))+'</textarea>'+keys())+acts(); ready() }
var tiles=function(c){return'<div class="sr-ti sr-r" '+dir()+'>'+c.t.map(function(x,i){return'<button data-t="'+i+'">'+(toks(x).length>1&&L().scr?'<span class="sr-r" style="gap:0 .3em">'+row(x)+'</span>':tok(XX(x)))+'</button>'}).join('')+'</div>'};
var keys=function(){return L().k?'<div class="sr-r sr-k" role="group" aria-label="Znaki specjalne">'+L().k.split('').map(function(x){return'<button data-k="'+x+'" tabindex="-1">'+x+'</button>'}).join('')+'</div>':''};
var acts=function(){return'<div class="sr-fb" id="sr-fb" aria-live="polite"></div><div class="sr-r" id="sr-ac"><button class="m" data-a="check">Sprawdź</button><button class="g" data-a="dunno">Nie wiem</button></div>'};
var tl=function(){var c=S.cur;return c.b!=null||S.tile};
function ready(){ if(tl())paint(); else{var g=$('g0');if(g){g.focus({preventScroll:true});if(g.tagName==='TEXTAREA')try{g.setSelectionRange(g.value.length,g.value.length)}catch(e){}}} }
function free(){ var c=S.cur; for(var i=0;i<c.g.length;i++)if(c.put[i]==null)return i; return-1 }
function paint(){ var c=S.cur; [].forEach.call($('ex').querySelectorAll('[data-t]'),function(b){b.disabled=c.put.indexOf(+b.dataset.t)>=0});
  var one=function(k,i,s){return'<button data-u="'+i+'"'+(s||'')+' aria-label="Zdejmij '+esc(nat(c.t[k]))+'">'+(toks(c.t[k]).length>1&&L().scr?'<span class="sr-r" style="gap:0 .3em">'+row(c.t[k])+'</span>':tok(XX(c.t[k])))+'</button>'};
  if(c.r===2)[].forEach.call($('ex').querySelectorAll('[data-s]'),function(s,i){s.innerHTML=c.put[i]==null?'':one(c.put[i],i);s.classList.toggle('cur',i===free())}); else $('ln').innerHTML=c.put.map(function(k,i){return one(k,i,' style="padding:4px 10px"')}).join('') }
function say_(t){ var f=$('fb'); f.className='sr-fb n'; f.textContent=t }
function check(give){ if(S.phase!=='ask'||S.cur.r===1)return; var c=S.cur, ok=!give, note='', w=c.i!=null?S.w[c.i]:null, i, r;
  if(c.r===2){ var v=c.g.map(function(g,k){return give?'':S.tile?(c.put[k]==null?'':c.t[c.put[k]]):$('g'+k).value});
    if(!give){ i=v.findIndex(function(x){return!x.trim()}); if(i>=0){if(!S.tile)$('g'+i).focus();else say_('Dotknij kafelka, żeby wypełnić lukę.');return} }
    r=v.map(function(x,k){return give?{ok:false}:grade(x,c.g[k].ans,S.lang,{typo:c.k[k]==='w',gram:c.k[k]!=='w'})}); if(!give&&!r[0].ok&&c.it.plain){ var sh=c.g[0].ans.filter(function(a){return hasArt(a,S.lang)}).map(function(a){return a.replace(ART[S.lang],'')}); if(sh.length&&grade(v[0],sh,S.lang,{typo:1}).ok)r=[{ok:true,note:'Zapamiętaj całość: '+c.g[0].ans[0]}] }
    ok=r.every(function(x){return x.ok}); note=r.map(function(x){return x.note}).filter(Boolean).join(' '); c.v=v.map(nat).join(' ⁄ ');
    var wOk=true,gOk=null; c.k.forEach(function(k,j){if(k.indexOf('w')>=0&&!r[j].ok)wOk=false;if(k.indexOf('g')>=0)gOk=r[j].ok&&gOk!==false});
    if(!c.n){ w.n2=1; if(!wOk)w.e2=1; if(note||S.peek)w.soft=1; if(gOk!==null){S.gr.n++;if(gOk)S.gr.ok++} c.first={w:wOk,g:gOk} } }
  else{ var s=give?'':tl()?c.put.map(function(k){return c.t[k]}).join(' '):$('g0').value;
    if(!give){ if(!s.trim()){if(!tl())$('g0').focus();else say_('Ułóż zdanie z kafelków.');return} if(c.b==null&&base(s)===base(c.it.r3.q)&&!(/[?？؟]/.test(s)&&/^Zapytaj o to/.test(c.it.r3.c))){say_('To jeszcze zdanie wyjściowe. Zmień je według polecenia.');if(!tl())$('g0').focus();return} }
    r=give?{ok:false}:c.b==null&&base(s)===base(c.it.r3.q)?{ok:true}:grade(s,c.ans,S.lang,{gram:true}); ok=r.ok; note=r.note||''; c.v=nat(s); if(!c.n&&S.point!=='none'){S.gr.n++;if(ok)S.gr.ok++;c.first={g:ok}} }
  if(ok&&w)w.m[c.r-1]=1;
  [].forEach.call($('ex').querySelectorAll('input,textarea,.sr-ti button,.sr-k button,[data-u]'),function(x){x.disabled=true}); settle(ok,note,{give:give}) }
function settle(ok,note,o){ var c=S.cur; S.phase='done'; try{if(PWA&&navigator.vibrate)navigator.vibrate(ok?6:[8,40,8])}catch(e){}
  c.back=(!ok||S.peek)&&(c.n||0)<2; if(c.back)requeue(c); S.pos++; snap(); S.pos--;
  var ps=c.r===3?null:parse(c.r===1?c.it.r1.s:c.it.r2.s), full=ps?ps.map(function(p){return p.ans?row(p.ans[0],'sr-so'):row(p.txt)}).join(''):row(c.full), again=c.back?'<span class="sm">'+(ok?'Wróci jeszcze raz, bo to słowo było odkryte na Tablicy.':'Wróci za chwilę.')+'</span>':'';
  if(!ok&&!S.fixes.some(function(f){return f.h===full}))S.fixes.push(c.fix={pl:c.b!=null?c.bk.pl:c.r===3?c.it.r3.c+' '+nat(c.it.r3.q):c.it['r'+c.r].pl,h:full});
  var f=$('fb'); f.className='sr-fb '+(ok?'y':'n');
  f.innerHTML=c.r===1?(ok?again:'<span>Tu pasuje <b lang="'+L().b+'">'+esc(nat(c.a))+'</b>.</span>'+again):'<span>'+(ok?(note?esc(note):'Zgadza się.'):(note?esc(note)+' ':'')+'Tak to brzmi:')+'</span><div class="'+cls()+'" '+dir()+'>'+full+'</div>'+again;
  var a=$('ac'); if(a)a.remove(); var ai=c.it&&!c.it.plain;
  $('ex').insertAdjacentHTML('beforeend','<div class="sr-r" id="sr-ac"><button class="m" data-a="next">Dalej</button><button id="sr-say" data-a="say">Posłuchaj</button></div>'
  +((!ok&&!o.give&&c.r>1)||ai?'<div class="sr-r" id="sr-ov">'+(!ok&&!o.give&&c.r>1?'<button class="g sm" data-a="alt">Moja odpowiedź też była dobra</button>':'')+(ai?'<button class="g sm" data-a="bad">Zgłoś to zdanie</button>':'')+'</div>':''));
  map(); var n=$('ac').firstChild; n.focus({preventScroll:true}); if(!ok||c.r>1)$('ac').scrollIntoView({block:'nearest'});
  if(ok&&!note&&!c.back)S.timer=setTimeout(go,c.r===1?800:1500) }
function requeue(c){ var at=Math.min(S.pos+4,S.q.length), end=S.q.findIndex(function(x,j){return j>S.pos&&x.r>c.r}); if(end>0)at=Math.min(at,end); c.rq={r:c.r,n:(c.n||0)+1}; if(c.i!=null)c.rq.i=c.i; if(c.b!=null)c.rq.b=c.b; S.q.splice(Math.max(at,S.pos+1),0,c.rq) }
function unqueue(c){ var k=S.q.indexOf(c.rq); if(k>=0)S.q.splice(k,1); c.back=false }
function go(){ if(!S||S.phase!=='done')return; clearTimeout(S.timer); S.phase='move'; S.pos++; next() }
/* uczeń ma rację albo zdanie jest złe: błąd znika, a zgłoszenie poprawia zdanie dla wszystkich */
function pardon(kind){ var c=S.cur, w=c.i!=null?S.w[c.i]:null; clearTimeout(S.timer); unqueue(c); if(w&&!c.n){ if(c.r===2){ if(c.first&&!c.first.w)w.e2=0; w.soft=1; if(c.first&&c.first.g===false)S.gr.ok++ } if(c.r===3&&c.first&&!c.first.g)S.gr.ok++; if(c.r===1&&kind==='bad')w.e1=0 }
  if(!w&&!c.n&&c.first&&!c.first.g)S.gr.ok++; if(w)w.m[c.r-1]=1; if(c.fix)S.fixes=S.fixes.filter(function(f){return f!==c.fix});
  var card=c.i!=null?S.cards[c.i]:null; if(card&&!c.it.plain){ api({action:'report',kind:kind,w:clean(card.word),t:clean(card.translation),answer:kind==='alt'?c.v:'',round:c.r}).catch(function(){}); if(kind==='bad')S.items[c.i]=null }
  ev('seria_report',{kind:kind,round:c.r}); var f=$('fb'); f.className='sr-fb y'; f.textContent=kind==='alt'?'Zaliczone.'+(card&&!c.it.plain?' Ailex sprawdzi, czy dopisać tę odpowiedź.':''):'Dzięki. To zdanie zniknie i powstanie nowe.'; $('ov').remove(); map(); $('ac').firstChild.focus() }
function mode(){ if(S.phase!=='ask')return; S.tile=!S.tile; LS.set('eyl_seria_tile_'+(L().scr?'s':'l'),S.tile); next() }
/* odsłuch tylko głosem języka zdania (eylSay: nagrania, potem głos z chmury, potem przeglądarka) */
function speak(){ clearTimeout(S.timer); try{ W.eylSay(nat(S.cur.full).replace(/\u00a0/g,' '),S.lang) }catch(e){} }

/* ── Tablica ── */
function board(tab){ clearTimeout(S.timer); S.bt=tab||S.bt||(S.point==='none'?'w':'g'); if(S.point==='none'&&S.bt==='g')S.bt='w'; var t=[]; if(S.point!=='none')t.push(['g','Struktura']); t.push(['w','Fiszki']); if(S.fixes.length)t.push(['f','Poprawki']); if(!t.some(function(x){return x[0]===S.bt}))S.bt=t[0][0];
  var h=''; if(S.bt==='g'){try{h=W.gramCardHTML(S.point,{eyebrow:''})}catch(e){}}
  else if(S.bt==='w')h='<div class="sr-r sr-b"><p class="dm sm" style="flex:1 1 200px">Dotknij, żeby odkryć. Słowo z bieżącego zadania wróci wtedy jeszcze raz.</p><button data-a="all">'+(S.shown.length>=S.ids.length?'Zakryj':'Odkryj wszystkie')+'</button></div><div class="sr-fl">'+S.ids.map(function(i){var c=S.cards[i],on=S.shown.indexOf(i)>=0,r=rd(c);return'<button data-r="'+i+'" aria-expanded="'+on+'"><span>'+esc(c.translation)+'</span>'+(on?'<b lang="'+L().b+'">'+esc(clean(c.word))+(r?' <small class="dm">'+esc(r)+'</small>':'')+'</b>':'<i>odkryj</i>')+'</button>'}).join('')+'</div>';
  else h=S.fixes.map(function(f){return'<div class="sr-fx"><p class="dm sm">'+esc(f.pl)+'</p><div class="'+cls()+'" '+dir()+'>'+f.h+'</div></div>'}).join('');
  if(S.bt==='w'&&S.phase==='ask'&&S.cur.i!=null&&S.shown.indexOf(S.cur.i)>=0)S.peek=true;
  var was=!!$('bo'); $('bw').innerHTML='<div class="sr-bd" data-a="unboard"><div class="sr-bo" id="sr-bo" role="dialog" aria-label="Tablica"'+(was?' style="animation:none"':'')+'><header><div class="sr-r sr-b"><h2>Tablica</h2><button data-a="unboard">Zamknij</button></div><div class="sr-r">'+t.map(function(x){return'<button data-b="'+x[0]+'" aria-pressed="'+(x[0]===S.bt)+'">'+x[1]+'</button>'}).join('')+'</div></header><div class="sr-bb" id="sr-bb">'+h+'</div></div></div>'; $('top').inert=$('sc').inert=true; if(!was)$('bo').querySelector('[data-b]').focus() }
function unboard(){ if(!$('bo'))return; $('bw').innerHTML=''; $('top').inert=$('sc').inert=false;
  if(S.phase==='ask'&&!tl()&&S.cur.r>1){var e=[].slice.call($('ex').querySelectorAll('input,textarea')),x=e.filter(function(y){return!y.value.trim()})[0]||e[e.length-1];if(x)x.focus({preventScroll:true})}
  else{var b=S.phase==='done'?$('ac').firstChild:$('top').querySelector('[data-a=board]'); if(b)b.focus({preventScroll:true})} }

/* ── zapis: przerwana seria ── */
function snap(){ if(!S||!S.q||!S.uid||S.phase==='end')return; var a=LS.get('eyl_seria_snap_'+S.uid,{}); if(S.pos>=S.q.length&&S.r3){delete a[S.key]} else{
  a[S.key]={at:Date.now(),title:S.point==='none'?'Bez struktury':(point()||{}).name_pl||'',left:Math.max(1,S.q.length-S.pos),point:S.point,part:S.part,only:S.only,ids:S.ids,known:S.known,items:S.items,q:S.q,pos:S.pos,w:S.w,gr:S.gr,fixes:S.fixes,spent:S.spent+(S.t0?Date.now()-S.t0:0),r3:S.r3,ck:S.cards.map(ck)};
  Object.keys(a).sort(function(x,y){return a[y].at-a[x].at}).slice(4).forEach(function(k){delete a[k]}) } LS.set('eyl_seria_snap_'+S.uid,a) }
function clearSnap(){ var a=LS.get('eyl_seria_snap_'+S.uid,{}); delete a[S.key]; LS.set('eyl_seria_snap_'+S.uid,a) }
function resume(){ var s=snapGet(); if(!s||s.part>=S.parts.length){clearSnap();drawSetup();return} S.point=(s.point==='none'||byId(s.point))?s.point:'none'; pickPart(s.part); if(S.cards.map(ck).join()!==s.ck.join()){clearSnap();drawSetup();return}
  ['only','ids','known','items','q','pos','w','gr','fixes','spent','r3'].forEach(function(k){S[k]=s[k]}); Object.keys(S.items).forEach(function(i){S.items[i]=sane(S.items[i])}); S.run=++RUN; S.saved_=false; S.tile=L().scr?LS.get('eyl_seria_tile_s',true):LS.get('eyl_seria_tile_l',false); ev('seria_resume',{left:s.left}); var m=S.ids.filter(function(i){return!S.items[i]}); if(m.length)loadItems(m); run() }

/* ── koniec ── */
/* wszystkie słowa naraz: zamknięcie telefonu zaraz po serii nie może zgubić części zapisu */
function save(){ if(S.saved_)return; S.saved_=true; var s=S, noSrs=!PWA&&W._trybSRSEnabled===false&&W._trybSRSTouched&&s.saved;
  s.saving=noSrs?null:Promise.all(s.cards.map(async function(c,i){ var q=wordQ(s.w[i]), k=ck(c); if(q==null)return;
    try{ if(PWA){ var p=W._tutorMode?((W.EylTutor&&W.EylTutor.prog(k))||null):PROG[k], cur=p?{ease_factor:p.ef!=null?p.ef:2.5,repetitions:p.r,interval_days:p.iv}:{}, ns=await srsUpsertCanon(c.word,c.translation,q,{card_key:k,lang:c.lang||s.lang,flashcard_id:c.id,cur:cur}); if(ns&&!W._tutorMode)PROG[k]={r:ns.repetitions,iv:ns.interval_days,due:false,ef:ns.ease_factor,lg:s.lang} }
      else{ var o=(W._usrsLoad(s.uid)||{})[k]||{}, card={word:c.word,translation:c.translation,id:c.id,lang:c.lang||s.lang,ease_factor:o.ef,repetitions:o.reps,interval_days:o.interval}, r=W.sm2Local(card,q); await W.usrsRecord(card,r); if(s.saved)s.saved(k,r) } }catch(e){console.warn('[seria] zapis',e)} })) }
function saveGram(){ if(S.point==='none'||W._tutorMode)return; var q=gramQ(S.gr.ok,S.gr.n); if(q==null)return; try{var x=st(S.point);if(x==='teachable'||x==='locked')W.gramMarkTaught(S.point);W.gramGrade(S.point,q)}catch(e){} }
var SC=['Napisz do znajomego, co u Ciebie w tym tygodniu.','Zostaw krótką wiadomość komuś z pracy.','Opowiedz, jakie masz plany na weekend.','Opisz w paru słowach miejsce, które lubisz.','Odpisz znajomemu, który pyta, jak minął dzień.'];
function finish(all){ clearTimeout(S.timer); S.spent+=S.t0?Date.now()-S.t0:0; S.t0=0; S.phase='end'; clearSnap(); var ids=S.ids, bad=[],good=[],left=[]; ids.forEach(function(i){var q=wordQ(S.w[i]);(q==null?left:q<3?bad:good).push(i)});
  var d=S.done[S.key]=S.done[S.key]||{}; d.last=S.point; if(all&&!S.only){var a=d[S.point]=d[S.point]||[];if(a.indexOf(S.part)<0)a.push(S.part)} var ks=Object.keys(S.done);if(ks.length>150)ks.slice(0,ks.length-150).forEach(function(k){delete S.done[k]}); LS.set('eyl_seria_done_'+S.uid,S.done);
  if(!S.only){save();saveGram()}
  var sec=Math.round(S.spent/1000), n=ids.length-left.length, li=function(h,x){return x.length?'<section><h3>'+h+'</h3><ul>'+x.map(function(i){var c=S.cards[i];return'<li><b lang="'+L().b+'">'+esc(clean(c.word))+'</b><span>'+esc(c.translation)+'</span></li>'}).join('')+'</ul></section>':''};
  ev('seria_done',{all:!!all,n:n,bad:bad.length,sec:sec,gram_ok:S.gr.ok,gram_n:S.gr.n,again:!!S.only,load:S.load});
  var nx=all&&!S.only&&S.part+1<S.parts.length, B=[]; if(bad.length)B.push(['again','Powtórz błędne']); if(nx)B.push(['part','Następna część zestawu']); B.push(['other','Inna struktura z tymi słowami']); if(!nx&&S.next)B.push(['nextset','Następny zestaw']); B.push(['close','Wróć do zestawu']);
  S.sw=bad.concat(shuf(good)).slice(0,2); S.task=SC[Math.random()*SC.length|0];
  top('Seria'); main('<header style="display:grid;gap:8px"><h1>'+(all?'Seria skończona':'Seria przerwana')+'</h1><p class="dm">'+(n?'Przećwiczone słowa: '+n+' z '+ids.length+'. Czas: '+(sec/60|0)+' min '+sec%60+' s.':'Nic się nie zapisało, bo nie było jeszcze żadnej odpowiedzi.')+'</p></header>'
  +'<div class="sr-act">'+B.map(function(b,i){return'<button '+(i?'':'class="m" ')+'data-a="'+b[0]+'">'+b[1]+'</button>'}).join('')+'</div>'
  +(S.only?'':li('Wrócą jutro',bad)+li('Wrócą później',good)+li('Zostały na następny raz',left))
  +(S.fixes.length?'<section><h3>Poprawki</h3>'+S.fixes.map(function(f){return'<div class="sr-fx"><p class="dm sm">'+esc(f.pl)+'</p><div class="'+cls()+'" '+dir()+'>'+f.h+'</div></div>'}).join('')+'</section>':'')
  +(n>1?'<section class="sr-c"><h3>Użyj tego z Ailexem</h3><p>'+esc(S.task)+(S.point!=='none'&&point()?' Struktura: '+esc(point().name_pl)+'.':'')+'</p><div class="sr-r">'+S.sw.map(function(i){return'<span lang="'+L().b+'" style="background:var(--s);border-radius:8px;padding:4px 10px">'+esc(clean(S.cards[i].word))+'</span>'}).join('')+'</div><textarea class="sr-big" id="sr-tx" rows="3" dir="auto" maxlength="400" aria-label="Twoja odpowiedź" placeholder="Jedno lub dwa zdania"></textarea><div class="sr-r"><button data-a="scene">Sprawdź z Ailexem</button></div><div class="sr-fb" id="sr-sf" aria-live="polite"></div></section>':''),'.m'); $('m').className='sr-in sr-en' }
async function scene(b){ var t=$('tx').value.trim(), f=$('sf'), run=S.run; if(!t){$('tx').focus();return} b.disabled=true; f.className='sr-fb'; f.textContent='Ailex czyta…';
  try{ var r=await api({action:'check',text:t,task:S.task,words:S.sw.map(function(i){return clean(S.cards[i].word)})},40000); if(!S||S.run!==run||!$('sf'))return; f=$('sf'); f.className='sr-fb '+(r.ok?'y':'n'); f.innerHTML='<span>'+esc(r.comment||(r.ok?'Zgadza się.':'Coś tu nie gra.'))+'</span>'+(r.fix&&base(r.fix)!==base(t)?'<div class="sr-s" style="line-height:1.5" '+dir()+'>'+esc(r.fix)+'</div>':''); ev('seria_scene',{ok:!!r.ok}) }
  catch(e){ if(!S||S.run!==run||!$('sf'))return; $('sf').className='sr-fb n'; $('sf').textContent=/limit/.test(e.message)?'Dzisiejszy limit ocen się skończył. Jutro będzie nowy.':'Ailex nie odpowiada. Spróbuj jeszcze raz.' } b.disabled=false }

/* ── zdarzenia ── */
var ACT={close:function(){close()},setup:function(){drawSetup()},list:drawList,go:function(){begin()},run:run,resume:resume,drop:function(){clearSnap();drawSetup()},stop:function(){finish(false)},board:function(){board()},all:function(){S.shown=S.shown.length>=S.ids.length?[]:S.ids.slice();board();$('bb').querySelector('[data-a=all]').focus()},
  mode:mode,check:function(){check()},dunno:function(){check(true)},next:go,say:speak,alt:function(){pardon('alt')},bad:function(){pardon('bad')},
  again:function(){begin(S.ids.filter(function(i){var q=wordQ(S.w[i]);return q!=null&&q<3}))},part:function(){pickPart(S.part+1);begin()},other:function(){S.keep=S.part;pickPart(S.part);drawList()},nextset:function(){var f=S.next;close(true);f()},scene:scene};
function onClick(e){ var g=e.target.closest('[data-say]'); if(g&&rootEl.contains(g)){try{W.eylSay(g.getAttribute('data-say'),S.lang)}catch(x){}return}
  if(e.target.classList.contains('sr-bd')){unboard();return}
  var b=e.target.closest('button'); if(!b||!rootEl.contains(b)||b.disabled)return; var d=b.dataset;
  if(d.a==='unboard')unboard(); else if(d.a)ACT[d.a](b);
  else if(d.l)setLang(d.l); else if(d.g){S.point=d.g;pickPart(S.keep);S.keep=null;drawSetup()} else if(d.p){pickPart(+d.p);drawSetup('[data-p="'+d.p+'"]')}
  else if(d.w){var i=+d.w,k=S.known.indexOf(i);if(k<0)S.known.push(i);else S.known.splice(k,1);b.setAttribute('aria-pressed',k<0)}
  else if(d.o)pick(+d.o); else if(d.b)board(d.b);
  else if(d.r){i=+d.r;k=S.shown.indexOf(i);if(k<0)S.shown.push(i);else S.shown.splice(k,1);board();$('bb').querySelector('[data-r="'+i+'"]').focus({preventScroll:true})}
  else if(S.phase==='ask'&&d.k){var x=S.lastIn&&rootEl.contains(S.lastIn)?S.lastIn:$('g0');if(x){var a=x.selectionStart,z=x.selectionEnd;x.value=x.value.slice(0,a)+d.k+x.value.slice(z);x.focus();x.setSelectionRange(a+1,a+1)}}
  else if(S.phase==='ask'&&d.t){var c=S.cur;if(c.r===2){k=free();if(k<0)return;c.put[k]=+d.t}else c.put.push(+d.t);paint()}
  else if(S.phase==='ask'&&d.u){if(S.cur.r===2)S.cur.put[+d.u]=null;else S.cur.put.splice(+d.u,1);paint()} }
W.addEventListener('keydown',function(e){ if(!S||!rootEl)return; if(/^Arrow(Left|Right)$/.test(e.key)){e.stopPropagation();return}
  if(e.key==='Escape'){e.stopPropagation();if($('bo'))unboard();return}
  if(e.key==='Tab'){ var h=$('bo')||rootEl, f=[].filter.call(h.querySelectorAll('button,input,textarea,summary,[tabindex="0"]'),function(x){return!x.disabled&&x.tabIndex>=0&&x.offsetParent!==null}); if(!f.length)return; var a=D.activeElement; if(!h.contains(a)||(e.shiftKey?a===f[0]:a===f[f.length-1])){e.preventDefault();(e.shiftKey?f[f.length-1]:f[0]).focus()} return }
  if(e.repeat){if(e.key==='Enter')e.preventDefault();return} if($('bo'))return; if(e.target.matches&&e.target.matches('.gram-ex')&&e.key==='Enter'){e.target.click();return}
  if(S.phase==='ask'&&S.cur&&S.cur.r===1&&/^[1-4]$/.test(e.key)){pick(+e.key-1);return}
  if(e.key==='Enter'&&e.target.matches&&e.target.matches('.sr-ex input,.sr-ex textarea')){ e.preventDefault(); var n=$('g'+(+e.target.id.slice(4)+1)); if(n&&!n.value.trim())n.focus(); else check() } },true);
D.addEventListener('visibilitychange',function(){ if(!S||!S.t0&&!S.hid)return; if(D.hidden){S.spent+=Date.now()-S.t0;S.t0=0;S.hid=1}else if(S.hid){S.hid=0;if(S.phase!=='end')S.t0=Date.now()} });
['popstate','hashchange'].forEach(function(t){W.addEventListener(t,function(){if(S)close()})});

/* ── wejścia ── */
var lvlOf=function(s){var m=/\b([ABC][12])\b/.exec(String(s||''));return m?m[1]:''};
var A=W.EylSeria={core:CORE,can:can,open:open,close:close,isOpen:function(){return!!S},_s:function(){return S}};
/* strona: ekran wyboru trybu */
A.trybCan=function(){ try{return!W._trybIsReview&&can(_trybSetCards&&_trybSetCards.length?_trybSetCards:_trybCards,W._trybStudyLang)}catch(e){return false} };
A.tryb=function(){ var rm={}; try{_trybCards.forEach(function(c){if(c.romaji)rm[ck(c)]=c.romaji})}catch(e){}
  var src=(_trybSetCards&&_trybSetCards.length?_trybSetCards:_trybCards).map(function(c){var w=c.word||c.front||'',t=c.translation||c.back||'',k=ck({word:w,translation:t});return{word:w,translation:t,flashcard_id:c.flashcard_id!=null?c.flashcard_id:(c.id!=null?c.id:null),lang:c.lang,romaji:c.romaji||rm[k]||''}});
  var nx=null; try{nx=typeof W.eylNavNext==='function'&&W.eylNavNext()}catch(e){}
  return open({name:(typeof stripEmoji==='function'?stripEmoji(_trybExternalName||''):_trybExternalName)||'Zestaw',cards:src,lang:W._trybStudyLang,level:lvlOf(_trybExternalName),
    saved:function(k,r){try{_trybCards.concat(_trybSetCards).forEach(function(c){if(ck({word:c.word||c.front||'',translation:c.translation||c.back||''})===k){c.ease_factor=r.ease_factor;c.repetitions=r.repetitions;c.interval_days=r.interval_days}})}catch(e){}},
    next:nx?function(){if(!D.getElementById('tryb-mode-picker'))W.showTrybModePicker();W._eylSeriaAuto=Date.now();W.eylNavGo(1)}:null}) };
/* po „Następny zestaw" seria otwiera się sama na nowym zestawie */
A.auto=function(){ var t=W._eylSeriaAuto; W._eylSeriaAuto=0; if(t&&Date.now()-t<15000&&A.trybCan())setTimeout(A.tryb,60) };
/* strona: Trener AI. Najpierw wybór: Seria albo rozmowa z Ailexem. */
async function source(kind,id,lang,level){ var d=sb(), out=[]; if(kind==='eyelingo'){ var l=await d.from('languages').select('id').eq('code',lang).single(); if(!l.data)return[]; var q=d.from('flashcards').select('id,word,translation,romaji').eq('language_id',l.data.id).eq('category_id',id).eq('active',true); if(level){var v=await d.from('levels').select('id').eq('code',level).maybeSingle();if(v.data)q=q.eq('level_id',v.data.id)} out=(await q.order('id',{ascending:true}).limit(500)).data||[]; }
  else out=(await d.from('user_set_cards').select('word,translation,sort_order').eq('set_id',id).order('sort_order',{ascending:true}).limit(1000)).data||[];
  return out.map(function(c){return{word:c.word,translation:c.translation,romaji:c.romaji||'',flashcard_id:kind==='eyelingo'?c.id:null,lang:lang}}) }
A.trener=function(kind,id,label,lang,level,lesson){ if(blocked()||String(lang).toLowerCase()==='pl'){lesson();return} css(); var b=D.createElement('div'), back=D.activeElement; b.className='sr-ch esr'; b.style.cssText='flex-direction:row;background:rgba(15,23,41,.45)'; b.setAttribute('data-noi18n','');b.setAttribute('data-nosettle','');
  b.innerHTML='<div role="dialog" aria-modal="true" aria-label="Jak chcesz ćwiczyć?"><h2>'+esc(label||'Zestaw')+'</h2><button class="sr-chb" data-x="s"><b>Seria</b><span>Słowa z zestawu w jednej strukturze gramatycznej. Szybkie rundy, kilka minut.</span></button><button class="sr-chb" data-x="l"><b>Lekcja z Ailexem</b><span>Spokojna lekcja z objaśnieniami i oceną Twoich zdań.</span></button><button class="g" data-x="c">Anuluj</button></div>';
  D.body.appendChild(b); var end=function(){b.remove();W.removeEventListener('keydown',key,true);try{back.focus()}catch(e){}}, key=function(e){if(e.key==='Escape'){e.stopPropagation();end()}else if(e.key==='Tab'){var f=[].slice.call(b.querySelectorAll('button')),i=f.indexOf(D.activeElement);e.preventDefault();f[(i+(e.shiftKey?f.length-1:1))%f.length].focus()}}; W.addEventListener('keydown',key,true);
  b.onclick=async function(e){ if(e.target===b){end();return} var x=e.target.closest('[data-x]'); if(!x)return; x=x.dataset.x; if(x==='c'){end();return} if(x==='l'){end();lesson();return}
    b.querySelector('[data-x=s] span').textContent='Wczytuję fiszki…'; var cards=[];try{cards=await source(kind,id,lang,level)}catch(err){} end(); if(!(await open({name:label,cards:cards,lang:lang,level:level||''})))try{W.showToast&&W.showToast('Nie udało się wczytać fiszek z tego zestawu.','error')}catch(err){} };
  b.querySelector('button').focus() };
/* telefon: ekran zestawu i „Ucz się" */
A.pwaCan=function(){ try{return!blocked()&&String(curSetLang||'').toLowerCase()!=='pl'}catch(e){return false} };
A.pwa=async function(cards){ try{if(!cards)cards=await W.stLoadCards()}catch(e){cards=[]}
  var ok=await open({name:curSetName,cards:cards,lang:curSetLangSrc||'',level:(curSetKind==='eyelingo'&&W._eylCurLevel)||lvlOf(curSetName),
    next:W.stHasNext&&W.stHasNext()?function(){W._stAutoMode='seria';try{W.eylJump(1)}catch(e){W._stAutoMode=null}}:null,
    onClose:async function(s){try{await s.saving}catch(x){}try{loadProg().then(function(){try{if(D.getElementById('s-set').classList.contains('active'))renderSetStatus()}catch(x){}try{homeRefresh()}catch(x){}try{refreshDueBadge()}catch(x){}})}catch(x){}}});
  if(!ok)try{W.eylToast('Ten zestaw nie ma jeszcze fiszek do ćwiczenia.','err')}catch(e){} };
/* wiersz „Seria" na ekranie zestawu pojawia się tylko tam, gdzie zadziała */
A.pwaRow=function(){ var r=D.getElementById('act-seria'); if(r)r.style.display=A.pwaCan()?'':'none' };
if(PWA)A.pwaRow();
})(typeof window!=='undefined'?window:globalThis);
