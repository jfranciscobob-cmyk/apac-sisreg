import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, ErroApi, type Apac, type Cadastros, type Filtros, type Usuario } from "./api";
import { laudoFinal, pendencias, dataBR, conferirNumeroApac, exigeCpf, quintoDigitoExigido, datasProcedimentos, documentoPaciente, type Laudo, type Contexto, type ConfigOci } from "../shared/laudo";
import { abrirPdf, gerarLaudos } from "./pdf";
import { Configuracoes, MinhaConta } from "./Configuracoes";
import { EditorApac } from "./EditorApac";
import { Faturamento } from "./Faturamento";
import { Raca } from "./Raca";

type Ctx = { eu: Usuario; cad: Cadastros; recarregarCad: () => Promise<void>; aviso: (t: string, erro?: boolean) => void };
export const AppCtx = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(AppCtx);

export function ctxDe(a: Pick<Apac, "tipo" | "oci_codigo" | "extras">, cad: Cadastros): Contexto {
  const s = (k: string) => String(cad.configuracao[k] ?? "");
  return { procs: cad.procedimentos, profs: cad.profissionais, ocis: cad.ocis, racaPadrao: String(cad.configuracao.raca_padrao ?? ""),
    enderecoRef: { tipo: s("end_ref_tipo"), logradouro: s("end_ref_logradouro"), numero: s("end_ref_numero"), bairro: s("end_ref_bairro"), cep: s("end_ref_cep") },
    tipo: a.tipo, oci_codigo: a.oci_codigo, extras: a.extras ?? [] };
}
export function laudoDe(a: Apac, cad: Cadastros): Laudo {
  return laudoFinal(a.sisreg, a.ajustes, ctxDe(a, cad));
}
export function pendenciasDe(a: Apac, l: Laudo, cad: Cadastros) { return pendencias(l, ctxDe(a, cad)); }
export function cpfObrigatorioDe(a: Apac, l: Laudo, cad: Cadastros) { return exigeCpf(a.tipo, l.proc_codigo, cad.procedimentos); }
export function datasDe(a: Apac) {
  const proprios = a.execucao ?? a.sisreg.procedimentos ?? [];
  return datasProcedimentos([...proprios, ...(a.extras ?? []).flatMap((x) => x.procedimentos ?? [])], a.data_marcacao);
}

export async function imprimir(lista: Apac[], cad: Cadastros, aviso: Ctx["aviso"]) {
  if (!lista.length) return;
  try {
    const bytes = await gerarLaudos(lista.map((a) => ({
      laudo: laudoDe(a, cad), codigo: a.codigo_solicitacao, cpf: cpfObrigatorioDe(a, laudoDe(a, cad), cad),
      aut: a.status === "autorizada" ? a : null,
    })));
    await abrirPdf(bytes, lista.length === 1 ? `APAC-${lista[0]!.numero_apac ?? lista[0]!.codigo_solicitacao}.pdf` : "laudos-apac.pdf");
    api("apac-impressa", { ids: lista.map((a) => a.id) }).catch(() => {});
  } catch (e) { aviso("Não foi possível gerar o PDF: " + (e as Error).message, true); }
}

// ------------------------------------------------------------
export default function App() {
  const [eu, setEu] = useState<Usuario | null | undefined>(undefined);
  const [setup, setSetup] = useState(false);
  const carregar = useCallback(async () => {
    try {
      const s = await api<{ precisa: boolean }>("setup-status");
      setSetup(s.precisa);
      const r = await api<{ usuario: Usuario | null }>("eu");
      setEu(r.usuario);
    } catch { setEu(null); }
  }, []);
  useEffect(() => { carregar(); }, [carregar]);
  if (eu === undefined) return <div className="centro">Carregando…</div>;
  if (setup) return <Instalacao pronto={carregar} />;
  if (!eu) return <Login pronto={carregar} />;
  if (eu.trocar_senha) return <TrocarSenha pronto={carregar} obrigatoria />;
  return <Principal eu={eu} sair={async () => { await api("sair", {}); setEu(null); }} recarregarEu={carregar} />;
}

