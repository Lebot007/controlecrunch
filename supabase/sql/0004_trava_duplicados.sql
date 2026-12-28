-- ═══════════════════════════════════════════════════════════════════════
--  TSUKI · Trava contra pagamento repetido (opcional, recomendado)
-- ═══════════════════════════════════════════════════════════════════════
--  Mantém uma linha só por pessoa/mês/ano e impede novas repetições.
--  Nenhum mês deixa de estar pago: só as cópias são apagadas.
--
--  Supabase Dashboard → SQL Editor → New query → colar tudo → Run
--  Pode rodar mais de uma vez.
-- ═══════════════════════════════════════════════════════════════════════

begin;

delete from public.pagamentos a
 using public.pagamentos b
 where a.pessoa = b.pessoa
   and a.mes = b.mes
   and a.ano = b.ano
   and a.pago is not distinct from b.pago
   and a.id > b.id;

create unique index if not exists pagamentos_pessoa_mes_ano_uidx
  on public.pagamentos (pessoa, mes, ano);

commit;

-- Conferência: não deve voltar nenhuma linha
select pessoa, mes, ano, count(*)
  from public.pagamentos
 group by pessoa, mes, ano
having count(*) > 1;
