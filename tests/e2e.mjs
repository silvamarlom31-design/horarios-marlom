// Teste de ponta a ponta contra o projeto real do Supabase. Cria 2 alunos de teste e apaga no final.
// Uso: ADMIN_PW=senha-do-treinador node tests/e2e.mjs   (rode ./build.sh antes)
import {chromium} from 'playwright';
import http from 'http';import fs from 'fs';import path from 'path';
const PW=process.env.ADMIN_PW;if(!PW){console.log('Defina ADMIN_PW');process.exit(2)}
const srv=http.createServer((q,s)=>{let f=path.join('docs',q.url.split('?')[0]);if(f.endsWith('/'))f+='index.html';fs.readFile(f,(e,b)=>{if(e){s.writeHead(404);s.end();return}
 s.writeHead(200,{'content-type':f.endsWith('.js')?'text/javascript':f.endsWith('.html')?'text/html':f.endsWith('.png')?'image/png':'application/json'});s.end(b)})}).listen(8099);
const br=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox'],proxy:process.env.HTTPS_PROXY?{server:process.env.HTTPS_PROXY,bypass:'localhost,127.0.0.1'}:undefined});
let ok=0,bad=0;const chk=(n,c)=>{if(c){ok++;console.log('ok  ',n)}else{bad++;console.log('FAIL',n)}};
const ctx=async()=>{const c=await br.newContext({viewport:{width:420,height:900},timezoneId:'America/Sao_Paulo'});const p=await c.newPage();p.on('pageerror',e=>console.log('PAGEERR',e.message));await p.goto('http://localhost:8099/');return p};
const login=async(p,u,pw)=>{await p.fill('#lu',u);await p.fill('#lp',pw);await p.click('#lgo');await p.waitForSelector('#app:not([hidden])',{timeout:15000})};
const txt=p=>p.evaluate(()=>document.body.innerText);
const sfx=Math.random().toString(36).slice(2,6),U1='tsta'+sfx,U2='tstb'+sfx,N1='Teste Um '+sfx,N2='Teste Dois '+sfx;
const tm=new Date(Date.now()+864e5);const wd=(tm.getDay()+6)%7+1;const hr={1:15,2:15,3:10,4:15,5:10}[wd];
if(!hr){console.log('amanhã é fim de semana; rode em outro dia');process.exit(0)}
const T=await ctx();
async function add(name,user,pw){await T.fill('#nm',name);await T.fill('#us',user);await T.fill('#pw',pw);await T.selectOption('#fd',String(wd));await T.selectOption('#fh',String(hr));await T.click('#addf');
 await T.click('#sv');await T.waitForSelector('#cpy',{timeout:15000});await T.click('#cls')}
async function cleanup(){try{await T.click('[data-v=adm]');for(const n of [N1,N2]){const card=T.locator('.card',{hasText:n});if(await card.count()){const b=card.locator('[data-del]');await b.click();await b.click();await T.waitForSelector('.card:has-text("'+n+'")',{state:'detached',timeout:10000})}}}catch(e){console.log('cleanup:',e.message.slice(0,120))}}
try{
await login(T,'marlom',PW);await T.waitForSelector('[data-v=adm]');chk('treinador entrou',true);
await T.click('[data-v=adm]');
await add(N1,U1,'senha111');await add(N2,U2,'senha222');chk('cadastrou 2 alunos pelo app',(await txt(T)).includes(N1)&&(await txt(T)).includes(N2));
const A=await ctx();await login(A,U1,'senha111');await A.waitForSelector('text=Minhas aulas');
let t=await txt(A);chk('aluno vê a aula fixa',t.includes('Horário fixo'));chk('aluno 1 NÃO vê o nome do aluno 2',!t.includes(N2)&&!t.includes('Teste Dois'));
await A.click('[data-a=cfix]');await A.waitForFunction(()=>/semana de [\d\/]+: 1/.test(document.body.innerText),null,{timeout:15000});chk('desmarcou e ganhou 1 reposição',true);
let clicked=false;for(let w=0;w<3&&!clicked;w++){for(let i=0;i<6&&!clicked;i++){await A.click(`[data-d="${i}"]`);const b=await A.$('[data-a=rep]:not([disabled])');if(b){await b.click();clicked=true}}if(!clicked){await A.click('#next')}}
await A.waitForFunction(()=>/Reposição/.test(document.body.innerText),null,{timeout:15000});chk('repôs em outro horário',true);
await A.waitForTimeout(800);chk('sem saldo: botões Repor desabilitados',(await A.$('[data-a=rep]:not([disabled])'))===null);
const B=await ctx();await login(B,U2,'senha222');await B.waitForSelector('text=Minhas aulas');
t=await txt(B);chk('aluno 2 NÃO vê o nome do aluno 1',!t.includes('Teste Um')&&!t.includes(N1));
await B.click(`[data-d="${wd-1}"]`);t=await txt(B);chk(`aluno 2 vê vaga no horário (${hr}h): 2 vagas`,new RegExp(String(hr).padStart(2,'0')+':00\\s+2 vagas').test(t));
// o aluno tenta ler a tabela de alunos direto pela API
const leak=await B.evaluate(async()=>{const k=Object.keys(localStorage).find(x=>x.includes('auth-token'));const tok=JSON.parse(localStorage[k]).access_token;
 const r=await fetch('https://thjzjktmfusxovwlihly.supabase.co/rest/v1/students?select=name',{headers:{apikey:'sb_publishable_qMrFGajG-8oT3L8Qgtt8DA_iR5jBq4D',Authorization:'Bearer '+tok}});return (await r.json())});
chk('API devolve só 1 aluno (ele mesmo) ao aluno',Array.isArray(leak)&&leak.length===1&&leak[0].name===N2);
const fn=await B.evaluate(async()=>{const k=Object.keys(localStorage).find(x=>x.includes('auth-token'));const tok=JSON.parse(localStorage[k]).access_token;
 const r=await fetch('https://thjzjktmfusxovwlihly.supabase.co/functions/v1/admin-users',{method:'POST',headers:{apikey:'sb_publishable_qMrFGajG-8oT3L8Qgtt8DA_iR5jBq4D',Authorization:'Bearer '+tok,'content-type':'application/json'},body:JSON.stringify({action:'create',name:'x',username:'hacker1',password:'123456'})});return r.status});
chk('aluno NÃO consegue criar usuário (403)',fn===403);
await T.click('[data-v=grade]');await T.click(`[data-d="${wd-1}"]`);await T.waitForSelector('text=ver nomes');
const names=await T.evaluate(()=>{document.querySelectorAll('details.names').forEach(d=>d.open=true);return document.body.innerText});
chk('treinador vê os nomes no horário',names.includes(N2));
await T.click('[data-v=adm]');T.once('dialog',d=>d.accept('nova333'));
await T.locator('.card',{hasText:N2}).locator('[data-rs]').click();await T.waitForSelector('#cpy',{timeout:15000});await T.click('#cls');
const B2=await ctx();await login(B2,U2,'nova333');await B2.waitForSelector('text=Minhas aulas');chk('aluno entra com a senha nova (mesmo cadastro)',(await txt(B2)).includes('Horário fixo'));
const B3=await ctx();await B3.fill('#lu',U2);await B3.fill('#lp',"senha222");await B3.click('#lgo');await B3.waitForSelector('text=incorretos');chk('senha antiga não funciona mais',true);
}catch(e){bad++;console.log('ERRO',e.message.slice(0,300))}
await cleanup();
console.log(`\n${ok} ok, ${bad} falhas`);await br.close();srv.close();process.exit(bad?1:0);
