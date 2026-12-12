import { useState } from "react";
import { api } from "./api";
import { useApp, TrocarSenha } from "./App";
import { RACAS, numeroComDv } from "../shared/laudo";
import { esquecerModelo } from "./pdf";

export function Configuracoes() {
  const { eu } = useApp();
  const admin = eu.papel === "admin";
  return (
    <div className="grade-config">
      <ModeloLaudo admin={admin} />
      <Procedimentos admin={admin} />
      <Profissionais />
      {admin && <Parametros />}
      <Faixas admin={admin} />
      {admin && <Usuarios />}
      <Buscas />
    </div>
  );
}

function ModeloLaudo({ admin }: { admin: boolean }) {
  const { cad, recarregarCad, aviso } = useApp();
  return (
    <section className="painel">
      <h2>Modelo do laudo APAC</h2>
      {cad.modelo_em
        ? <p className="txt-ok">Formulário oficial enviado em {new Date(cad.modelo_em).toLocaleString("pt-BR")}. Os laudos saem preenchidos por cima dele.</p>
        : <p className="erro">Envie o PDF em branco do "APAC – Laudo de Solicitação/Autorização" (2 páginas) para o sistema poder imprimir os laudos.</p>}
      {admin && <label>Enviar {cad.modelo_em ? "outro " : ""}PDF do formulário
        <input type="file" accept="application/pdf" onChange={async (e) => {
          const f = e.target.files?.[0]; if (!f) return;
          const b = new Uint8Array(await f.arrayBuffer());
          let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(b.subarray(i, i + 0x8000)));
          try { await api("modelo-enviar", { base64: btoa(s) }); esquecerModelo(); await recarregarCad(); aviso("Modelo do laudo enviado."); }
          catch (x) { aviso((x as Error).message, true); }
          e.target.value = "";
        }} />
      </label>}
    </section>
  );
}

function Procedimentos({ admin }: { admin: boolean }) {
  const { cad, recarregarCad, aviso } = useApp();
  const vazio = { sigtap: "", nome: "", quantidade: 1, servico: "", classificacao: "", observacao: "", ativo: true };
  const [f, setF] = useState(vazio);
  const salvar = async (p: typeof f) => {
    try { await api("procedimento-salvar", p); await recarregarCad(); aviso("Procedimento salvo. Clique em \"Buscar no SISREG agora\" para gerar os laudos."); setF(vazio); }
    catch (e) { aviso((e as Error).message, true); }
  };
  return (
    <section className="painel">
      <h2>Procedimentos que geram APAC</h2>
      <p className="mudo">O robô procura no SISREG os agendamentos destes códigos SIGTAP. Confira no SIGTAP se o instrumento de registro do procedimento é APAC.</p>
      <table><thead><tr><th>SIGTAP</th><th>Nome</th><th>Qtd</th><th>Serviço/Class.</th><th>Ativo</th></tr></thead><tbody>
        {cad.procedimentos.map((p) => (
          <tr key={p.sigtap} className={p.ativo ? "" : "inativo"}>
            <td>{p.sigtap}</td><td>{p.nome}{p.observacao && <div className="mudo">{p.observacao}</div>}</td><td>{p.quantidade}</td><td>{p.servico ?? "—"} / {p.classificacao ?? "—"}</td>
            <td>{admin ? <input type="checkbox" checked={p.ativo} onChange={() => salvar({ ...vazio, ...p, servico: p.servico ?? "", classificacao: p.classificacao ?? "", observacao: p.observacao ?? "", ativo: !p.ativo })} /> : p.ativo ? "sim" : "não"}
              {admin && <button className="link" onClick={() => setF({ ...vazio, ...p, servico: p.servico ?? "", classificacao: p.classificacao ?? "", observacao: p.observacao ?? "" })}>editar</button>}</td>
          </tr>
        ))}
      </tbody></table>
      {admin && (
        <form className="linha-form" onSubmit={(e) => { e.preventDefault(); salvar(f); }}>
          <input placeholder="Código SIGTAP (10 dígitos)" value={f.sigtap} onChange={(e) => setF({ ...f, sigtap: e.target.value.replace(/\D/g, "").slice(0, 10) })} required />
          <input placeholder="Nome do procedimento" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} required />
          <input type="number" min={1} title="Quantidade" value={f.quantidade} onChange={(e) => setF({ ...f, quantidade: Number(e.target.value) })} />
          <input placeholder="Serviço (3 díg.)" value={f.servico} onChange={(e) => setF({ ...f, servico: e.target.value.replace(/\D/g, "").slice(0, 3) })} />
          <input placeholder="Classif. (3 díg.)" value={f.classificacao} onChange={(e) => setF({ ...f, classificacao: e.target.value.replace(/\D/g, "").slice(0, 3) })} />
          <input placeholder="Observação" value={f.observacao} onChange={(e) => setF({ ...f, observacao: e.target.value })} />
          <button className="primario">Salvar procedimento</button>
        </form>
      )}
    </section>
  );
}