function Instalacao({ pronto }: { pronto: () => void }) {
  const [f, setF] = useState({ token: "", nome: "", email: "", senha: "" });
  const [erro, setErro] = useState("");
  return (
    <form className="cartao-login" onSubmit={async (e) => { e.preventDefault(); setErro(""); try { await api("setup", f); pronto(); } catch (x) { setErro((x as Error).message); } }}>
      <h1>Instalação do sistema APAC</h1>
      <p className="mudo">Crie o primeiro administrador. O código de instalação foi informado junto com o sistema.</p>
      <label>Código de instalação<input value={f.token} onChange={(e) => setF({ ...f, token: e.target.value.trim() })} required /></label>
      <label>Seu nome<input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} required /></label>
      <label>E-mail<input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></label>
      <label>Senha (10+ caracteres, letras e números)<input type="password" value={f.senha} onChange={(e) => setF({ ...f, senha: e.target.value })} required /></label>
      {erro && <div className="erro">{erro}</div>}
      <button className="primario">Criar administrador</button>
    </form>
  );
}

function Login({ pronto }: { pronto: () => void }) {
  const [email, setEmail] = useState(""); const [senha, setSenha] = useState(""); const [erro, setErro] = useState(""); const [ocup, setOcup] = useState(false);
  return (
    <form className="cartao-login" onSubmit={async (e) => { e.preventDefault(); setErro(""); setOcup(true); try { await api("login", { email, senha }); pronto(); } catch (x) { setErro((x as Error).message); } setOcup(false); }}>
      <h1>APAC · Central de Regulação</h1>
      <p className="mudo">Prefeitura Municipal de Três Lagoas — Secretaria de Saúde</p>
      <label>E-mail<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
      <label>Senha<input type="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} required /></label>
      {erro && <div className="erro">{erro}</div>}
      <button className="primario" disabled={ocup}>{ocup ? "Entrando…" : "Entrar"}</button>
    </form>
  );
}

export function TrocarSenha({ pronto, obrigatoria }: { pronto: () => void; obrigatoria?: boolean }) {
  const [f, setF] = useState({ atual: "", nova: "", conf: "" }); const [erro, setErro] = useState("");
  return (
    <form className={obrigatoria ? "cartao-login" : "painel"} onSubmit={async (e) => {
      e.preventDefault(); setErro("");
      if (f.nova !== f.conf) return setErro("A confirmação não confere.");
      try { await api("trocar-senha", { atual: f.atual, nova: f.nova }); pronto(); } catch (x) { setErro((x as Error).message); }
    }}>
      <h2>{obrigatoria ? "Crie a sua senha" : "Trocar senha"}</h2>
      {obrigatoria && <p className="mudo">Você entrou com uma senha provisória. Crie uma senha sua para continuar.</p>}
      <label>Senha atual (ou provisória)<input type="password" value={f.atual} onChange={(e) => setF({ ...f, atual: e.target.value })} required /></label>
      <label>Nova senha (10+ caracteres, letras e números)<input type="password" value={f.nova} onChange={(e) => setF({ ...f, nova: e.target.value })} required /></label>
      <label>Repita a nova senha<input type="password" value={f.conf} onChange={(e) => setF({ ...f, conf: e.target.value })} required /></label>
      {erro && <div className="erro">{erro}</div>}
      <button className="primario">Salvar senha</button>
    </form>
  );
}

// ------------------------------------------------------------
type Aba = "revisar" | "autorizar" | "autorizadas" | "faturamento" | "raca" | "todas" | "config" | "conta";

