-- Banco do app de horários (já aplicado no projeto Supabase). Guardado aqui como documentação/backup.
create table public.students (id uuid primary key references auth.users(id) on delete cascade, name text not null, username text not null unique, fixed text[] not null default '{}', created_at timestamptz not null default now());
create table public.blocks (id text primary key);  -- "YYYY-MM-DD_h" (um dia) ou "w{dia}_{h}" (sempre)
create table public.cancels (student_id uuid not null references public.students(id) on delete cascade, date date not null, hour int not null, created_at timestamptz not null default now(), primary key (student_id,date,hour));
create table public.reps (like public.cancels including all);
alter table public.students enable row level security; alter table public.blocks enable row level security;
alter table public.cancels enable row level security; alter table public.reps enable row level security;
-- Treinador = usuário com app_metadata.role = 'admin' (gravado só no servidor).
-- Aluno só lê o próprio cadastro/desmarcações/reposições; ninguém grava direto: só pelas funções
-- cancel_fixed, cancel_rep, book_rep (regras: 1h de antecedência, 3 vagas, ocupado, saldo da semana) e board (quadro sem nomes).
-- O código completo das funções e políticas está nas migrações do projeto (Supabase > Database > Migrations: schema_horarios).
-- Vagas por horário: tabela hour_caps (padrão 3; hoje 6h = 4). Para mudar, altere a linha da hora (ex.: update public.hour_caps set cap = 5 where hour = 6).
-- Restrição por aluna: students.no_rep_hours (horas em que NÃO pode repor). Hoje: amanda e livia = {5,6}. Marcável no app (Alunos > Editar).
