import { useEffect, useState } from "react";
import coletorMin from "./coletor-raca.min.js?raw";
import { api } from "./api";
import { useApp } from "./App";

type Pend = { id: string; nome: string | null; apacs: number };
const bookmarklet = "javascript:" + encodeURIComponent(coletorMin.trim());

export function Raca() {
  const { aviso } = useApp();
  const [pend, setPend] = useState<Pend[] | null>(null);
  const [texto, setTexto] = useState("");
  const [ocup, setOcup] = useState(false);
  const carregar = async () => setPend((await api<{ lista: Pend[] }>("raca-pendentes")).lista);
  useEffect(() => { carregar().catch((e) => aviso((e as Error).message, true)); }, []); // eslint-disable-line

  const ids = (pend ?? []).map((p) => p.id);
  const copiarLista = async () => {
    try { await navigator.clipboard.writeText(ids.join("\n")); aviso(`${ids.length} CNS copiados.`); }
    catch { aviso("Não consegui copiar — selecione a lista e copie à mão.", true); }
  };

  return (
    <div className="grade-config">
      <section className="painel">
        <h2>Raça/cor a partir do SISREG</h2>
        <p className="mudo">O SISREG tem a raça/cor, mas não a envia pela API, e a página dele bloqueia conversa direta com este sistema.
          Então um "coletor" lê as raças dentro do próprio SISREG e você traz o resultado para cá. Passo a passo:</p>
        <ol className="passos">
          <li><b>Arraste este botão para a barra de favoritos</b> do navegador (uma vez só):{" "}
            <a className="bookmarklet" href={bookmarklet} onClick={(e) => e.preventDefault()}>Coletor de raça SISREG</a>
            <div className="mudo">Se não der para arrastar, clique em "Copiar código do coletor" abaixo e crie um favorito colando esse código no endereço.</div>
          </li>
          <li><b>Copie os pacientes sem raça</b> ({ids.length}):{" "}
            <button onClick={copiarLista} disabled={!ids.length}>Copiar lista de CNS</button></li>
          <li>Abra o <b>SISREG já logado</b>, clique no favorito "Coletor de raça SISREG", cole os CNS e clique em <b>Ler raças</b>.</li>
          <li><b>Copie o resultado</b> que o coletor mostrar e cole aqui embaixo:</li>
        </ol>
        <textarea rows={4} placeholder='Cole aqui o resultado do coletor (começa com [{"id":...}])' value={texto} onChange={(e) => setTexto(e.target.value)} />
        <div className="acoes">
          <button className="primario" disabled={ocup || !texto.trim()} onClick={async () => {
            setOcup(true);
            try {
              const r = await api<{ pacientes: number; gravadas: number; sem_raca: number }>("raca-gravar", { texto: texto.trim() });
              aviso(`Raça gravada em ${r.gravadas} APAC(s) de ${r.pacientes} paciente(s)${r.sem_raca ? ` · ${r.sem_raca} sem raça no SISREG` : ""}.`);
              setTexto(""); await carregar();
            } catch (e) { aviso((e as Error).message, true); }
            setOcup(false);
          }}>Gravar raças</button>
          <button onClick={async () => { try { await navigator.clipboard.writeText(bookmarklet); aviso("Código do coletor copiado."); } catch { aviso("Copie manualmente.", true); } }}>Copiar código do coletor</button>
          <button onClick={() => carregar()}>Atualizar lista</button>
        </div>
        <p className="mudo">Indígena: o coletor traz o nome da etnia, mas a APAC precisa do código de 4 dígitos — esse fica para preencher na revisão.</p>
      </section>
      <section className="painel">
        <h2>Pacientes sem raça ({pend ? ids.length : "…"})</h2>
        {!pend ? <div className="centro">Carregando…</div> : !pend.length ? <div className="ok-caixa">Todas as APACs pendentes já têm raça.</div> : (
          <div className="tabela-rola"><table><thead><tr><th>CNS/CPF</th><th>Paciente</th><th>APACs</th></tr></thead><tbody>
            {pend.map((p) => <tr key={p.id}><td>{p.id}</td><td>{p.nome}</td><td>{p.apacs}</td></tr>)}
          </tbody></table></div>
        )}
      </section>
    </div>
  );
}
