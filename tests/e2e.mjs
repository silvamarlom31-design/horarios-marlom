import {chromium} from 'playwright';
import http from 'http';import fs from 'fs';import path from 'path';
const srv=http.createServer((q,s)=>{let f=path.join('docs',q.url.split('?')[0]);if(f.endsWith('/'))f+='index.html';fs.readFile(f,(e,b)=>{if(e){s.writeHead(404);s.end();return}
 s.writeHead(200,{'content-type':f.endsWith('.js')?'text/javascript':f.endsWith('.html')?'text/html':f.endsWith('.png')?'image/png':'application/json'});s.end(b)})}).listen(8099);
await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'marlom@horarios.example',password:'treinador1',returnSecureToken:true})});
const br=await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});let ok=0,bad=0;
const chk=(n,c)=>{if(c){ok++;console.log('ok  ',n)}else{bad++;console.log('FAIL',n)}};
const ctx=async()=>{const c=await br.newContext({viewport:{width:420,height:900},timezoneId:'America/Sao_Paulo'});const p=await c.newPage();p.on('pageerror',e=>console.log('PAGEERR',e.message));p.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text().slice(0,200))});await p.goto('http://localhost:8099/?emu');return p};
const login=async(p,u,pw)=>{await p.fill('#lu',u);await p.fill('#lp',pw);await p.click('#lgo');await p.waitForSelector('#app:not([hidden])')};
const txt=p=>p.evaluate(()=>document.body.innerText);
const fmt=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
try{
// treinador
const T=await ctx();await login(T,'marlom','treinador1');
await T.click('[data-v=adm]');await T.waitForSelector('#impb');await T.click('#impb');await T.waitForSelector('#impb',{state:'detached'});chk('importou horários ocupados',true);
// qual dia da semana é amanhã?
const tm=new Date(Date.now()+864e5);const wdT=(tm.getDay()+6)%7+1;
const add=async(name,user,pw,fixed)=>{await T.fill('#nm',name);await T.fill('#us',user);await T.fill('#pw',pw);for(const f of fixed){const [w,h]=f.split('_');await T.selectOption('#fd',w);await T.selectOption('#fh',h);await T.click('#addf')}
 await T.click('#sv');await T.waitForSelector('#cpy');await T.click('#cls');};
if(wdT===7){console.log('amanhã é domingo; pulando');process.exit(0)}
const f1=wdT+'_15',f2=wdT+'_15';
await add('Ana Teste','ana','senha111',[f1]);chk('cadastrou Ana',(await txt(T)).includes('Ana Teste'));
await add('Bia Teste','bia','senha222',[f2]);
// aluna Ana
const A=await ctx();await login(A,'ana','senha111');
await A.waitForSelector('text=Minhas aulas');
let t=await txt(A);chk('Ana vê a própria aula fixa',t.includes('Horário fixo')&&t.includes('15:00'));
chk('Ana NÃO vê nome da Bia',!t.includes('Bia'));
await A.click('[data-a=cfix]');await A.waitForSelector('text=Reposições na semana');await A.waitForFunction(()=>/semana de [\d\/]+: 1/.test(document.body.innerText));chk('Ana ganhou 1 reposição',true);
// repor em outro dia/horário com vaga: no dia seguinte ao amanhã se não domingo/ocupado: usa 6h
const ds=[...Array(6)].map((_,i)=>i);
// escolher aba de um dia não bloqueado: terça (wd2) 10h é livre; mas pode ser passado. Usa dia de amanhã+1 (se existir na semana) senão próxima semana
await A.evaluate(()=>0);
// marcar via botão Repor no primeiro disponível
await A.waitForSelector('[data-a=rep]:not([disabled])',{timeout:5000}).catch(()=>{});
let clicked=false;for(let w=0;w<3&&!clicked;w++){for(let i=0;i<6&&!clicked;i++){await A.click(`[data-d="${i}"]`);const b=await A.$('[data-a=rep]:not([disabled])');if(b){await b.click();clicked=true}}if(!clicked){await A.click('#next')}}
await A.waitForFunction(()=>/semana de [\d\/]+: 0/.test(document.body.innerText)||/Reposição/.test(document.body.innerText));
t=await txt(A);chk('Ana repôs (aparece em Minhas aulas)',t.includes('Reposição'));
await A.waitForTimeout(500);
chk('sem reposição sobrando: botões Repor desabilitados',(await A.$('[data-a=rep]:not([disabled])'))===null);
// aluna Bia
const B=await ctx();await login(B,'bia','senha222');await B.waitForSelector('text=Minhas aulas');
t=await txt(B);chk('Bia NÃO vê nome da Ana',!t.includes('Ana'));
// vagas no horário fixo (15h): fixos 2, Ana desmarcou => 2 vagas
await B.click(`[data-d="${wdT-1}"]`);t=await txt(B);
chk('Bia vê vagas no 15h do dia (3-1=2)',/15:00\s+2 vagas/.test(t));
// treinador vê nomes
await T.click('[data-v=grade]');await T.click(`[data-d="${wdT-1}"]`);await T.waitForSelector('text=ver nomes');
const names=await T.evaluate(()=>{document.querySelectorAll('details.names').forEach(d=>d.open=true);return document.body.innerText});
chk('treinador vê nomes (Bia) no horário',names.includes('Bia Teste'));
// leitura direta: Bia tenta ler alunos pelo banco
const leak=await B.evaluate(async()=>{try{const r=await fetch('http://127.0.0.1:8080/v1/projects/demo-horarios/databases/(default)/documents/students');return r.status}catch(e){return 'err'}});
chk('leitura anônima de /students bloqueada (403)',leak===403);
// troca de senha da Bia pelo treinador + login
await T.click('[data-v=adm]');
T.once('dialog',d=>d.accept('nova333'));await T.click('[data-rs]:near(:text("Bia Teste"))').catch(async()=>{await T.locator('[data-rs]').nth(1).click()});
await T.waitForSelector('#cpy',{timeout:8000});await T.click('#cls');
const B2=await ctx();await login(B2,'bia','nova333');await B2.waitForSelector('text=Minhas aulas');chk('Bia entra com a senha nova',true);
t=await txt(B2);chk('após redefinir, Bia ainda vê o horário fixo',t.includes('Horário fixo'));
const B3=await ctx();await B3.fill('#lu','bia');await B3.fill('#lp','senha222');await B3.click('#lgo');await B3.waitForSelector('text=incorretos');chk('senha antiga não funciona mais',true);
}catch(e){bad++;console.log('ERRO',e.message.slice(0,300))}
console.log(`\n${ok} ok, ${bad} falhas`);await br.close();srv.close();process.exit(bad?1:0);