function Principal({ eu, sair, recarregarEu }: { eu: Usuario; sair: () => void; recarregarEu: () => Promise<void> }) {
  const [cad, setCad] = useState<Cadastros | null>(null);
  const [msg, setMsg] = useState<{ t: string; erro?: boolean } | null>(null);
  const abas: { id: Aba; nome: string }[] = useMemo(() => {
    const a: { id: Aba; nome: string }[] = [];
    if (eu.papel !== "medico") a.push({ id: "revisar", nome: "1. Revisar" });
    if (eu.papel !== "operador") a.push({ id: "autorizar", nome: "2. Autorizar" });
    a.push({ id: "autorizadas", nome: "3. Autorizadas" });
    if (eu.papel !== "medico") a.push({ id: "faturamento", nome: "4. Encerrar e exportar" }, { id: "raca", nome: "Raça (SISREG)" });
    a.push({ id: "todas", nome: "Buscar" }, { id: "config", nome: "Cadastros" }, { id: "conta", nome: "Minha conta" });
    return a;
  }, [eu.papel]);
  const [aba, setAba] = useState<Aba>(abas[0]!.id);
  const recarregarCad = useCallback(async () => { setCad(await api<Cadastros>("cadastros")); }, []);
  useEffect(() => { recarregarCad().catch((e) => setMsg({ t: e.message, erro: true })); }, [recarregarCad]);
  const aviso = useCallback((t: string, erro?: boolean) => { setMsg({ t, erro }); setTimeout(() => setMsg(null), erro ? 9000 : 4500); }, []);
  if (!cad) return <div className="centro">Carregando cadastros…</div>;
  return (
    <AppCtx.Provider value={{ eu, cad, recarregarCad, aviso }}>
      <header className="topo">
        <div><strong>APAC</strong> · Central de Regulação de Três Lagoas</div>
        <nav>{abas.map((a) => <button key={a.id} className={aba === a.id ? "aba ativa" : "aba"} onClick={() => setAba(a.id)}>{a.nome}</button>)}</nav>
        <div className="quem">{eu.nome} <span className="selo">{({ admin: "Administrador", operador: "Operador", medico: "Médico autorizador" })[eu.papel]}</span> <button className="link" onClick={sair}>Sair</button></div>
      </header>
      {msg && <div className={msg.erro ? "toast erro" : "toast"} onClick={() => setMsg(null)}>{msg.t}</div>}
      <main>
        {!cad.modelo_em && <div className="alerta">Falta enviar o modelo do laudo APAC (PDF em branco) em <b>Cadastros</b> — sem ele o sistema não imprime os laudos.</div>}
        {aba === "revisar" && <Lista modo="revisar" />}
        {aba === "autorizar" && <Lista modo="autorizar" />}
        {aba === "autorizadas" && <Lista modo="autorizadas" />}
        {aba === "faturamento" && <Faturamento />}
        {aba === "raca" && <Raca />}
        {aba === "todas" && <Lista modo="todas" />}
        {aba === "config" && <Configuracoes />}
        {aba === "conta" && <MinhaConta recarregarEu={recarregarEu} />}
      </main>
    </AppCtx.Provider>
  );
}

// ------------------------------------------------------------
export const STATUS_NOME: Record<string, string> = { a_revisar: "A revisar", pronta: "Pronta p/ autorizar", autorizada: "Autorizada", negada: "Negada", cancelada: "Cancelada", agrupada: "Juntada em OCI" };

// consulta/teleconsulta entram em quase toda OCI; não servem para indicar "pode compor OCI"
const CONSULTAS_OCI = ["0301010072", "0301010307", "0301010048", "0301010315"];
/** OCIs ativas que têm este procedimento como componente (compatível). */
export function ocisDoProc(cod: string | null | undefined, ocis: ConfigOci[] = []): ConfigOci[] {
  if (!cod || CONSULTAS_OCI.includes(cod)) return [];
  return ocis.filter((o) => o.ativo !== false && (o.compativeis ?? []).includes(cod));
}

