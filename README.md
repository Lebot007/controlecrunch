# TSUKI · controle de mensalidades

Site estático (HTML + CSS + JS puro) para marcar quem já pagou a mensalidade do
mês. Visitantes só visualizam; apenas o admin altera. Dados no **Supabase**
(Postgres + Auth + RLS), com fallback automático para `localStorage` se o
Supabase não estiver configurado.

🔗 **No ar:** <https://lebot007.github.io/controlecrunch/>

---

## SQL do Supabase

Dashboard → **SQL Editor** → *New query* → colar → **Run**, nesta ordem:

| Arquivo | Para quê | Situação |
|---------|----------|----------|
| [`0001_renomear_pessoas.sql`](supabase/sql/0001_renomear_pessoas.sql) | Migração antiga de nomes | Já aplicado; **não rodar de novo** |
| [`0002_keep_alive_cron.sql`](supabase/sql/0002_keep_alive_cron.sql) | Segunda camada contra a pausa do plano Free | Opcional (o GitHub Actions já cobre) |
| [`0003_mensalistas.sql`](supabase/sql/0003_mensalistas.sql) | Pessoas no banco e entrada do Pedro | **Obrigatório**, antes de publicar esta versão |
| [`0004_trava_duplicados.sql`](supabase/sql/0004_trava_duplicados.sql) | Impede o mesmo mês gravado duas vezes | **Obrigatório** |

---

## Uso do admin

- **Ano:** as setas ao lado do ano vão até o ano seguinte ao atual.
- **Pago até…:** marca de uma vez os meses em aberto da pessoa até o mês escolhido.
- **Pessoas:** renomeia (o histórico vai junto), adiciona e define entrada e saída.
  Cada pessoa só conta entre a entrada e o último mês. Quem tem pagamentos não
  pode ser removido, apenas encerrado.

A lista `pessoasPadrao` em [`js/config.js`](js/config.js) só é usada enquanto o
SQL 0003 não foi aplicado.

---

## Arquitetura

```
index.html            estrutura + boot inline
css/style.css         tema TSUKI (laranja/preto), animações e esqueleto
js/config.js          meses, períodos e pessoas de reserva
js/supabase-client.js URL + chave publishable, SDK assíncrono, helpers de rede
js/auth.js            Supabase Auth (admin = UID fixo)
js/storage.js         adapters: Supabase (REST direto) / localStorage + cache
js/service.js         regras de negócio (contagens, pago até, pessoas)
js/ui.js              renderização, meses, resumo, login, toasts
js/fx.js              brasas em canvas (pausa com a aba oculta)
js/app.js             orquestra a inicialização
scripts/              keep-alive do Supabase e do agendamento do GitHub
supabase/sql/         scripts para rodar no SQL Editor
.github/workflows/    keep-alive agendado (a cada 4 h)
```

Camadas: **UI → Service → Storage adapter**. A interface nunca fala direto com o
Supabase, então trocar o backend é trocar um adapter.

Segurança: a trava de admin na interface é só cosmética — **quem garante a
escrita é o RLS no banco**.

### Estrutura esperada no Supabase (referência)

O projeto já está configurado; isto documenta o que ele espera:

```sql
create table if not exists public.pagamentos (
  id     bigint generated always as identity primary key,
  pessoa text    not null,
  mes    integer not null check (mes between 0 and 11),  -- 0 = janeiro
  ano    integer not null,
  pago   boolean not null default true,
  unique (pessoa, mes, ano)                              -- SQL 0004
);

alter table public.pagamentos enable row level security;

-- leitura pública (visitantes veem o quadro)
create policy "leitura publica" on public.pagamentos
  for select using (true);

-- escrita só para o admin autenticado
create policy "escrita admin" on public.pagamentos
  for all using (auth.uid() = 'ebc303c9-2dde-4d65-8200-9fe87901eacd')
  with check (auth.uid() = 'ebc303c9-2dde-4d65-8200-9fe87901eacd');
```

---

## Primeira carga rápida

O app foi montado para **não esperar rede para aparecer**:

1. **SDK do Supabase em `async` e com versão fixada** (`2.118.0`) — são ~218 KB
   que não bloqueiam mais o `DOMContentLoaded`.
2. **Leitura inicial por `fetch` direto no PostgREST**, sem depender do SDK. O
   site mostra os dados mesmo que o CDN esteja lento ou fora do ar.
3. **`stale-while-revalidate`**: pinta na hora com o último estado salvo no
   navegador (`tsuki.cache.v2`) e corrige quando o servidor responde.
4. **Auth e dados em paralelo** (`Promise.allSettled`), nunca em série.
5. **`preconnect`** para Supabase, CDN e fontes; **fontes não bloqueantes**.
6. **CSS de boot inline** + overlay `carregando…`: nunca aparece tela branca.
7. **Esqueleto** na 1ª visita e **bloco de falha com "tentar novamente"** quando
   não há cache nem servidor.
8. **Canvas adiado** para `requestIdleCallback`; re-renderização só quando os
   dados realmente mudam (sem re-animar a tela à toa).

Medido contra o Supabase real (jsdom): primeira pintura **2,67 s → 1,66 s**. No
navegador o ganho é maior, porque `async` não espera o download do CDN.

---

## Keep-alive (o plano Free pausa o banco)

O Supabase pausa projetos Free após ~7 dias sem atividade. Este repositório tem
**3 camadas** contra isso — GitHub Actions a cada 4 h (com retry e aviso de
falha), pg_cron interno e instruções para um cron externo de backup.

👉 Detalhes, como conferir e o que fazer se pausar: **[`KEEP-ALIVE.md`](KEEP-ALIVE.md)**

---

## Rodar localmente

Não há build nem dependências. Qualquer servidor estático serve:

```bash
python3 -m http.server 8080
# http://localhost:8080
```

O keep-alive também roda direto:

```bash
node scripts/keep-alive.mjs
```

---

## Publicação

GitHub Pages apontando para a raiz da branch `main`. Cada push publica sozinho
(o Actions só cuida do keep-alive; não há etapa de build).
