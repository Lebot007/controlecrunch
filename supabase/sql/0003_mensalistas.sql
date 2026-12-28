-- ═══════════════════════════════════════════════════════════════════════
--  TSUKI · Pessoas do grupo no banco + entrada do Pedro
-- ═══════════════════════════════════════════════════════════════════════
--  O QUE FAZ
--    1) Cria a tabela "mensalistas" (nome, ordem, mês de entrada e de saída)
--    2) Coloca Pedro na vaga que estava "Ausente"
--    3) Marca os 12 meses de 2026 do Pedro como pagos
--    4) Liga os pagamentos às pessoas: renomear alguém no site leva o
--       histórico junto, e ninguém com pagamentos pode ser apagado
--
--  ONDE RODAR
--    Supabase Dashboard → SQL Editor → New query → colar tudo → Run
--
--  Pode rodar mais de uma vez. Se algo falhar, nada é alterado.
--  Rode ANTES de publicar a versão nova do site.
-- ═══════════════════════════════════════════════════════════════════════

begin;

-- 1) Pessoas do grupo. "entrada" e "saida" são sempre o dia 1º do mês;
--    "saida" é o último mês em que a pessoa conta (vazio = continua no grupo).
create table if not exists public.mensalistas (
  id      bigint generated always as identity primary key,
  nome    text    not null unique
          check (nome = btrim(nome) and char_length(nome) between 1 and 40),
  ordem   integer not null default 0,
  entrada date    not null check (extract(day from entrada) = 1),
  saida   date    check (extract(day from saida) = 1),
  check (saida is null or saida >= entrada)
);

alter table public.mensalistas enable row level security;

drop policy if exists "mensalistas leitura publica" on public.mensalistas;
create policy "mensalistas leitura publica" on public.mensalistas
  for select using (true);

drop policy if exists "mensalistas escrita admin" on public.mensalistas;
create policy "mensalistas escrita admin" on public.mensalistas
  for all to authenticated
  using      ((select auth.uid()) = 'ebc303c9-2dde-4d65-8200-9fe87901eacd'::uuid)
  with check ((select auth.uid()) = 'ebc303c9-2dde-4d65-8200-9fe87901eacd'::uuid);

revoke all on public.mensalistas from anon, authenticated;
grant select on public.mensalistas to anon, authenticated;
grant insert, update, delete on public.mensalistas to authenticated;

-- 2 e 3) Só na primeira vez: rodar de novo não desfaz o que foi editado no site
do $$
declare
  c record;
begin
  if not exists (select 1 from public.mensalistas) then
    insert into public.mensalistas (nome, ordem, entrada) values
      ('Vinicius', 1, '2026-01-01'),
      ('Pedro',    2, '2026-01-01'),
      ('Matheus',  3, '2026-01-01'),
      ('Clarinha', 4, '2026-01-01'),
      ('João',     5, '2026-01-01');

    -- Regras antigas com lista fixa de nomes bloqueariam nomes novos
    for c in
      select conname from pg_constraint
       where conrelid = 'public.pagamentos'::regclass
         and contype = 'c'
         and pg_get_constraintdef(oid) ilike '%pessoa%'
    loop
      execute format('alter table public.pagamentos drop constraint %I', c.conname);
    end loop;

    insert into public.pagamentos (pessoa, mes, ano, pago)
    select 'Pedro', m, 2026, true
      from generate_series(0, 11) as m
     where not exists (
       select 1 from public.pagamentos p
        where p.pessoa = 'Pedro' and p.mes = m and p.ano = 2026
     );
  end if;
end
$$;

-- 4) Vínculo entre pagamento e pessoa
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'pagamentos_pessoa_fkey'
                    and conrelid = 'public.pagamentos'::regclass) then
    alter table public.pagamentos
      add constraint pagamentos_pessoa_fkey
      foreign key (pessoa) references public.mensalistas (nome)
      on update cascade on delete restrict;
  end if;
end
$$;

commit;

-- Avisa a API do Supabase que existe uma tabela nova
notify pgrst, 'reload schema';

-- Conferência: devem aparecer 5 pessoas, com 12 meses pagos em 2026 cada
select m.ordem, m.nome, m.entrada, m.saida,
       count(distinct p.mes) as meses_pagos_2026
  from public.mensalistas m
  left join public.pagamentos p on p.pessoa = m.nome and p.ano = 2026
 group by m.id
 order by m.ordem;
