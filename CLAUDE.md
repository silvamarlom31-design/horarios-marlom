# Horários de treino · Marlom Martins (personal trainer)
App/PWA estático (docs/ no GitHub Pages) + Supabase (projeto `horarios-marlom`, ref thjzjktmfusxovwlihly, região sa-east-1).
Dono: Marlom Martins. Fala português do BR e NÃO usa computador: tudo deve ser feito pela conversa do Claude Code (use o conector Supabase e o git daqui).

## Regras de negócio
Seg–sex 5h–20h, sáb 7h–11h, 3 vagas/horário (exceção: 6h tem 4; tabela hour_caps). Por aluna: students.no_rep_hours bloqueia reposição em certas horas (Amanda e Livia: 5h e 6h). Para a aluna restrita o horário aparece sempre como "Lotado" e "0 vagas" (ela não pode perceber a restrição). Aluno desmarca até 1h antes e ganha 1 reposição válida só na mesma semana (seg–sáb). Quadro volta ao modelo toda segunda. Treinador marca horários ocupados (dia ou "sempre"). Aluno só vê vagas (números); treinador vê nomes.

## Arquitetura
- Login: usuário+senha viram e-mail `usuario@horarios.example` no Supabase Auth. Treinador = usuário `marlom` (app_metadata.role='admin').
- Tabelas: students, blocks, cancels, reps (RLS ligado). Gravações só por funções SQL (cancel_fixed, cancel_rep, book_rep, board, credits).
- Edge Function `admin-users` (criar/redefinir senha/excluir aluno; só admin).
- Front: src/app.js (esbuild -> docs/). Build: `./build.sh`. Publicar: commit + push em main (Pages serve /docs).
- Teste ponta a ponta: `ADMIN_PW=... node tests/e2e.mjs` (cria e apaga alunos de teste).
- Mudar regra/tabela: apply_migration no Supabase + ajustar src/app.js + rodar o teste.
Nunca commitar nomes de alunos nem senhas (repo público).
- O plano grátis do Supabase pausa o projeto após 7 dias sem uso (login falha com 'senha incorreta'). Mantido ativo por .github/workflows/manter-ativo.yml (chama rpc/ping todo dia). Se pausar: restore_project e esperar ~6 min.
