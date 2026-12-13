import type { ConfigOci, DadosSisreg, Laudo, ProcSisreg } from "../shared/laudo";

export type Papel = "admin" | "operador" | "medico";
export type Usuario = { id: number; email: string; nome: string; papel: Papel; cns: string | null; conselho: string | null; trocar_senha: boolean };
export type Status = "a_revisar" | "pronta" | "autorizada" | "negada" | "cancelada" | "agrupada";
export type Apac = {
  id: number; codigo_solicitacao: string; status: Status; sisreg: DadosSisreg; ajustes: Partial<Laudo>;
  paciente_nome: string | null; procedimento: string | null; data_marcacao: string | null; executante: string | null;
  situacao_sisreg: string | null; cancelada_sisreg: boolean; numero_apac: string | null;
  autorizador_nome: string | null; autorizador_cns: string | null; orgao_emissor: string | null;
  data_autorizacao: string | null; validade_inicio: string | null; validade_fim: string | null;
  motivo_negativa: string | null; atualizado_em: string; sisreg_lido_em: string;
  tipo: "simples" | "oci"; oci_codigo: string | null; agrupadas: string[]; agrupada_em: number | null; extras: DadosSisreg[];
  execucao: ProcSisreg[] | null; data_saida: string | null; motivo_saida: string | null; encerrada_em: string | null;
  competencia: string | null; exportacao_id: number | null;
};
export type Cadastros = {
  procedimentos: { sigtap: string; nome: string; ativo: boolean; quantidade: number; servico: string | null; classificacao: string | null; observacao: string | null;
    quinto_digito: string | null; cbo: string | null; exige_cpf: boolean }[];
  profissionais: { id: number; crm: string | null; cpf: string | null; nome: string; cns: string | null; cbo: string | null; eh_medico: boolean }[];
  ocis: ConfigOci[];
  configuracao: Record<string, unknown>;
  faixas: { id: number; descricao: string; inicio: string; fim: string; proximo: string; ativa: boolean; restantes: string }[];
  buscas: { id: number; inicio: string; fim: string | null; origem: string; nome: string | null; lidos: number | null; novas: number | null; atualizadas: number | null; canceladas: number | null; erro: string | null }[];
  usuarios: (Usuario & { ativo: boolean; ultimo_login: string | null })[];
  modelo_em: string | null;
};

export class ErroApi extends Error { constructor(public status: number, msg: string) { super(msg); } }

export async function api<T = any>(rota: string, corpo?: unknown, params?: Record<string, string>): Promise<T> {
  const qs = params ? "&" + new URLSearchParams(params).toString() : "";
  const res = await fetch(`/api?r=${rota}${qs}`, {
    method: corpo === undefined ? "GET" : "POST",
    headers: corpo === undefined ? {} : { "Content-Type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
    credentials: "same-origin",
  });
  let j: any = {};
  try { j = await res.json(); } catch { /* vazio */ }
  if (!res.ok) throw new ErroApi(res.status, j?.erro ?? `Erro ${res.status}`);
  return j as T;
}

export type Filtros = {
  procedimentos: { codigo: string; nome: string | null; n: number }[];
  medicos: { nome: string; crm: string | null; n: number; eh_medico: boolean | null }[];
  executantes: { cnes: string; nome: string | null; n: number }[];
};
