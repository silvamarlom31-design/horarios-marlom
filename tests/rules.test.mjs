import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {readFileSync} from 'fs';
import {doc,setDoc,getDoc,getDocs,collection,query,where,writeBatch,deleteDoc,Timestamp} from 'firebase/firestore';
const env=await initializeTestEnvironment({projectId:'demo-horarios',firestore:{rules:readFileSync('firestore.rules','utf8'),host:'127.0.0.1',port:8080}});
let pass=0,fail=0;
async function t(name,p,expectOk=true){try{await (expectOk?assertSucceeds(p):assertFails(p));pass++;console.log('ok  ',name)}catch(e){fail++;console.log('FAIL',name,String(e.message).slice(0,150))}}
const ADMIN='marlom@horarios.example';
const adm=env.authenticatedContext('adm',{email:ADMIN}).firestore();
const A=env.authenticatedContext('A',{email:'a@horarios.example'}).firestore();
const B=env.authenticatedContext('B',{email:'b@horarios.example'}).firestore();
const C=env.authenticatedContext('C',{email:'c@horarios.example'}).firestore(); // conta sem cadastro de aluno
const D=env.authenticatedContext('D',{email:'d@horarios.example'}).firestore();
const H=3600e3,future=h=>Timestamp.fromMillis(Date.now()+h*H);
const pad=n=>String(n).padStart(2,'0');
const dt=new Date(Date.now()+3*24*H);const date=dt.getFullYear()+'-'+pad(dt.getMonth()+1)+'-'+pad(dt.getDate());
const wd=(dt.getDay()+6)%7+1,h=9,wk='2026-W';
// preparar
await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();
 await setDoc(doc(d,'students/A'),{name:'Aluno A',username:'a',fixed:[wd+'_'+h]});
 await setDoc(doc(d,'students/B'),{name:'Aluno B',username:'b',fixed:[wd+'_'+h]});
 await setDoc(doc(d,'students/D'),{name:'Aluno D',username:'d',fixed:[]});
 await setDoc(doc(d,'grade/fixed'),{counts:{[wd+'_'+h]:2,'1_5':3}});
 await setDoc(doc(d,'blocks/w1_8'),{on:true});
});
const slot=(db,id)=>doc(db,'slots',id);
async function cancel(db,uid,date,hh,at,wdd=wd,cur={c:0,r:0},w={e:0,u:0}){
 const b=writeBatch(db),id=date+'_'+hh,cid=uid+'_'+id;
 b.set(doc(db,'slots',id),{date,h:hh,wd:wdd,c:cur.c+1,r:cur.r});
 b.set(doc(db,'cancels',cid),{sid:uid,date,h:hh,wd:wdd,wk,at});
 b.set(doc(db,'wallet',uid+'_'+wk),{uid,wk,e:w.e+1,u:w.u,last:cid});
 return b.commit();
}
async function rep(db,uid,date,hh,wdd,cur,w,at=future(30)){
 const b=writeBatch(db),id=date+'_'+hh,rid=uid+'_'+id;
 b.set(doc(db,'slots',id),{date,h:hh,wd:wdd,c:cur.c,r:cur.r+1});
 b.set(doc(db,'reps',rid),{sid:uid,date,h:hh,wd:wdd,wk,at});
 b.set(doc(db,'wallet',uid+'_'+wk),{uid,wk,e:w.e,u:w.u+1,last:rid});
 return b.commit();
}
// privacidade
await t('A lê o próprio cadastro',getDoc(doc(A,'students/A')));
await t('A NÃO lê cadastro do B',getDoc(doc(A,'students/B')),false);
await t('A NÃO lista alunos',getDocs(collection(A,'students')),false);
await t('admin lista alunos',getDocs(collection(adm,'students')));
await t('A lê contagem anônima',getDoc(doc(A,'grade/fixed')));
await t('conta sem cadastro NÃO lê grade',getDoc(doc(C,'grade/fixed')),false);
await t('A NÃO altera grade',setDoc(doc(A,'grade/fixed'),{counts:{}}),false);
await t('A NÃO cria aluno',setDoc(doc(A,'students/A'),{name:'x',fixed:['1_5']}),false);
await t('A NÃO bloqueia horário',setDoc(doc(A,'blocks/x'),{on:true}),false);
await t('A lê o próprio saldo (mesmo vazio)',getDoc(doc(A,'wallet/A_x')));
await t('A NÃO lê saldo de B',getDoc(doc(A,'wallet/B_x')),false);
await t('A NÃO lê desmarcação de B pelo id',getDoc(doc(A,'cancels/B_x')),false);
await t('qualquer um lê usuário->versão (login)',getDoc(doc(env.unauthenticatedContext().firestore(),'logins/a')));
await t('anônimo NÃO grava login',setDoc(doc(env.unauthenticatedContext().firestore(),'logins/a'),{v:9}),false);
// desmarcar
await t('A desmarca com antecedência',cancel(A,'A',date,h,future(30)));
await t('A lê as próprias desmarcações',getDocs(query(collection(A,'cancels'),where('sid','==','A'))));
await t('B NÃO lê desmarcações de A',getDocs(query(collection(B,'cancels'),where('sid','==','A'))),false);
await t('B NÃO desmarca em cima da hora',cancel(B,'B',date,h,Timestamp.fromMillis(Date.now()+30*60e3),wd,{c:1,r:0}),false);
await t('B NÃO desmarca em nome de A',cancel(B,'A',date,h,future(30),wd,{c:1,r:0}),false);
await t('D NÃO desmarca horário que não é seu',cancel(D,'D','2030-01-07',9,future(30),1),false);
await t('B NÃO ganha 2 créditos por 1 desmarcação',(async()=>{const b=writeBatch(B),id=date+'_'+h;
 b.set(doc(B,'slots',id),{date,h,wd,c:2,r:0});b.set(doc(B,'cancels','B_'+id),{sid:'B',date,h,wd,wk,at:future(30)});b.set(doc(B,'wallet','B_'+wk),{uid:'B',wk,e:2,u:0,last:'B_'+id});return b.commit()})(),false);
