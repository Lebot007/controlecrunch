/**
 * CAMADA DE SERVIÇO (regras de negócio).
 * A interface fala somente com o PaymentService — nunca com o adapter.
 *
 * Cada pessoa conta apenas entre o mês de entrada e o de saída, então trocar
 * alguém do grupo não mexe nos meses anteriores.
 *
 * Carregamento em dois tempos (stale-while-revalidate):
 *   aplicarCache()  → síncrono, usa o último estado salvo no navegador
 *   sincronizar()   → assíncrono, busca do Supabase e atualiza o cache
 */
const PaymentService = (() => {
  const registros = new Map(); // "período|pessoa" -> registro
  let pessoas = [];
  let pessoasEditaveis = false;
  const ouvintes = [];

  const chaveDe = (periodo, pessoa) => `${periodo}|${pessoa}`;

  let origem = null;       // { emCache, atualizadoEm }
  let sincronizando = null;

  function preencher(estado) {
    registros.clear();
    for (const r of estado.pagamentos.filter(registroValido)) {
      registros.set(chaveDe(Periodo.de(r.ano, r.mes), r.pessoa), r);
    }
    pessoas = [...estado.pessoas].sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome));
    pessoasEditaveis = estado.pessoasEditaveis === true;
  }

  function avisar() {
    ouvintes.forEach((cb) => {
      try { cb(); } catch (erro) { console.error(erro); }
    });
  }

  /** Relê o banco depois de uma gravação, sem reaproveitar leitura anterior a ela. */
  async function recarregar(servico) {
    if (sincronizando) await sincronizando.catch(() => {});
    await servico.sincronizar();
  }

  const buscarPessoa = (nome) => pessoas.find((p) => p.nome === nome);
  const participa = (p, periodo) =>
    periodo >= Periodo.deData(p.entrada) &&
    (!p.saida || periodo <= Periodo.deData(p.saida));

  return {
    /** Recebe um aviso sempre que os dados vindos do servidor mudam a tela. */
    aoMudarDados(cb) { ouvintes.push(cb); },

    /** Aplica o último estado conhecido. Devolve true quando havia cache. */
    aplicarCache() {
      const salvo = StorageAdapter.lerCache();
      if (!salvo) {
        origem = null;
        return false;
      }
      preencher(salvo);
      origem = { emCache: true, atualizadoEm: salvo.atualizadoEm ?? null };
      return true;
    },

    /** Busca os dados no Supabase e atualiza o cache local. */
    sincronizar() {
      if (sincronizando) return sincronizando; // evita consultas duplicadas
      sincronizando = (async () => {
        try {
          preencher(await StorageAdapter.carregar());
          origem = { emCache: false, atualizadoEm: new Date().toISOString() };
          avisar();
        } finally {
          sincronizando = null;
        }
      })();
      return sincronizando;
    },

    /** Já existe algum estado carregado (cache ou sincronização concluída)? */
    carregado: () => origem !== null,

    /** De onde vieram os dados exibidos agora. */
    origemDosDados: () => origem,

    /** Assinatura estável do estado — usada para evitar re-renderizar à toa. */
    assinatura() {
      return JSON.stringify([pessoas, [...registros.keys()].sort()]);
    },

    /* ─────────── períodos ─────────── */

    /** Último mês que pode ser marcado: dezembro do ano atual + folga. */
    ultimoPeriodo() {
      return Periodo.de(Periodo.ano(Periodo.atual()) + APP_CONFIG.anosDeFolga, 11);
    },

    /** Primeiro e último ano disponíveis no seletor. */
    limitesDeAno() {
      const anos = [
        Periodo.ano(Periodo.atual()),
        ...pessoas.map((p) => Periodo.ano(Periodo.deData(p.entrada))),
        ...[...registros.values()].map((r) => r.ano)
      ];
      return { min: Math.min(...anos), max: Periodo.ano(this.ultimoPeriodo()) };
    },

    /* ─────────── pagamentos ─────────── */

    membros: (periodo) => pessoas.filter((p) => participa(p, periodo)).map((p) => p.nome),
    estaPago: (periodo, nome) => registros.has(chaveDe(periodo, nome)),
    contagemPagos(periodo) {
      return this.membros(periodo).filter((nome) => this.estaPago(periodo, nome)).length;
    },

    /** Último mês da sequência paga sem buracos desde a entrada (ou null). */
    pagoAte(nome) {
      const pessoa = buscarPessoa(nome);
      if (!pessoa) return null;
      let periodo = Periodo.deData(pessoa.entrada);
      if (!this.estaPago(periodo, nome)) return null;
      while (this.estaPago(periodo + 1, nome)) periodo += 1;
      return periodo;
    },

    /** Meses em aberto da pessoa, da entrada até o período informado. */
    mesesEmAberto(nome, ate) {
      const pessoa = buscarPessoa(nome);
      const abertos = [];
      if (!pessoa) return abertos;
      for (let p = Periodo.deData(pessoa.entrada); p <= ate; p += 1) {
        if (participa(pessoa, p) && !this.estaPago(p, nome)) abertos.push(p);
      }
      return abertos;
    },

    /** Marca todos os meses em aberto até o período. Devolve quantos marcou. */
    async marcarAte(nome, ate) {
      if (ate > this.ultimoPeriodo()) throw new Error("Período além do limite.");
      await this.sincronizar(); // evita repetir o que outro aparelho já marcou
      const novos = this.mesesEmAberto(nome, ate).map((p) => ({
        pessoa: nome, mes: Periodo.mes(p), ano: Periodo.ano(p), pago: true
      }));
      if (novos.length) {
        await StorageAdapter.inserir(novos);
        await recarregar(this);
      }
      return novos.length;
    },

    /** Alterna o pagamento de uma pessoa em um mês e persiste. */
    async alternar(periodo, nome) {
      const chave = chaveDe(periodo, nome);
      const anterior = registros.get(chave);
      const registro = anterior ??
        { pessoa: nome, mes: Periodo.mes(periodo), ano: Periodo.ano(periodo), pago: true };

      // Otimista: atualiza a tela na hora e grava em seguida.
      if (anterior) registros.delete(chave);
      else registros.set(chave, registro);

      try {
        if (anterior) await StorageAdapter.remover(registro);
        else await StorageAdapter.inserir([registro]);
      } catch (erro) {
        // Desfaz a mudança local: o estado volta a bater com o banco.
        if (anterior) registros.set(chave, anterior);
        else registros.delete(chave);
        throw erro;
      }
    },

    /* ─────────── pessoas ─────────── */

    pessoas: () => pessoas.map((p) => ({ ...p })),
    pessoasEditaveis: () => pessoasEditaveis,
    temPagamentos: (nome) => [...registros.values()].some((r) => r.pessoa === nome),

    async salvarPessoa(pessoa) {
      const ordem = pessoa.ordem ?? Math.max(0, ...pessoas.map((p) => p.ordem)) + 1;
      await StorageAdapter.salvarPessoa({ ...pessoa, ordem });
      await recarregar(this);
    },

    async removerPessoa(pessoa) {
      await StorageAdapter.removerPessoa(pessoa);
      await recarregar(this);
    }
  };
})();
