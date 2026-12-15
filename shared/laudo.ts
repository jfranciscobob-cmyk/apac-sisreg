// Monta o Laudo APAC a partir dos dados do SISREG + ajustes feitos na tela, e confere as regras do SIA/APAC.
// Usado pelo robô e pela exportação (servidor) e pelas telas (navegador).
// Regras conferidas: LERNOTAS do APAC Magnético (até a versão 04.04, 11/2026) e o Manual do Programa
// Mais Acesso a Especialistas (registro de OCI em APAC).

export type Procedimento = { codigo: string; nome: string; qtd: number; cbo?: string; cnes_terceiro?: string };

export type ProcSisreg = {
  sigtap: string; nome?: string | null; interno?: string | null; nome_interno?: string | null;
  data?: string | null; executado?: boolean; falta?: boolean; cancelado?: boolean; profissional?: string | null;
};

export type DadosSisreg = {
  codigo_solicitacao: string;
  chave_confirmacao?: string | null;
  situacao?: string | null;
  cancelada?: boolean;
  data_solicitacao?: string | null;
  data_aprovacao?: string | null;
  data_marcacao?: string | null;
  hora_marcacao?: string | null;
  solicitante?: { nome?: string | null; cnes?: string | null; operador?: string | null };
  executante?: { nome?: string | null; cnes?: string | null; profissional?: string | null; municipio?: string | null };
  paciente?: {
    nome?: string | null; cns?: string | null; cpf?: string | null; nascimento?: string | null; sexo?: string | null;
    mae?: string | null; telefone?: string | null; endereco?: string | null; municipio?: string | null;
    uf?: string | null; cep?: string | null; ibge?: string | null;
    tipo_logradouro?: string | null; logradouro?: string | null; numero?: string | null; complemento?: string | null; bairro?: string | null;
  };
  medico?: { nome?: string | null; crm?: string | null; cpf?: string | null };
  cid?: { codigo?: string | null; descricao?: string | null };
  procedimentos?: ProcSisreg[];
  justificativa?: string | null;
};

export type Laudo = {
  estab_solicitante_nome: string; estab_solicitante_cnes: string;
  paciente_nome: string; prontuario: string; situacao_rua: "S" | "N";
  paciente_cpf: string; paciente_cns: string; sem_cpf: "S" | "N";
  nascimento: string; sexo: "M" | "F" | "I" | ""; raca: string; etnia: string;
  mae_nome: string; tel_ddd: string; tel_numero: string;
  responsavel_nome: string; resp_ddd: string; resp_numero: string;
  end_tipo: string; end_logradouro: string; end_numero: string; end_complemento: string; end_bairro: string;
  municipio: string; ibge: string; uf: string; cep: string;
  proc_codigo: string; proc_nome: string; proc_qtd: number; servico: string; classificacao: string; cbo_principal: string;
  secundarios: Procedimento[];
  diag_descricao: string; cid_principal: string; cid_secundario: string; cid_causas: string; data_diagnostico: string;
  observacoes: string;
  solicitante_nome: string; solicitante_cns: string; data_solicitacao: string;
  executante_nome: string; executante_cnes: string; executante_medico_nome: string; executante_medico_cns: string;
};

export type ConfigProc = {
  sigtap: string; nome: string; quantidade: number; servico?: string | null; classificacao?: string | null;
  quinto_digito?: string | null; cbo?: string | null; exige_cpf?: boolean;
};
export type ConfigOci = {
  codigo: string; nome: string; valor?: string | number | null; gatilhos: string[]; compativeis: string[]; um_de: string[];
  cids?: string[]; // CID-10 válidos para a OCI (SIGTAP). Usado nas OCIs de oncologia.
  exige_consulta: boolean; cbo_principal?: string | null; ativo: boolean; observacao?: string | null;
};
export type Profissional = { id?: number; crm?: string | null; cpf?: string | null; nome: string; cns?: string | null; cbo?: string | null };

export type Contexto = {
  procs: ConfigProc[]; profs: Profissional[]; ocis: ConfigOci[];
  racaPadrao?: string;
  // endereço do estabelecimento de referência, usado para pacientes sem endereço fixo (situação de rua, cigano, nômade)
  enderecoRef?: { tipo?: string; logradouro?: string; numero?: string; bairro?: string; cep?: string };
  tipo?: "simples" | "oci"; oci_codigo?: string | null;
  extras?: DadosSisreg[]; // agendamentos do mesmo paciente juntados nesta APAC (OCI)
};

