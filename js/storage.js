/**
 * ─────────────────────────────────────────────────────────────
 *  CAMADA DE ARMAZENAMENTO (adapter)
 *  - SupabaseAdapter: usado quando o Supabase está configurado
 *    (js/supabase-client.js). Leitura pública; escrita protegida
 *    pelo RLS (somente o admin autenticado).
 *  - LocalStorageAdapter: reserva automática caso o Supabase ainda
 *    não esteja configurado (o site continua funcional).
 *
 *  Os dois expõem:
 *    lerCache()                 último estado conhecido, sem rede
 *    carregar()                 { pagamentos, pessoas, pessoasEditaveis }
 *    inserir(registros)         grava N meses de uma vez (tudo ou nada)
 *    remover(registro)          desmarca um mês
 *    salvarPessoa(p) / removerPessoa(p)
 *
 *  Desempenho: a leitura inicial usa fetch direto no PostgREST, então a
 *  tela não precisa esperar os ~218 KB do SDK baixarem.
 * ─────────────────────────────────────────────────────────────
 */

/** Validação comum aos dois adapters. */
function registroValido(r) {
  return !!r && typeof r.pessoa === "string" && r.pessoa !== "" &&
    Number.isInteger(r.mes) && r.mes >= 0 && r.mes <= 11 &&
    Number.isInteger(r.ano) && r.pago === true;
}

/** Leitura e gravação de um estado { pagamentos, pessoas } no navegador. */
function criarArmazemLocal(chave) {
  return {
    ler() {
      try {
        const dados = JSON.parse(localStorage.getItem(chave));
        if (!dados || !Array.isArray(dados.pagamentos) || !Array.isArray(dados.pessoas)) return null;
        return dados;
      } catch {
        return null;
      }
    },
    gravar(estado) {
      try {
        localStorage.setItem(chave, JSON.stringify({
          ...estado,
          versao: APP_CONFIG.versaoDados,
          atualizadoEm: new Date().toISOString()
        }));
      } catch (erro) {
        console.warn("TSUKI: não foi possível gravar no navegador.", erro);
      }
    }
  };
}

const LocalStorageAdapter = (() => {
  const armazem = criarArmazemLocal("tsuki.pagamentos.v2");
  const estado = () => armazem.ler() ?? {
    pagamentos: [],
    pessoas: APP_CONFIG.pessoasPadrao.map((p, i) => ({ ...p, id: i + 1 }))
  };
  const mesmo = (a, b) => a.pessoa === b.pessoa && a.mes === b.mes && a.ano === b.ano;

  return {
    lerCache: () => armazem.ler(),
    async carregar() {
      return { ...estado(), pessoasEditaveis: true };
    },
    async inserir(registros) {
      const e = estado();
      e.pagamentos.push(...registros);
      armazem.gravar(e);
    },
    async remover(registro) {
      const e = estado();
      e.pagamentos = e.pagamentos.filter((r) => !mesmo(r, registro));
      armazem.gravar(e);
    },
    async salvarPessoa(pessoa) {
      const e = estado();
      const atual = e.pessoas.find((p) => p.id === pessoa.id);
      if (atual) {
        e.pagamentos.forEach((r) => { if (r.pessoa === atual.nome) r.pessoa = pessoa.nome; });
        Object.assign(atual, pessoa);
      } else {
        e.pessoas.push({ ...pessoa, id: Date.now() });
      }
      armazem.gravar(e);
    },
    async removerPessoa(pessoa) {
      const e = estado();
      e.pessoas = e.pessoas.filter((p) => p.id !== pessoa.id);
      armazem.gravar(e);
    }
  };
})();

const SupabaseAdapter = (() => {
  const TABELA = SUPABASE_CONFIG.tabela || "pagamentos";
  const TABELA_PESSOAS = SUPABASE_CONFIG.tabelaPessoas || "mensalistas";
  const CAMPOS = "pessoa,mes,ano,pago";
  const CAMPOS_PESSOA = "id,nome,ordem,entrada,saida";
  const cache = criarArmazemLocal("tsuki.cache.v2");

  /** Tabela ainda não criada (SQL 0003 pendente). */
  const tabelaAusente = (erro) => erro?.code === "PGRST205" || erro?.code === "42P01";

  /** Leitura direta no PostgREST (sem SDK): é o caminho rápido da 1ª carga. */
  async function lerViaRest(tabela, campos) {
    const resposta = await fetch(
      `${SUPABASE_CONFIG.url}/rest/v1/${tabela}?select=${campos}`,
      {
        headers: cabecalhosAnonimos(),
        signal: sinalDeTempoLimite(),
        cache: "no-store",
        credentials: "omit"
      }
    );
    if (!resposta.ok) {
      const corpo = await resposta.json().catch(() => ({}));
      const erro = new Error(`Supabase respondeu HTTP ${resposta.status} na leitura de ${tabela}.`);
      erro.code = corpo.code;
      throw erro;
    }
    return resposta.json();
  }

  async function buscar(tabela, campos) {
    try {
      return await lerViaRest(tabela, campos);
    } catch (erro) {
      if (tabelaAusente(erro)) throw erro;
      // Fallback pelo SDK (também produz a mensagem de erro oficial do Supabase).
      const cliente = await supabaseAsync();
      const { data, error } = await cliente.from(tabela).select(campos);
      if (error) throw error;
      return data ?? [];
    }
  }

  async function buscarPessoas() {
    try {
      return { pessoas: await buscar(TABELA_PESSOAS, CAMPOS_PESSOA), pessoasEditaveis: true };
    } catch (erro) {
      if (!tabelaAusente(erro)) throw erro;
      return { pessoas: APP_CONFIG.pessoasPadrao.map((p) => ({ ...p })), pessoasEditaveis: false };
    }
  }

  /** Executa uma escrita pelo SDK (que leva a sessão do admin). */
  async function escrever(montar) {
    const { data, error } = await montar(await supabaseAsync());
    if (error) throw error;
    return data;
  }

  return {
    lerCache: () => cache.ler(),

    async carregar() {
      const [linhas, grupo] = await Promise.all([buscar(TABELA, CAMPOS), buscarPessoas()]);
      const estado = { pagamentos: linhas.filter(registroValido), ...grupo };
      cache.gravar(estado);
      return estado;
    },

    async inserir(registros) {
      await escrever((c) => c.from(TABELA).insert(registros));
    },

    async remover({ pessoa, mes, ano }) {
      await escrever((c) => c.from(TABELA).delete()
        .eq("pessoa", pessoa).eq("mes", mes).eq("ano", ano));
    },

    async salvarPessoa({ id, ...campos }) {
      // Ao renomear, o banco atualiza o histórico sozinho (on update cascade).
      const linhas = await escrever((c) => id
        ? c.from(TABELA_PESSOAS).update(campos).eq("id", id).select("id")
        : c.from(TABELA_PESSOAS).insert(campos).select("id"));
      if (!linhas?.length) throw new Error("Nenhuma pessoa foi alterada (sessão expirada?).");
    },

    async removerPessoa({ id }) {
      const linhas = await escrever((c) =>
        c.from(TABELA_PESSOAS).delete().eq("id", id).select("id"));
      if (!linhas?.length) throw new Error("Nenhuma pessoa foi removida (sessão expirada?).");
    }
  };
})();

/** Escolha do adapter: Supabase se configurado; senão, localStorage. */
const StorageAdapter = supabaseConfigurado() ? SupabaseAdapter : LocalStorageAdapter;
