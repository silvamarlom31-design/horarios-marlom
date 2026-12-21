import {initializeApp} from 'firebase/app';
import {getAuth,signInWithEmailAndPassword,signOut,onAuthStateChanged,createUserWithEmailAndPassword,updatePassword,EmailAuthProvider,reauthenticateWithCredential,connectAuthEmulator} from 'firebase/auth';
import {getFirestore,doc,collection,query,where,onSnapshot,getDoc,runTransaction,writeBatch,Timestamp,connectFirestoreEmulator} from 'firebase/firestore';
import {firebaseConfig,ADMIN_USER,MAIL_DOMAIN} from './firebase-config.js';
import BLOCKS_SEED from './blocks-seed.json';

const EMU=location.search.includes('emu');
const cfg=EMU?{apiKey:'x',authDomain:'x',projectId:'demo-horarios',appId:'x'}:firebaseConfig;
const HOURS=[5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20],CAP=3,NAMES=['Seg','Ter','Qua','Qui','Sex','Sáb'];
const $=s=>document.querySelector(s);
const pad=n=>String(n).padStart(2,'0');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function toast(t){const e=$('#toast');e.textContent=t;e.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(()=>e.classList.remove('on'),3200)}

if(!EMU&&cfg.apiKey==='COLE_AQUI'){document.body.innerHTML='<main><p>Falta configurar o Firebase (src/firebase-config.js).</p></main>';throw new Error('sem config')}
const fapp=initializeApp(cfg),auth=getAuth(fapp),db=getFirestore(fapp);
if(EMU){connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});connectFirestoreEmulator(db,'127.0.0.1',8080)}

const userKey=u=>u.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9._-]/g,'');
const mail=(u,v)=>userKey(u)+(v?'.v'+v:'')+'@'+MAIL_DOMAIN;
const ADMIN_MAIL=mail(ADMIN_USER,0);

// ---------- estado ----------
let uid=null,isOwner=false,unsubs=[],ready=false;
let students={},grade={counts:{}},blocks={},slots={},cancels={},reps={},wallet={},logins={},myDoc=undefined;
let week=0,selDay=null,busy=false,adm=false,draft=null,created=null,opened={},pwOpen=false;

// ---------- datas ----------
function monday(off){const d=new Date();d.setHours(0,0,0,0);const w=d.getDay();d.setDate(d.getDate()+(w===0?1:w===6?2:1-w)+off*7);return d}
const dstr=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const startOf=(d,h)=>{const x=new Date(d);x.setHours(h,0,0,0);return x};
const days=w=>{const m=monday(w);return [0,1,2,3,4,5].map(i=>{const d=new Date(m);d.setDate(m.getDate()+i);return d})};
function wk(date){const d=new Date(date+'T00:00');const w=d.getDay();d.setDate(d.getDate()+(w===0?-6:1-w));return dstr(d)}
const blk=(date,h,wd)=>!!(blocks[date+'_'+h]||blocks['w'+wd+'_'+h]);
const fixedN=(wd,h)=>(grade.counts||{})[wd+'_'+h]||0;
const tsMs=t=>t&&t.toMillis?t.toMillis():+t;

// ocupação: o aluno só enxerga números; o treinador enxerga os nomes
function count(date,h,wd){
  if(isOwner)return occNames(date,h,wd).length;
  const s=slots[date+'_'+h]||{c:0,r:0};return Math.max(0,fixedN(wd,h)-s.c+s.r);
}
function occNames(date,h,wd){
  const o=[];
  Object.keys(students).forEach(k=>{if((students[k].fixed||[]).includes(wd+'_'+h)&&!cancels[k+'_'+date+'_'+h])o.push(k)});
  Object.values(reps).forEach(r=>{if(r.date===date&&r.h===h)o.push(r.sid)});
  return o;
}
const credits=date=>{const w=wallet[uid+'_'+wk(date)];return w?w.e-w.u:0};

