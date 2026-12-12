import { useEffect, useMemo, useState } from "react";
import { api, type Apac } from "./api";
import { useApp, imprimir, AutorizarLote } from "./App";
import { CAMPOS_LAUDO, laudoDoSisreg, laudoFinal, pendencias, dataBR, RACAS, conferirNumeroApac, acharProfissional, type Laudo } from "../shared/laudo";

type Evento = { acao: string; detalhe: unknown; em: string; nome: string | null };

const ACAO: Record<string, string> = {
  criada_do_sisreg: "Criada a partir do SISREG", ajustada: "Dados corrigidos", status_pronta: "Enviada para o médico", status_a_revisar: "Voltou para revisão",
  status_cancelada: "Cancelada", autorizada: "Autorizada", negada: "Negada", devolvida_para_revisao: "Médico devolveu para revisão",
  reaberta: "Reaberta pelo administrador", laudo_impresso: "Laudo impresso", cancelada_no_sisreg: "Agendamento cancelado no SISREG",
  cancelada_no_sisreg_apos_autorizacao: "Agendamento cancelado no SISREG depois da autorização",
};

export function EditorApac({ id, fechar }: { id: number; fechar: (mudou: boolean) => void }) {
  const { cad, eu, aviso, recarregarCad } = useApp();
  const [a, setA] = useState<Apac | null>(null);
  const [ev, setEv] = useState<Evento[]>([]);
  const [form, setForm] = useState<Laudo | null>(null);
  const [mudou, setMudou] = useState(false);
  const [ocup, setOcup] = useState(false);
  const [autorizar, setAutorizar] = useState(false);

  const carregar = async () => {
    const r = await api<{ apac: Apac; eventos: Evento[] }>("apac", undefined, { id: String(id) });
    setA(r.apac); setEv(r.eventos);
    setForm(laudoFinal(r.apac.sisreg, r.apac.ajustes, cad.procedimentos, cad.profissionais, String(cad.configuracao.raca_padrao ?? "99")));
  };
  useEffect(() => { carregar().catch((e) => aviso(e.message, true)); }, [id]); // eslint-disable-line

  const auto = useMemo(() => a ? laudoDoSisreg(a.sisreg, cad.procedimentos, cad.profissionais, String(cad.configuracao.raca_padrao ?? "99")) : null, [a, cad]);
  if (!a || !form || !auto) return <div className="modal-fundo"><div className="modal">Carregando…</div></div>;

  const editavel = (a.status === "a_revisar" || a.status === "pronta") && eu.papel !== "medico";
  const pend = pendencias(form);
  const graves = pend.filter((p) => p.grave);
  const set = (k: keyof Laudo, v: unknown) => setForm({ ...form, [k]: v } as Laudo);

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

  const prof = acharProfissional(cad.profissionais, a.sisreg.medico?.crm, a.sisreg.medico?.cpf);

  return (
    <div className="modal-fundo" onClick={(e) => { if (e.target === e.currentTarget) fechar(mudou); }}>
      <div className="modal largo">
        <div className="cab-modal">
          <div>
            <h2>{form.paciente_nome}</h2>
            <div className="mudo">SISREG {a.codigo_solicitacao} · agendado para {dataBR(a.data_marcacao)} {a.sisreg.hora_marcacao ?? ""} em {a.executante} · {a.situacao_sisreg}</div>
            {a.cancelada_sisreg && <div className="erro">Este agendamento foi CANCELADO no SISREG.</div>}
          </div>
          <button className="link" onClick={() => fechar(mudou)}>Fechar ✕</button>
        </div>

        {a.status === "autorizada" && <div className="ok-caixa">APAC nº <b>{a.numero_apac}</b> autorizada por {a.autorizador_nome} em {dataBR(a.data_autorizacao)} · validade {dataBR(a.validade_inicio)} a {dataBR(a.validade_fim)}</div>}
        {a.status === "negada" && <div className="erro">Negada por {a.autorizador_nome}: {a.motivo_negativa}</div>}

        {graves.length > 0 && <div className="erro">Falta para a APAC: {graves.map((p) => p.rotulo).join(" · ")}</div>}
        {pend.filter((p) => !p.grave).length > 0 && <div className="alerta">{pend.filter((p) => !p.grave).map((p) => p.rotulo).join(" · ")}</div>}

        {!form.solicitante_cns && a.sisreg.medico && editavel && (
          <CadastroRapidoProfissional nome={a.sisreg.medico.nome ?? ""} crm={a.sisreg.medico.crm ?? ""} cpf={a.sisreg.medico.cpf ?? ""} id={prof?.id}
            pronto={async (cns) => { await recarregarCad(); setForm({ ...form, solicitante_cns: cns }); }} />
        )}

        <div className="form-laudo">
          {["Solicitante", "Paciente", "Procedimento", "Justificativa", "Profissional", "Executante"].map((g) => (
            <fieldset key={g}><legend>{g}</legend>
              {CAMPOS_LAUDO.filter((c) => c.grupo === g).map((c) => {
                const v = form[c.campo];
                const alterado = JSON.stringify(v) !== JSON.stringify(auto[c.campo]);
                const falta = graves.some((p) => p.campo === c.campo);
                const cls = (alterado ? "alterado " : "") + (falta ? "falta" : "");
                const longo = c.campo === "observacoes" || c.campo === "diag_descricao" || c.campo === "endereco";
                return (
                  <label key={c.campo} className={longo ? "cheio " + cls : cls} title={alterado ? `SISREG: ${String(auto[c.campo] ?? "") || "(vazio)"}` : undefined}>
                    {c.rotulo}{c.obrigatorio ? " *" : ""}{alterado ? " (corrigido)" : ""}
                    {c.campo === "raca" ? (
                      <select disabled={!editavel} value={String(v)} onChange={(e) => set("raca", e.target.value)}>
                        {Object.entries(RACAS).map(([k, n]) => <option key={k} value={k}>{k} – {n}</option>)}
                      </select>
                    ) : c.campo === "sexo" ? (
                      <select disabled={!editavel} value={String(v)} onChange={(e) => set("sexo", e.target.value)}><option value="">—</option><option value="F">Feminino</option><option value="M">Masculino</option></select>
                    ) : c.campo === "nascimento" || c.campo === "data_solicitacao" ? (
                      <input type="date" disabled={!editavel} value={String(v ?? "")} onChange={(e) => set(c.campo, e.target.value)} />
                    ) : c.campo === "observacoes" ? (
                      <textarea rows={4} disabled={!editavel} value={String(v ?? "")} onChange={(e) => set(c.campo, e.target.value)} />
                    ) : (
                      <input disabled={!editavel} value={String(v ?? "")} onChange={(e) => set(c.campo, e.target.value)} />
                    )}
                  </label>
                );
              })}
              {g === "Paciente" && (
                <label>Paciente em situação de rua?
                  <select disabled={!editavel} value={form.situacao_rua} onChange={(e) => set("situacao_rua", e.target.value)}><option value="N">Não</option><option value="S">Sim</option></select>
                </label>
              )}
              {g === "Procedimento" && (
                <>
                  <label>Quantidade<input type="number" min={1} disabled={!editavel} value={form.proc_qtd} onChange={(e) => set("proc_qtd", Number(e.target.value))} /></label>
                  <div className="cheio">
                    <b>Procedimentos secundários</b>
                    {form.secundarios.map((s, i) => (
                      <div key={i} className="sec">
                        <input placeholder="SIGTAP" disabled={!editavel} value={s.codigo} onChange={(e) => set("secundarios", form.secundarios.map((x, j) => j === i ? { ...x, codigo: e.target.value.replace(/\D/g, "").slice(0, 10) } : x))} />
                        <input placeholder="Nome" disabled={!editavel} value={s.nome} onChange={(e) => set("secundarios", form.secundarios.map((x, j) => j === i ? { ...x, nome: e.target.value } : x))} />
                        <input type="number" min={1} disabled={!editavel} value={s.qtd} onChange={(e) => set("secundarios", form.secundarios.map((x, j) => j === i ? { ...x, qtd: Number(e.target.value) } : x))} />
                        {editavel && <button className="link" onClick={() => set("secundarios", form.secundarios.filter((_, j) => j !== i))}>remover</button>}
                      </div>
                    ))}
                    {editavel && form.secundarios.length < 10 && <button className="link" onClick={() => set("secundarios", [...form.secundarios, { codigo: "", nome: "", qtd: 1 }])}>+ procedimento secundário</button>}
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
            const m = prompt("Reabrir volta a APAC para o médico e apaga o número. Motivo:"); if (!m) return;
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

export { conferirNumeroApac };
