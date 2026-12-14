import { useEffect, useMemo, useState } from "react";
import { api, type Apac } from "./api";
import { useApp, imprimir, AutorizarLote, ctxDe, datasDe, cpfObrigatorioDe, STATUS_NOME } from "./App";
import {
  CAMPOS_LAUDO, laudoDoSisreg, laudoFinal, pendencias, dataBR, RACAS, MOTIVOS_SAIDA, acharProfissional, quintoDigitoExigido,
  CONSULTA_ESPECIALIZADA, type Laudo, type ProcSisreg,
} from "../shared/laudo";

type Evento = { acao: string; detalhe: unknown; em: string; nome: string | null };
type Outro = { id: number; codigo_solicitacao: string; status: string; data_marcacao: string | null; executante: string | null; procedimento: string | null; agrupada_em: number | null; procedimentos: ProcSisreg[] | null };

const ACAO: Record<string, string> = {
  criada_do_sisreg: "Criada a partir do SISREG", ajustada: "Dados corrigidos", status_pronta: "Enviada para o médico", status_a_revisar: "Voltou para revisão",
  status_cancelada: "Descartada", autorizada: "Autorizada", negada: "Negada", devolvida_para_revisao: "Médico devolveu para revisão",
  reaberta: "Reaberta pelo administrador", laudo_impresso: "Laudo impresso", cancelada_no_sisreg: "Agendamento cancelado no SISREG",
  cancelada_no_sisreg_apos_autorizacao: "Agendamento cancelado no SISREG depois da autorização",
  tipo_alterado: "Tipo da APAC alterado", agendamentos_juntados: "Agendamentos juntados na OCI", juntada_na_oci: "Juntada em outra APAC (OCI)",
  agendamento_separado: "Agendamento separado da OCI", separada_da_oci: "Separada da OCI", encerrada: "Encerrada (saída)",
  exportada: "Exportada para o SIA", exportacao_desfeita: "Exportação desfeita",
};

const GRUPOS = ["Solicitante", "Paciente", "Endereço", "Procedimento", "Justificativa", "Profissional", "Executante"];