// ---------- ações do aluno ----------
async function cancelFixed(date,h,wd){
  if(busy)return;busy=true;render();
  try{
    const start=startOf(new Date(date+'T00:00'),h);
    if(start-new Date()<3600000){toast('Só dá para desmarcar até 1 hora antes.')}
    else{
      const id=date+'_'+h,cid=uid+'_'+id,w=wk(date);
      await runTransaction(db,async tx=>{
        const [sl,wl,c]=await Promise.all([tx.get(doc(db,'slots',id)),tx.get(doc(db,'wallet',uid+'_'+w)),tx.get(doc(db,'cancels',cid))]);
        if(c.exists())throw new Error('dup');
        const s=sl.exists()?sl.data():{c:0,r:0},wv=wl.exists()?wl.data():{e:0,u:0};
        tx.set(doc(db,'slots',id),{date,h,wd,c:s.c+1,r:s.r});
        tx.set(doc(db,'cancels',cid),{sid:uid,date,h,wd,wk:w,at:Timestamp.fromDate(start)});
        tx.set(doc(db,'wallet',uid+'_'+w),{uid,wk:w,e:wv.e+1,u:wv.u,last:cid});
      });
      toast('Aula desmarcada. Você ganhou uma reposição.');
    }
  }catch(e){toast('Não foi possível agora. Tente de novo.')}
  busy=false;render();
}
async function cancelRep(date,h,wd){
  if(busy)return;busy=true;render();
  try{
    if(startOf(new Date(date+'T00:00'),h)-new Date()<3600000){toast('Só dá para desmarcar até 1 hora antes.')}
    else{
      const id=date+'_'+h,rid=uid+'_'+id,w=wk(date);
      await runTransaction(db,async tx=>{
        const [sl,wl,r]=await Promise.all([tx.get(doc(db,'slots',id)),tx.get(doc(db,'wallet',uid+'_'+w)),tx.get(doc(db,'reps',rid))]);
        if(!r.exists())throw new Error('nada');
        const s=sl.data(),wv=wl.data();
        tx.set(doc(db,'slots',id),{date,h,wd,c:s.c,r:s.r-1});
        tx.delete(doc(db,'reps',rid));
        tx.set(doc(db,'wallet',uid+'_'+w),{uid,wk:w,e:wv.e,u:wv.u-1,last:rid});
      });
      toast('Reposição desmarcada. Ela voltou para você.');
    }
  }catch(e){toast('Não foi possível agora. Tente de novo.')}
  busy=false;render();
}
async function book(date,h,wd){
  if(busy)return;busy=true;render();
  try{
    const d=new Date(date+'T00:00'),start=startOf(d,h),id=date+'_'+h,rid=uid+'_'+id,w=wk(date);
    let msg='Reposição marcada!';
    await runTransaction(db,async tx=>{
      const [sl,wl,r,b1,b2]=await Promise.all([tx.get(doc(db,'slots',id)),tx.get(doc(db,'wallet',uid+'_'+w)),tx.get(doc(db,'reps',rid)),tx.get(doc(db,'blocks',id)),tx.get(doc(db,'blocks','w'+wd+'_'+h))]);
      const s=sl.exists()?sl.data():{c:0,r:0},wv=wl.exists()?wl.data():{e:0,u:0};
      if(start<=new Date()){msg='Esse horário já passou.';return}
      if(b1.exists()||b2.exists()){msg='Esse horário está ocupado.';return}
      if(wv.e-wv.u<1){msg='Você não tem reposição disponível nesta semana.';return}
      if(r.exists()){msg='Você já está neste horário.';return}
      if(fixedN(wd,h)-s.c+s.r>=CAP){msg='Esse horário acabou de lotar.';return}
      tx.set(doc(db,'slots',id),{date,h,wd,c:s.c,r:s.r+1});
      tx.set(doc(db,'reps',rid),{sid:uid,date,h,wd,wk:w,at:Timestamp.fromDate(start)});
      tx.set(doc(db,'wallet',uid+'_'+w),{uid,wk:w,e:wv.e,u:wv.u+1,last:rid});
    });
    toast(msg);
  }catch(e){toast('Não foi possível agora. Tente de novo.')}
  busy=false;render();
}

