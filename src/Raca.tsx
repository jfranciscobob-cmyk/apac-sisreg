import { useEffect, useRef, useState } from "react";
import coletorMin from "./coletor-raca.min.js?raw";
import { api } from "./api";
import { useApp } from "./App";

type Pend = { id: string; nome: string | null; apacs: number };
const raw = coletorMin.trim();
const bookmarklet = "javascript:" + encodeURIComponent(raw);

export function Raca() {
  const { aviso } = useApp();
  const [pend, setPend] = useState<Pend[] | null>(null);
  const [texto, setTexto] = useState("");
  const [ocup, setOcup] = useState(false);
  const linkRef = useRef<HTMLAnchorElement>(null);
  const carregar = async () => setPend((await api<{ lista: Pend[] }>("raca-pendentes")).lista);
  useEffect(() => { carregar().catch((e) => aviso((e as Error).message, true)); }, []); // eslint-disable-line
  // Define o href do favorito direto no DOM, para o React não neutralizar o "javascript:".
  useEffect(() => { if (linkRef.current) linkRef.current.setAttribute("href", bookmarklet); }, []);

  const ids = (pend ?? []).map((p) => p.id);
  const copiarLista = async () => {
    try { await navigator.clipboard.writeText(ids.join("\n")); aviso(`${ids.length} CNS copiados.`); }
    catch { aviso("Não consegui copiar — selecione a lista e copie à mão.", true); }
  };
  const copiar = async (t: string, msg: string) => {
    try { await navigator.clipboard.writeText(t); aviso(msg); }
    catch { aviso("Não consegui copiar — selecione e copie à mão.", true); }
  };

  return (
    <div className="grade-config">
      <section className="painel">
        <h2>Raça/cor a partir do SISREG</h2>
        <p className="mudo">O SISREG tem a raça/cor, mas não a envia pela API, e a página dele bloqueia conversa direta com este sistema.
          Então um "coletor" lê as raças dentro do próprio SISREG e você traz o resultado para cá. O coletor abre a própria
          janelinha, então funciona em qualquer tela do SISREG.</p>

        <p className="mudo"><b>Primeiro, copie os pacientes sem raça</b> ({ids.length}):{" "}
          <button onClick={copiarLista} disabled={!ids.length}>Copiar lista de CNS</button></p>

        <h3>Como rodar o coletor no SISREG (escolha um jeito)</h3>
        <div className="mudo"><b>Jeito A — favorito:</b> arraste este botão para a barra de favoritos (uma vez só), depois,
          com o SISREG logado, clique nele:{" "}
          <a ref={linkRef} className="bookmarklet" href="#" onClick={(e) => e.preventDefault()}>Coletor de raça SISREG</a></div>
        <div className="mudo" style={{ marginTop: 6 }}><b>Jeito B — Console (sempre funciona):</b> com o SISREG logado, aperte
          <b> F12</b>, abra a aba <b>Console</b>, clique em "Copiar código para o Console" abaixo, cole lá e tecle Enter.
          (Na primeira vez o Chrome pode pedir para digitar <b>allow pasting</b> antes de colar.)
          <div><button className="sec" onClick={() => copiar(raw, "Código copiado — cole no Console (F12) do SISREG.")}>Copiar código para o Console</button></div>
        </div>

        <p className="mudo" style={{ marginTop: 10 }}>Na janelinha do coletor: cole os CNS, clique <b>Ler raças no SISREG</b> e
          depois <b>Copiar resultado</b>. Volte aqui e cole o resultado:</p>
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
