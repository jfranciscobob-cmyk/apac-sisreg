// Monta o Laudo APAC a partir dos dados do SISREG + ajustes feitos na tela.
// Usado pelo robô (servidor) e pelas telas (navegador).

export type Procedimento = { codigo: string; nome: string; qtd: number };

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
  };
  medico?: { nome?: string | null; crm?: string | null; cpf?: string | null };
  cid?: { codigo?: string | null; descricao?: string | null };
  procedimentos?: { sigtap: string; nome?: string | null; interno?: string | null; nome_interno?: string | null }[];
  justificativa?: string | null;
};

export type Laudo = {
  estab_solicitante_nome: string; estab_solicitante_cnes: string;
  paciente_nome: string; prontuario: string; situacao_rua: "S" | "N";
  paciente_documento: string; nascimento: string; sexo: "M" | "F" | ""; raca: string; etnia: string;
  mae_nome: string; tel_ddd: string; tel_numero: string;
  responsavel_nome: string; resp_ddd: string; resp_numero: string;
  endereco: string; municipio: string; ibge: string; uf: string; cep: string;
  proc_codigo: string; proc_nome: string; proc_qtd: number; servico: string; classificacao: string;
  secundarios: Procedimento[];
  diag_descricao: string; cid_principal: string; cid_secundario: string; cid_causas: string;
  observacoes: string;
  solicitante_nome: string; solicitante_cns: string; data_solicitacao: string;
  executante_nome: string; executante_cnes: string;
};

export type ConfigProc = { sigtap: string; nome: string; quantidade: number; servico?: string | null; classificacao?: string | null };
export type Profissional = { id?: number; crm?: string | null; cpf?: string | null; nome: string; cns?: string | null };

export const RACAS: Record<string, string> = {
  "01": "BRANCA", "02": "PRETA", "03": "PARDA", "04": "AMARELA", "05": "INDÍGENA", "99": "SEM INFORMAÇÃO",
};

