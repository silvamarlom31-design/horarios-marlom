import {createClient} from '@supabase/supabase-js';
import {SUPABASE_URL,SUPABASE_KEY,ADMIN_USER,MAIL_DOMAIN} from './config.js';

const sb=createClient(SUPABASE_URL,SUPABASE_KEY);
const HOURS=[5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20],CAP=3,NAMES=['Seg','Ter','Qua','Qui','Sex','Sáb'];
const $=s=>document.querySelector(s);
const pad=n=>String(n).padStart(2,'0');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function toast(t){const e=$('#toast');e.textContent=t;e.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(()=>e.classList.remove('on'),3200)}
const userKey=u=>String(u||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9._-]/g,'');
const mail=u=>userKey(u)+'@'+MAIL_DOMAIN;

// ---------- estado ----------
let uid=null,isOwner=false,ready=false,loadedFor=null,poll=null;
let students={},blocks={},cancels={},reps={},board={},caps={},myDoc=undefined;
let week=0,selDay=null,busy=false,adm=false,draft=null,created=null,opened={},pwOpen=false;

// ---------- datas ----------
function monday(off){const d=new Date();d.setHours(0,0,0,0);const w=d.getDay();d.setDate(d.getDate()+(w===0?1:w===6?2:1-w)+off*7);return d}
const dstr=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const startOf=(d,h)=>{const x=new Date(d);x.setHours(h,0,0,0);return x};
const days=w=>{const m=monday(w);return [0,1,2,3,4,5].map(i=>{const d=new Date(m);d.setDate(m.getDate()+i);return d})};
function wk(date){const d=new Date(date+'T00:00');const w=d.getDay();d.setDate(d.getDate()+(w===0?-6:1-w));return dstr(d)}
const key=(date,h)=>date+'_'+h;
const blk=(date,h,wd)=>isOwner?!!(blocks[key(date,h)]||blocks['w'+wd+'_'+h]):!!(board[key(date,h)]||{}).blocked;

// Treinador: ocupação por nomes. Aluno: só números vindos do quadro do servidor.
function occNames(date,h,wd){
  const o=[];
  Object.keys(students).forEach(k=>{if((students[k].fixed||[]).includes(wd+'_'+h)&&!cancels[k+'_'+date+'_'+h])o.push(k)});
  Object.values(reps).forEach(r=>{if(r.date===date&&r.hour===h)o.push(r.student_id)});
  return o;
}
const capOf=(date,h)=>isOwner?(caps[h]||CAP):((board[key(date,h)]||{}).cap||CAP);
const count=(date,h,wd)=>isOwner?occNames(date,h,wd).length:((board[key(date,h)]||{}).used||0);
function credits(date){const k=wk(date);
  return Object.values(cancels).filter(c=>wk(c.date)===k).length-Object.values(reps).filter(r=>wk(r.date)===k).length;
}

// ---------- carregar dados ----------
async function load(){
  if(!uid)return;
  const who=uid;
  try{
    if(isOwner){
      const [s,c,r,b,hc]=await Promise.all([sb.from('students').select('*'),sb.from('cancels').select('*'),sb.from('reps').select('*'),sb.from('blocks').select('id'),sb.from('hour_caps').select('*')]);
      if(who!==uid)return;
      const e=s.error||c.error||r.error||b.error||hc.error;if(e)throw e;
      caps={};hc.data.forEach(x=>caps[x.hour]=x.cap);
      students={};s.data.forEach(x=>students[x.id]=x);
      cancels={};c.data.forEach(x=>cancels[x.student_id+'_'+x.date+'_'+x.hour]=x);
      reps={};r.data.forEach(x=>reps[x.student_id+'_'+x.date+'_'+x.hour]=x);
      blocks={};b.data.forEach(x=>blocks[x.id]=true);
    }else{
      const from=dstr(monday(0));
      const [m,c,r,bd]=await Promise.all([
        sb.from('students').select('*').eq('id',uid).maybeSingle(),
        sb.from('cancels').select('*').gte('date',from),sb.from('reps').select('*').gte('date',from),
        sb.rpc('board',{p_monday:dstr(monday(week))})]);
      if(who!==uid)return;
      if(m.error||c.error||r.error)throw (m.error||c.error||r.error);
      myDoc=m.data||null;
      cancels={};c.data.forEach(x=>cancels[uid+'_'+x.date+'_'+x.hour]=x);
      reps={};r.data.forEach(x=>reps[uid+'_'+x.date+'_'+x.hour]=x);
      if(!bd.error){board={};bd.data.forEach(x=>board[key(x.slot_date,x.slot_hour)]=x)}
    }
    ready=true;$('#who').textContent=whoText();
  }catch(e){console.error(e);if(!ready)$('#who').textContent='Não foi possível carregar. Verifique a conexão.'}
  render();
}
const whoText=()=>isOwner?'Visão do treinador.':'Desmarque uma aula com 1 hora de antecedência e reponha em outro horário com vaga, na mesma semana. Toda segunda-feira a tabela volta ao normal.';
async function rpc(name,args,okMsg){
  if(busy)return;busy=true;render();
  try{const {error}=await sb.rpc(name,args);if(error)toast(error.message&&error.message.length<120?error.message:'Não foi possível agora. Tente de novo.');else toast(okMsg)}
  catch(e){toast('Não foi possível agora. Tente de novo.')}
  busy=false;await load();
}
const cancelFixed=(date,h)=>rpc('cancel_fixed',{p_date:date,p_hour:h},'Aula desmarcada. Você ganhou uma reposição.');
const cancelRep=(date,h)=>rpc('cancel_rep',{p_date:date,p_hour:h},'Reposição desmarcada. Ela voltou para você.');
const book=(date,h)=>rpc('book_rep',{p_date:date,p_hour:h},'Reposição marcada!');