function UltimaBusca() {
  const { cad, eu, aviso, recarregarCad } = useApp();
  const [ocup, setOcup] = useState(false);
  const b = cad.buscas[0];
  const podeBuscar = eu.papel !== "medico";
  return (
    <div className="busca-sisreg">
      <div>
        {b ? <>Última busca no SISREG: <strong>{new Date(b.inicio).toLocaleString("pt-BR")}</strong>{" "}
          {b.erro ? <span className="txt-erro">— falhou: {b.erro}</span> : b.fim ? <>— {b.lidos} agendamentos lidos, {b.novas} novas, {b.canceladas} canceladas</> : "— em andamento"}</>
          : "Ainda não houve busca no SISREG."}
        {" "}<span className="mudo">({cad.procedimentos.filter((p) => p.ativo).length} procedimentos configurados · agendamentos a partir de {dataBR(String(cad.configuracao.data_inicial_busca ?? ""))})</span>
      </div>
      {podeBuscar && <button disabled={ocup} onClick={async () => {
        setOcup(true);
        try {
          const r = await api<{ lidos: number; novas: number; canceladas: number }>("sincronizar", {});
          aviso(`SISREG lido: ${r.lidos} agendamentos · ${r.novas} APACs novas · ${r.canceladas} canceladas.`);
          await recarregarCad(); window.dispatchEvent(new Event("apac-recarregar"));
        } catch (e) { aviso((e as Error).message, true); await recarregarCad(); }
        setOcup(false);
      }}>{ocup ? "Buscando no SISREG…" : "Buscar no SISREG agora"}</button>}
    </div>
  );
}