function Profissionais() {
  const { cad, recarregarCad, aviso } = useApp();
  const vazio = { id: 0, crm: "", cpf: "", nome: "", cns: "" };
  const [f, setF] = useState(vazio);
  return (
    <section className="painel">
      <h2>Médicos solicitantes (CNS)</h2>
      <p className="mudo">O SISREG traz o CRM do médico, mas não o CNS que a APAC exige. Cadastre uma vez por médico.</p>
      <table><thead><tr><th>Nome</th><th>CRM</th><th>CNS</th><th></th></tr></thead><tbody>
        {cad.profissionais.map((p) => <tr key={p.id}><td>{p.nome}</td><td>{p.crm ?? "—"}</td><td>{p.cns ?? <span className="txt-erro">sem CNS</span>}</td>
          <td><button className="link" onClick={() => setF({ id: p.id, crm: p.crm ?? "", cpf: p.cpf ?? "", nome: p.nome, cns: p.cns ?? "" })}>editar</button></td></tr>)}
      </tbody></table>
      <form className="linha-form" onSubmit={async (e) => {
        e.preventDefault();
        try { await api("profissional-salvar", { ...f, id: f.id || undefined }); await recarregarCad(); setF(vazio); aviso("Médico salvo."); } catch (x) { aviso((x as Error).message, true); }
      }}>
        <input placeholder="Nome" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} required />
        <input placeholder="CRM (só números)" value={f.crm} onChange={(e) => setF({ ...f, crm: e.target.value.replace(/\D/g, "") })} />
        <input placeholder="CNS (15 dígitos)" value={f.cns} onChange={(e) => setF({ ...f, cns: e.target.value.replace(/\D/g, "").slice(0, 15) })} />
        <button className="primario">{f.id ? "Salvar alteração" : "Incluir médico"}</button>
        {f.id ? <button type="button" onClick={() => setF(vazio)}>Cancelar</button> : null}
      </form>
    </section>
  );
}

function Parametros() {
  const { cad, recarregarCad, aviso } = useApp();
  const c = cad.configuracao;
  const [v, setV] = useState({ orgao_emissor: String(c.orgao_emissor ?? ""), data_inicial_busca: String(c.data_inicial_busca ?? ""), validade_meses: Number(c.validade_meses ?? 3), raca_padrao: String(c.raca_padrao ?? "99") });
  const salvar = async () => {
    try { for (const [chave, valor] of Object.entries(v)) await api("config-salvar", { chave, valor }); await recarregarCad(); aviso("Parâmetros salvos."); }
    catch (e) { aviso((e as Error).message, true); }
  };
  return (
    <section className="painel">
      <h2>Parâmetros</h2>
      <label>Código do órgão emissor (aparece no laudo)<input value={v.orgao_emissor} onChange={(e) => setV({ ...v, orgao_emissor: e.target.value.toUpperCase() })} /></label>
      <label>Buscar agendamentos a partir de<input type="date" value={v.data_inicial_busca} onChange={(e) => setV({ ...v, data_inicial_busca: e.target.value })} /></label>
      <label>Validade padrão da APAC (competências)<input type="number" min={1} max={3} value={v.validade_meses} onChange={(e) => setV({ ...v, validade_meses: Number(e.target.value) })} /></label>
      <label>Raça/cor quando não houver informação
        <select value={v.raca_padrao} onChange={(e) => setV({ ...v, raca_padrao: e.target.value })}>{Object.entries(RACAS).map(([k, n]) => <option key={k} value={k}>{k} – {n}</option>)}</select>
      </label>
      <button className="primario" onClick={salvar}>Salvar parâmetros</button>
    </section>
  );
}

