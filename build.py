"""Construit public/app.html (démo SMTL branchée sur le serveur) et les icônes de chaque application."""
import re, sys, os, json
src=sys.argv[1]; out=os.path.join(os.path.dirname(__file__),"public")
s=open(src,encoding="utf-8").read()
def rep(a,b,cnt=1):
    global s
    assert s.count(a)==cnt,(a[:80],s.count(a)); s=s.replace(a,b)
# 1. Session = serveur
rep('function acct(){return (S.accounts||[]).filter(function(x){return x.id===U.acct&&x.active})[0]}','function acct(){var m=window.__ME;return m?{id:m.id,role:m.role,name:m.name,code:"",active:true}:null}')
rep('function accBar(){var a=acct();return a?\'<div class="panel row" style="justify-content:space-between;align-items:center;gap:8px;padding:8px 14px"><span>Connecté : <b>\'+esc(a.name)+\'</b> · \'+esc(ROLES[a.role].label)+\' · \'+esc(a.code)+\'</span>','function accBar(){var a=acct();return a?\'<div class="panel row" style="justify-content:space-between;align-items:center;gap:8px;padding:8px 14px"><span>Connecté : <b>\'+esc(a.name)+\'</b> · \'+esc(ROLES[a.role].label)+\' <span class="pill ok" id="syncst">En ligne</span></span>')
rep('"ac-logout":function(){U.acct=null;location.hash="connexion";render(false)},','"ac-logout":function(){fetch("/api/logout").then(function(){location.replace("/")})},')
rep('function acctInit(){if(S.accounts)return;','function acctInit(){S.accounts=[];return;')
# comptes via le serveur
rep('function acctView(){return','''function acctView(){if(!window.__ACCS){loadAccs();return '<div class="panel">Chargement des comptes…</div>'}
  var A=window.__ACCS,nw=window.__NEWCODE;return (nw?'<div class="alertbox l1" role="status">Compte de <b>'+esc(nw.name)+'</b> : code d\\'accès <b style="font-size:1.2em;letter-spacing:.08em">'+esc(nw.code)+'</b><br><span style="font-weight:400">Remettez-le à la personne en main propre. Il ne sera plus affiché.</span></div>':"")+
  '<div class="panel stack"><h3>Comptes de la plateforme</h3><p class="foot">Aucune personne ne peut se créer un compte seule. La direction crée chaque compte et remet le code. La personne ne voit que son application.</p><div class="tablewrap"><table><thead><tr><th>Nom</th><th>Rôle</th><th>Créé par</th><th>État</th><th></th></tr></thead><tbody>'+A.accounts.map(function(x){return '<tr><td><b>'+esc(x.name)+'</b></td><td>'+esc(A.roles[x.role])+'</td><td>'+esc(x.created_by||"")+'</td><td><span class="pill '+(x.active?"ok":"warn")+'">'+(x.active?"Actif":"Suspendu")+'</span></td><td>'+(x.role==="direction"?"":'<button class="small" data-act="ac-toggle" data-id="'+x.id+'">'+(x.active?"Suspendre":"Rétablir")+'</button> <button class="small" data-act="ac-reset" data-id="'+x.id+'">Nouveau code</button>')+'</td></tr>'}).join("")+'</tbody></table></div></div>'+
  '<form class="panel stack" data-form="acctadd" style="max-width:560px"><h3>Créer un compte</h3><div class="grid"><label>Nom complet<input name="name" required></label><label>Rôle<select name="role">'+Object.keys(A.roles).filter(function(k){return k!=="direction"}).map(function(k){return '<option value="'+k+'">'+esc(A.roles[k])+'</option>'}).join("")+'</select></label></div><button class="primary">Créer le compte et générer le code</button></form>'}
function loadAccs(){fetch("/api/accounts").then(function(r){return r.json()}).then(function(j){window.__ACCS=j;render(true)})}
function acctOLD(){return''')
rep(' "ac-toggle":function(el){',''' "ac-reset":function(el){fetch("/api/accounts/"+el.dataset.id+"/reset",{method:"POST"}).then(function(r){return r.json()}).then(function(j){window.__NEWCODE=j;render(true)})},
 "ac-toggle-old":function(el){''')