function Lista({ modo }: { modo: "revisar" | "autorizar" | "autorizadas" | "todas" }) {
  const { cad, eu, aviso } = useApp();
  const [itens, setItens] = useState<Apac[]>([]);
  const [contagem, setContagem] = useState<{ status: string; n: number; canc: number }[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [busca, setBusca] = useState("");
  const [mes, setMes] = useState("");
  const [filtro, setFiltro] = useState<"todas" | "pendencia" | "ok">(modo === "revisar" ? "ok" : "todas");
  const [contApac, setContApac] = useState<{ ok?: number; ajuste?: number }>({});
  const [proc, setProc] = useState("");
  const [medico, setMedico] = useState("");
  const [exec, setExec] = useState("");
  const [statusSel, setStatusSel] = useState("");
  const [sit, setSit] = useState("");
  const [soOci, setSoOci] = useState(false);
  const [filtros, setFiltros] = useState<Filtros | null>(null);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [aberta, setAberta] = useState<number | null>(null);
  const [lote, setLote] = useState(false);
  const [total, setTotal] = useState(0);
  const [tudoFiltrado, setTudoFiltrado] = useState(false);

  const status = modo === "revisar" ? "a_revisar" : modo === "autorizar" ? "pronta" : modo === "autorizadas" ? "autorizada" : statusSel;
  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const p: Record<string, string> = {};
      if (status) p.status = status;
      if (busca.trim()) p.q = busca.trim();
      if (mes) p.mes = mes;
      if (proc) p.proc = proc;
      if (medico) p.medico = medico;
      if (exec) p.exec = exec;
      if (sit) p.sit = sit;
      if (soOci) p.oci = "1";
      if ((modo === "revisar" || modo === "autorizar") && filtro !== "todas") p.valido = filtro === "pendencia" ? "ajuste" : "ok";
      const r = await api<{ apacs: Apac[]; contagem: typeof contagem; total: number; ok?: number; ajuste?: number }>("apacs", undefined, p);
      setItens(r.apacs); setContagem(r.contagem); setTotal(r.total ?? r.apacs.length); setContApac({ ok: r.ok, ajuste: r.ajuste }); setSel(new Set()); setTudoFiltrado(false);
    } catch (e) { aviso((e as Error).message, true); }
    setCarregando(false);
  }, [status, busca, mes, proc, medico, exec, sit, soOci, filtro, modo, aviso]);
  useEffect(() => { const t = setTimeout(carregar, busca ? 400 : 0); return () => clearTimeout(t); }, [carregar, busca]);
  useEffect(() => { const f = () => carregar(); window.addEventListener("apac-recarregar", f); return () => window.removeEventListener("apac-recarregar", f); }, [carregar]);
  useEffect(() => { api<Filtros>("apacs-filtros", undefined, status ? { status } : {}).then(setFiltros).catch(() => {}); }, [status, itens.length]);

  const comLaudo = useMemo(() => itens.map((a) => { const l = laudoDe(a, cad); return { a, l, p: pendenciasDe(a, l, cad) }; }), [itens, cad]);
  const visiveis = comLaudo.filter((x) => filtro === "todas" ? true : filtro === "pendencia" ? x.p.some((p) => p.grave) : !x.p.some((p) => p.grave));
  const n = (s: string) => contagem.find((c) => c.status === s)?.n ?? 0;
  const selecionadas = visiveis.filter((x) => sel.has(x.a.id));
  const todasMarcadas = visiveis.length > 0 && visiveis.every((x) => sel.has(x.a.id));

  return (
    <div>
      <UltimaBusca />
      <div className="resumo">
        <span>A revisar <b>{n("a_revisar")}</b></span><span>Prontas p/ autorizar <b>{n("pronta")}</b></span>
        <span>Autorizadas <b>{n("autorizada")}</b></span><span>Negadas <b>{n("negada")}</b></span><span>Canceladas <b>{n("cancelada")}</b></span>
        <span>Juntadas em OCI <b>{n("agrupada")}</b></span>
      </div>
      <div className="barra">
        <h2>{({ revisar: "Revisar laudos gerados do SISREG", autorizar: "Laudos prontos para o médico autorizar", autorizadas: "APACs autorizadas", todas: "Buscar em todas as APACs" })[modo]}</h2>
        <input placeholder="Nome, CNS, código SISREG ou nº APAC" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <label className="inline">Mês do agendamento <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} /></label>
        <select value={sit} onChange={(e) => setSit(e.target.value)} title="Situação no SISREG">
          <option value="">Todas as situações</option>
          <option value="executada">Executada (compareceu)</option>
          <option value="falta">Faltou</option>
          <option value="agendada">Agendada / não executada</option>
          <option value="cancelada">Cancelada no SISREG</option>
        </select>
        <label className="inline" title="Só agendamentos cujo procedimento compõe alguma OCI cadastrada"><input type="checkbox" checked={soOci} onChange={(e) => setSoOci(e.target.checked)} /> compõem OCI</label>
        {modo === "todas" && (
          <select value={statusSel} onChange={(e) => setStatusSel(e.target.value)} title="Status">
            <option value="">Todos os status</option>
            {Object.entries(STATUS_NOME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        )}
        {filtros && (
          <>
            <select value={proc} onChange={(e) => setProc(e.target.value)} title="Procedimento">
              <option value="">Todos os procedimentos</option>
              {filtros.procedimentos.map((x) => <option key={x.codigo} value={x.codigo}>{x.codigo} {x.nome ? "– " + x.nome : ""} ({x.n})</option>)}
            </select>
            <select value={medico} onChange={(e) => setMedico(e.target.value)} title="Médico solicitante">
              <option value="">Todos os solicitantes</option>
              {filtros.medicos.map((x) => <option key={x.nome} value={x.nome}>{x.nome}{x.eh_medico === false ? " (não médico)" : ""} ({x.n})</option>)}
            </select>
            <select value={exec} onChange={(e) => setExec(e.target.value)} title="Executante">
              <option value="">Todos os executantes</option>
              {filtros.executantes.map((x) => <option key={x.cnes} value={x.cnes}>{x.nome ?? x.cnes} ({x.n})</option>)}
            </select>
            {(proc || medico || exec || statusSel || sit || soOci) && <button className="link" onClick={() => { setProc(""); setMedico(""); setExec(""); setStatusSel(""); setSit(""); setSoOci(false); }}>limpar filtros</button>}
          </>
        )}
        {modo !== "autorizadas" && modo !== "todas" && (
          <select value={filtro} onChange={(e) => setFiltro(e.target.value as typeof filtro)} title="Esconde da lista o que está incompleto/inválido; nada é apagado">
            <option value="ok">Válidas (sem pendência)</option><option value="pendencia">Precisa ajuste (com pendência)</option><option value="todas">Todas</option>
          </select>
        )}
        {modo === "revisar" && filtro === "ok" && contApac.ajuste ? (
          <button className="link" title="Ver as que ficaram de fora por pendência" onClick={() => setFiltro("pendencia")}>{contApac.ajuste} precisam de ajuste</button>
        ) : null}
      </div>
      <div className="acoes">
        <span className="mudo">{tudoFiltrado ? `todas as ${total} que batem no filtro` : `${selecionadas.length} selecionada(s) de ${visiveis.length}`}</span>
        {modo === "revisar" && total > visiveis.length && (
          tudoFiltrado
            ? <button className="link" onClick={() => { setTudoFiltrado(false); setSel(new Set()); }}>limpar seleção</button>
            : todasMarcadas && <button className="link" onClick={() => setTudoFiltrado(true)}>Selecionar todas as {total} que batem no filtro</button>
        )}
        {modo === "revisar" && <button disabled={!selecionadas.length && !tudoFiltrado} onClick={async () => {
          if (tudoFiltrado) {
            if (!confirm(`Enviar ao médico todas as ${total} "a revisar" que batem no filtro (as que tiverem pendência ficam de fora)?`)) return;
            const r = await api<{ enviadas: number; com_pendencia: number; total: number }>("apac-enviar-filtro", { mes, proc, medico, exec, sit, q: busca, oci: soOci ? "1" : "" });
            aviso(`${r.enviadas} laudo(s) enviados ao médico${r.com_pendencia ? ` · ${r.com_pendencia} com pendência ficaram de fora` : ""}.`); carregar();
            return;
          }
          const ok = selecionadas.filter((x) => !x.p.some((p) => p.grave));
          if (ok.length < selecionadas.length) aviso(`${selecionadas.length - ok.length} com pendência ficaram de fora — corrija antes.`, true);
          if (!ok.length) return;
          const r = await api<{ alteradas: number }>("apac-status", { ids: ok.map((x) => x.a.id), status: "pronta" });
          aviso(`${r.alteradas} laudo(s) enviados para o médico autorizar.`); carregar();
        }}>Enviar {tudoFiltrado ? "todas" : "selecionadas"} para o médico</button>}
        {modo === "autorizar" && eu.papel !== "operador" && <button className="primario" disabled={!selecionadas.length} onClick={() => setLote(true)}>Autorizar selecionadas…</button>}
        <button disabled={!selecionadas.length} onClick={() => imprimir(selecionadas.map((x) => x.a), cad, aviso)}>Imprimir laudos (PDF)</button>
        {modo === "autorizadas" && <button disabled={!visiveis.length} onClick={() => baixarPlanilha(visiveis.map((x) => ({ a: x.a, l: x.l })))}>Baixar planilha (CSV)</button>}
      </div>
      {carregando ? <div className="centro">Carregando…</div> : !visiveis.length ? <div className="vazio">Nada por aqui.</div> : (
        <div className="tabela-rola">
          <table>
            <thead><tr>
              <th><input type="checkbox" checked={todasMarcadas} onChange={() => setSel(todasMarcadas ? new Set() : new Set(visiveis.map((x) => x.a.id)))} /></th>
              <th>Agendamento</th><th>Paciente</th><th>Procedimento</th><th>Executante</th><th>SISREG</th>
              {modo === "autorizadas" || modo === "todas" ? <th>Nº APAC</th> : null}
              <th>Situação</th>
            </tr></thead>
            <tbody>
              {visiveis.map(({ a, l, p }) => (
                <tr key={a.id} className={a.cancelada_sisreg ? "cancelada" : ""}>
                  <td><input type="checkbox" checked={sel.has(a.id)} onChange={() => { const s = new Set(sel); s.has(a.id) ? s.delete(a.id) : s.add(a.id); setSel(s); }} /></td>
                  <td>{dataBR(a.data_marcacao)}{a.sisreg.hora_marcacao ? <div className="mudo">{a.sisreg.hora_marcacao}</div> : null}</td>
                  <td><button className="link forte" onClick={() => setAberta(a.id)}>{l.paciente_nome || "(sem nome)"}</button><div className="mudo">{(() => { const d = documentoPaciente(l, cpfObrigatorioDe(a, l, cad)); return `${d.tipo.toUpperCase()} ${d.numero || "—"}`; })()}</div></td>
                  <td>{a.tipo === "oci" ? <span className="selo-oci">OCI</span> : null}{l.proc_codigo || "—"}<div className="mudo">{l.proc_nome || (a.tipo === "oci" ? "escolha a OCI" : "")}{l.secundarios.length ? ` + ${l.secundarios.length} secundário(s)` : ""}</div>
                    {a.tipo !== "oci" && (() => { const os = ocisDoProc(l.proc_codigo, cad.ocis); return os.length ? <div className="dica-oci" title={os.map((o) => `${o.codigo} ${o.nome}`).join("\n")}>pode compor OCI: {os.map((o) => o.nome).join(" · ")}</div> : null; })()}</td>
                  <td>{l.executante_nome}</td>
                  <td>{a.codigo_solicitacao}</td>
                  {modo === "autorizadas" || modo === "todas" ? <td>{a.numero_apac ?? "—"}</td> : null}
                  <td>
                    <span className={"st st-" + a.status}>{STATUS_NOME[a.status]}</span>
                    {a.cancelada_sisreg && <div className="txt-erro">cancelado no SISREG</div>}
                    {(a.status === "a_revisar" || a.status === "pronta") && (p.some((x) => x.grave)
                      ? <div className="txt-erro" title={p.map((x) => x.rotulo).join("\n")}>{p.filter((x) => x.grave).length} pendência(s)</div>
                      : <div className="txt-ok">completo{p.length ? ` · ${p.length} aviso(s)` : ""}</div>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {aberta !== null && <EditorApac id={aberta} fechar={(mudou) => { setAberta(null); if (mudou) carregar(); }} />}
      {lote && <AutorizarLote itens={selecionadas.map((x) => x.a)} fechar={(mudou) => { setLote(false); if (mudou) carregar(); }} />}
    </div>
  );
}

function baixarPlanilha(linhas: { a: Apac; l: Laudo }[]) {
  const cab = ["numero_apac", "data_autorizacao", "validade_inicio", "validade_fim", "codigo_sisreg", "data_agendamento", "paciente", "cpf_ou_cns", "procedimento", "nome_procedimento", "cid", "executante", "cnes_executante", "autorizador"];
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const corpo = linhas.map(({ a, l }) => [a.numero_apac, dataBR(a.data_autorizacao), dataBR(a.validade_inicio), dataBR(a.validade_fim), a.codigo_solicitacao,
    dataBR(a.data_marcacao), l.paciente_nome, l.paciente_cpf || l.paciente_cns, l.proc_codigo, l.proc_nome, l.cid_principal, l.executante_nome, l.executante_cnes, a.autorizador_nome].map(esc).join(";"));
  const blob = new Blob(["﻿" + [cab.join(";"), ...corpo].join("\r\n")], { type: "text/csv;charset=utf-8" });
  const u = URL.createObjectURL(blob); const x = document.createElement("a"); x.href = u; x.download = "apacs-autorizadas.csv"; x.click();
}

// ------------------------------------------------------------
export function AutorizarLote({ itens, fechar }: { itens: Apac[]; fechar: (mudou: boolean) => void }) {
  const { cad, eu, aviso } = useApp();
  const hoje = new Date(Date.now() - 4 * 3600_000).toISOString().slice(0, 10);
  const [data, setData] = useState(hoje);
  const [iniFixo, setIniFixo] = useState("");
  const [numeros, setNumeros] = useState<Record<number, string>>({});
  const [ocup, setOcup] = useState(false);
  const [erros, setErros] = useState<{ id: number; erro: string }[]>([]);
  const uf = String(cad.configuracao.uf ?? "50");
  const linhas = itens.map((a) => {
    const l = laudoDe(a, cad);
    const quinto = quintoDigitoExigido(a.tipo, l.proc_codigo, cad.procedimentos);
    const ini = iniFixo || datasDe(a).primeiro || data;
    const faixa = cad.faixas.find((f) => f.ativa && Number(f.restantes) > 0 && (!quinto || String(f.proximo).padStart(12, "0")[4] === quinto));
    return { a, l, quinto, ini, faixa };
  });
  return (
    <div className="modal-fundo"><div className="modal largo">
      <h2>Autorizar {itens.length} APAC(s)</h2>
      {!eu.cns && <div className="erro">Cadastre o seu CNS em "Minha conta" antes de autorizar.</div>}
      <p className="mudo">O início da validade é a <b>data do 1º procedimento</b> de cada APAC e o fim fica {String(cad.configuracao.validade_meses ?? 3)} competências depois.
        A data da autorização não pode ser depois do início da validade. Número em branco = próximo da faixa cadastrada (com o 5º dígito certo).</p>
      <div className="linha3">
        <label>Data da autorização<input type="date" value={data} onChange={(e) => setData(e.target.value)} /></label>
        <label>Início da validade (opcional: mesma data para todas)<input type="date" value={iniFixo} onChange={(e) => setIniFixo(e.target.value)} /></label>
      </div>
      <div className="tabela-rola"><table><thead><tr><th>Paciente</th><th>Procedimento</th><th>Início da validade</th><th>Nº da APAC</th></tr></thead><tbody>
        {linhas.map(({ a, l, quinto, ini, faixa }) => {
          const e = erros.find((x) => x.id === a.id);
          const num = numeros[a.id] ?? "";
          const conf = num ? conferirNumeroApac(num, { uf, quinto, ano: ini.slice(0, 4) }) : {};
          return (
            <tr key={a.id}><td>{l.paciente_nome}{e && <div className="txt-erro">{e.erro}</div>}</td>
              <td>{a.tipo === "oci" ? <span className="selo-oci">OCI</span> : null}{l.proc_codigo} {l.proc_nome}{quinto ? <div className="mudo">5º dígito exigido: {quinto}</div> : null}</td>
              <td>{dataBR(ini)}{data > ini ? <div className="txt-erro">autorização depois do início</div> : null}</td>
              <td><input placeholder={faixa ? `próximo da faixa (${faixa.restantes} livres)` : "13 dígitos"} value={num}
                  onChange={(ev) => setNumeros({ ...numeros, [a.id]: ev.target.value.replace(/\D/g, "").slice(0, 13) })} />
                {num && <div className={conf.erro ? "txt-erro" : conf.aviso ? "txt-alerta" : "txt-ok"}>{conf.erro ?? conf.aviso ?? "número confere"}</div>}
                {!num && !faixa && <div className="txt-erro">sem faixa{quinto ? ` com 5º dígito ${quinto}` : ""}: digite</div>}</td></tr>);
        })}
      </tbody></table></div>
      <div className="acoes">
        <button onClick={() => fechar(false)}>Voltar</button>
        <button className="primario" disabled={ocup || !eu.cns} onClick={async () => {
          setOcup(true);
          try {
            const r = await api<{ feitas: { id: number; numero: string; aviso?: string }[]; erros: { id: number; erro: string }[] }>("apac-autorizar", {
              itens: itens.map((a) => ({ id: a.id, numero: numeros[a.id] || undefined })), data_autorizacao: data, validade_inicio: iniFixo || undefined,
            });
            setErros(r.erros);
            const avisos = r.feitas.filter((f) => f.aviso).length;
            aviso(`${r.feitas.length} autorizada(s)${r.erros.length ? ` · ${r.erros.length} com erro (veja na lista)` : ""}${avisos ? ` · ${avisos} com aviso no número` : ""}.`, r.erros.length > 0);
            if (!r.erros.length) fechar(true);
          } catch (e) { aviso((e as Error).message, true); }
          setOcup(false);
        }}>{ocup ? "Autorizando…" : "Autorizar"}</button>
      </div>
    </div></div>
  );
}

export { ErroApi };
