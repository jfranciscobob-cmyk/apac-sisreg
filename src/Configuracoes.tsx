import { useState } from "react";
import { api } from "./api";
import { useApp, TrocarSenha } from "./App";
import { RACAS, MOTIVOS_SAIDA, numeroComDv, dvApac } from "../shared/laudo";
import { esquecerModelo } from "./pdf";

export function Configuracoes() {
  const { eu } = useApp();
  const admin = eu.papel === "admin";
  return (
    <div className="grade-config">
      <ModeloLaudo admin={admin} />
      <Procedimentos admin={admin} />
      <Ocis admin={admin} />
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
  const vazio = { sigtap: "", nome: "", quantidade: 1, servico: "", classificacao: "", observacao: "", ativo: true, quinto_digito: "7", cbo: "", exige_cpf: true };
  const deP = (p: (typeof cad.procedimentos)[number]) => ({ ...vazio, ...p, servico: p.servico ?? "", classificacao: p.classificacao ?? "", observacao: p.observacao ?? "", quinto_digito: p.quinto_digito ?? "", cbo: p.cbo ?? "" });
  const [f, setF] = useState(vazio);
  const salvar = async (p: typeof f) => {
    try { await api("procedimento-salvar", p); await recarregarCad(); aviso("Procedimento salvo. Clique em \"Buscar no SISREG agora\" para gerar os laudos."); setF(vazio); }
    catch (e) { aviso((e as Error).message, true); }
  };
  return (
    <section className="painel">
      <h2>Procedimentos que geram APAC</h2>
      <p className="mudo">O robô procura no SISREG os agendamentos destes códigos SIGTAP. Confira no SIGTAP se o instrumento de registro do procedimento é APAC.</p>
      <div className="tabela-rola"><table><thead><tr><th>SIGTAP</th><th>Nome</th><th>Qtd</th><th>Serviço/Class.</th><th>5º díg.</th><th>CBO</th><th>CPF obrig.</th><th>Ativo</th></tr></thead><tbody>
        {cad.procedimentos.map((p) => (
          <tr key={p.sigtap} className={p.ativo ? "" : "inativo"}>
            <td>{p.sigtap}</td><td>{p.nome}{p.observacao && <div className="mudo">{p.observacao}</div>}</td><td>{p.quantidade}</td><td>{p.servico ?? "—"} / {p.classificacao ?? "—"}</td>
            <td>{p.quinto_digito ?? "livre"}</td><td>{p.cbo ?? "—"}</td><td>{p.exige_cpf ? "sim" : "não"}</td>
            <td>{admin ? <input type="checkbox" checked={p.ativo} onChange={() => salvar({ ...deP(p), ativo: !p.ativo })} /> : p.ativo ? "sim" : "não"}
              {admin && <button className="link" onClick={() => setF(deP(p))}>editar</button>}</td>
          </tr>
        ))}
      </tbody></table></div>
      {admin && (
        <form className="linha-form" onSubmit={(e) => { e.preventDefault(); salvar(f); }}>
          <input placeholder="Código SIGTAP (10 dígitos)" value={f.sigtap} onChange={(e) => setF({ ...f, sigtap: e.target.value.replace(/\D/g, "").slice(0, 10) })} required />
          <input placeholder="Nome do procedimento" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} required />
          <input type="number" min={1} title="Quantidade" value={f.quantidade} onChange={(e) => setF({ ...f, quantidade: Number(e.target.value) })} />
          <input placeholder="Serviço (3 díg.)" value={f.servico} onChange={(e) => setF({ ...f, servico: e.target.value.replace(/\D/g, "").slice(0, 3) })} />
          <input placeholder="Classif. (3 díg.)" value={f.classificacao} onChange={(e) => setF({ ...f, classificacao: e.target.value.replace(/\D/g, "").slice(0, 3) })} />
          <input placeholder="Observação" value={f.observacao} onChange={(e) => setF({ ...f, observacao: e.target.value })} />
          <label className="inline" title="Programa Agora Tem Especialistas / PMAE (ex.: SADT por imagem, atributo 065) = 7">5º dígito
            <select value={f.quinto_digito} onChange={(e) => setF({ ...f, quinto_digito: e.target.value })}>
              <option value="7">7 – programa (PMAE/PATE)</option><option value="">livre (faixa normal)</option>
            </select></label>
          <input placeholder="CBO do executante" value={f.cbo} onChange={(e) => setF({ ...f, cbo: e.target.value.replace(/\D/g, "").slice(0, 6) })} />
          <label className="inline"><input type="checkbox" checked={f.exige_cpf} onChange={(e) => setF({ ...f, exige_cpf: e.target.checked })} /> exige CPF (atributo 058)</label>
          <button className="primario">Salvar procedimento</button>
        </form>
      )}
    </section>
  );
}