// ---------- ações do treinador ----------
function countsOf(map){const c={};Object.values(map).forEach(s=>(s.fixed||[]).forEach(f=>c[f]=(c[f]||0)+1));return c}
async function saveStudent(){
  const d=draft;d.name=$('#nm').value.trim();
  if(!d.name){toast('Digite o nome do aluno.');return}
  try{
    if(d.id){
      const next={...students,[d.id]:{...students[d.id],name:d.name,fixed:d.fixed}};
      const b=writeBatch(db);b.update(doc(db,'students',d.id),{name:d.name,fixed:d.fixed});b.set(doc(db,'grade','fixed'),{counts:countsOf(next)});await b.commit();
      toast('Aluno salvo.');
    }else{
      const user=userKey($('#us').value),pw=$('#pw').value;
      if(user.length<3){toast('Usuário: pelo menos 3 letras ou números.');return}
      if(pw.length<6){toast('A senha precisa de pelo menos 6 caracteres.');return}
      if(user===userKey(ADMIN_USER)){toast('Esse usuário não pode ser usado.');return}
      if((await getDoc(doc(db,'logins',user))).exists()){toast('Já existe um aluno com esse usuário.');return}
      const nu=await createAccount(mail(user,0),pw);
      const next={...students,[nu]:{name:d.name,fixed:d.fixed}};
      const b=writeBatch(db);
      b.set(doc(db,'students',nu),{name:d.name,username:user,v:0,fixed:d.fixed});
      b.set(doc(db,'logins',user),{v:0});
      b.set(doc(db,'grade','fixed'),{counts:countsOf(next)});
      await b.commit();
      created={name:d.name,user,pw};toast('Aluno cadastrado.');
    }
    draft=null;
  }catch(e){toast(e.code==='auth/email-already-in-use'?'Esse usuário já existe no sistema.':'Não foi possível salvar.')}
  render();
}
async function createAccount(email,pw){ // segunda conexão, para o treinador continuar logado
  const sec=initializeApp(cfg,'sec'+Date.now()),sa=getAuth(sec);
  if(EMU)connectAuthEmulator(sa,'http://127.0.0.1:9099',{disableWarnings:true});
  try{const c=await createUserWithEmailAndPassword(sa,email,pw);return c.user.uid}finally{try{await signOut(sa)}catch(e){}}
}
async function resetPassword(id){
  const s=students[id],pw=prompt('Nova senha para '+s.name+' (mínimo 6 caracteres):');
  if(!pw)return;if(pw.length<6){toast('A senha precisa de pelo menos 6 caracteres.');return}
  try{
    const v=(s.v||0)+1,nu=await createAccount(mail(s.username,v),pw),next={...students};delete next[id];next[nu]={...s,v};
    const b=writeBatch(db);b.set(doc(db,'students',nu),{name:s.name,username:s.username,v,fixed:s.fixed||[]});b.delete(doc(db,'students',id));
    b.set(doc(db,'logins',s.username),{v});b.set(doc(db,'grade','fixed'),{counts:countsOf(next)});await b.commit();
    created={name:s.name,user:s.username,pw};toast('Senha redefinida.');
  }catch(e){toast('Não foi possível redefinir.')}
  render();
}
async function deleteStudent(id){
  try{const next={...students};delete next[id];const b=writeBatch(db);b.delete(doc(db,'students',id));b.set(doc(db,'grade','fixed'),{counts:countsOf(next)});await b.commit();toast('Aluno excluído.')}catch(e){toast('Não foi possível excluir.')}
}
async function toggleBlock(id){
  try{if(blocks[id])await writeBatch(db).delete(doc(db,'blocks',id)).commit();else await writeBatch(db).set(doc(db,'blocks',id),{on:true}).commit()}catch(e){toast('Não foi possível agora.')}
}
async function importBlocks(){
  try{const b=writeBatch(db);BLOCKS_SEED.forEach(id=>b.set(doc(db,'blocks',id),{on:true}));await b.commit();toast('Horários ocupados importados.')}catch(e){toast('Não foi possível importar.')}
}