function Faixas({ admin }: { admin: boolean }) {
  const { cad, recarregarCad, aviso } = useApp();
  const [f, setF] = useState({ descricao: "", inicio: "", fim: "" });
  return (
    <section className="painel">
      <h2>Faixas de numeração APAC</h2>
      <p className="mudo">Com uma faixa cadastrada, o médico não precisa digitar o número: o sistema usa o próximo livre e calcula o dígito verificador.</p>
      <table><thead><tr><th>Faixa</th><th>Início</th><th>Fim</th><th>Próximo</th><th>Livres</th><th>Ativa</th></tr></thead><tbody>
        {cad.faixas.map((x) => <tr key={x.id}><td>{x.descricao}</td><td>{numeroComDv(x.inicio)}</td><td>{numeroComDv(x.fim)}</td><td>{Number(x.restantes) > 0 ? numeroComDv(x.proximo) : "—"}</td><td>{x.restantes}</td>
          <td>{admin ? <input type="checkbox" checked={x.ativa} onChange={async () => { await api("faixa-salvar", { ...x, ativa: !x.ativa }); recarregarCad(); }} /> : x.ativa ? "sim" : "não"}</td></tr>)}
      </tbody></table>
      {admin && <form className="linha-form" onSubmit={async (e) => {
        e.preventDefault();
        try { await api("faixa-salvar", f); await recarregarCad(); setF({ descricao: "", inicio: "", fim: "" }); aviso("Faixa cadastrada."); } catch (x) { aviso((x as Error).message, true); }
      }}>
        <input placeholder="Descrição (ex.: SES/MS 2027)" value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} required />
        <input placeholder="Primeiro número" value={f.inicio} onChange={(e) => setF({ ...f, inicio: e.target.value.replace(/\D/g, "").slice(0, 13) })} required />
        <input placeholder="Último número" value={f.fim} onChange={(e) => setF({ ...f, fim: e.target.value.replace(/\D/g, "").slice(0, 13) })} required />
        <button className="primario">Cadastrar faixa</button>
      </form>}
    </section>
  );
}