// ---------- ações do treinador ----------
async function adminCall(body){
  const {data,error}=await sb.functions.invoke('admin-users',{body});
  if(error){let m='Não foi possível agora.';try{const j=await error.context.json();if(j&&j.error)m=j.error}catch(e){}throw new Error(m)}
  return data;
}
async function saveStudent(){
  const d=draft;d.name=$('#nm').value.trim();d.nr=$('#nr').checked;
  if(!d.name){toast('Digite o nome do aluno.');return}
  const btn=$('#sv');btn.disabled=true;
  try{
    if(d.id){
      const {error}=await sb.from('students').update({name:d.name,fixed:d.fixed,no_rep_hours:d.nr?[5,6]:[]}).eq('id',d.id);if(error)throw error;
      toast('Aluno salvo.');
    }else{
      const user=userKey($('#us').value),pw=$('#pw').value;
      const c=await adminCall({action:'create',name:d.name,username:user,password:pw,fixed:d.fixed});
      if(d.nr)await sb.from('students').update({no_rep_hours:[5,6]}).eq('id',c.id);
      created={name:d.name,user,pw};toast('Aluno cadastrado.');
    }
    draft=null;await load();
  }catch(e){toast(e.message&&e.message.length<120?e.message:'Não foi possível salvar.');btn.disabled=false}
}
async function resetPassword(id){
  const s=students[id],pw=prompt('Nova senha para '+s.name+' (mínimo 6 caracteres):');
  if(!pw)return;
  try{await adminCall({action:'reset',id,password:pw});created={name:s.name,user:s.username,pw};toast('Senha redefinida.')}catch(e){toast(e.message)}
  render();
}
async function deleteStudent(id){
  try{await adminCall({action:'delete',id});toast('Aluno excluído.');await load()}catch(e){toast(e.message)}
}
async function toggleBlock(id){
  try{const r=blocks[id]?await sb.from('blocks').delete().eq('id',id):await sb.from('blocks').insert({id});if(r.error)throw r.error;await load()}catch(e){toast('Não foi possível agora.')}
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
        Object.values(reps).forEach(r=>{if(r.date===date&&startOf(d,r.hour)>now)mine.push({d,date,h:r.hour,wd,rep:true})});
      });
      mine.sort((a,b)=>startOf(a.d,a.h)-startOf(b.d,b.h));
      h+='<h2>Minhas aulas</h2><div class="mut">Reposições na semana de '+pad(ds[0].getDate())+'/'+pad(ds[0].getMonth()+1)+': <b>'+Math.max(0,credits(dstr(ds[0])))+'</b></div><div style="height:8px"></div>';
      if(!mine.length)h+='<div class="card mut">Nenhuma aula marcada nas próximas semanas.</div>';
      mine.slice(0,12).forEach(m=>{
        const can=startOf(m.d,m.h)-now>=3600000&&!busy;
        h+=`<div class="card row"><div><div class="hr">${NAMES[(m.d.getDay()+6)%7]} ${pad(m.d.getDate())}/${pad(m.d.getMonth()+1)} · ${pad(m.h)}:00</div><div class="mut">${m.rep?'Reposição':'Horário fixo'}</div></div><button class="b out" ${can?'':'disabled'} data-a="${m.rep?'crep':'cfix'}" data-date="${m.date}" data-h="${m.h}">Desmarcar</button></div>`;
      });
    }
    h+='<h2>'+(isOwner?'Quadro da semana':'Marcar reposição')+'</h2>'+dayTabs(ds);
    const d=ds[selDay],date=dstr(d),wd=selDay+1,cr=isOwner?0:credits(date);
    (selDay===5?[7,8,9,10,11]:HOURS).forEach(hh=>{
      const n=count(date,hh,wd),bl=blk(date,hh,wd)||(!isOwner&&!!(board[key(date,hh)]||{}).restricted&&!(board[key(date,hh)]||{}).mine),left=capOf(date,hh)-n,past=startOf(d,hh)<=now;
      const inn=!isOwner&&!!(board[key(date,hh)]||{}).mine;
      let btn='';
      if(inn)btn='<span class="mut">Você</span>';
      else if(past)btn='<span class="mut">Encerrado</span>';
      else if(bl)btn='<span class="full">Ocupado</span>';else if(left<=0)btn='<span class="full">Lotado</span>';
      else if(!isOwner)btn=`<button class="b" ${busy||cr<1?'disabled':''} data-a="rep" data-date="${date}" data-h="${hh}">Repor</button>`;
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
  h+=`<label class="mut" style="display:flex;gap:8px;align-items:center;margin:8px 0"><input type="checkbox" id="nr" style="width:auto;margin:0" ${d.nr?'checked':''}> Não pode repor às 5h e 6h</label>`;
  h+='<div class="mut" style="margin-top:6px">Horários fixos</div><div class="chips">'+d.fixed.map(f=>{const [w,hh]=f.split('_');return `<span class="chip" data-rm="${f}">${NAMES[w-1]} ${pad(hh)}:00 ✕</span>`}).join('')+'</div>';
  h+=`<div class="two"><select id="fd">${NAMES.map((n,i)=>`<option value="${i+1}">${n}</option>`).join('')}</select><select id="fh">${HOURS.map(x=>`<option value="${x}">${pad(x)}:00</option>`).join('')}</select><button class="b gh" id="addf">+</button></div>`;
  h+='<div class="row" style="margin-top:10px"><button class="b" id="sv">Salvar aluno</button>'+(d.id?'<button class="b gh" id="nw">Cancelar</button>':'')+'</div></div><h2>Alunos cadastrados</h2>';
  const ks=Object.keys(students).sort((a,b)=>students[a].name.localeCompare(students[b].name));
  if(!ks.length)h+='<div class="card mut">Nenhum aluno ainda.</div>';
  ks.forEach(k=>{const s=students[k];h+=`<div class="card"><div class="hr">${esc(s.name)}</div><div class="mut">${(s.fixed||[]).map(f=>{const [w,hh]=f.split('_');return NAMES[w-1]+' '+pad(hh)+'h'}).join(', ')||'Sem horário'} · usuário: ${esc(s.username||'')}${(s.no_rep_hours||[]).length?' · sem reposição às '+s.no_rep_hours.map(x=>x+'h').join(' e '):''}</div><div class="row" style="margin-top:8px;flex-wrap:wrap"><button class="b gh" data-ed="${k}">Editar</button><button class="b gh" data-rs="${k}">Nova senha</button><button class="b out" data-del="${k}">Excluir</button></div></div>`});
  return h;
}
function bind(){
  const A=$('#app');
  A.querySelectorAll('[data-v]').forEach(e=>e.onclick=()=>{adm=e.dataset.v==='adm';render()});
  A.querySelectorAll('[data-d]').forEach(e=>e.onclick=()=>{selDay=+e.dataset.d;render()});
  A.querySelectorAll('[data-a]').forEach(e=>e.onclick=()=>{const a=e.dataset.a,x=e.dataset.date,hh=+e.dataset.h;
    if(a==='cfix')cancelFixed(x,hh);else if(a==='crep')cancelRep(x,hh);else book(x,hh)});
  A.querySelectorAll('details[data-k]').forEach(e=>e.ontoggle=()=>{opened[e.dataset.k]=e.open});
  A.querySelectorAll('[data-bl]').forEach(e=>e.onclick=()=>toggleBlock(e.dataset.bl));
  const p=$('#prev'),n=$('#next');if(p){const go=d=>{week+=d;selDay=null;board={};load()};p.onclick=()=>go(-1);n.onclick=()=>go(1)}
  const out=$('#out');if(out)out.onclick=()=>sb.auth.signOut();
  const acc=$('#acc');if(acc)acc.ontoggle=()=>{pwOpen=acc.open};
  const cp=$('#chpw');if(cp)cp.onclick=async()=>{
    const op=$('#op').value,np=$('#np').value;if(np.length<6){toast('A nova senha precisa de pelo menos 6 caracteres.');return}
    try{const em=(await sb.auth.getUser()).data.user.email;
      const r=await sb.auth.signInWithPassword({email:em,password:op});if(r.error)throw r.error;
      const u=await sb.auth.updateUser({password:np});if(u.error)throw u.error;
      $('#op').value='';$('#np').value='';toast('Senha trocada.')}catch(e){toast('Senha atual incorreta ou erro. Tente de novo.')}};
  if(!adm)return;
  const keep=()=>{draft.name=$('#nm').value;draft.nr=$('#nr').checked;if($('#us')){draft.user=$('#us').value;draft.pw=$('#pw').value}};
  A.querySelectorAll('[data-rm]').forEach(e=>e.onclick=()=>{keep();draft.fixed=draft.fixed.filter(f=>f!==e.dataset.rm);render()});
  $('#addf').onclick=()=>{keep();const f=$('#fd').value+'_'+$('#fh').value;if(!draft.fixed.includes(f))draft.fixed.push(f);render()};
  $('#sv').onclick=saveStudent;
  const nw=$('#nw');if(nw)nw.onclick=()=>{draft=null;render()};
  const cpy=$('#cpy');if(cpy)cpy.onclick=async()=>{try{await navigator.clipboard.writeText($('#msg').innerText);toast('Mensagem copiada.')}catch(e){toast('Toque e segure o texto para copiar.')}};
  const cls=$('#cls');if(cls)cls.onclick=()=>{created=null;render()};
  A.querySelectorAll('[data-ed]').forEach(e=>e.onclick=()=>{const s=students[e.dataset.ed];draft={id:e.dataset.ed,name:s.name,user:s.username,nr:(s.no_rep_hours||[]).includes(5),fixed:[...(s.fixed||[])]};render();scrollTo(0,0)});
  A.querySelectorAll('[data-rs]').forEach(e=>e.onclick=()=>resetPassword(e.dataset.rs));
  A.querySelectorAll('[data-del]').forEach(e=>e.onclick=()=>{if(e.dataset.arm!=='1'){e.dataset.arm='1';e.textContent='Toque de novo para excluir';return}deleteStudent(e.dataset.del)});
}

// ---------- sessão ----------
function start(user){
  if(uid===user.id&&loadedFor)return;
  uid=user.id;loadedFor=uid;isOwner=user.app_metadata&&user.app_metadata.role==='admin';
  $('#login').hidden=true;$('#app').hidden=false;
  $('#who').textContent='Carregando…';
  load();
  clearInterval(poll);
  // atualiza sozinho a cada 20s (vagas mudam quando outros alunos marcam), sem atrapalhar quem está digitando
  poll=setInterval(()=>{if(document.hidden||busy)return;const a=document.activeElement;if(a&&/INPUT|SELECT|TEXTAREA/.test(a.tagName))return;load()},20000);
}
function stop(){
  clearInterval(poll);uid=null;loadedFor=null;ready=false;isOwner=false;myDoc=undefined;
  students={};blocks={};cancels={};reps={};board={};caps={};draft=null;created=null;adm=false;week=0;selDay=null;
  $('#app').hidden=true;$('#app').innerHTML='';$('#login').hidden=false;$('#who').textContent='Entre com o usuário e a senha que o seu treinador enviou.';
}
sb.auth.onAuthStateChange((ev,session)=>{
  if(session&&session.user)setTimeout(()=>start(session.user),0);
  else if(ev==='SIGNED_OUT'||ev==='INITIAL_SESSION')setTimeout(stop,0);
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&uid)load()});

$('#login').onsubmit=async ev=>{
  ev.preventDefault();const u=userKey($('#lu').value),pw=$('#lp').value,btn=$('#lgo');
  if(!u||!pw){toast('Digite usuário e senha.');return}
  btn.disabled=true;
  try{
    const {error}=await sb.auth.signInWithPassword({email:mail(u),password:pw});
    if(error)toast(error.status===400||/invalid/i.test(error.message)?'Usuário ou senha incorretos.':error.status===429?'Muitas tentativas. Aguarde alguns minutos.':'Não foi possível entrar. Verifique a conexão.');
  }catch(e){toast('Não foi possível entrar. Verifique a conexão.')}
  btn.disabled=false;
};
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