function Ocis({ admin }: { admin: boolean }) {
  const { cad, recarregarCad, aviso } = useApp();
  const vazio = { codigo: "", nome: "", valor: "", gatilhos: "", compativeis: "", um_de: "", exige_consulta: true, cbo_principal: "", ativo: true, observacao: "" };
  const [f, setF] = useState(vazio);
  return (
    <section className="painel">
      <h2>OCIs (Ofertas de Cuidados Integrados)</h2>
      <p className="mudo">O SISREG agenda os exames e consultas separados; a APAC de OCI usa o código do Grupo 09 como principal e esses agendamentos como secundários.
        "Gatilhos" = procedimentos que, quando agendados, sugerem esta OCI na revisão. "Compatíveis" e "ao menos um de" vêm do SIGTAP (Relatórios → Compatibilidades).</p>
      <table><thead><tr><th>OCI</th><th>Valor</th><th>Gatilhos</th><th>Regras</th><th></th></tr></thead><tbody>
        {cad.ocis.map((o) => <tr key={o.codigo} className={o.ativo ? "" : "inativo"}>
          <td>{o.codigo}<div className="mudo">{o.nome}</div></td><td>{o.valor ? `R$ ${String(o.valor).replace(".", ",")}` : "—"}</td>
          <td>{o.gatilhos.join(", ") || "—"}</td>
          <td className="mudo">{o.exige_consulta ? "consulta obrigatória; " : ""}{o.um_de.length ? `obrigatórios: ${o.um_de.join(", ")}; ` : ""}{o.compativeis.length ? `${o.compativeis.length} compatíveis` : "compatíveis não cadastrados"}</td>
          <td>{admin && <button className="link" onClick={() => setF({ codigo: o.codigo, nome: o.nome, valor: o.valor ? String(o.valor) : "", gatilhos: o.gatilhos.join(", "),
            compativeis: o.compativeis.join(", "), um_de: o.um_de.join(", "), exige_consulta: o.exige_consulta, cbo_principal: o.cbo_principal ?? "", ativo: o.ativo, observacao: o.observacao ?? "" })}>editar</button>}</td>
        </tr>)}
      </tbody></table>
      {admin && <form className="form-oci" onSubmit={async (e) => {
        e.preventDefault();
        try { await api("oci-salvar", f); await recarregarCad(); setF(vazio); aviso("OCI salva."); } catch (x) { aviso((x as Error).message, true); }
      }}>
        <label>Código (Grupo 09)<input value={f.codigo} onChange={(e) => setF({ ...f, codigo: e.target.value.replace(/\D/g, "").slice(0, 10) })} required /></label>
        <label>Nome<input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} required /></label>
        <label>Valor SIGTAP (R$)<input value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} /></label>
        <label>CBO do médico da avaliação diagnóstica<input value={f.cbo_principal} onChange={(e) => setF({ ...f, cbo_principal: e.target.value.replace(/\D/g, "").slice(0, 6) })} /></label>
        <label className="cheio">Gatilhos (códigos SIGTAP agendados no SISREG)<input value={f.gatilhos} onChange={(e) => setF({ ...f, gatilhos: e.target.value })} placeholder="0204030030, 0205020097" /></label>
        <label className="cheio">Secundários compatíveis (deixe vazio para não conferir)<input value={f.compativeis} onChange={(e) => setF({ ...f, compativeis: e.target.value })} /></label>
        <label className="cheio">Secundários OBRIGATÓRIOS (todos exigidos na APAC)<input value={f.um_de} onChange={(e) => setF({ ...f, um_de: e.target.value })} /></label>
        <label className="cheio">Observação<input value={f.observacao} onChange={(e) => setF({ ...f, observacao: e.target.value })} /></label>
        <label className="inline"><input type="checkbox" checked={f.exige_consulta} onChange={(e) => setF({ ...f, exige_consulta: e.target.checked })} /> exige consulta/teleconsulta especializada</label>
        <label className="inline"><input type="checkbox" checked={f.ativo} onChange={(e) => setF({ ...f, ativo: e.target.checked })} /> ativa</label>
        <div className="cheio acoes"><button className="primario">Salvar OCI</button>{f.codigo && <button type="button" onClick={() => setF(vazio)}>Limpar</button>}</div>
      </form>}
    </section>
  );
}