export function EditorApac({ id, fechar }: { id: number; fechar: (mudou: boolean) => void }) {
  const { cad, eu, aviso, recarregarCad } = useApp();
  const [a, setA] = useState<Apac | null>(null);
  const [ev, setEv] = useState<Evento[]>([]);
  const [form, setForm] = useState<Laudo | null>(null);
  const [mudou, setMudou] = useState(false);
  const [ocup, setOcup] = useState(false);
  const [autorizar, setAutorizar] = useState(false);
  const [outros, setOutros] = useState<Outro[] | null>(null);

  const carregar = async () => {
    const r = await api<{ apac: Apac; eventos: Evento[] }>("apac", undefined, { id: String(id) });
    setA(r.apac); setEv(r.eventos);
    setForm(laudoFinal(r.apac.sisreg, r.apac.ajustes, ctxDe(r.apac, cad)));
    if (r.apac.tipo === "oci") setOutros((await api<{ lista: Outro[] }>("apac-mesmo-paciente", undefined, { id: String(id) })).lista);
    else setOutros(null);
  };
  useEffect(() => { carregar().catch((e) => aviso(e.message, true)); }, [id]); // eslint-disable-line

  const auto = useMemo(() => a ? laudoDoSisreg(a.sisreg, ctxDe(a, cad)) : null, [a, cad]);
  if (!a || !form || !auto) return <div className="modal-fundo"><div className="modal">Carregando…</div></div>;

  const editavel = (a.status === "a_revisar" || a.status === "pronta") && eu.papel !== "medico";
  const ctx = ctxDe(a, cad);
  const pend = pendencias(form, ctx);
  const graves = pend.filter((p) => p.grave);
  const set = (k: keyof Laudo, v: unknown) => setForm({ ...form, [k]: v } as Laudo);
  const cpfObrig = cpfObrigatorioDe(a, form, cad);
  const quinto = quintoDigitoExigido(a.tipo, form.proc_codigo, cad.procedimentos);
  const datas = datasDe(a);

  const ajustesDoForm = () => {
    const out: Partial<Laudo> = {};
    for (const k of Object.keys(form) as (keyof Laudo)[]) {
      if (JSON.stringify(form[k]) !== JSON.stringify(auto[k])) (out as Record<string, unknown>)[k] = form[k];
    }
    return out;
  };
  const salvar = async (depois?: "pronta") => {
    setOcup(true);
    try {
      await api("apac-ajustar", { id: a.id, ajustes: ajustesDoForm() });
      if (depois) await api("apac-status", { ids: [a.id], status: depois });
      setMudou(true); aviso(depois ? "Enviada para o médico autorizar." : "Salvo.");
      if (depois) return fechar(true);
      await carregar();
    } catch (e) { aviso((e as Error).message, true); }
    setOcup(false);
  };
  const mudarTipo = async (tipo: "simples" | "oci", oci?: string) => {
    if (JSON.stringify(ajustesDoForm()) !== "{}" && !confirm("Salvar as correções antes de mudar o tipo? (OK = salvar e mudar)")) return;
    try {
      if (JSON.stringify(ajustesDoForm()) !== "{}") await api("apac-ajustar", { id: a.id, ajustes: ajustesDoForm() });
      await api("apac-tipo", { id: a.id, tipo, oci_codigo: oci });
      setMudou(true); await carregar();
    } catch (e) { aviso((e as Error).message, true); }
  };

  const prof = acharProfissional(cad.profissionais, a.sisreg.medico?.crm, a.sisreg.medico?.cpf);
  const ocisAtivas = cad.ocis.filter((o) => o.ativo);
  const sugestao = a.tipo === "simples" ? ocisAtivas.find((o) => o.gatilhos.some((g) => (a.sisreg.procedimentos ?? []).some((p) => p.sigtap === g))) : undefined;

  return (
    <div className="modal-fundo" onClick={(e) => { if (e.target === e.currentTarget) fechar(mudou); }}>
      <div className="modal largo">
        <div className="cab-modal">
          <div>
            <h2>{form.paciente_nome}</h2>
            <div className="mudo">SISREG {a.codigo_solicitacao} · agendado para {dataBR(a.data_marcacao)} {a.sisreg.hora_marcacao ?? ""} em {a.executante} · {a.situacao_sisreg}</div>
            {a.cancelada_sisreg && <div className="erro">Este agendamento foi CANCELADO no SISREG.</div>}
            {a.status === "agrupada" && <div className="alerta">Este agendamento foi juntado em outra APAC (OCI). Para separar, abra a OCI.</div>}
          </div>
          <button className="link" onClick={() => fechar(mudou)}>Fechar ✕</button>
        </div>

        {a.status === "autorizada" && <div className="ok-caixa">APAC nº <b>{a.numero_apac}</b> autorizada por {a.autorizador_nome} em {dataBR(a.data_autorizacao)} · validade {dataBR(a.validade_inicio)} a {dataBR(a.validade_fim)}
          {a.data_saida ? <> · saída {dataBR(a.data_saida)} ({MOTIVOS_SAIDA[a.motivo_saida ?? ""] ?? a.motivo_saida})</> : " · ainda não encerrada"}
          {a.exportacao_id ? <> · exportada na competência {a.competencia?.slice(4)}/{a.competencia?.slice(0, 4)}</> : null}</div>}
        {a.status === "negada" && <div className="erro">Negada por {a.autorizador_nome}: {a.motivo_negativa}</div>}

        {/* Tipo da APAC */}
        <div className="painel tipo-apac">
          <b>Tipo:</b>{" "}
          {editavel ? (
            <>
              <label className="inline"><input type="radio" checked={a.tipo === "simples"} onChange={() => mudarTipo("simples")} /> APAC sem OCI (procedimento agendado é o principal)</label>
              <label className="inline"><input type="radio" checked={a.tipo === "oci"} onChange={() => mudarTipo("oci", ocisAtivas[0]?.codigo)} disabled={!ocisAtivas.length} /> OCI (principal do Grupo 09)</label>
              {a.tipo === "oci" && (
                <select value={a.oci_codigo ?? ""} onChange={(e) => mudarTipo("oci", e.target.value)}>
                  <option value="">— escolha a OCI —</option>
                  {ocisAtivas.map((o) => <option key={o.codigo} value={o.codigo}>{o.codigo} – {o.nome}</option>)}
                </select>
              )}
              {!ocisAtivas.length && <span className="mudo"> (cadastre as OCIs em Cadastros)</span>}
              {sugestao && <div className="alerta">Este agendamento costuma compor a <b>{sugestao.nome}</b>. <button className="link" onClick={() => mudarTipo("oci", sugestao.codigo)}>Usar essa OCI</button></div>}
            </>
          ) : <span>{a.tipo === "oci" ? `OCI ${a.oci_codigo}` : "APAC sem OCI"}</span>}
          <div className="mudo">
            {quinto ? <>Número da APAC com 5º dígito <b>{quinto}</b>. </> : null}
            Identificação do paciente por <b>{cpfObrig ? "CPF (obrigatório)" : "CNS ou CPF"}</b>.
            {" "}1º procedimento: <b>{dataBR(datas.primeiro) || "—"}</b> (início da validade) · último: <b>{dataBR(datas.ultimo) || "—"}</b>
            {datas.todosExecutados ? " · todos realizados" : ""}
          </div>
          {a.tipo === "oci" && (
            <div className="juntar">
              <b>Agendamentos desta OCI:</b> {a.codigo_solicitacao} (este)
              {a.agrupadas.map((c) => <span key={c} className="chip">{c}{editavel && <button className="link" title="Separar" onClick={async () => {
                await api("apac-separar", { id: a.id, codigo: c }); setMudou(true); await carregar();
              }}>✕</button>}</span>)}
              {editavel && outros && outros.filter((o) => ["a_revisar", "pronta"].includes(o.status) && !o.agrupada_em).length > 0 && (
                <div>Outros agendamentos do mesmo paciente:
                  {outros.filter((o) => ["a_revisar", "pronta"].includes(o.status) && !o.agrupada_em).map((o) => (
                    <div key={o.id} className="mudo">
                      {o.codigo_solicitacao} · {dataBR(o.data_marcacao)} · {(o.procedimentos ?? []).map((p) => `${p.sigtap} ${p.nome ?? ""}`).join(", ")} · {STATUS_NOME[o.status]}
                      {" "}<button className="link" onClick={async () => {
                        try { await api("apac-juntar", { id: a.id, outros: [o.id] }); setMudou(true); await carregar(); } catch (e) { aviso((e as Error).message, true); }
                      }}>juntar nesta OCI</button>
                    </div>))}
                </div>
              )}
            </div>
          )}
        </div>

        {graves.length > 0 && <div className="erro">Falta para a APAC: {graves.map((p) => p.rotulo).join(" · ")}</div>}
        {pend.filter((p) => !p.grave).length > 0 && <div className="alerta">{pend.filter((p) => !p.grave).map((p) => p.rotulo).join(" · ")}</div>}

        {!form.solicitante_cns && a.sisreg.medico && editavel && (
          <CadastroRapidoProfissional nome={a.sisreg.medico.nome ?? ""} crm={a.sisreg.medico.crm ?? ""} cpf={a.sisreg.medico.cpf ?? ""} id={prof?.id}
            pronto={async (cns) => { await recarregarCad(); setForm({ ...form, solicitante_cns: cns }); }} />
        )}

        <div className="form-laudo">
          {GRUPOS.map((g) => (
            <fieldset key={g}><legend>{g}</legend>
              {CAMPOS_LAUDO.filter((c) => c.grupo === g).map((c) => {
                const v = form[c.campo];
                const alterado = JSON.stringify(v) !== JSON.stringify(auto[c.campo]);
                const falta = graves.some((p) => p.campo === c.campo);
                const cls = (alterado ? "alterado " : "") + (falta ? "falta" : "");
                const longo = c.campo === "observacoes" || c.campo === "diag_descricao" || c.campo === "end_logradouro";
                const so = (k: string) => c.campo === k;
                return (
                  <label key={c.campo} className={longo ? "cheio " + cls : cls} title={alterado ? `SISREG: ${String(auto[c.campo] ?? "") || "(vazio)"}` : undefined}>
                    {c.rotulo}{c.obrigatorio || (so("paciente_cpf") && cpfObrig) ? " *" : ""}{alterado ? " (corrigido)" : ""}
                    {so("raca") ? (
                      <select disabled={!editavel} value={String(v)} onChange={(e) => set("raca", e.target.value)}>
                        <option value="">— informe —</option>
                        {Object.entries(RACAS).map(([k, n]) => <option key={k} value={k}>{k} – {n}</option>)}
                      </select>
                    ) : so("sexo") ? (
                      <select disabled={!editavel} value={String(v)} onChange={(e) => set("sexo", e.target.value)}><option value="">—</option><option value="F">Feminino</option><option value="M">Masculino</option><option value="I">Indeterminado</option></select>
                    ) : so("nascimento") || so("data_solicitacao") || so("data_diagnostico") ? (
                      <input type="date" disabled={!editavel} value={String(v ?? "")} onChange={(e) => set(c.campo, e.target.value)} />
                    ) : so("observacoes") ? (
                      <textarea rows={4} disabled={!editavel} value={String(v ?? "")} onChange={(e) => set(c.campo, e.target.value)} />
                    ) : (
                      <input disabled={!editavel || (a.tipo === "oci" && (so("proc_codigo") || so("proc_nome")))} value={String(v ?? "")} onChange={(e) => set(c.campo, e.target.value)} />
                    )}
                  </label>
                );
              })}
              {g === "Paciente" && (
                <>
                  <label title="Situação de rua, cigano ou nômade — dispensados de endereço de domicílio (Cartão SUS, art. 23, §1º)">Sem endereço fixo (situação de rua, cigano ou nômade)?
                    <select disabled={!editavel} value={form.situacao_rua} onChange={(e) => set("situacao_rua", e.target.value)}><option value="N">Não</option><option value="S">Sim</option></select>
                  </label>
                  <label>Pessoa sem CPF/registro civil?
                    <select disabled={!editavel} value={form.sem_cpf} onChange={(e) => set("sem_cpf", e.target.value)}><option value="N">Não</option><option value="S">Sim</option></select>
                  </label>
                </>
              )}
              {g === "Endereço" && form.situacao_rua === "S" && (
                <div className="cheio alerta">Paciente sem endereço fixo: usa o endereço do estabelecimento de referência (configure em Configurações → Parâmetros). Logradouro, número, bairro e CEP não são exigidos.</div>
              )}
              {g === "Procedimento" && (
                <>
                  <label>Quantidade<input type="number" min={1} disabled={!editavel || a.tipo === "oci"} value={form.proc_qtd} onChange={(e) => set("proc_qtd", Number(e.target.value))} /></label>
                  <div className="cheio">
                    <b>Procedimentos secundários</b>{a.tipo === "oci" ? <span className="mudo"> — na OCI: a consulta {CONSULTA_ESPECIALIZADA} (ou teleconsulta) + pelo menos um outro; valor zerado</span> : null}
                    <div className="sec cab"><span>SIGTAP</span><span>Nome</span><span>Qtd</span><span>CBO</span><span>CNES terceiro</span><span></span></div>
                    {form.secundarios.map((s, i) => {
                      const up = (k: string, val: unknown) => set("secundarios", form.secundarios.map((x, j) => j === i ? { ...x, [k]: val } : x));
                      return (
                        <div key={i} className="sec">
                          <input placeholder="SIGTAP" disabled={!editavel} value={s.codigo} onChange={(e) => up("codigo", e.target.value.replace(/\D/g, "").slice(0, 10))} />
                          <input placeholder="Nome" disabled={!editavel} value={s.nome} onChange={(e) => up("nome", e.target.value)} />
                          <input type="number" min={1} disabled={!editavel} value={s.qtd} onChange={(e) => up("qtd", Number(e.target.value))} />
                          <input placeholder="CBO" disabled={!editavel} value={s.cbo ?? ""} onChange={(e) => up("cbo", e.target.value.replace(/\D/g, "").slice(0, 6))} />
                          <input placeholder="CNES" disabled={!editavel || a.tipo !== "oci"} value={s.cnes_terceiro ?? ""} onChange={(e) => up("cnes_terceiro", e.target.value.replace(/\D/g, "").slice(0, 7))} />
                          {editavel ? <button className="link" onClick={() => set("secundarios", form.secundarios.filter((_, j) => j !== i))}>remover</button> : <span />}
                        </div>);
                    })}
                    {editavel && form.secundarios.length < 10 && <button className="link" onClick={() => set("secundarios", [...form.secundarios, { codigo: "", nome: "", qtd: 1, cbo: "" }])}>+ procedimento secundário</button>}
                  </div>
                </>
              )}
            </fieldset>
          ))}
        </div>

        <div className="acoes fixas">
          <button onClick={() => imprimir([{ ...a, ajustes: ajustesDoForm() }], cad, aviso)}>Ver laudo em PDF</button>
          {editavel && <button disabled={ocup} onClick={() => salvar()}>Salvar correções</button>}
          {editavel && a.status === "a_revisar" && <button className="primario" disabled={ocup || graves.length > 0} title={graves.length ? "Resolva as pendências antes" : ""} onClick={() => salvar("pronta")}>Salvar e enviar ao médico</button>}
          {editavel && a.status === "pronta" && <button disabled={ocup} onClick={async () => { await api("apac-status", { ids: [a.id], status: "a_revisar" }); fechar(true); }}>Tirar da fila do médico</button>}
          {editavel && a.status !== "cancelada" && <button className="perigo" disabled={ocup} onClick={async () => {
            const motivo = prompt("Por que esta APAC não deve ser feita? (ex.: paciente desistiu, procedimento não exige APAC)");
            if (!motivo) return; await api("apac-status", { ids: [a.id], status: "cancelada", motivo }); fechar(true);
          }}>Descartar</button>}
          {a.status === "cancelada" && eu.papel !== "medico" && <button onClick={async () => { await api("apac-status", { ids: [a.id], status: "a_revisar" }); fechar(true); }}>Voltar para revisão</button>}
          {a.status === "pronta" && eu.papel !== "operador" && <>
            <button className="primario" onClick={() => setAutorizar(true)}>Autorizar…</button>
            <button onClick={async () => { const m = prompt("O que precisa ser corrigido?"); if (m === null) return; await api("apac-devolver", { id: a.id, motivo: m }); aviso("Devolvida para revisão."); fechar(true); }}>Devolver para correção</button>
            <button className="perigo" onClick={async () => { const m = prompt("Motivo da negativa:"); if (!m) return; try { await api("apac-negar", { id: a.id, motivo: m }); aviso("APAC negada."); fechar(true); } catch (e) { aviso((e as Error).message, true); } }}>Negar</button>
          </>}
          {(a.status === "autorizada" || a.status === "negada") && eu.papel === "admin" && <button onClick={async () => {
            const m = prompt("Reabrir volta a APAC para o médico e apaga o número e o encerramento. Motivo:"); if (!m) return;
            try { await api("apac-reabrir", { id: a.id, motivo: m }); fechar(true); } catch (e) { aviso((e as Error).message, true); }
          }}>Reabrir</button>}
        </div>

        <details><summary>Histórico ({ev.length})</summary>
          <ul className="historico">{ev.map((e, i) => <li key={i}>{new Date(e.em).toLocaleString("pt-BR")} — {ACAO[e.acao] ?? e.acao}{e.nome ? ` · ${e.nome}` : " · robô"}{e.detalhe && (e.detalhe as { motivo?: string }).motivo ? `: ${(e.detalhe as { motivo: string }).motivo}` : ""}</li>)}</ul>
        </details>
        {autorizar && <AutorizarLote itens={[{ ...a }]} fechar={(m) => { setAutorizar(false); if (m) fechar(true); }} />}
      </div>
    </div>
  );
}

function CadastroRapidoProfissional({ nome, crm, cpf, id, pronto }: { nome: string; crm: string; cpf: string; id?: number; pronto: (cns: string) => void }) {
  const { aviso } = useApp();
  const [cns, setCns] = useState("");
  return (
    <div className="alerta">
      O SISREG não envia o <b>CNS do profissional solicitante</b>. Informe o CNS de <b>{nome}</b> (CRM {crm || "—"}) uma vez e ele vale para todos os laudos desse médico:
      <span className="inline-form">
        <input placeholder="CNS (15 dígitos)" value={cns} onChange={(e) => setCns(e.target.value.replace(/\D/g, "").slice(0, 15))} />
        <button disabled={cns.length !== 15} onClick={async () => {
          try { await api("profissional-salvar", { id, crm, cpf, nome, cns }); aviso("CNS do médico cadastrado."); pronto(cns); } catch (e) { aviso((e as Error).message, true); }
        }}>Salvar</button>
      </span>
    </div>
  );
}
