/** Dados fixos da aplicação. */

const APP_CONFIG = Object.freeze({
  nomeApp: "TSUKI",
  versaoDados: 3,
  /** Quantos anos além do atual podem ser marcados (pagamento adiantado). */
  anosDeFolga: 1,
  /**
   * Reserva: só é usada enquanto a tabela "mensalistas" não existir no banco
   * (supabase/sql/0003_mensalistas.sql). Depois disso, as pessoas são editadas
   * no próprio site, pelo botão "Pessoas" do admin.
   */
  pessoasPadrao: Object.freeze(
    ["Vinicius", "Pedro", "Matheus", "Clarinha", "João"].map((nome, i) =>
      Object.freeze({ id: null, nome, ordem: i + 1, entrada: "2026-01-01", saida: null }))
  ),
  meses: Object.freeze([
    "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
  ]),
  mesesCurtos: Object.freeze([
    "JAN", "FEV", "MAR", "ABR", "MAI", "JUN",
    "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"
  ])
});

/**
 * Um "período" é um número único por mês (ano * 12 + mês), o que torna
 * trivial comparar e percorrer meses atravessando a virada do ano.
 */
const Periodo = Object.freeze({
  de: (ano, mes) => ano * 12 + mes,
  ano: (p) => Math.floor(p / 12),
  mes: (p) => p % 12,
  atual() {
    const hoje = new Date();
    return Periodo.de(hoje.getFullYear(), hoje.getMonth());
  },
  /** "2027-03-01" -> período (null quando vazio). */
  deData(data) {
    if (!data) return null;
    const [ano, mes] = data.split("-").map(Number);
    return Periodo.de(ano, mes - 1);
  },
  paraData: (p) => `${Periodo.ano(p)}-${String(Periodo.mes(p) + 1).padStart(2, "0")}-01`,
  rotulo: (p) => `${APP_CONFIG.mesesCurtos[Periodo.mes(p)]}/${Periodo.ano(p)}`
});
