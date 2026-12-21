# Horários de treino · Marlom Martins

Site/app (PWA) para os alunos verem o horário fixo, desmarcarem com 1h de antecedência e repor na mesma semana.
Hospedagem: GitHub Pages (pasta `docs/`). Login e banco: Firebase (Authentication + Firestore).

## Como funciona
Site estático (GitHub Pages, pasta `docs/`) + Supabase (login e banco). Tudo é mantido pela conversa com o Claude Code.

## Publicar / atualizar
`./build.sh`, depois commit e push na branch `main`. GitHub Pages: *Settings > Pages > Branch `main`, pasta `/docs`*.

## Uso
- Treinador entra com o usuário `marlom`. Em **Alunos** cadastra nome, usuário, senha e horários fixos; o app mostra uma mensagem pronta para copiar e mandar no WhatsApp.
- Esqueceu a senha: **Alunos > Nova senha**. Qualquer pessoa pode trocar a própria em **Minha conta**.
- No celular: abrir o link > menu do navegador > *Adicionar à tela inicial*.

## Privacidade
- O aluno só lê o próprio cadastro. As vagas vêm só como números; nomes só o treinador vê.
- As regras (1h de antecedência, 3 vagas, ocupados, saldo da semana) valem no banco, não só na tela.
- Não coloque nomes de alunos no repositório (o GitHub Pages gratuito é público).

## Teste
`ADMIN_PW=senha-do-treinador node tests/e2e.mjs` (rode `./build.sh` antes). Cria 2 alunos de teste, confere as regras e apaga os dois.