export const CAMPOS_LAUDO: { campo: keyof Laudo; rotulo: string; obrigatorio?: boolean; grupo: string }[] = [
  { campo: "estab_solicitante_nome", rotulo: "Estabelecimento solicitante", obrigatorio: true, grupo: "Solicitante" },
  { campo: "estab_solicitante_cnes", rotulo: "CNES solicitante", obrigatorio: true, grupo: "Solicitante" },
  { campo: "paciente_nome", rotulo: "Nome do paciente", obrigatorio: true, grupo: "Paciente" },
  { campo: "prontuario", rotulo: "Nº do prontuário", grupo: "Paciente" },
  { campo: "paciente_documento", rotulo: "CNS (ou CPF)", obrigatorio: true, grupo: "Paciente" },
  { campo: "nascimento", rotulo: "Data de nascimento", obrigatorio: true, grupo: "Paciente" },
  { campo: "sexo", rotulo: "Sexo (M/F)", obrigatorio: true, grupo: "Paciente" },
  { campo: "raca", rotulo: "Raça/cor", obrigatorio: true, grupo: "Paciente" },
  { campo: "etnia", rotulo: "Etnia (só indígena)", grupo: "Paciente" },
  { campo: "mae_nome", rotulo: "Nome da mãe", obrigatorio: true, grupo: "Paciente" },
  { campo: "tel_ddd", rotulo: "DDD", grupo: "Paciente" },
  { campo: "tel_numero", rotulo: "Telefone", grupo: "Paciente" },
  { campo: "responsavel_nome", rotulo: "Nome do responsável", grupo: "Paciente" },
  { campo: "resp_ddd", rotulo: "DDD do responsável", grupo: "Paciente" },
  { campo: "resp_numero", rotulo: "Telefone do responsável", grupo: "Paciente" },
  { campo: "endereco", rotulo: "Endereço (rua, nº, bairro)", obrigatorio: true, grupo: "Paciente" },
  { campo: "municipio", rotulo: "Município de residência", obrigatorio: true, grupo: "Paciente" },
  { campo: "ibge", rotulo: "Código IBGE", obrigatorio: true, grupo: "Paciente" },
  { campo: "uf", rotulo: "UF", obrigatorio: true, grupo: "Paciente" },
  { campo: "cep", rotulo: "CEP", obrigatorio: true, grupo: "Paciente" },
  { campo: "proc_codigo", rotulo: "Procedimento principal (SIGTAP)", obrigatorio: true, grupo: "Procedimento" },
  { campo: "proc_nome", rotulo: "Nome do procedimento", obrigatorio: true, grupo: "Procedimento" },
  { campo: "servico", rotulo: "Serviço", grupo: "Procedimento" },
  { campo: "classificacao", rotulo: "Classificação", grupo: "Procedimento" },
  { campo: "diag_descricao", rotulo: "Descrição do diagnóstico", obrigatorio: true, grupo: "Justificativa" },
  { campo: "cid_principal", rotulo: "CID-10 principal", obrigatorio: true, grupo: "Justificativa" },
  { campo: "cid_secundario", rotulo: "CID-10 secundário", grupo: "Justificativa" },
  { campo: "cid_causas", rotulo: "CID-10 causas associadas", grupo: "Justificativa" },
  { campo: "observacoes", rotulo: "Observações / justificativa", grupo: "Justificativa" },
  { campo: "solicitante_nome", rotulo: "Profissional solicitante", obrigatorio: true, grupo: "Profissional" },
  { campo: "solicitante_cns", rotulo: "CNS do profissional solicitante", obrigatorio: true, grupo: "Profissional" },
  { campo: "data_solicitacao", rotulo: "Data da solicitação", obrigatorio: true, grupo: "Profissional" },
  { campo: "executante_nome", rotulo: "Estabelecimento executante", obrigatorio: true, grupo: "Executante" },
  { campo: "executante_cnes", rotulo: "CNES executante", obrigatorio: true, grupo: "Executante" },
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

export function chaveProfissional(crm?: string | null, cpf?: string | null) {
  return { crm: dig(crm) || null, cpf: dig(cpf) || null };
}

export function acharProfissional(lista: Profissional[], crm?: string | null, cpf?: string | null) {
  const k = chaveProfissional(crm, cpf);
  return lista.find((p) => (k.crm && dig(p.crm) === k.crm) || (k.cpf && dig(p.cpf) === k.cpf)) ?? null;
}

/** Laudo automático (só SISREG + cadastros) */
export function laudoDoSisreg(s: DadosSisreg, procs: ConfigProc[], profs: Profissional[], racaPadrao = "99"): Laudo {
  const p = s.paciente ?? {};
  const tel = separarTelefone(p.telefone);
  const lista = (s.procedimentos ?? []).filter((x) => x.sigtap);
  const conf = (cod: string) => procs.find((c) => c.sigtap === cod);
  // principal = 1º procedimento configurado como APAC; demais viram secundários
  const ordenada = [...lista].sort((a, b) => Number(!conf(a.sigtap)) - Number(!conf(b.sigtap)));
  const vistos = new Set<string>();
  const unicos = ordenada.filter((x) => (vistos.has(x.sigtap) ? false : (vistos.add(x.sigtap), true)));
  const [principal, ...resto] = unicos;
  const cp = principal ? conf(principal.sigtap) : undefined;
  const prof = acharProfissional(profs, s.medico?.crm, s.medico?.cpf);
  const sexo = t(p.sexo).toUpperCase().startsWith("F") ? "F" : t(p.sexo).toUpperCase().startsWith("M") ? "M" : "";
  return {
    estab_solicitante_nome: t(s.solicitante?.nome),
    estab_solicitante_cnes: dig(s.solicitante?.cnes),
    paciente_nome: t(p.nome),
    prontuario: "",
    situacao_rua: "N",
    paciente_documento: dig(p.cns) || dig(p.cpf),
    nascimento: t(p.nascimento).slice(0, 10),
    sexo,
    raca: racaPadrao,
    etnia: "",
    mae_nome: t(p.mae),
    tel_ddd: tel.ddd, tel_numero: tel.numero,
    responsavel_nome: "", resp_ddd: "", resp_numero: "",
    endereco: t(p.endereco),
    municipio: t(p.municipio),
    ibge: dig(p.ibge),
    uf: t(p.uf).toUpperCase(),
    cep: dig(p.cep),
    proc_codigo: principal?.sigtap ?? "",
    proc_nome: t(principal?.nome) || t(cp?.nome),
    proc_qtd: cp?.quantidade ?? 1,
    servico: t(cp?.servico), classificacao: t(cp?.classificacao),
    secundarios: resto.map((x) => ({ codigo: x.sigtap, nome: t(x.nome), qtd: conf(x.sigtap)?.quantidade ?? 1 })),
    diag_descricao: t(s.cid?.descricao),
    cid_principal: t(s.cid?.codigo).replace(/\./g, "").toUpperCase(),
    cid_secundario: "", cid_causas: "",
    observacoes: t(s.justificativa),
    solicitante_nome: t(prof?.nome) || t(s.medico?.nome),
    solicitante_cns: dig(prof?.cns),
    data_solicitacao: t(s.data_solicitacao).slice(0, 10),
    executante_nome: t(s.executante?.nome),
    executante_cnes: dig(s.executante?.cnes),
  };
}

export function laudoFinal(s: DadosSisreg, ajustes: Partial<Laudo> | null | undefined, procs: ConfigProc[], profs: Profissional[], racaPadrao = "99"): Laudo {
  const base = laudoDoSisreg(s, procs, profs, racaPadrao);
  const a = ajustes ?? {};
  const out = { ...base } as Laudo;
  for (const [k, v] of Object.entries(a)) {
    if (v === undefined || v === null) continue;
    (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

export type Pendencia = { campo: keyof Laudo; rotulo: string; grave: boolean };

export function pendencias(l: Laudo): Pendencia[] {
  const out: Pendencia[] = [];
  for (const c of CAMPOS_LAUDO) {
    if (!c.obrigatorio) continue;
    const v = (l as Record<string, unknown>)[c.campo];
    if (v === undefined || v === null || String(v).trim() === "") out.push({ campo: c.campo, rotulo: c.rotulo, grave: true });
  }
  const doc = dig(l.paciente_documento);
  if (doc && doc.length !== 15 && doc.length !== 11) out.push({ campo: "paciente_documento", rotulo: "CNS/CPF com tamanho errado", grave: true });
  if (l.solicitante_cns && dig(l.solicitante_cns).length !== 15) out.push({ campo: "solicitante_cns", rotulo: "CNS do profissional com tamanho errado", grave: true });
  if (l.proc_codigo && dig(l.proc_codigo).length !== 10) out.push({ campo: "proc_codigo", rotulo: "Código SIGTAP deve ter 10 dígitos", grave: true });
  if (l.cep && dig(l.cep).length !== 8) out.push({ campo: "cep", rotulo: "CEP deve ter 8 dígitos", grave: true });
  if (l.raca === "99") out.push({ campo: "raca", rotulo: "Raça/cor sem informação (o SISREG não envia)", grave: false });
  if (l.raca === "05" && !l.etnia) out.push({ campo: "etnia", rotulo: "Etnia obrigatória para indígena", grave: true });
  if (!l.observacoes) out.push({ campo: "observacoes", rotulo: "Sem justificativa", grave: false });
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
export function conferirNumeroApac(n: string): string | null {
  const d = dig(n);
  if (d.length !== 13) return "O número da APAC tem 13 dígitos.";
  if (dvApac(d.slice(0, 12)) !== d[12]) return "Dígito verificador não confere — confira o número.";
  return null;
}

export function validadePadrao(inicioISO: string, meses: number): string {
  const [a, m] = inicioISO.split("-").map(Number);
  const fim = new Date(Date.UTC(a!, m! - 1 + meses, 0));
  return fim.toISOString().slice(0, 10);
}

export const dataBR = (iso?: string | null) => {
  const s = t(iso);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
};