// ---------- telas ----------
function dayTabs(ds){
  return '<div class="nav"><button id="prev" '+(week<=0?'disabled':'')+'>‹ Semana</button><span class="mut">'+pad(ds[0].getDate())+'/'+pad(ds[0].getMonth()+1)+' a '+pad(ds[5].getDate())+'/'+pad(ds[5].getMonth()+1)+'</span><button id="next" '+(week>=3?'disabled':'')+'>Semana ›</button></div><div class="tabs">'+ds.map((d,i)=>`<button class="tab ${i===selDay?'on':''}" data-d="${i}">${NAMES[i]}<small>${pad(d.getDate())}/${pad(d.getMonth()+1)}</small></button>`).join('')+'</div>';
}
function account(){
  return '<details class="names" style="margin-top:22px" '+(pwOpen?'open':'')+' id="acc"><summary>Minha conta</summary><div class="card"><div class="mut">Trocar senha</div><input id="op" type="password" placeholder="Senha atual" autocomplete="current-password"><input id="np" type="password" placeholder="Nova senha (mín. 6)" autocomplete="new-password"><div class="row"><button class="b" id="chpw">Trocar senha</button><button class="b gh" id="out">Sair</button></div></div></details>';
}
function render(){
  if(!ready)return;
  const ds=days(week),now=new Date();
  if(selDay===null||selDay>5){const t=new Date();t.setHours(0,0,0,0);const i=ds.findIndex(d=>+d===+t);selDay=i>=0?i:0}
  if(!isOwner&&myDoc===undefined){$('#app').innerHTML='';return}
  if(!isOwner&&!myDoc){$('#app').innerHTML='<div class="card">Seu acesso ainda não foi liberado ou foi trocado. Fale com o seu treinador.</div><button class="b gh" id="out">Sair</button>';bind();return}
  let h='';
  if(isOwner){
    h+='<div class="tabs"><button class="tab '+(!adm?'on':'')+'" data-v="grade">Quadro</button><button class="tab '+(adm?'on':'')+'" data-v="adm">Alunos</button></div>';
    if(adm)h+=admin();
  }
  if(!adm){
    if(!isOwner){
      const mine=[];
      days(0).concat(days(1),days(2),days(3)).forEach(d=>{const date=dstr(d),wd=(d.getDay()+6)%7+1;
        (myDoc.fixed||[]).forEach(f=>{const [w,hh]=f.split('_').map(Number);if(w===wd&&startOf(d,hh)>now&&!cancels[uid+'_'+date+'_'+hh])mine.push({d,date,h:hh,wd,rep:false})});
        Object.values(reps).forEach(r=>{if(r.date===date&&startOf(d,r.h)>now)mine.push({d,date,h:r.h,wd,rep:true})});
      });
      mine.sort((a,b)=>startOf(a.d,a.h)-startOf(b.d,b.h));
      h+='<h2>Minhas aulas</h2><div class="mut">Reposições na semana de '+pad(ds[0].getDate())+'/'+pad(ds[0].getMonth()+1)+': <b>'+Math.max(0,credits(dstr(ds[0])))+'</b></div><div style="height:8px"></div>';
      if(!mine.length)h+='<div class="card mut">Nenhuma aula marcada nas próximas semanas.</div>';
      mine.slice(0,12).forEach(m=>{
        const can=startOf(m.d,m.h)-now>=3600000&&!busy;
        h+=`<div class="card row"><div><div class="hr">${NAMES[(m.d.getDay()+6)%7]} ${pad(m.d.getDate())}/${pad(m.d.getMonth()+1)} · ${pad(m.h)}:00</div><div class="mut">${m.rep?'Reposição':'Horário fixo'}</div></div><button class="b out" ${can?'':'disabled'} data-a="${m.rep?'crep':'cfix'}" data-date="${m.date}" data-h="${m.h}" data-wd="${m.wd}">Desmarcar</button></div>`;
      });
    }
    h+='<h2>'+(isOwner?'Quadro da semana':'Marcar reposição')+'</h2>'+dayTabs(ds);
    const d=ds[selDay],date=dstr(d),wd=selDay+1,cr=isOwner?0:credits(date);
    (selDay===5?[7,8,9,10,11]:HOURS).forEach(hh=>{
      const n=count(date,hh,wd),bl=blk(date,hh,wd),left=CAP-n,past=startOf(d,hh)<=now;
      const inn=!isOwner&&(((myDoc.fixed||[]).includes(wd+'_'+hh)&&!cancels[uid+'_'+date+'_'+hh])||!!reps[uid+'_'+date+'_'+hh]);
      let btn='';
      if(inn)btn='<span class="mut">Você</span>';
      else if(past)btn='<span class="mut">Encerrado</span>';
      else if(bl)btn='<span class="full">Ocupado</span>';else if(left<=0)btn='<span class="full">Lotado</span>';
      else if(!isOwner)btn=`<button class="b" ${busy||cr<1?'disabled':''} data-a="rep" data-date="${date}" data-h="${hh}" data-wd="${wd}">Repor</button>`;
      let names='';
      if(isOwner&&n){const o=occNames(date,hh,wd);names='<details class="names" data-k="'+date+'_'+hh+'" '+(opened[date+'_'+hh]?'open':'')+'><summary>'+n+(n===1?' aluno':' alunos')+' · ver nomes</summary>'+o.map(k=>'<div class="nm">'+esc((students[k]||{}).name||'?')+(((students[k]||{}).fixed||[]).includes(wd+'_'+hh)?'':' <span class="mut">(reposição)</span>')+'</div>').join('')+'</details>'}
      const ctl=isOwner&&!past?'<div class="row" style="margin-top:8px"><button class="b gh" data-bl="'+date+'_'+hh+'">'+(blocks[date+'_'+hh]?'Liberar este dia':'Ocupado neste dia')+'</button><button class="b gh" data-bl="w'+wd+'_'+hh+'">'+(blocks['w'+wd+'_'+hh]?'Liberar sempre':'Ocupado sempre')+'</button></div>':'';
      h+=`<div class="card"><div class="row"><div><div class="hr">${pad(hh)}:00</div><div class="mut">${past||bl?'':left+(left===1?' vaga':' vagas')}</div></div>${btn}</div>${names}${ctl}</div>`;
    });
  }
  h+=account();
  $('#app').innerHTML=h;
  bind();
}
function admin(){
  const d=draft||(draft={name:'',fixed:[]});
  let h='';
  if(created)h+=`<div class="card" style="border-color:var(--ac)"><div class="hr">Acesso de ${esc(created.name)}</div><div class="mut" style="margin:4px 0 8px">Envie esta mensagem ao aluno (guarde: a senha não aparece de novo).</div><div class="nm" id="msg" style="user-select:all">Oi! Seu acesso aos horários de treino:\n${esc(location.origin+location.pathname)}\nUsuário: ${esc(created.user)}\nSenha: ${esc(created.pw)}</div><div class="row" style="margin-top:8px"><button class="b" id="cpy">Copiar mensagem</button><button class="b gh" id="cls">Fechar</button></div></div>`;
  h+='<h2>'+(d.id?'Editar aluno':'Novo aluno')+'</h2><div class="card">';
  h+=`<input id="nm" placeholder="Nome do aluno" value="${esc(d.name)}">`;
  if(!d.id)h+=`<input id="us" placeholder="Usuário de login (ex.: maria)" autocapitalize="none" autocomplete="off" value="${esc(d.user||'')}"><input id="pw" placeholder="Senha (mín. 6)" autocomplete="off" value="${esc(d.pw||'')}">`;
  else h+=`<div class="mut">Usuário: <b>${esc(d.user)}</b></div>`;
  h+='<div class="mut" style="margin-top:6px">Horários fixos</div><div class="chips">'+d.fixed.map(f=>{const [w,hh]=f.split('_');return `<span class="chip" data-rm="${f}">${NAMES[w-1]} ${pad(hh)}:00 ✕</span>`}).join('')+'</div>';
  h+=`<div class="two"><select id="fd">${NAMES.map((n,i)=>`<option value="${i+1}">${n}</option>`).join('')}</select><select id="fh">${HOURS.map(x=>`<option value="${x}">${pad(x)}:00</option>`).join('')}</select><button class="b gh" id="addf">+</button></div>`;
  h+='<div class="row" style="margin-top:10px"><button class="b" id="sv">Salvar aluno</button>'+(d.id?'<button class="b gh" id="nw">Cancelar</button>':'')+'</div></div><h2>Alunos cadastrados</h2>';
  const ks=Object.keys(students).sort((a,b)=>students[a].name.localeCompare(students[b].name));
  if(!ks.length)h+='<div class="card mut">Nenhum aluno ainda.</div>';
  ks.forEach(k=>{const s=students[k];h+=`<div class="card"><div class="hr">${esc(s.name)}</div><div class="mut">${(s.fixed||[]).map(f=>{const [w,hh]=f.split('_');return NAMES[w-1]+' '+pad(hh)+'h'}).join(', ')||'Sem horário'} · usuário: ${esc(s.username||'')}</div><div class="row" style="margin-top:8px;flex-wrap:wrap"><button class="b gh" data-ed="${k}">Editar</button><button class="b gh" data-rs="${k}">Nova senha</button><button class="b out" data-del="${k}">Excluir</button></div></div>`});
  if(!Object.keys(blocks).length)h+='<h2>Primeira vez</h2><div class="card"><div class="mut">Importar os horários ocupados do sistema antigo (seg 5–13h, qua/sex 13–20h, sáb 7–11h).</div><button class="b" id="impb" style="margin-top:8px">Importar horários ocupados</button></div>';
  return h;
}
function bind(){
  const A=$('#app');
  A.querySelectorAll('[data-v]').forEach(e=>e.onclick=()=>{adm=e.dataset.v==='adm';render()});
  A.querySelectorAll('[data-d]').forEach(e=>e.onclick=()=>{selDay=+e.dataset.d;render()});
  A.querySelectorAll('[data-a]').forEach(e=>e.onclick=()=>{const a=e.dataset.a,x=e.dataset.date,hh=+e.dataset.h,wd=+e.dataset.wd;
    if(a==='cfix')cancelFixed(x,hh,wd);else if(a==='crep')cancelRep(x,hh,wd);else book(x,hh,wd)});
  A.querySelectorAll('details[data-k]').forEach(e=>e.ontoggle=()=>{opened[e.dataset.k]=e.open});
  A.querySelectorAll('[data-bl]').forEach(e=>e.onclick=()=>toggleBlock(e.dataset.bl));
  const p=$('#prev'),n=$('#next');if(p){p.onclick=()=>{week--;selDay=null;render()};n.onclick=()=>{week++;selDay=null;render()}}
  const out=$('#out');if(out)out.onclick=()=>signOut(auth);
  const acc=$('#acc');if(acc)acc.ontoggle=()=>{pwOpen=acc.open};
  const cp=$('#chpw');if(cp)cp.onclick=async()=>{
    const op=$('#op').value,np=$('#np').value;if(np.length<6){toast('A nova senha precisa de pelo menos 6 caracteres.');return}
    try{await reauthenticateWithCredential(auth.currentUser,EmailAuthProvider.credential(auth.currentUser.email,op));await updatePassword(auth.currentUser,np);$('#op').value='';$('#np').value='';toast('Senha trocada.')}catch(e){toast('Senha atual incorreta ou erro. Tente de novo.')}};
  if(!adm)return;
  const keep=()=>{draft.name=$('#nm').value;if($('#us')){draft.user=$('#us').value;draft.pw=$('#pw').value}};
  A.querySelectorAll('[data-rm]').forEach(e=>e.onclick=()=>{keep();draft.fixed=draft.fixed.filter(f=>f!==e.dataset.rm);render()});
  $('#addf').onclick=()=>{keep();const f=$('#fd').value+'_'+$('#fh').value;if(!draft.fixed.includes(f))draft.fixed.push(f);render()};
  $('#sv').onclick=saveStudent;
  const nw=$('#nw');if(nw)nw.onclick=()=>{draft=null;render()};
  const cpy=$('#cpy');if(cpy)cpy.onclick=async()=>{try{await navigator.clipboard.writeText($('#msg').innerText);toast('Mensagem copiada.')}catch(e){toast('Toque e segure o texto para copiar.')}};
  const cls=$('#cls');if(cls)cls.onclick=()=>{created=null;render()};
  const ib=$('#impb');if(ib)ib.onclick=importBlocks;
  A.querySelectorAll('[data-ed]').forEach(e=>e.onclick=()=>{const s=students[e.dataset.ed];draft={id:e.dataset.ed,name:s.name,user:s.username,fixed:[...(s.fixed||[])]};render();scrollTo(0,0)});
  A.querySelectorAll('[data-rs]').forEach(e=>e.onclick=()=>resetPassword(e.dataset.rs));
  A.querySelectorAll('[data-del]').forEach(e=>e.onclick=()=>{if(e.dataset.arm!=='1'){e.dataset.arm='1';e.textContent='Toque de novo para excluir';return}deleteStudent(e.dataset.del)});
}

