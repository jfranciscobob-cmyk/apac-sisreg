import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type Apac } from "./api";
import { useApp, laudoDe, datasDe } from "./App";
import { dataBR, MOTIVOS_SAIDA } from "../shared/laudo";

type Exportacao = { id: number; competencia: string; cnes: string | null; quantidade: number; arquivo: string; gerado_em: string; desfeita_em: string | null; nome: string | null };
type Ignorada = { id: number; paciente: string | null; numero: string | null; motivos: string[] };

export function Faturamento() {
  const { cad, aviso } = useApp();
  const [itens, setItens] = useState<Apac[]>([]);
  const [carregando, setCarregando] = useState(true);
  const carregar = useCallback(async () => {
    setCarregando(true);
    try { setItens((await api<{ apacs: Apac[] }>("apacs", undefined, { status: "autorizada" })).apacs); }
    catch (e) { aviso((e as Error).message, true); }
    setCarregando(false);
  }, [aviso]);
  useEffect(() => { carregar(); }, [carregar]);

  const abertas = itens.filter((a) => !a.data_saida);
  const encerradas = itens.filter((a) => a.data_saida && !a.exportacao_id);
  return (
    <div className="grade-config">
      <Encerrar itens={abertas} carregando={carregando} pronto={carregar} />
      <Exportar encerradas={encerradas} pronto={carregar} motivoNome={(m) => MOTIVOS_SAIDA[m ?? ""] ?? m ?? ""} cad={cad} />
    </div>
  );
}