function Profissionais() {
  const { cad, recarregarCad, aviso } = useApp();
  const vazio = { id: 0, crm: "", cpf: "", nome: "", cns: "", cbo: "", eh_medico: true };
  const [f, setF] = useState(vazio);
  return (
    <section className="painel">
      <h2>Profissionais solicitantes/executantes (CNS, CBO e tipo)</h2>
      <p className="mudo">O SISREG traz o CRM do médico solicitante e só o nome do executante — nenhum dos dois com CNS. Cadastre uma vez por médico
        (o solicitante é achado pelo CRM; o executante pelo nome exatamente como vem no SISREG).</p>
      <table><thead><tr><th>Nome</th><th>CRM</th><th>CNS</th><th>CBO</th><th>Médico?</th><th></th></tr></thead><tbody>
        {cad.profissionais.map((p) => <tr key={p.id}><td>{p.nome}</td><td>{p.crm ?? "—"}</td><td>{p.cns ?? <span className="txt-erro">sem CNS</span>}</td><td>{p.cbo ?? "—"}</td><td>{p.eh_medico ? "médico" : "não médico"}</td>
          <td><button className="link" onClick={() => setF({ id: p.id, crm: p.crm ?? "", cpf: p.cpf ?? "", nome: p.nome, cns: p.cns ?? "", cbo: p.cbo ?? "", eh_medico: p.eh_medico })}>editar</button></td></tr>)}
      </tbody></table>
      <form className="linha-form" onSubmit={async (e) => {
        e.preventDefault();
        try { await api("profissional-salvar", { ...f, id: f.id || undefined, so_nome: !f.crm && !f.cpf }); await recarregarCad(); setF(vazio); aviso("Médico salvo."); } catch (x) { aviso((x as Error).message, true); }
      }}>
        <input placeholder="Nome" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} required />
        <input placeholder="CRM (só números)" value={f.crm} onChange={(e) => setF({ ...f, crm: e.target.value.replace(/\D/g, "") })} />
        <input placeholder="CNS (15 dígitos)" value={f.cns} onChange={(e) => setF({ ...f, cns: e.target.value.replace(/\D/g, "").slice(0, 15) })} />
        <input placeholder="CBO (ex.: 225320)" value={f.cbo} onChange={(e) => setF({ ...f, cbo: e.target.value.replace(/\D/g, "").slice(0, 6) })} />
        <label className="inline"><input type="checkbox" checked={f.eh_medico} onChange={(e) => setF({ ...f, eh_medico: e.target.checked })} /> é médico</label>
        <button className="primario">{f.id ? "Salvar alteração" : "Incluir profissional"}</button>
        {f.id ? <button type="button" onClick={() => setF(vazio)}>Cancelar</button> : null}
      </form>
    </section>
  );
}

