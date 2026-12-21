# Horários de treino · Marlom Martins

Site/app (PWA) para os alunos verem o horário fixo, desmarcarem com 1h de antecedência e repor na mesma semana.
Hospedagem: GitHub Pages (pasta `docs/`). Login e banco: Firebase (Authentication + Firestore).

## Passo a passo para publicar (uma vez só)

1. **Firebase** (console.firebase.google.com, conta Google do treinador)
   - Criar projeto (pode desligar o Google Analytics).
   - *Build > Authentication > Começar > E-mail/senha* → ativar (só a primeira chave).
   - *Build > Firestore Database > Criar banco* → modo produção, região `southamerica-east1`.
   - *Firestore > Regras* → colar o conteúdo de `firestore.rules` e **Publicar**.
   - *Authentication > Usuários > Adicionar usuário*: e-mail `marlom@horarios.example`, senha à escolha. (É o login do treinador: usuário `marlom`.)
   - *Configurações do projeto > Seus apps > Web (`</>`)* → copiar o `firebaseConfig` e colar em `src/firebase-config.js`.
2. `npm install && ./build.sh` e enviar ao GitHub.
3. **GitHub Pages**: *Settings > Pages > Branch `main`, pasta `/docs`*. O link fica `https://USUARIO.github.io/NOME-DO-REPO/`.

## Uso
- Treinador entra com `marlom`. Em **Alunos** cadastra nome, usuário, senha e horários fixos; o app mostra uma mensagem pronta para copiar e mandar no WhatsApp.
- Primeira vez: botão **Importar horários ocupados** (seg 5–13h, qua/sex 13–20h, sáb 7–11h).
- Aluno esqueceu a senha: **Alunos > Nova senha**.
- No celular: abrir o link > menu do navegador > *Adicionar à tela inicial*.

## Privacidade
- O aluno só lê o próprio cadastro. Para as vagas ele recebe apenas números (`grade/fixed`, `slots`), nunca nomes.
- Regras (`firestore.rules`) impõem: 1h de antecedência, 3 vagas, horários ocupados e saldo de reposição.
- Não coloque nomes de alunos nem os arquivos `dados/*.jsonl` no repositório (o Pages gratuito é público).

## Testes
`npx firebase emulators:exec --only firestore --project demo-horarios "node tests/rules.test.mjs"` (regras)
`npx firebase emulators:exec --only auth,firestore --project demo-horarios "node tests/e2e.mjs"` (navegador; use `./build.sh` antes)