function Usuarios() {
  const { cad, recarregarCad, aviso } = useApp();
  const vazio = { id: 0, email: "", nome: "", papel: "operador", cns: "", conselho: "", ativo: true };
  const [f, setF] = useState(vazio);
  const [senha, setSenha] = useState<{ nome: string; senha: string } | null>(null);
  return (
    <section className="painel">
      <h2>Usuários</h2>
      <p className="mudo">Operador: revisa e envia os laudos. Médico autorizador: autoriza, nega e informa o número da APAC. Administrador: tudo.</p>
      {senha && <div className="ok-caixa">Senha provisória de <b>{senha.nome}</b>: <code>{senha.senha}</code> — mostrada só agora. A pessoa troca no primeiro acesso. <button className="link" onClick={() => setSenha(null)}>ok</button></div>}
      <table><thead><tr><th>Nome</th><th>E-mail</th><th>Perfil</th><th>CNS</th><th>Último acesso</th><th></th></tr></thead><tbody>
        {cad.usuarios.map((u) => <tr key={u.id} className={u.ativo ? "" : "inativo"}><td>{u.nome}</td><td>{u.email}</td><td>{u.papel}</td><td>{u.cns ?? "—"}</td>
          <td>{u.ultimo_login ? new Date(u.ultimo_login).toLocaleString("pt-BR") : "nunca"}</td>
          <td><button className="link" onClick={() => setF({ id: u.id, email: u.email, nome: u.nome, papel: u.papel, cns: u.cns ?? "", conselho: u.conselho ?? "", ativo: u.ativo })}>editar</button>
            <button className="link" onClick={async () => { if (!confirm(`Gerar nova senha provisória para ${u.nome}?`)) return; const r = await api<{ senha_provisoria: string }>("usuario-senha", { id: u.id }); setSenha({ nome: u.nome, senha: r.senha_provisoria }); }}>nova senha</button></td></tr>)}
      </tbody></table>
      <form className="linha-form" onSubmit={async (e) => {
        e.preventDefault();
        try {
          const r = await api<{ senha_provisoria?: string }>("usuario-salvar", { ...f, id: f.id || undefined });
          if (r.senha_provisoria) setSenha({ nome: f.nome, senha: r.senha_provisoria });
          await recarregarCad(); setF(vazio);
        } catch (x) { aviso((x as Error).message, true); }
      }}>
        <input placeholder="Nome" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} required />
        <input type="email" placeholder="E-mail" disabled={!!f.id} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
        <select value={f.papel} onChange={(e) => setF({ ...f, papel: e.target.value })}><option value="operador">Operador</option><option value="medico">Médico autorizador</option><option value="admin">Administrador</option></select>
        <input placeholder="CNS (médico)" value={f.cns} onChange={(e) => setF({ ...f, cns: e.target.value.replace(/\D/g, "").slice(0, 15) })} />
        <input placeholder="Conselho (ex.: CRM-MS 1234)" value={f.conselho} onChange={(e) => setF({ ...f, conselho: e.target.value })} />
        {f.id ? <label className="inline"><input type="checkbox" checked={f.ativo} onChange={(e) => setF({ ...f, ativo: e.target.checked })} /> ativo</label> : null}
        <button className="primario">{f.id ? "Salvar" : "Criar usuário"}</button>
        {f.id ? <button type="button" onClick={() => setF(vazio)}>Cancelar</button> : null}
      </form>
    </section>
  );
}

function Buscas() {
  const { cad } = useApp();
  return (
    <section className="painel">
      <h2>Buscas no SISREG</h2>
      <p className="mudo">O robô busca sozinho uma vez por dia; o botão "Buscar no SISREG agora" busca na hora.</p>
      <table><thead><tr><th>Quando</th><th>Quem</th><th>Lidos</th><th>Novas</th><th>Atualizadas</th><th>Canceladas</th><th>Erro</th></tr></thead><tbody>
        {cad.buscas.map((b) => <tr key={b.id}><td>{new Date(b.inicio).toLocaleString("pt-BR")}</td><td>{b.nome ?? "automático"}</td><td>{b.lidos ?? "—"}</td><td>{b.novas ?? "—"}</td><td>{b.atualizadas ?? "—"}</td><td>{b.canceladas ?? "—"}</td><td className="txt-erro">{b.erro ?? ""}</td></tr>)}
      </tbody></table>
    </section>
  );
}

export function MinhaConta({ recarregarEu }: { recarregarEu: () => Promise<void> }) {
  const { eu, aviso } = useApp();
  const [f, setF] = useState({ nome: eu.nome, cns: eu.cns ?? "", conselho: eu.conselho ?? "" });
  return (
    <div className="grade-config">
      <section className="painel">
        <h2>Minha conta</h2>
        <label>Nome (sai no laudo como autorizador)<input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} /></label>
        <label>CNS (15 dígitos) — obrigatório para autorizar<input value={f.cns} onChange={(e) => setF({ ...f, cns: e.target.value.replace(/\D/g, "").slice(0, 15) })} /></label>
        <label>Conselho (ex.: CRM-MS 1234)<input value={f.conselho} onChange={(e) => setF({ ...f, conselho: e.target.value })} /></label>
        <button className="primario" onClick={async () => { try { await api("minha-conta", f); await recarregarEu(); aviso("Dados salvos."); } catch (e) { aviso((e as Error).message, true); } }}>Salvar</button>
      </section>
      <TrocarSenha pronto={() => aviso("Senha alterada.")} />
    </div>
  );
}