function Encerrar({ itens, carregando, pronto }: { itens: Apac[]; carregando: boolean; pronto: () => void }) {
  const { cad, aviso } = useApp();
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [motivo, setMotivo] = useState(String(cad.configuracao.motivo_saida_padrao ?? "12"));
  const [datas, setDatas] = useState<Record<number, string>>({});
  const [forcar, setForcar] = useState(false);
  const [erros, setErros] = useState<{ id: number; erro: string }[]>([]);
  const linhas = useMemo(() => itens.map((a) => ({ a, l: laudoDe(a, cad), d: datasDe(a) })), [itens, cad]);
  const prontas = linhas.filter((x) => x.d.todosExecutados);
  return (
    <section className="painel">
      <h2>Encerrar APACs (data e motivo de saída)</h2>
      <p className="mudo">A data de saída é a do <b>último procedimento realizado</b> (o sistema lê do SISREG) e precisa estar dentro da validade.
        OCI que não foi concluída (falta de procedimento obrigatório ou prazo vencido) não vira APAC: os procedimentos feitos vão em BPA-I.</p>
      <div className="acoes">
        <label className="inline">Motivo de saída
          <select value={motivo} onChange={(e) => setMotivo(e.target.value)}>{Object.entries(MOTIVOS_SAIDA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <button onClick={() => setSel(new Set(prontas.map((x) => x.a.id)))}>Selecionar as já realizadas ({prontas.length})</button>
        <label className="inline"><input type="checkbox" checked={forcar} onChange={(e) => setForcar(e.target.checked)} /> encerrar mesmo sem registro de realização no SISREG</label>
        <button className="primario" disabled={!sel.size} onClick={async () => {
          try {
            const r = await api<{ feitas: number[]; erros: { id: number; erro: string }[] }>("apac-encerrar", {
              itens: [...sel].map((id) => ({ id, data_saida: datas[id] || undefined })), motivo, forcar,
            });
            setErros(r.erros); setSel(new Set());
            aviso(`${r.feitas.length} encerrada(s)${r.erros.length ? ` · ${r.erros.length} com erro (veja na lista)` : ""}.`, r.erros.length > 0);
            pronto();
          } catch (e) { aviso((e as Error).message, true); }
        }}>Encerrar selecionadas ({sel.size})</button>
      </div>
      {carregando ? <div className="centro">Carregando…</div> : !linhas.length ? <div className="vazio">Nenhuma APAC autorizada esperando encerramento.</div> : (
        <div className="tabela-rola"><table>
          <thead><tr><th></th><th>APAC</th><th>Paciente</th><th>Validade</th><th>Realização no SISREG</th><th>Data de saída</th></tr></thead>
          <tbody>{linhas.map(({ a, l, d }) => {
            const e = erros.find((x) => x.id === a.id);
            return (
              <tr key={a.id}>
                <td><input type="checkbox" checked={sel.has(a.id)} onChange={() => { const s = new Set(sel); s.has(a.id) ? s.delete(a.id) : s.add(a.id); setSel(s); }} /></td>
                <td>{a.numero_apac}{a.tipo === "oci" ? <div><span className="selo-oci">OCI</span></div> : null}</td>
                <td>{l.paciente_nome}<div className="mudo">{l.proc_codigo} {l.proc_nome}</div>{e && <div className="txt-erro">{e.erro}</div>}</td>
                <td>{dataBR(a.validade_inicio)} a {dataBR(a.validade_fim)}</td>
                <td>{d.todosExecutados ? <span className="txt-ok">realizado · último em {dataBR(d.ultimo)}</span>
                  : <span className="txt-alerta">{d.faltas ? `${d.faltas} falta(s) registrada(s)` : "aguardando registro"}{d.ultimo ? ` · agendado até ${dataBR(d.ultimo)}` : ""}</span>}</td>
                <td><input type="date" value={datas[a.id] ?? ""} placeholder={d.ultimo} onChange={(ev) => setDatas({ ...datas, [a.id]: ev.target.value })} />
                  {!datas[a.id] && d.ultimo ? <div className="mudo">padrão: {dataBR(d.ultimo)}</div> : null}</td>
              </tr>);
          })}</tbody>
        </table></div>
      )}
    </section>
  );
}

function Exportar({ encerradas, pronto, motivoNome }: { encerradas: Apac[]; pronto: () => void; motivoNome: (m: string | null) => string; cad: unknown }) {
  const { cad, aviso, eu } = useApp();
  const hoje = new Date(Date.now() - 4 * 3600_000);
  const [cmp, setCmp] = useState(`${hoje.getUTCFullYear()}-${String(hoje.getUTCMonth() + 1).padStart(2, "0")}`);
  const [cnes, setCnes] = useState("");
  const [conf, setConf] = useState<{ quantidade: number; ignoradas: Ignorada[] } | null>(null);
  const [lista, setLista] = useState<Exportacao[]>([]);
  const [ocup, setOcup] = useState(false);
  const recarregar = useCallback(async () => { setLista((await api<{ lista: Exportacao[] }>("exportacoes")).lista); }, []);
  useEffect(() => { recarregar().catch(() => {}); }, [recarregar]);
  const executantes = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of encerradas) { const l = laudoDe(a, cad); if (l.executante_cnes) m.set(l.executante_cnes, l.executante_nome); }
    return [...m.entries()];
  }, [encerradas, cad]);
  const faltaCabecalho = !String(cad.configuracao.orgao_cnpj ?? "").replace(/\D/g, "");
  const competencia = cmp.replace("-", "");
  return (
    <section className="painel">
      <h2>Exportar para o SIA (arquivo APAC)</h2>
      <p className="mudo">Gera o arquivo texto no layout de exportação da APAC (cabeçalho 01, corpo 14, procedimentos 13 e laudo geral 06) para importar no SIA.
        Entram as APACs autorizadas e encerradas, ainda não exportadas, com validade dentro da competência. Cada APAC única é apresentada uma vez só.</p>
      {faltaCabecalho && <div className="alerta">Preencha em Cadastros → Parâmetros o nome, a sigla e o CNPJ do órgão responsável (cabeçalho do arquivo).</div>}
      <p><b>{encerradas.length}</b> APAC(s) encerrada(s) esperando exportação.</p>
      <div className="linha3">
        <label>Competência<input type="month" value={cmp} onChange={(e) => { setCmp(e.target.value); setConf(null); }} /></label>
        <label>Estabelecimento executante
          <select value={cnes} onChange={(e) => { setCnes(e.target.value); setConf(null); }}>
            <option value="">Todos</option>{executantes.map(([c, n]) => <option key={c} value={c}>{n} ({c})</option>)}
          </select>
        </label>
      </div>
      <div className="acoes">
        <button disabled={ocup} onClick={async () => {
          setOcup(true);
          try { setConf(await api("exportar", { competencia, cnes, simular: true })); } catch (e) { aviso((e as Error).message, true); }
          setOcup(false);
        }}>Conferir</button>
        <button className="primario" disabled={ocup || !conf || !conf.quantidade} onClick={async () => {
          if (!confirm(`Gerar o arquivo da competência ${cmp.split("-").reverse().join("/")} com ${conf?.quantidade} APAC(s)? Elas ficam marcadas como exportadas.`)) return;
          setOcup(true);
          try {
            const r = await api<{ id: number; arquivo: string; quantidade: number; ignoradas: Ignorada[] }>("exportar", { competencia, cnes });
            aviso(`Arquivo ${r.arquivo} gerado com ${r.quantidade} APAC(s).`);
            window.location.href = `/api?r=exportacao-arquivo&id=${r.id}`;
            setConf(null); await recarregar(); pronto();
          } catch (e) { aviso((e as Error).message, true); }
          setOcup(false);
        }}>Gerar arquivo</button>
      </div>
      {conf && <div className={conf.quantidade ? "ok-caixa" : "alerta"}>{conf.quantidade} APAC(s) prontas para esta competência.
        {conf.ignoradas.length ? ` ${conf.ignoradas.length} ficam de fora:` : ""}</div>}
      {conf?.ignoradas.length ? (
        <ul className="historico">{conf.ignoradas.map((x) => <li key={x.id}><b>{x.paciente}</b> {x.numero ? `(${x.numero})` : ""}: {x.motivos.join("; ")}</li>)}</ul>
      ) : null}
      <h3>Arquivos gerados</h3>
      {!lista.length ? <p className="mudo">Nenhum ainda.</p> : (
        <table><thead><tr><th>Competência</th><th>APACs</th><th>Gerado</th><th></th></tr></thead><tbody>
          {lista.map((x) => (
            <tr key={x.id} className={x.desfeita_em ? "inativo" : ""}>
              <td>{x.competencia.slice(4)}/{x.competencia.slice(0, 4)}{x.cnes ? <div className="mudo">CNES {x.cnes}</div> : null}</td>
              <td>{x.quantidade}</td>
              <td>{new Date(x.gerado_em).toLocaleString("pt-BR")}<div className="mudo">{x.nome}</div>{x.desfeita_em ? <div className="txt-erro">desfeita</div> : null}</td>
              <td>{!x.desfeita_em && <a href={`/api?r=exportacao-arquivo&id=${x.id}`}>baixar</a>}
                {!x.desfeita_em && eu.papel === "admin" && <button className="link" onClick={async () => {
                  if (!confirm("Desfazer esta exportação? As APACs voltam para a fila de exportação (use só se o arquivo não foi importado no SIA).")) return;
                  const r = await api<{ liberadas: number }>("exportacao-desfazer", { id: x.id }); aviso(`${r.liberadas} APAC(s) liberadas.`); recarregar(); pronto();
                }}>desfazer</button>}</td>
            </tr>))}
        </tbody></table>
      )}
      {encerradas.length > 0 && <details><summary>Encerradas esperando exportação ({encerradas.length})</summary>
        <ul className="historico">{encerradas.map((a) => <li key={a.id}>{a.numero_apac} · {laudoDe(a, cad).paciente_nome} · saída {dataBR(a.data_saida)} · {motivoNome(a.motivo_saida)}</li>)}</ul>
      </details>}
    </section>
  );
}