function Parametros() {
  const { cad, recarregarCad, aviso } = useApp();
  const c = cad.configuracao;
  const txt = (k: string) => String(c[k] ?? "");
  const [v, setV] = useState({ orgao_emissor: txt("orgao_emissor"), data_inicial_busca: txt("data_inicial_busca"), validade_meses: Number(c.validade_meses ?? 3),
    raca_padrao: txt("raca_padrao"), uf: txt("uf") || "50", orgao_nome: txt("orgao_nome"), orgao_sigla: txt("orgao_sigla"), orgao_cnpj: txt("orgao_cnpj"),
    destino_nome: txt("destino_nome"), destino_tipo: txt("destino_tipo") || "M", tipo_atendimento: txt("tipo_atendimento") || "00", motivo_saida_padrao: txt("motivo_saida_padrao") || "12",
    end_ref_tipo: txt("end_ref_tipo") || "RUA", end_ref_logradouro: txt("end_ref_logradouro"), end_ref_numero: txt("end_ref_numero") || "S/N", end_ref_bairro: txt("end_ref_bairro"), end_ref_cep: txt("end_ref_cep") });
  const salvar = async () => {
    try { for (const [chave, valor] of Object.entries(v)) await api("config-salvar", { chave, valor }); await recarregarCad(); aviso("Parâmetros salvos."); }
    catch (e) { aviso((e as Error).message, true); }
  };
  return (
    <section className="painel">
      <h2>Parâmetros</h2>
      <label>Código do órgão emissor (aparece no laudo)<input value={v.orgao_emissor} onChange={(e) => setV({ ...v, orgao_emissor: e.target.value.toUpperCase() })} /></label>
      <label>Buscar agendamentos a partir de<input type="date" value={v.data_inicial_busca} onChange={(e) => setV({ ...v, data_inicial_busca: e.target.value })} /></label>
      <label>Validade da APAC (competências; normal = 3)<input type="number" min={1} max={3} value={v.validade_meses} onChange={(e) => setV({ ...v, validade_meses: Number(e.target.value) })} /></label>
      <label>Raça/cor quando o SISREG não informa (o código 99 não é mais aceito)
        <select value={v.raca_padrao} onChange={(e) => setV({ ...v, raca_padrao: e.target.value })}>
          <option value="">Deixar em branco (pendência na revisão)</option>{Object.entries(RACAS).map(([k, n]) => <option key={k} value={k}>{k} – {n}</option>)}</select>
      </label>
      <label>Motivo de saída padrão no encerramento
        <select value={v.motivo_saida_padrao} onChange={(e) => setV({ ...v, motivo_saida_padrao: e.target.value })}>{Object.entries(MOTIVOS_SAIDA).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
      </label>
      <h3>Arquivo para o SIA (cabeçalho)</h3>
      <label>Código da UF (IBGE)<input value={v.uf} onChange={(e) => setV({ ...v, uf: e.target.value.replace(/\D/g, "").slice(0, 2) })} /></label>
      <label>Nome do órgão responsável pela informação<input value={v.orgao_nome} onChange={(e) => setV({ ...v, orgao_nome: e.target.value })} /></label>
      <label>Sigla do órgão<input value={v.orgao_sigla} onChange={(e) => setV({ ...v, orgao_sigla: e.target.value.slice(0, 6) })} /></label>
      <label>CNPJ do órgão (14 dígitos)<input value={v.orgao_cnpj} onChange={(e) => setV({ ...v, orgao_cnpj: e.target.value.replace(/\D/g, "").slice(0, 14) })} /></label>
      <label>Órgão de destino<input value={v.destino_nome} onChange={(e) => setV({ ...v, destino_nome: e.target.value })} /></label>
      <label>Destino municipal ou estadual
        <select value={v.destino_tipo} onChange={(e) => setV({ ...v, destino_tipo: e.target.value })}><option value="M">M – Municipal</option><option value="E">E – Estadual</option></select></label>
      <label>Tipo de atendimento (campo apa_tipate — confira no APAC Magnético)<input value={v.tipo_atendimento} onChange={(e) => setV({ ...v, tipo_atendimento: e.target.value.replace(/\D/g, "").slice(0, 2) })} /></label>
      <h3>Endereço de referência (pacientes sem endereço fixo)</h3>
      <p className="mudo">Usado quando o paciente é marcado como "sem endereço fixo" (situação de rua, cigano ou nômade). Em geral, o endereço da UBS/estabelecimento de referência.</p>
      <label>Tipo de logradouro<input value={v.end_ref_tipo} onChange={(e) => setV({ ...v, end_ref_tipo: e.target.value.toUpperCase() })} /></label>
      <label>Logradouro<input value={v.end_ref_logradouro} onChange={(e) => setV({ ...v, end_ref_logradouro: e.target.value })} /></label>
      <label>Número<input value={v.end_ref_numero} onChange={(e) => setV({ ...v, end_ref_numero: e.target.value })} /></label>
      <label>Bairro<input value={v.end_ref_bairro} onChange={(e) => setV({ ...v, end_ref_bairro: e.target.value })} /></label>
      <label>CEP (8 dígitos)<input value={v.end_ref_cep} onChange={(e) => setV({ ...v, end_ref_cep: e.target.value.replace(/\D/g, "").slice(0, 8) })} /></label>
      <button className="primario" onClick={salvar}>Salvar parâmetros</button>
    </section>
  );
}

function Faixas({ admin }: { admin: boolean }) {
  const { cad, recarregarCad, aviso } = useApp();
  const [f, setF] = useState({ descricao: "", inicio: "", fim: "" });
  const [cola, setCola] = useState("");
  const deduzir = () => {
    const bases: string[] = []; let dvErro = 0;
    for (const ped of cola.split(/[\s,;]+/)) {
      const d = ped.replace(/\D/g, "");
      if (d.length < 12) continue;
      const b = d.slice(0, 12); bases.push(b);
      if (d.length >= 13 && dvApac(b) !== d.slice(12, 13)) dvErro++;
    }
    if (!bases.length) { aviso("Não encontrei números de APAC na lista colada.", true); return; }
    const uniq = [...new Set(bases)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const ini = uniq[0], fim = uniq[uniq.length - 1];
    const seq = Number(BigInt(fim) - BigInt(ini)) + 1 === uniq.length;
    setF((v) => ({ ...v, inicio: ini, fim }));
    aviso(`${uniq.length} número(s): de ${numeroComDv(ini)} a ${numeroComDv(fim)}`
      + (seq ? "" : " · ATENÇÃO: não são sequenciais (há buracos) — confira")
      + (dvErro ? ` · ${dvErro} com dígito verificador divergente` : ""), !seq || dvErro > 0);
  };
  return (
    <section className="painel">
      <h2>Faixas de numeração APAC</h2>
      <p className="mudo">Com uma faixa cadastrada, o médico não precisa digitar o número: o sistema usa o próximo livre e calcula o dígito verificador.</p>
      <table><thead><tr><th>Faixa</th><th>Início</th><th>Fim</th><th>Próximo</th><th>Livres</th><th>Ativa</th></tr></thead><tbody>
        {cad.faixas.map((x) => <tr key={x.id}><td>{x.descricao}</td><td>{numeroComDv(x.inicio)}</td><td>{numeroComDv(x.fim)}</td><td>{Number(x.restantes) > 0 ? numeroComDv(x.proximo) : "—"}</td><td>{x.restantes}</td>
          <td>{admin ? <input type="checkbox" checked={x.ativa} onChange={async () => { await api("faixa-salvar", { ...x, ativa: !x.ativa }); recarregarCad(); }} /> : x.ativa ? "sim" : "não"}</td></tr>)}
      </tbody></table>
      {admin && <>
        <p className="mudo" style={{ marginBottom: 2 }}>Pode <b>colar a lista inteira</b> de números (um por linha, como vem da SES) e clicar em "Deduzir" — o sistema acha o primeiro e o último e confere os dígitos verificadores:</p>
        <div className="linha-form">
          <textarea rows={3} placeholder={"Cole aqui os números, ex.:\n502670023951-7\n502670023952-8\n..."} value={cola} onChange={(e) => setCola(e.target.value)} style={{ flex: 1, fontFamily: "monospace", fontSize: 12 }} />
          <button type="button" onClick={deduzir} disabled={!cola.trim()}>Deduzir início/fim</button>
        </div>
        <form className="linha-form" onSubmit={async (e) => {
          e.preventDefault();
          try { await api("faixa-salvar", f); await recarregarCad(); setF({ descricao: "", inicio: "", fim: "" }); setCola(""); aviso("Faixa cadastrada."); } catch (x) { aviso((x as Error).message, true); }
        }}>
          <input placeholder="Descrição (ex.: SES/MS 2027)" value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} required />
          <input placeholder="Primeiro número" value={f.inicio} onChange={(e) => setF({ ...f, inicio: e.target.value.replace(/\D/g, "").slice(0, 13) })} required />
          <input placeholder="Último número" value={f.fim} onChange={(e) => setF({ ...f, fim: e.target.value.replace(/\D/g, "").slice(0, 13) })} required />
          <button className="primario">Cadastrar faixa</button>
        </form>
      </>}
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