rep(' "ac-login":function(){',''' "ac-toggle":function(el){fetch("/api/accounts/"+el.dataset.id+"/toggle",{method:"POST"}).then(function(){window.__NEWCODE=null;loadAccs()})},
 "ac-login-old":function(){''')
s=re.sub(r' acctadd:function\(f\)\{.*?\},\n',' acctadd:function(f){fetch("/api/accounts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:f.name.value,role:f.role.value})}).then(function(r){return r.json()}).then(function(j){window.__NEWCODE=j.code?j:null;loadAccs()})},\n',s,count=1,flags=re.S)
# 2. Chargement de l'état partagé + sauvegarde
rep('acctInit();locInit();deptInit();runReminders()','''if(window.__STATE&&!S.__loaded){Object.keys(window.__STATE).forEach(function(k){S[k]=window.__STATE[k]});S.__loaded=true}
  acctInit();locInit();deptInit();runReminders()''')
rep('  window.scrollTo(0,keepScroll?y:0);\n}','  window.scrollTo(0,keepScroll?y:0);\n  if(window.__onRender)window.__onRender(S);\n}')
# 3. Photos : compressées et envoyées avec les données
rep("tmpImg[k]=URL.createObjectURL(f);if(box)box.innerHTML='<img class=\"thumb\" alt=\"Aperçu\" src=\"'+tmpImg[k]+'\">'}});","var rd=new FileReader();rd.onload=function(){var im=new Image();im.onload=function(){var m=900,sc=Math.min(1,m/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=Math.round(im.width*sc);c.height=Math.round(im.height*sc);c.getContext('2d').drawImage(im,0,0,c.width,c.height);tmpImg[k]=c.toDataURL('image/jpeg',.72);if(box)box.innerHTML='<img class=\"thumb\" alt=\"Aperçu\" src=\"'+tmpImg[k]+'\">'};im.src=rd.result};rd.readAsDataURL(f)}});")
rep('Mode démonstration : toutes les données (lignes, tarifs, pièces, véhicules, chauffeurs, paiements) sont fictives.','Version en ligne : les données de votre entreprise sont enregistrées sur le serveur et partagées entre les applications, sans mélange avec une autre entreprise.')
# 4. Démarrage : connexion, état, synchronisation, installation
boot='''<script>
(function(){
var ver={},last={},ME,busy=false,timer=null,notice="";
function st(t,c){var e=document.getElementById("syncst");if(e){e.textContent=t;e.className="pill "+c}}
function K(){return window.__K()}
function writable(k){if(k==="__loaded"||k==="accounts")return false;if(ME.all)return true;if(ME.shared.indexOf(k)>=0||ME.write.indexOf(k)>=0)return true;return ME.known.indexOf(k)<0}
function kf(e){if(e&&typeof e==="object"){if(e.id!=null)return"i"+e.id;if(e.ref!=null)return"r"+e.ref;if(e.no!=null)return"n"+e.no;if(e.code!=null)return"c"+e.code}return JSON.stringify(e)}
function isObj(x){return x&&typeof x==="object"&&!Array.isArray(x)}
function merge(base,mine,theirs){
  if(Array.isArray(base)&&Array.isArray(mine)&&Array.isArray(theirs)){
    var bm={},mm={},res=theirs.slice(),idx={};base.forEach(function(e){bm[kf(e)]=JSON.stringify(e)});mine.forEach(function(e){mm[kf(e)]=1});res.forEach(function(e,i){idx[kf(e)]=i});
    mine.forEach(function(e){var k=kf(e),j=JSON.stringify(e);if(!(k in bm)){if(!(k in idx)){idx[k]=res.length;res.push(e)}}else if(bm[k]!==j&&(k in idx))res[idx[k]]=e});
    var gone={};base.forEach(function(e){var k=kf(e);if(!(k in mm))gone[k]=1});
    return res.filter(function(e){return !gone[kf(e)]||(bm[kf(e)]!==JSON.stringify(e))})}
  if(isObj(base)&&isObj(mine)&&isObj(theirs)){
    var r=Object.assign({},theirs);Object.keys(mine).forEach(function(p){if(JSON.stringify(mine[p])!==JSON.stringify(base[p]))r[p]=(isObj(mine[p])&&isObj(base[p])&&isObj(theirs[p]))?merge(base[p],mine[p],theirs[p]):mine[p]});
    Object.keys(base).forEach(function(p){if(!(p in mine))delete r[p]});return r}
  return mine}
function apply(parts,versions){var S=K(),merged=false;
  Object.keys(parts).forEach(function(k){var th=JSON.parse(parts[k]),cur=JSON.stringify(S[k]),dirty=last[k]!==undefined&&cur!==last[k]&&writable(k);
    if(dirty){S[k]=merge(JSON.parse(last[k]),S[k],th);merged=true}else S[k]=th;last[k]=parts[k]});
  Object.keys(versions).forEach(function(k){ver[k]=versions[k]});return merged}
function post(u,b){return fetch(u,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b)}).then(function(r){if(r.status===401){location.replace("/");throw 0}return r.json()})}
function pull(){return post("/api/sync",{have:ver}).then(function(j){if(!Object.keys(j.parts).length)return false;window.__loading=true;var m=apply(j.parts,j.versions);window.__rerender();window.__loading=false;return m})}
function sync(){if(busy||document.hidden&&false)return;busy=true;var S=K(),ch={},n=0;
  var rv=false;Object.keys(S).forEach(function(k){if(!writable(k)){if(last[k]!==undefined&&JSON.stringify(S[k])!==last[k]){S[k]=JSON.parse(last[k]);rv=true}return}var b=JSON.stringify(S[k]);if(b!==undefined&&b!==last[k]){ch[k]={base:ver[k]||0,body:b};n++}});
  if(rv){window.__loading=true;window.__rerender();window.__loading=false}
  var p=n?(st("Enregistrement…","warn"),post("/api/save",{changes:ch}).then(function(j){
    Object.keys(j.ok).forEach(function(k){ver[k]=j.ok[k];last[k]=ch[k].body});
    if(j.denied.length){j.denied.forEach(function(k){if(last[k]!==undefined)S[k]=JSON.parse(last[k])});notice="Action non autorisée pour votre métier : "+j.denied.join(", ");window.__loading=true;window.__rerender();window.__loading=false;alert2(notice)}})):Promise.resolve();
  p.then(pull).then(function(m){busy=false;st("Enregistré","ok");if(m)timer=setTimeout(sync,300)}).catch(function(){busy=false;st("Hors ligne","crit")})}
function alert2(t){var d=document.createElement("div");d.setAttribute("role","alert");d.textContent=t;d.style.cssText="position:fixed;left:14px;right:14px;top:70px;z-index:60;background:#FCE4E1;color:#B42318;border:1px solid #B42318;border-radius:10px;padding:12px;font-weight:600";document.body.appendChild(d);setTimeout(function(){d.remove()},6000)}
window.__onRender=function(){if(window.__loading||!ME)return;clearTimeout(timer);timer=setTimeout(sync,900)};
fetch("/api/me").then(function(r){if(!r.ok){location.replace("/");throw 0}return r.json()}).then(function(me){ME=me;return post("/api/sync",{have:{}})}).then(function(j){
  if(j.empty&&ME.role!=="direction"){document.body.innerHTML='<div style="max-width:420px;margin:20vh auto;padding:20px;font:16px system-ui"><h2>Plateforme en préparation</h2><p>La direction doit se connecter une première fois pour initialiser la plateforme. Réessayez ensuite.</p><p><a href="/">Retour</a></p></div>';return}
  var st0={};Object.keys(j.parts).forEach(function(k){st0[k]=JSON.parse(j.parts[k]);last[k]=j.parts[k]});ver=j.versions;window.__STATE=st0;
  var l=document.createElement("link");l.rel="manifest";l.href="/manifest/"+ME.role+".webmanifest";document.head.appendChild(l);
  window.__ME=ME;if(j.empty&&ME.role==="direction")window.__BLANK=true;window.__start();setTimeout(sync,600);setInterval(function(){if(!document.hidden)sync()},8000);
  if("serviceWorker"in navigator)navigator.serviceWorker.register("/sw.js");
  var dp;window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();dp=e;var b=document.createElement("button");b.textContent="Installer l'application";b.className="primary";b.style.cssText="position:fixed;right:14px;bottom:calc(14px + env(safe-area-inset-bottom,0px));z-index:50";b.onclick=function(){dp.prompt();b.remove()};document.body.appendChild(b)});
}).catch(function(){});
})();
</script>'''
# exposer S et démarrer après le chargement
rep('render(false);\n})();\n</script>','window.__K=function(){return S};window.__rerender=function(){render(true)};window.__start=function(){render(false)};\n})();\n</script>'+boot)
sys.path.insert(0,os.path.join(os.path.dirname(__file__),"source"));import blank_patch;s=blank_patch.apply(s)
open(os.path.join(out,"app.html"),"w",encoding="utf-8").write(s)
# 5. Icônes
ic=dict(re.findall(r"^ (\w+):'(<path.*?|<rect.*?|<circle.*?)',?\s*$",open(src,encoding="utf-8").read().split("var ICONS={")[1].split("\n};")[0],re.M))
ap=dict(re.findall(r'(\w+):"(\w+)"',re.search(r"var APPICON=\{(.*?)\}",s).group(1)))
roles={"voyageurs":"voyageurs","direction":"direction","compta":"compta","magasin":"magasin","garage":"garage","guichet":"guichet","bagagiste":"guichet","controleur":"controleur","chauffeur":"chauffeur","logistique":"logistique","rh":"rh","secretariat":"secretariat","pompiste":"pompiste","securite":"securite"}
os.makedirs(os.path.join(out,"icons"),exist_ok=True)
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch()
    for role,app in roles.items():
        g=ic.get(ap.get(app,"grid"),ic["grid"])
        svg=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="512" height="512"><rect width="24" height="24" fill="#0C2244"/><rect x="0" y="21.4" width="24" height="2.6" fill="#C9A24A"/><g transform="translate(4.8 3.6) scale(.6)" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">{g}</g></svg>'
        for sz in (192,512):
            pg=b.new_page(viewport={"width":sz,"height":sz});pg.set_content(f'<body style="margin:0">{svg.replace("width=\"512\" height=\"512\"",f"width=\"{sz}\" height=\"{sz}\"")}</body>');pg.screenshot(path=os.path.join(out,"icons",f"{role}-{sz}.png"));pg.close()
    og=f'<body style="margin:0;width:1200px;height:630px;background:linear-gradient(160deg,#0C2244,#153160);color:#fff;font-family:Inter,system-ui,sans-serif;display:flex;align-items:center;gap:50px;padding:0 90px;box-sizing:border-box;border-bottom:14px solid #C9A24A"><div style="width:230px;height:230px;background:#0C2244;border:6px solid #C9A24A;border-radius:44px;display:grid;place-items:center"><svg viewBox="0 0 24 24" width="150" height="150" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">{ic.get("bus","")}</svg></div><div><div style="font-size:76px;font-weight:800;letter-spacing:2px">SMTL VOYAGEURS</div><div style="font-size:38px;color:#C8CED9;margin-top:14px">Réservez votre billet de bus en ligne</div><div style="font-size:30px;color:#C9A24A;margin-top:22px">Bamako · Ségou · Sikasso · Mopti</div></div></body>'
    pg=b.new_page(viewport={"width":1200,"height":630});pg.set_content(og);pg.screenshot(path=os.path.join(out,"icons","voyageurs-og.png"));pg.close()
    b.close()
print("build ok")