await t('D NÃO se dá crédito direto',setDoc(doc(D,'wallet/D_'+wk),{uid:'D',wk,e:5,u:0,last:'D_x'}),false);
// repor
const d2=new Date(dt);d2.setDate(d2.getDate()+1);const date2=d2.getFullYear()+'-'+pad(d2.getMonth()+1)+'-'+pad(d2.getDate());const wd2=(d2.getDay()+6)%7+1;
await t('D sem crédito NÃO repõe',rep(D,'D',date2,10,wd2,{c:0,r:0},{e:0,u:0}),false);
await t('A repõe com crédito',rep(A,'A',date2,10,wd2,{c:0,r:0},{e:1,u:0}));
await t('A NÃO repõe 2ª vez sem crédito',rep(A,'A',date2,11,wd2,{c:0,r:0},{e:1,u:1}),false);
await t('A NÃO lê reposição de outro',getDocs(query(collection(A,'reps'),where('sid','==','B'))),false);
// lotação: horário 1_5 tem 3 fixos
const d3=new Date(Date.now());while((d3.getDay()+6)%7+1!==1||d3<new Date())d3.setDate(d3.getDate()+1);
const date3=d3.getFullYear()+'-'+pad(d3.getMonth()+1)+'-'+pad(d3.getDate());
await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'wallet/D_'+wk),{uid:'D',wk,e:1,u:0,last:'D_prev'})});
await t('D NÃO repõe em horário lotado',rep(D,'D',date3,5,1,{c:0,r:0},{e:1,u:0}),false);
await t('D NÃO repõe em horário ocupado',rep(D,'D',date3,8,1,{c:0,r:0},{e:1,u:0}),false);
await t('D NÃO repõe no passado',rep(D,'D',date3,12,1,{c:0,r:0},{e:1,u:0},Timestamp.fromMillis(Date.now()-H)),false);
await t('D repõe em horário com vaga',rep(D,'D',date3,12,1,{c:0,r:0},{e:1,u:0}));
// desfazer reposição
await t('D desmarca reposição com antecedência',(async()=>{const b=writeBatch(D),id=date3+'_12';
 b.set(doc(D,'slots',id),{date:date3,h:12,wd:1,c:0,r:0});b.delete(doc(D,'reps','D_'+id));b.set(doc(D,'wallet','D_'+wk),{uid:'D',wk,e:1,u:0,last:'D_'+id});return b.commit()})());
await t('A NÃO apaga reposição do outro',deleteDoc(doc(A,'reps/D_'+date3+'_12')),false);
console.log(`\n${pass} ok, ${fail} falhas`);
await env.cleanup();process.exit(fail?1:0);