export const RACAS: Record<string, string> = {
  "01": "BRANCA", "02": "PRETA", "03": "PARDA", "04": "AMARELA", "05": "INDÍGENA",
};
export const MOTIVOS_SAIDA: Record<string, string> = {
  "11": "1.1 – Alta curado", "12": "1.2 – Alta melhorado", "14": "1.4 – Alta a pedido",
  "15": "1.5 – Alta com previsão de retorno para acompanhamento",
  "41": "4.1 – Óbito (declaração do médico assistente)", "42": "4.2 – Óbito (declaração do IML)", "43": "4.3 – Óbito (declaração do SVO)",
};
export const CONSULTA_ESPECIALIZADA = "0301010072";
export const TELECONSULTA_ESPECIALIZADA = "0301010307";

export const CAMPOS_LAUDO: { campo: keyof Laudo; rotulo: string; obrigatorio?: boolean; grupo: string }[] = [
  { campo: "estab_solicitante_nome", rotulo: "Estabelecimento solicitante", obrigatorio: true, grupo: "Solicitante" },
  { campo: "estab_solicitante_cnes", rotulo: "CNES solicitante", obrigatorio: true, grupo: "Solicitante" },
  { campo: "paciente_nome", rotulo: "Nome do paciente", obrigatorio: true, grupo: "Paciente" },
  { campo: "prontuario", rotulo: "Nº do prontuário", grupo: "Paciente" },
  { campo: "paciente_cpf", rotulo: "CPF", grupo: "Paciente" },
  { campo: "paciente_cns", rotulo: "CNS", grupo: "Paciente" },
  { campo: "nascimento", rotulo: "Data de nascimento", obrigatorio: true, grupo: "Paciente" },
  { campo: "sexo", rotulo: "Sexo", obrigatorio: true, grupo: "Paciente" },
  { campo: "raca", rotulo: "Raça/cor", obrigatorio: true, grupo: "Paciente" },
  { campo: "etnia", rotulo: "Etnia (só indígena)", grupo: "Paciente" },
  { campo: "mae_nome", rotulo: "Nome da mãe", obrigatorio: true, grupo: "Paciente" },
  { campo: "tel_ddd", rotulo: "DDD", grupo: "Paciente" },
  { campo: "tel_numero", rotulo: "Telefone", grupo: "Paciente" },
  { campo: "responsavel_nome", rotulo: "Nome do responsável", grupo: "Paciente" },
  { campo: "resp_ddd", rotulo: "DDD do responsável", grupo: "Paciente" },
  { campo: "resp_numero", rotulo: "Telefone do responsável", grupo: "Paciente" },
  { campo: "end_tipo", rotulo: "Tipo de logradouro (Rua, Av…)", grupo: "Endereço" },
  { campo: "end_logradouro", rotulo: "Logradouro", obrigatorio: true, grupo: "Endereço" },
  { campo: "end_numero", rotulo: "Número", obrigatorio: true, grupo: "Endereço" },
  { campo: "end_complemento", rotulo: "Complemento", grupo: "Endereço" },
  { campo: "end_bairro", rotulo: "Bairro", obrigatorio: true, grupo: "Endereço" },
  { campo: "municipio", rotulo: "Município de residência", obrigatorio: true, grupo: "Endereço" },
  { campo: "ibge", rotulo: "Código IBGE", obrigatorio: true, grupo: "Endereço" },
  { campo: "uf", rotulo: "UF", obrigatorio: true, grupo: "Endereço" },
  { campo: "cep", rotulo: "CEP", obrigatorio: true, grupo: "Endereço" },
  { campo: "proc_codigo", rotulo: "Procedimento principal (SIGTAP)", obrigatorio: true, grupo: "Procedimento" },
  { campo: "proc_nome", rotulo: "Nome do procedimento", obrigatorio: true, grupo: "Procedimento" },
  { campo: "servico", rotulo: "Serviço", grupo: "Procedimento" },
  { campo: "classificacao", rotulo: "Classificação", grupo: "Procedimento" },
  { campo: "cbo_principal", rotulo: "CBO do executante do principal", grupo: "Procedimento" },
  { campo: "diag_descricao", rotulo: "Descrição do diagnóstico", obrigatorio: true, grupo: "Justificativa" },
  { campo: "cid_principal", rotulo: "CID-10 principal", obrigatorio: true, grupo: "Justificativa" },
  { campo: "cid_secundario", rotulo: "CID-10 secundário", grupo: "Justificativa" },
  { campo: "cid_causas", rotulo: "CID-10 causas associadas", grupo: "Justificativa" },
  { campo: "data_diagnostico", rotulo: "Data diagnóstico cito/histopatológico", grupo: "Justificativa" },
  { campo: "observacoes", rotulo: "Observações / justificativa", grupo: "Justificativa" },
  { campo: "solicitante_nome", rotulo: "Profissional solicitante", obrigatorio: true, grupo: "Profissional" },
  { campo: "solicitante_cns", rotulo: "CNS do profissional solicitante", obrigatorio: true, grupo: "Profissional" },
  { campo: "data_solicitacao", rotulo: "Data da solicitação", obrigatorio: true, grupo: "Profissional" },
  { campo: "executante_nome", rotulo: "Estabelecimento executante", obrigatorio: true, grupo: "Executante" },
  { campo: "executante_cnes", rotulo: "CNES executante", obrigatorio: true, grupo: "Executante" },
  { campo: "executante_medico_nome", rotulo: "Médico executante do principal", grupo: "Executante" },
  { campo: "executante_medico_cns", rotulo: "CNS do médico executante", grupo: "Executante" },
];

