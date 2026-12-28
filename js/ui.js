/** Camada de interface: renderização, eventos, microinterações e estado de acesso. */
const UI = (() => {
  const { meses, mesesCurtos } = APP_CONFIG;
  const reduzido = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const CIRCUNFERENCIA = 2 * Math.PI * 66;
  const CHAVE_UI = "tsuki.ui.v2";

  let mesAtual = new Date().getMonth();
  let anoAtual = new Date().getFullYear();
  const periodoAtual = () => Periodo.de(anoAtual, mesAtual);
  const membrosDoMes = () => PaymentService.membros(periodoAtual());
  let ultimoFoco = null;
  let estadoRede = "ocioso";       // ocioso | sincronizando | online | offline | erro
  let assinaturaAtual = null;      // evita re-renderizar (e re-animar) sem mudança
  let avisoOfflineDado = false;
  const chips = [];
  const el = {};

  const TITULOS_REDE = {
    sincronizando: "Sincronizando com o servidor…",
    online: "Dados sincronizados com o servidor",
    offline: "Sem conexão agora: exibindo o último estado salvo neste navegador",
    erro: "Não foi possível carregar do servidor. Tente recarregar a página."
  };

  const REF_IDS = [
    "rail", "railPrev", "railNext", "listaPessoas", "listaContagem",
    "resumoMes", "resumoAno", "ringFill", "barFill", "bar",
    "pctNum", "nPagos", "nPendentes", "resumoTexto",
    "pillResumo", "anoGrande", "anoPrev", "anoNext", "grupoTag", "toast",
    "btnEntrar", "btnSair", "loginModal", "loginForm",
    "loginEmail", "loginSenha", "loginErro", "loginSubmit", "btnFecharLogin", "btnVerSenha",
    "btnPessoas", "pessoasModal", "pessoasLista", "pessoasErro", "btnNovaPessoa",
    "ateModal", "ateForm", "ateTitulo", "ateMes", "atePrevia", "ateErro", "ateSubmit"
  ];

  const ICONE_CHECK =
    `<svg class="ic ic-paga" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`;
  const ICONE_RELOGIO =
    `<svg class="ic ic-pendente" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>`;
  /** Nomes são editáveis: sempre escapar antes de montar HTML. */
  const escapar = (texto) => String(texto).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  /* ─────────── inicialização ─────────── */
  function iniciar() {
    REF_IDS.forEach((id) => { el[id] = document.getElementById(id); });
    ({ ano: anoAtual, mes: mesAtual } = periodoPreferido());
    construirChips();
    selecionarMes(mesAtual, { primeiraVez: true });
    ligarEventosGlobais();
    ligarEventosAutenticacao();
    ligarEventosGrupo();
    definirEstadoRede(estadoRede);
  }

  /* ─────────── estado da rede (sincronização) ─────────── */
  function definirEstadoRede(estado) {
    estadoRede = estado;
    if (!el.pillResumo) return; // UI ainda não iniciou: só guarda o estado

    el.pillResumo.classList.toggle("is-sync", estado === "sincronizando");
    el.pillResumo.classList.toggle("is-off", estado === "offline" || estado === "erro");
    el.pillResumo.title = TITULOS_REDE[estado] || "";

    if ((estado === "offline" || estado === "erro") && !avisoOfflineDado) {
      avisoOfflineDado = true;
      mostrarToast(PaymentService.carregado()
        ? "Sem resposta do servidor: mostrando o último estado salvo."
        : "Sem resposta do servidor: não foi possível carregar os pagamentos.");
    }
    if (estado === "online") avisoOfflineDado = false;

    // Primeira visita, ainda sem nada para mostrar: esqueleto no lugar da lista.
    if (estado === "sincronizando" && !PaymentService.carregado()) renderizarEsqueleto(true);
    if (estado === "erro" && !PaymentService.carregado()) renderizarFalha();

    atualizarPill();
  }

  /** Cartões placeholder enquanto a primeira consulta não volta. */
  function renderizarEsqueleto(forcar = false) {
    if (!el.listaPessoas) return;
    if (!forcar && el.listaPessoas.childElementCount) return;
    const frag = document.createDocumentFragment();
    APP_CONFIG.pessoasPadrao.forEach((_, i) => {
      const card = document.createElement("article");
      card.className = "pessoa skeleton";
      card.setAttribute("aria-hidden", "true");
      card.style.setProperty("--i", i);
      card.innerHTML = `
        <span class="sk sk-avatar"></span>
        <span class="pessoa-info"><span class="sk sk-linha"></span><span class="sk sk-linha curta"></span></span>
        <span class="sk sk-switch"></span>`;
      frag.appendChild(card);
    });
    el.listaPessoas.replaceChildren(frag);
    el.listaContagem.textContent = "carregando…";
    assinaturaAtual = null; // força a renderização real quando os dados chegarem
  }

  /** Última alternativa: sem cache e sem servidor, avisa em vez de mentir. */
  function renderizarFalha() {
    if (!el.listaPessoas) return;
    const box = document.createElement("div");
    box.className = "falha-carga";
    box.setAttribute("role", "status");
    box.innerHTML = `
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.3 3.9 2.6 17.4a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4.2"/><circle cx="12" cy="16.6" r=".9"/></svg>
      <p><strong>Não foi possível carregar os pagamentos.</strong>
         Confira sua conexão. Se o site ficou muito tempo sem visitas, o projeto
         Supabase pode estar pausado por inatividade — basta retomá-lo no painel
         (o keep-alive do repositório evita isso).</p>
      <button class="btn-recarregar mono" type="button">Tentar novamente</button>`;
    box.querySelector(".btn-recarregar").addEventListener("click", () => location.reload());
    el.listaPessoas.replaceChildren(box);
    el.listaContagem.textContent = "sem dados";
    assinaturaAtual = null;
  }

  const assinaturaAtualDe = () => `${periodoAtual()}|${PaymentService.assinatura()}`;

  /* ─────────── meses ─────────── */
  function construirChips() {
    meses.forEach((_, i) => {
      const chip = document.createElement("button");
      chip.className = "mes-chip";
      chip.type = "button";
      chip.setAttribute("role", "tab");
      chip.id = `mes-${i}`;
      chip.setAttribute("aria-controls", "listaPessoas");
      chip.innerHTML =
        `<span class="chip-nome">${mesesCurtos[i]}</span>` +
        `<span class="chip-dot" aria-hidden="true"></span>`;
      chip.addEventListener("click", () => selecionarMes(i));
      el.rail.appendChild(chip);
      chips.push(chip);
    });
  }

  function selecionarMes(indice, opcoes = {}) {
    mesAtual = indice;
    salvarPeriodoPreferido();
    atualizarSeletorDeAno();

    chips.forEach((chip, i) => {
      const ativo = i === indice;
      chip.classList.toggle("ativo", ativo);
      chip.setAttribute("aria-selected", ativo ? "true" : "false");
      chip.tabIndex = ativo ? 0 : -1;
    });
    el.listaPessoas.setAttribute("aria-labelledby", `mes-${indice}`);

    el.resumoMes.textContent = meses[indice];
    el.resumoAno.textContent = `· ${anoAtual}`;
    if (!opcoes.primeiraVez && !reduzido) retrucar(el.resumoMes, "troca");

    renderizarCartoes();
    atualizarResumo();
    atualizarDots();
    atualizarPill();
    rolarChipAtivo(opcoes.primeiraVez);
    document.title = `TSUKI · ${meses[indice]} ${anoAtual}`;
  }

  /* ─────────── ano ─────────── */
  function atualizarSeletorDeAno() {
    const { min, max } = PaymentService.limitesDeAno();
    el.anoGrande.textContent = anoAtual;
    el.anoPrev.disabled = anoAtual <= min;
    el.anoNext.disabled = anoAtual >= max;
  }

  function mudarAno(passo) {
    const { min, max } = PaymentService.limitesDeAno();
    const novo = Math.min(max, Math.max(min, anoAtual + passo));
    if (novo === anoAtual) return;
    anoAtual = novo;
    selecionarMes(mesAtual);
  }

  function rolarChipAtivo(imediato) {
    chips[mesAtual].scrollIntoView({
      behavior: imediato || reduzido ? "auto" : "smooth",
      inline: "center",
      block: "nearest"
    });
  }

  /* ─────────── cartões ─────────── */
  function renderizarCartoes() {
    // Ainda não chegou nada (nem cache, nem servidor): mostra o esqueleto.
    if (!PaymentService.carregado()) {
      renderizarEsqueleto(true);
      return;
    }
    const admin = AuthService.ehAdmin();
    const frag = document.createDocumentFragment();

    const membros = membrosDoMes();
    membros.forEach((nome, i) => {
      const pago = PaymentService.estaPago(periodoAtual(), nome);
      const card = document.createElement("article");
      card.className = "pessoa" + (pago ? " is-paga" : "");
      card.dataset.pessoa = nome;
      card.style.setProperty("--i", i);

      card.innerHTML = `
        <span class="pessoa-num" aria-hidden="true">${String(i + 1).padStart(2, "0")}</span>
        <div class="pessoa-avatar" aria-hidden="true">
          <span>${escapar([...nome][0])}</span>
          <span class="av-check"><svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg></span>
        </div>
        <div class="pessoa-info">
          <h3>${escapar(nome)}</h3>
          <p class="pessoa-status">
            ${ICONE_CHECK}${ICONE_RELOGIO}
            <span class="status-txt">${textoStatus(nome, pago)}</span>
          </p>
          <button class="btn-ate mono" type="button"
                  aria-label="Marcar ${escapar(nome)} como pago até um mês">Pago até…</button>
        </div>
        <button class="switch" type="button" role="switch"
                aria-checked="${pago}"
                aria-disabled="${!admin}"
                aria-label="${escapar(rotuloSwitch(nome, pago))}">
          <span class="knob">
            <svg class="knob-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>
            <svg class="knob-lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5.5" y="10.5" width="13" height="9" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>
          </span>
        </button>`;
      card.addEventListener("click", () => alternar(nome, card));
      card.querySelector(".btn-ate").addEventListener("click", (e) => {
        e.stopPropagation();
        abrirPagoAte(nome);
      });
      frag.appendChild(card);
    });
    if (!membros.length) {
      const vazio = document.createElement("p");
      vazio.className = "lista-vazia";
      vazio.textContent = "Ninguém fazia parte do grupo neste mês.";
      frag.appendChild(vazio);
    }

    el.listaPessoas.replaceChildren(frag);
    el.listaContagem.textContent = `${contarPessoas(membros.length)} · ${meses[mesAtual]}`;
    assinaturaAtual = assinaturaAtualDe();
  }

  const contarPessoas = (n) => `${n} ${n === 1 ? "pessoa" : "pessoas"}`;

  /** Quem pagou adiantado mostra até quando está coberto. */
  function textoStatus(nome, pago) {
    if (!pago) return "Pagamento pendente";
    const ate = PaymentService.pagoAte(nome);
    return ate !== null && ate > Periodo.atual() && ate >= periodoAtual()
      ? `Pago até ${Periodo.rotulo(ate)}`
      : "Pagamento confirmado";
  }

  const rotuloSwitch = (nome, pago) =>
    pago
      ? `Desmarcar pagamento de ${nome} em ${meses[mesAtual]} de ${anoAtual}`
      : `Marcar ${nome} como pago em ${meses[mesAtual]} de ${anoAtual}`;

  /* ─────────── alternância de pagamento ─────────── */
  async function alternar(nome, card) {
    if (!AuthService.ehAdmin()) {
      avisarBloqueio(card);
      return;
    }

    const estavaPago = card.classList.contains("is-paga");
    const gravacao = PaymentService.alternar(periodoAtual(), nome); // já muda o estado local
    aplicarEstado(card, nome, !estavaPago);

    try {
      await gravacao;
      atualizarResumo();
      atualizarDots();
      atualizarPill();
    } catch (erro) {
      console.error("TSUKI: falha ao salvar.", erro);
      aplicarEstado(card, nome, estavaPago);
      atualizarResumo();
      atualizarDots();
      atualizarPill();
      mostrarToast("Não foi possível salvar. Alteração desfeita.");
    }
  }

  function avisarBloqueio(card) {
    retrucar(card.querySelector(".switch"), "negar");
    mostrarToast("Faça login para alterar os pagamentos.");
  }

  function aplicarEstado(card, nome, pago) {
    card.classList.toggle("is-paga", pago);
    const botao = card.querySelector(".switch");
    botao.setAttribute("aria-checked", String(pago));
    botao.setAttribute("aria-label", rotuloSwitch(nome, pago));
    card.querySelector(".status-txt").textContent = textoStatus(nome, pago);

    if (pago && !reduzido) {
      retrucar(card, "flash");
      emitirFaiscas(card, botao);
    }
  }

  function emitirFaiscas(card, origem) {
    const cx = origem.offsetLeft + origem.offsetWidth / 2;
    const cy = origem.offsetTop + origem.offsetHeight / 2;
    for (let i = 0; i < 9; i++) {
      const f = document.createElement("span");
      f.className = "spark";
      const angulo = (Math.PI * 2 * i) / 9 + Math.random() * 0.5;
      const dist = 26 + Math.random() * 26;
      f.style.left = `${cx}px`;
      f.style.top = `${cy}px`;
      f.style.setProperty("--dx", `${Math.cos(angulo) * dist}px`);
      f.style.setProperty("--dy", `${Math.sin(angulo) * dist}px`);
      card.appendChild(f);
      f.addEventListener("animationend", () => f.remove());
    }
  }

  /* ─────────── resumo ─────────── */
  function atualizarResumo() {
    const total = membrosDoMes().length;
    const pagos = PaymentService.contagemPagos(periodoAtual());
    const pendentes = total - pagos;
    const pct = total ? Math.round((pagos / total) * 100) : 0;
    el.grupoTag.textContent = `Grupo de ${total}`;

    el.ringFill.style.strokeDashoffset = CIRCUNFERENCIA * (1 - pct / 100);
    el.barFill.style.width = `${pct}%`;
    el.bar.setAttribute("aria-valuenow", pct);

    definirNumero(el.pctNum, pct);
    definirNumero(el.nPagos, pagos);
    definirNumero(el.nPendentes, pendentes);

    if (pagos === 0) {
      el.resumoTexto.textContent = "Nenhum pagamento confirmado neste mês.";
    } else if (pagos === total) {
      el.resumoTexto.textContent = "Todos os pagamentos confirmados. Mês fechado!";
    } else {
      el.resumoTexto.innerHTML = `<strong>${pagos}</strong> de ${total} pagamentos confirmados.`;
    }
  }

  function definirNumero(elemento, alvo) {
    const atual = Number(elemento.textContent) || 0;
    if (atual === alvo) return;
    if (reduzido) { elemento.textContent = alvo; return; }

    cancelAnimationFrame(elemento._raf);
    const inicio = performance.now();
    const duracao = 480;
    const passo = (agora) => {
      const p = Math.min(1, (agora - inicio) / duracao);
      const suave = 1 - Math.pow(1 - p, 3);
      elemento.textContent = Math.round(atual + (alvo - atual) * suave);
      if (p < 1) elemento._raf = requestAnimationFrame(passo);
    };
    elemento._raf = requestAnimationFrame(passo);
  }

  function atualizarDots() {
    meses.forEach((_, i) => {
      const periodo = Periodo.de(anoAtual, i);
      const total = PaymentService.membros(periodo).length;
      const n = PaymentService.contagemPagos(periodo);
      chips[i].dataset.nivel = n === 0 ? "nenhum" : n === total ? "completo" : "parcial";
    });
  }

  function atualizarPill() {
    const pagos = PaymentService.contagemPagos(periodoAtual());
    const selo = estadoRede === "sincronizando"
      ? '<i class="pill-dot sync" aria-hidden="true"></i>'
      : (estadoRede === "offline" || estadoRede === "erro")
        ? '<i class="pill-dot off" aria-hidden="true"></i>'
        : "";
    el.pillResumo.innerHTML =
      `${selo}${mesesCurtos[mesAtual]} · <b>${pagos}/${membrosDoMes().length}</b> pagos`;
  }

  /* ─────────── modo admin / visitante ─────────── */
  function definirModoAdmin(ativo) {
    document.body.classList.toggle("modo-admin", ativo);
    document.body.classList.toggle("modo-visitante", !ativo);
    document.querySelectorAll(".switch").forEach((s) =>
      s.setAttribute("aria-disabled", String(!ativo))
    );
  }

  function sincronizar() {
    if (!el.listaPessoas) return;
    if (assinaturaAtualDe() !== assinaturaAtual) renderizarCartoes();
    atualizarSeletorDeAno();
    atualizarResumo();
    atualizarDots();
    atualizarPill();
  }

  /* ─────────── autenticação (interface) ─────────── */
  function ligarEventosAutenticacao() {
    el.btnEntrar.addEventListener("click", abrirLogin);
    el.btnFecharLogin.addEventListener("click", fecharLogin);
    el.btnSair.addEventListener("click", sairDaConta);
    el.loginModal.addEventListener("click", (e) => {
      if (e.target === el.loginModal) fecharLogin();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && el.loginModal.classList.contains("aberto")) fecharLogin();
    });
    el.loginForm.addEventListener("submit", enviarLogin);

    el.btnVerSenha.addEventListener("click", () => {
      const mostrando = el.loginSenha.type === "text";
      el.loginSenha.type = mostrando ? "password" : "text";
      el.btnVerSenha.classList.toggle("mostrando", !mostrando);
      el.btnVerSenha.setAttribute("aria-pressed", String(!mostrando));
      el.btnVerSenha.setAttribute("aria-label", mostrando ? "Mostrar senha" : "Ocultar senha");
      el.loginSenha.focus();
    });
  }

  function abrirLogin() {
    ultimoFoco = document.activeElement;
    el.loginErro.textContent = "";
    el.loginModal.classList.add("aberto");
    setTimeout(() => el.loginEmail.focus(), 80);
  }

  function fecharLogin() {
    el.loginModal.classList.remove("aberto");
    if (ultimoFoco && typeof ultimoFoco.focus === "function") ultimoFoco.focus();
  }

  async function enviarLogin(e) {
    e.preventDefault();
    const email = el.loginEmail.value.trim();
    const senha = el.loginSenha.value;
    if (!email || !senha) {
      el.loginErro.textContent = "Informe e-mail e senha.";
      return;
    }
    el.loginSubmit.disabled = true;
    el.loginSubmit.textContent = "Entrando…";
    el.loginErro.textContent = "";
    try {
      await AuthService.entrar(email, senha);
      el.loginForm.reset();
      fecharLogin();
      mostrarToast("Bem-vindo, administrador.");
    } catch (erro) {
      el.loginErro.textContent = mensagemErroLogin(erro);
    } finally {
      el.loginSubmit.disabled = false;
      el.loginSubmit.textContent = "Entrar";
    }
  }

  function mensagemErroLogin(erro) {
    const msg = erro?.message || "";
    if (msg.includes("não configurado")) return "Supabase ainda não configurado (js/supabase-client.js).";
    if (msg.includes("Invalid login credentials")) return "E-mail ou senha inválidos.";
    if (msg.includes("Email not confirmed")) return "Confirme seu e-mail antes de entrar.";
    if (msg.includes("rate limit")) return "Muitas tentativas. Aguarde um instante.";
    return "Não foi possível entrar. Tente novamente.";
  }

  async function sairDaConta() {
    try {
      await AuthService.sair();
      mostrarToast("Sessão encerrada.");
    } catch (erro) {
      console.error(erro);
      mostrarToast("Não foi possível sair.");
    }
  }

  /* ─────────── janelas do admin ─────────── */
  function abrirModal(modal, foco) {
    ultimoFoco = document.activeElement;
    modal.classList.add("aberto");
    setTimeout(() => foco?.focus(), 80);
  }

  function fecharModal(modal) {
    if (!modal.classList.contains("aberto")) return;
    modal.classList.remove("aberto");
    if (ultimoFoco?.isConnected) ultimoFoco.focus();
  }

  function mensagemErroGravacao(erro) {
    if (erro?.code === "23505") return "Já existe esse registro. Recarregue a página e confira.";
    if (erro?.code === "23503") return "Essa pessoa tem pagamentos registrados e não pode ser removida.";
    if (erro?.code === "42501") return "Sem permissão. Saia e entre de novo como admin.";
    return "Não foi possível salvar. Confira a conexão e tente de novo.";
  }

  function ligarEventosGrupo() {
    [el.pessoasModal, el.ateModal].forEach((modal) => {
      modal.addEventListener("click", (e) => {
        if (e.target === modal || e.target.closest("[data-fechar]")) fecharModal(modal);
      });
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      fecharModal(el.pessoasModal);
      fecharModal(el.ateModal);
    });
    el.btnPessoas.addEventListener("click", abrirPessoas);
    el.btnNovaPessoa.addEventListener("click", () => {
      const linha = criarLinhaPessoa(null);
      el.pessoasLista.appendChild(linha);
      linha.querySelector("input").focus();
    });
    el.ateMes.addEventListener("change", atualizarPreviaAte);
    el.ateForm.addEventListener("submit", enviarPagoAte);
  }

  /* ── "Pago até": marca vários meses de uma vez ── */
  let pessoaAte = null;

  function abrirPagoAte(nome) {
    if (!AuthService.ehAdmin()) return;
    const abertos = PaymentService.mesesEmAberto(nome, PaymentService.ultimoPeriodo());
    if (!abertos.length) {
      mostrarToast(`${nome} já está com tudo pago até ${Periodo.rotulo(PaymentService.ultimoPeriodo())}.`);
      return;
    }
    pessoaAte = nome;
    el.ateTitulo.textContent = nome;
    el.ateErro.textContent = "";
    el.ateMes.replaceChildren(...abertos.map((p) => new Option(Periodo.rotulo(p), p)));
    el.ateMes.value = abertos.find((p) => p >= periodoAtual()) ?? abertos.at(-1);
    atualizarPreviaAte();
    abrirModal(el.ateModal, el.ateMes);
  }

  function atualizarPreviaAte() {
    const lista = PaymentService.mesesEmAberto(pessoaAte, Number(el.ateMes.value));
    el.atePrevia.textContent =
      `${lista.length === 1 ? "Vai marcar 1 mês" : `Vai marcar ${lista.length} meses`}: ` +
      lista.map(Periodo.rotulo).join(", ") + ".";
  }

  async function enviarPagoAte(e) {
    e.preventDefault();
    const nome = pessoaAte;
    const ate = Number(el.ateMes.value);
    el.ateSubmit.disabled = true;
    el.ateErro.textContent = "";
    try {
      await PaymentService.marcarAte(nome, ate);
      sincronizar();
      fecharModal(el.ateModal);
      mostrarToast(`${nome}: pago até ${Periodo.rotulo(ate)}.`);
    } catch (erro) {
      console.error("TSUKI: falha ao marcar vários meses.", erro);
      el.ateErro.textContent = mensagemErroGravacao(erro);
    } finally {
      el.ateSubmit.disabled = false;
    }
  }

  /* ── Pessoas do grupo ── */
  function abrirPessoas() {
    if (!PaymentService.pessoasEditaveis()) {
      mostrarToast("Falta rodar o SQL 0003 no Supabase para editar as pessoas.");
      return;
    }
    renderizarPessoas();
    abrirModal(el.pessoasModal, el.pessoasLista.querySelector("input"));
  }

  function renderizarPessoas() {
    el.pessoasErro.textContent = "";
    el.pessoasLista.replaceChildren(...PaymentService.pessoas().map(criarLinhaPessoa));
  }

  function criarLinhaPessoa(pessoa) {
    const linha = document.createElement("form");
    linha.className = "pessoa-linha";
    linha.innerHTML = `
      <label class="login-campo campo-nome"><span>Nome</span>
        <input name="nome" maxlength="40" required autocomplete="off"></label>
      <label class="login-campo"><span>Entrou em</span><select name="entrada"></select></label>
      <label class="login-campo"><span>Último mês</span><select name="saida"></select></label>
      <div class="pessoa-acoes">
        <button class="btn-remover mono" type="button">Remover</button>
        <button class="btn-salvar mono" type="submit">Salvar</button>
      </div>`;
    const { nome, entrada, saida } = linha.elements;
    const min = Periodo.de(PaymentService.limitesDeAno().min, 0);
    const opcoes = [];
    for (let p = min; p <= PaymentService.ultimoPeriodo(); p += 1) opcoes.push(p);
    entrada.append(...opcoes.map((p) => new Option(Periodo.rotulo(p), Periodo.paraData(p))));
    saida.append(new Option("Continua", ""),
      ...opcoes.map((p) => new Option(Periodo.rotulo(p), Periodo.paraData(p))));

    nome.value = pessoa?.nome ?? "";
    entrada.value = pessoa?.entrada ?? Periodo.paraData(Periodo.atual());
    saida.value = pessoa?.saida ?? "";

    const remover = linha.querySelector(".btn-remover");
    remover.hidden = !!pessoa && PaymentService.temPagamentos(pessoa.nome);
    remover.addEventListener("click", () => {
      if (!pessoa) { linha.remove(); return; }
      gravarPessoa(linha, () => PaymentService.removerPessoa(pessoa), `${pessoa.nome} saiu da lista.`);
    });

    linha.addEventListener("submit", (e) => {
      e.preventDefault();
      const novo = nome.value.trim();
      if (!novo) { el.pessoasErro.textContent = "Informe o nome."; return; }
      if (PaymentService.pessoas().some((p) =>
        p.id !== pessoa?.id && p.nome.toLowerCase() === novo.toLowerCase())) {
        el.pessoasErro.textContent = `Já existe alguém chamado ${novo}.`;
        return;
      }
      if (saida.value && saida.value < entrada.value) {
        el.pessoasErro.textContent = "O último mês não pode ser antes da entrada.";
        return;
      }
      const dados = { nome: novo, entrada: entrada.value, saida: saida.value || null };
      if (pessoa) Object.assign(dados, { id: pessoa.id, ordem: pessoa.ordem });
      gravarPessoa(linha, () => PaymentService.salvarPessoa(dados), `${novo}: alteração salva.`);
    });
    return linha;
  }

  async function gravarPessoa(linha, acao, mensagem) {
    const botoes = linha.querySelectorAll("button");
    botoes.forEach((b) => { b.disabled = true; });
    el.pessoasErro.textContent = "";
    try {
      await acao();
      sincronizar();
      renderizarPessoas();
      mostrarToast(mensagem);
    } catch (erro) {
      console.error("TSUKI: falha ao salvar pessoa.", erro);
      el.pessoasErro.textContent = mensagemErroGravacao(erro);
      botoes.forEach((b) => { b.disabled = false; });
    }
  }

  /* ─────────── utilidades ─────────── */
  function retrucar(elemento, classe) {
    elemento.classList.remove(classe);
    void elemento.offsetWidth;
    elemento.classList.add(classe);
  }

  function mostrarToast(mensagem) {
    el.toast.textContent = mensagem;
    el.toast.classList.add("visivel");
    clearTimeout(el.toast._tempo);
    el.toast._tempo = setTimeout(() => el.toast.classList.remove("visivel"), 2600);
  }

  /** Reabre no último mês visto; quando o mês vira, volta sozinho para o atual. */
  function periodoPreferido() {
    const hoje = Periodo.atual();
    let periodo = hoje;
    try {
      const salvo = JSON.parse(localStorage.getItem(CHAVE_UI));
      if (salvo?.vistoEm === hoje && Number.isInteger(salvo.periodo)) periodo = salvo.periodo;
    } catch { /* ignora */ }
    return { ano: Periodo.ano(periodo), mes: Periodo.mes(periodo) };
  }

  function salvarPeriodoPreferido() {
    try {
      localStorage.setItem(CHAVE_UI, JSON.stringify({
        periodo: periodoAtual(), vistoEm: Periodo.atual()
      }));
    } catch { /* ignora */ }
  }

  /* ─────────── rail: setas + teclado ─────────── */
  let setasAgendadas = false;

  function ligarEventosGlobais() {
    el.anoPrev.addEventListener("click", () => mudarAno(-1));
    el.anoNext.addEventListener("click", () => mudarAno(1));
    el.railPrev.addEventListener("click", () => deslocarRail(-1));
    el.railNext.addEventListener("click", () => deslocarRail(1));
    el.rail.addEventListener("scroll", agendarSetas, { passive: true });
    window.addEventListener("resize", atualizarSetas);
    window.addEventListener("load", atualizarSetas);

    el.rail.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      e.preventDefault();
      const passo = e.key === "ArrowRight" ? 1 : -1;
      const alvo = (mesAtual + passo + 12) % 12;
      selecionarMes(alvo);
      chips[alvo].focus();
    });

    atualizarSetas();
  }

  function deslocarRail(direcao) {
    el.rail.scrollBy({ left: direcao * 260, behavior: reduzido ? "auto" : "smooth" });
  }

  function agendarSetas() {
    if (setasAgendadas) return;
    setasAgendadas = true;
    requestAnimationFrame(() => { atualizarSetas(); setasAgendadas = false; });
  }

  function atualizarSetas() {
    const rola = el.rail.scrollWidth > el.rail.clientWidth + 4;
    el.railPrev.disabled = !rola || el.rail.scrollLeft <= 4;
    el.railNext.disabled = !rola || el.rail.scrollLeft + el.rail.clientWidth >= el.rail.scrollWidth - 4;
  }

  return { iniciar, definirModoAdmin, definirEstadoRede, sincronizar };
})();