// ---------- dados em tempo real ----------
function listen(ref,fn,single){
  unsubs.push(onSnapshot(ref,s=>{if(single)fn(s);else{const o={};s.docs.forEach(d=>o[d.id]=d.data());fn(o)}ready=true;clearTimeout(timer);render()},e=>{console.error(e);$('#who').textContent='Erro ao carregar. Tente sair e entrar de novo.'}));
}
let timer;
function start(user){
  isOwner=user.email===ADMIN_MAIL;uid=user.uid;ready=false;
  $('#login').hidden=true;$('#app').hidden=false;
  $('#who').textContent=isOwner?'Visão do treinador.':'Desmarque uma aula com 1 hora de antecedência e reponha em outro horário com vaga, na mesma semana. Toda segunda-feira a tabela volta ao normal.';
  timer=setTimeout(()=>{$('#who').textContent='Não foi possível carregar ainda. Verifique sua conexão.'},10000);
  listen(collection(db,'blocks'),o=>blocks=o);
  if(isOwner){
    listen(collection(db,'students'),o=>students=o);listen(collection(db,'cancels'),o=>cancels=o);listen(collection(db,'reps'),o=>reps=o);
  }else{
    listen(doc(db,'students',uid),s=>myDoc=s.exists()?s.data():null,true);
    listen(doc(db,'grade','fixed'),s=>grade=s.exists()?s.data():{counts:{}},true);
    listen(query(collection(db,'slots'),where('date','>=',dstr(monday(0)))),o=>slots=o);
    listen(query(collection(db,'cancels'),where('sid','==',uid)),o=>cancels=o);
    listen(query(collection(db,'reps'),where('sid','==',uid)),o=>reps=o);
    listen(query(collection(db,'wallet'),where('uid','==',uid)),o=>wallet=o);
  }
}
function stop(){
  unsubs.forEach(u=>u());unsubs=[];ready=false;uid=null;isOwner=false;myDoc=undefined;
  students={};grade={counts:{}};blocks={};slots={};cancels={};reps={};wallet={};draft=null;created=null;adm=false;week=0;selDay=null;
  $('#app').hidden=true;$('#app').innerHTML='';$('#login').hidden=false;$('#who').textContent='Entre com o usuário e a senha que o seu treinador enviou.';
}
onAuthStateChanged(auth,u=>{stop();if(u)start(u)});

$('#login').onsubmit=async ev=>{
  ev.preventDefault();const u=userKey($('#lu').value),pw=$('#lp').value,btn=$('#lgo');
  if(!u||!pw){toast('Digite usuário e senha.');return}
  btn.disabled=true;
  try{
    let v=0;
    if(u!==userKey(ADMIN_USER)){const l=await getDoc(doc(db,'logins',u));if(l.exists())v=l.data().v||0}
    await signInWithEmailAndPassword(auth,mail(u,v),pw);
  }catch(e){toast(['auth/invalid-credential','auth/wrong-password','auth/user-not-found','auth/invalid-email'].includes(e.code)?'Usuário ou senha incorretos.':e.code==='auth/too-many-requests'?'Muitas tentativas. Aguarde alguns minutos.':'Não foi possível entrar. Verifique a conexão.')}
  btn.disabled=false;
};
if('serviceWorker' in navigator&&!EMU)navigator.serviceWorker.register('sw.js').catch(()=>{});