const t = (v: unknown) => (v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ").trim());
const dig = (v: unknown) => t(v).replace(/\D/g, "");

export function separarTelefone(v: unknown): { ddd: string; numero: string } {
  const primeiro = t(v).split(/[\/,;]| {2,}/)[0] ?? "";
  let d = dig(primeiro);
  if (d.length === 12 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 10 || d.length === 11) return { ddd: d.slice(0, 2), numero: d.slice(2) };
  return { ddd: "", numero: d.slice(-9) };
}

export function semAcento(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/['-]/g, " ").replace(/\s+/g, " ").trim();
}

export function acharProfissional(lista: Profissional[], crm?: string | null, cpf?: string | null) {
  const kc = dig(crm), kp = dig(cpf);
  return lista.find((p) => (kc && dig(p.crm) === kc) || (kp && dig(p.cpf) === kp)) ?? null;
}
/** Acha o profissional pelo nome. Primeiro exato; depois tolerante à abreviação do SISREG:
 *  o nome informado é subsequência (em ordem, por palavra) de exatamente UM nome do cadastro. */
export function acharProfissionalPorNome(lista: Profissional[], nome?: string | null) {
  const n = semAcento(t(nome));
  if (!n) return null;
  const exato = lista.find((p) => semAcento(p.nome) === n);
  if (exato) return exato;
  const toks = n.split(" ").filter(Boolean);
  if (toks.length < 2) return null; // nome curto demais: não arrisca
  const subseq = (a: string[], b: string[]) => { let i = 0; for (const w of b) { if (i < a.length && a[i] === w) i++; } return i === a.length; };
  const cand = lista.filter((p) => subseq(toks, semAcento(p.nome).split(" ").filter(Boolean)));
  return cand.length === 1 ? cand[0] : null;
}

/** APAC do programa (5º dígito 7): toda OCI e os procedimentos configurados com 5º dígito 7 (ex.: SADT por imagem, atributo 065). */
export function quintoDigitoExigido(tipo: string | undefined, proc: string, procs: ConfigProc[]): string | null {
  if (tipo === "oci") return "7";
  const q = procs.find((p) => p.sigtap === proc)?.quinto_digito;
  return q ? String(q) : null;
}
export function exigeCpf(tipo: string | undefined, proc: string, procs: ConfigProc[]): boolean {
  if (tipo === "oci") return true;
  const c = procs.find((p) => p.sigtap === proc);
  return c ? c.exige_cpf !== false : false;
}

/** Datas do primeiro e do último procedimento (realizados, ou agendados enquanto não houver registro). */
export function datasProcedimentos(lista: ProcSisreg[], fallback?: string | null) {
  const validos = lista.filter((p) => !p.cancelado && p.data);
  const exec = validos.filter((p) => p.executado);
  const base = exec.length ? exec : validos;
  const datas = base.map((p) => String(p.data).slice(0, 10)).sort();
  return {
    primeiro: datas[0] ?? (fallback ? String(fallback).slice(0, 10) : ""),
    ultimo: datas[datas.length - 1] ?? (fallback ? String(fallback).slice(0, 10) : ""),
    todosExecutados: validos.length > 0 && validos.every((p) => p.executado),
    faltas: validos.filter((p) => p.falta).length,
  };
}

/** Laudo automático (SISREG + cadastros), sem os ajustes da tela. */
export function laudoDoSisreg(s: DadosSisreg, ctx: Contexto): Laudo {
  const { procs, profs, ocis } = ctx;
  const p = s.paciente ?? {};
  const tel = separarTelefone(p.telefone);
  const conf = (cod: string) => procs.find((c) => c.sigtap === cod);
  const todos = [s, ...(ctx.extras ?? [])].flatMap((x) => (x.procedimentos ?? []).filter((y) => y.sigtap && !y.cancelado));
  const vistos = new Set<string>();
  const unicos = todos.filter((x) => (vistos.has(x.sigtap) ? false : (vistos.add(x.sigtap), true)));
  const prof = acharProfissional(profs, s.medico?.crm, s.medico?.cpf) ?? acharProfissionalPorNome(profs, s.medico?.nome);
  const profExec = acharProfissionalPorNome(profs, s.executante?.profissional);
  const sexoS = t(p.sexo).toUpperCase();
  const sexo = sexoS.startsWith("F") ? "F" : sexoS.startsWith("M") ? "M" : sexoS.startsWith("I") ? "I" : "";

  let principal: { codigo: string; nome: string; qtd: number; servico: string; classificacao: string; cbo: string };
  let secundarios: Procedimento[];
  const oci = ctx.tipo === "oci" ? ocis.find((o) => o.codigo === ctx.oci_codigo) : undefined;
  if (ctx.tipo === "oci") {
    // OCI: principal = código do Grupo 09; tudo o que foi agendado no SISREG entra como secundário
    principal = { codigo: oci?.codigo ?? t(ctx.oci_codigo), nome: oci?.nome ?? "", qtd: 1, servico: "", classificacao: "", cbo: t(oci?.cbo_principal) || t(profExec?.cbo) };
    secundarios = unicos.map((x) => ({ codigo: x.sigtap, nome: t(x.nome), qtd: 1, cbo: t(conf(x.sigtap)?.cbo) }));
    if (oci?.exige_consulta !== false && !secundarios.some((x) => x.codigo === CONSULTA_ESPECIALIZADA || x.codigo === TELECONSULTA_ESPECIALIZADA)) {
      secundarios.unshift({ codigo: CONSULTA_ESPECIALIZADA, nome: "CONSULTA MEDICA EM ATENCAO ESPECIALIZADA", qtd: 1, cbo: t(oci?.cbo_principal) });
    }
  } else {
    const ordenada = [...unicos].sort((a, b) => Number(!conf(a.sigtap)) - Number(!conf(b.sigtap)));
    const [pr, ...resto] = ordenada;
    const cp = pr ? conf(pr.sigtap) : undefined;
    principal = { codigo: pr?.sigtap ?? "", nome: t(pr?.nome) || t(cp?.nome), qtd: cp?.quantidade ?? 1,
      servico: t(cp?.servico), classificacao: t(cp?.classificacao), cbo: t(cp?.cbo) || t(profExec?.cbo) };
    secundarios = resto.map((x) => ({ codigo: x.sigtap, nome: t(x.nome), qtd: conf(x.sigtap)?.quantidade ?? 1, cbo: t(conf(x.sigtap)?.cbo) }));
  }

  return {
    estab_solicitante_nome: t(s.solicitante?.nome),
    estab_solicitante_cnes: dig(s.solicitante?.cnes),
    paciente_nome: t(p.nome),
    prontuario: "",
    situacao_rua: "N",
    paciente_cpf: dig(p.cpf),
    paciente_cns: dig(p.cns),
    sem_cpf: "N",
    nascimento: t(p.nascimento).slice(0, 10),
    sexo,
    raca: ctx.racaPadrao ?? "",
    etnia: "",
    mae_nome: t(p.mae),
    tel_ddd: tel.ddd, tel_numero: tel.numero,
    responsavel_nome: "", resp_ddd: "", resp_numero: "",
    end_tipo: t(p.tipo_logradouro),
    end_logradouro: t(p.logradouro) || t(p.endereco),
    end_numero: t(p.numero),
    end_complemento: t(p.complemento),
    end_bairro: t(p.bairro),
    municipio: t(p.municipio),
    ibge: dig(p.ibge),
    uf: t(p.uf).toUpperCase(),
    cep: dig(p.cep),
    proc_codigo: principal.codigo,
    proc_nome: principal.nome,
    proc_qtd: principal.qtd,
    servico: principal.servico, classificacao: principal.classificacao, cbo_principal: principal.cbo,
    secundarios,
    diag_descricao: t(s.cid?.descricao),
    cid_principal: t(s.cid?.codigo).replace(/\./g, "").toUpperCase(),
    cid_secundario: "", cid_causas: "", data_diagnostico: "",
    observacoes: [s, ...(ctx.extras ?? [])].map((x) => t(x.justificativa)).filter(Boolean).join(" | "),
    solicitante_nome: t(prof?.nome) || t(s.medico?.nome),
    solicitante_cns: dig(prof?.cns),
    data_solicitacao: [s, ...(ctx.extras ?? [])].map((x) => t(x.data_solicitacao).slice(0, 10)).filter(Boolean).sort()[0] ?? "",
    executante_nome: t(s.executante?.nome),
    executante_cnes: dig(s.executante?.cnes),
    executante_medico_nome: t(s.executante?.profissional),
    executante_medico_cns: dig(profExec?.cns),
  };
}

export function laudoFinal(s: DadosSisreg, ajustes: Partial<Laudo> | null | undefined, ctx: Contexto): Laudo {
  const out = { ...laudoDoSisreg(s, ctx) } as Laudo;
  for (const [k, v] of Object.entries(ajustes ?? {})) {
    if (v === undefined || v === null) continue;
    if (k === "secundarios" && ctx.tipo === "oci" && !Array.isArray(v)) continue;
    (out as Record<string, unknown>)[k] = v;
  }
  // Paciente sem endereço fixo (situação de rua, cigano, nômade): usa o endereço do estabelecimento de referência,
  // sem sobrescrever o que já estiver preenchido. Município/UF/IBGE continuam vindo do atendimento.
  if (out.situacao_rua === "S") {
    const r = ctx.enderecoRef ?? {};
    if (!t(out.end_tipo)) out.end_tipo = t(r.tipo);
    if (!t(out.end_logradouro)) out.end_logradouro = t(r.logradouro);
    if (!t(out.end_numero)) out.end_numero = t(r.numero) || "S/N";
    if (!t(out.end_bairro)) out.end_bairro = t(r.bairro);
    if (!dig(out.cep)) out.cep = dig(r.cep);
  }
  return out;
}

/** Documento do paciente que vai no laudo/arquivo: CPF quando o procedimento exige (nunca CPF e CNS juntos). */
export function documentoPaciente(l: Laudo, cpfObrigatorio: boolean): { tipo: "cpf" | "cns"; numero: string } {
  if ((cpfObrigatorio || !l.paciente_cns) && l.paciente_cpf && l.sem_cpf !== "S") return { tipo: "cpf", numero: dig(l.paciente_cpf) };
  return { tipo: "cns", numero: dig(l.paciente_cns) };
}

export type Pendencia = { campo: keyof Laudo | "oci"; rotulo: string; grave: boolean };

export function pendencias(l: Laudo, ctx: Pick<Contexto, "procs" | "ocis" | "tipo" | "oci_codigo">): Pendencia[] {
  const out: Pendencia[] = [];
  // Sem endereço fixo (situação de rua/cigano/nômade): dispensado de endereço de domicílio (Cartão SUS, art. 23, §1º).
  const semEndereco = l.situacao_rua === "S";
  const pulaEndereco = new Set(["end_logradouro", "end_numero", "end_bairro", "cep"]);
  for (const c of CAMPOS_LAUDO) {
    if (!c.obrigatorio) continue;
    if (semEndereco && pulaEndereco.has(c.campo as string)) continue;
    const v = (l as Record<string, unknown>)[c.campo];
    if (v === undefined || v === null || String(v).trim() === "") out.push({ campo: c.campo, rotulo: c.rotulo, grave: true });
  }
  const cpfObrig = exigeCpf(ctx.tipo, l.proc_codigo, ctx.procs);
  const indigena = l.raca === "05";
  if (cpfObrig && !indigena && l.sem_cpf !== "S" && dig(l.paciente_cpf).length !== 11)
    out.push({ campo: "paciente_cpf", rotulo: "CPF obrigatório neste procedimento (atributo 058)", grave: true });
  if (!dig(l.paciente_cpf) && !dig(l.paciente_cns)) out.push({ campo: "paciente_cns", rotulo: "Informe CPF ou CNS do paciente", grave: true });
  if (dig(l.paciente_cpf) && dig(l.paciente_cpf).length !== 11) out.push({ campo: "paciente_cpf", rotulo: "CPF com tamanho errado", grave: true });
  if (dig(l.paciente_cns) && dig(l.paciente_cns).length !== 15) out.push({ campo: "paciente_cns", rotulo: "CNS com tamanho errado", grave: true });
  if (l.raca && !RACAS[l.raca]) out.push({ campo: "raca", rotulo: "Raça/cor inválida (o código 99 não é aceito desde 04/2023)", grave: true });
  if (l.raca === "05" && !l.etnia) out.push({ campo: "etnia", rotulo: "Etnia obrigatória para indígena", grave: true });
  if (l.solicitante_cns && dig(l.solicitante_cns).length !== 15) out.push({ campo: "solicitante_cns", rotulo: "CNS do profissional com tamanho errado", grave: true });
  if (l.proc_codigo && dig(l.proc_codigo).length !== 10) out.push({ campo: "proc_codigo", rotulo: "Código SIGTAP deve ter 10 dígitos", grave: true });
  if (l.cep && dig(l.cep).length !== 8) out.push({ campo: "cep", rotulo: "CEP deve ter 8 dígitos", grave: true });
  if (l.ibge && dig(l.ibge).length !== 7) out.push({ campo: "ibge", rotulo: "Código IBGE deve ter 7 dígitos", grave: true });
  if (l.secundarios.length > 10) out.push({ campo: "secundarios" as keyof Laudo, rotulo: "No máximo 10 procedimentos secundários no laudo", grave: true });

  if (ctx.tipo === "oci") {
    if (!ctx.oci_codigo) out.push({ campo: "oci", rotulo: "Escolha a OCI (procedimento do Grupo 09)", grave: true });
    else if (!/^09/.test(l.proc_codigo)) out.push({ campo: "proc_codigo", rotulo: "Na OCI o principal tem de ser do Grupo 09", grave: true });
    const oci = ctx.ocis.find((o) => o.codigo === ctx.oci_codigo);
    const cods = l.secundarios.map((x) => x.codigo);
    const consultas = cods.filter((c) => c === CONSULTA_ESPECIALIZADA || c === TELECONSULTA_ESPECIALIZADA);
    if (oci?.exige_consulta !== false && !consultas.length)
      out.push({ campo: "oci", rotulo: "OCI exige a consulta 03.01.01.007-2 ou a teleconsulta 03.01.01.030-7", grave: true });
    if (cods.length < 2 || cods.length - consultas.length < 1)
      out.push({ campo: "oci", rotulo: "OCI exige pelo menos 2 secundários, sendo um diferente da consulta/teleconsulta", grave: true });
    if (oci?.um_de?.length) { // secundários OBRIGATÓRIOS da OCI (todos devem estar na APAC, senão glosa)
      const faltam = oci.um_de.filter((c) => !cods.includes(c));
      if (faltam.length) out.push({ campo: "oci", rotulo: `Falta(m) o(s) secundário(s) OBRIGATÓRIO(s) da OCI: ${faltam.join(", ")}`, grave: true });
    }
    if (oci?.compativeis?.length) {
      const fora = cods.filter((c) => c !== CONSULTA_ESPECIALIZADA && c !== TELECONSULTA_ESPECIALIZADA && !oci.compativeis.includes(c));
      if (fora.length) out.push({ campo: "oci", rotulo: `Secundário(s) não compatível(is) com a OCI no cadastro: ${fora.join(", ")}`, grave: true });
    }
    if (l.secundarios.some((x) => !x.qtd || x.qtd < 1)) out.push({ campo: "oci", rotulo: "Na OCI não se aceita quantidade zero", grave: true });
    // Oncologia (subgrupo 09.01): exige data do diagnóstico e CID dentro da lista oficial da OCI
    if (/^0901/.test(t(ctx.oci_codigo))) {
      if (!t(l.data_diagnostico)) out.push({ campo: "data_diagnostico", rotulo: "Data do diagnóstico cito/histopatológico obrigatória na oncologia", grave: true });
      const cid = t(l.cid_principal).replace(/\./g, "").toUpperCase();
      if (cid && oci?.cids?.length && !oci.cids.some((a) => cid.startsWith(a) || a.startsWith(cid)))
        out.push({ campo: "cid_principal", rotulo: `CID ${cid} não é válido para esta OCI (válidos: ${oci.cids.join(", ")})`, grave: true });
    }
  }
  if (!l.observacoes) out.push({ campo: "observacoes", rotulo: "Sem justificativa", grave: false });
  return out;
}

/** Pendências para exportar ao SIA (além das do laudo). */
export function pendenciasExportacao(l: Laudo, a: { numero_apac?: string | null; data_saida?: string | null; motivo_saida?: string | null; validade_inicio?: string | null; validade_fim?: string | null }): string[] {
  const out: string[] = [];
  if (!a.numero_apac) out.push("sem número da APAC");
  if (!a.motivo_saida) out.push("sem motivo de saída");
  if (!a.data_saida) out.push("sem data de saída (último procedimento)");
  if (a.data_saida && a.validade_fim && a.data_saida > String(a.validade_fim).slice(0, 10)) out.push("data de saída depois do fim da validade");
  if (a.data_saida && a.validade_inicio && a.data_saida < String(a.validade_inicio).slice(0, 10)) out.push("data de saída antes do início da validade");
  if (!dig(l.executante_medico_cns)) out.push("sem CNS do médico executante");
  if (!dig(l.cbo_principal)) out.push("sem CBO do procedimento principal");
  if (l.secundarios.some((s) => !dig(s.cbo))) out.push("procedimento secundário sem CBO");
  return out;
}

// ---------- número da APAC ----------
/** DV do número de APAC/AIH: resto da divisão dos 12 primeiros dígitos por 11 (10 → 0). */
export function dvApac(base12: string): string {
  const r = Number(BigInt(base12) % 11n);
  return String(r === 10 ? 0 : r);
}
export function numeroComDv(base: bigint | number | string): string {
  const b = String(base).padStart(12, "0");
  return b + dvApac(b);
}
/** Confere a máscara UF AA X 0000000 / DV. Devolve { erro } (impede) e { aviso } (só alerta). */
export function conferirNumeroApac(n: string, opts: { uf?: string; quinto?: string | null; ano?: string } = {}): { erro?: string; aviso?: string } {
  const d = dig(n);
  if (d.length !== 13) return { erro: "O número da APAC tem 13 dígitos." };
  if (opts.uf && d.slice(0, 2) !== opts.uf) return { erro: `Os 2 primeiros dígitos devem ser a UF (${opts.uf}).` };
  if (d[4] === "0") return { erro: "O 5º dígito 0 não é aceito (só APAC oncológica com autorização prévia)." };
  if (opts.quinto && d[4] !== opts.quinto) return { erro: `Este procedimento exige o 5º dígito ${opts.quinto} (número no formato UF AA ${opts.quinto} 0000000 / DV).` };
  if (opts.ano && d.slice(2, 4) !== opts.ano.slice(-2)) return { aviso: `Os dígitos 3 e 4 (ano) são ${d.slice(2, 4)} — confira se é a numeração de ${opts.ano}.` };
  if (dvApac(d.slice(0, 12)) !== d[12]) return { aviso: "Dígito verificador não confere pelo cálculo módulo 11 — confira o número." };
  return {};
}

/** Validade normal de APAC: 3 competências (atributo 054 de 2 competências foi excluído em 04/2026). */
export function validadePadrao(inicioISO: string, meses = 3): string {
  const [a, m] = inicioISO.split("-").map(Number);
  const fim = new Date(Date.UTC(a!, m! - 1 + meses, 0));
  return fim.toISOString().slice(0, 10);
}

export const dataBR = (iso?: string | null) => {
  const s = t(iso);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
};
