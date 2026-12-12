// Arquivo texto da APAC no "layout INTERNO" da interface APAC/SIA (Layout_Exportacao_APAC, versão de 08/07/2026):
// 01 = cabeçalho, 14 = corpo da APAC, 13 = procedimentos, 06 = parte variável do laudo geral.
import { documentoPaciente, type Laudo } from "../shared/laudo";

const ascii = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7E]/g, " ").toUpperCase();
/** Texto alinhado à esquerda, completado com espaços. */
export const tx = (v: unknown, n: number) => ascii(v).replace(/\s+/g, " ").trim().slice(0, n).padEnd(n, " ");
/** Número com zeros à esquerda (vazio = zeros). */
export const nz = (v: unknown, n: number) => String(v ?? "").replace(/\D/g, "").slice(-n).padStart(n, "0");
/** Número opcional: vazio = espaços. */
export const no = (v: unknown, n: number) => { const d = String(v ?? "").replace(/\D/g, ""); return d ? d.slice(-n).padStart(n, "0") : " ".repeat(n); };
const dt = (iso: unknown) => { const m = String(iso ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[1]}${m[2]}${m[3]}` : "        "; };
const CRLF = "\r\n";

export type ApacExport = {
  numero: string; laudo: Laudo; cpfObrigatorio: boolean;
  validade_inicio: string; validade_fim: string; data_autorizacao: string;
  data_saida: string; motivo_saida: string;
  autorizador_nome: string; autorizador_cns: string; orgao_emissor: string;
  oci: boolean;
};
export type CabecalhoExport = {
  competencia: string; uf: string; orgao_nome: string; orgao_sigla: string; orgao_cnpj: string;
  destino_nome: string; destino_tipo: string; tipo_atendimento: string; hoje: string; versao: string;
};

function procedimentosDe(l: Laudo) {
  const p = [{ codigo: l.proc_codigo, qtd: l.proc_qtd || 1, cbo: l.cbo_principal, srv: l.servico, clf: l.classificacao, terc: "" }];
  for (const s of l.secundarios) p.push({ codigo: s.codigo, qtd: s.qtd || 1, cbo: s.cbo ?? "", srv: "", clf: "", terc: s.cnes_terceiro ?? "" });
  return p;
}

export function corpo(a: ApacExport, c: CabecalhoExport): string {
  const l = a.laudo;
  const doc = documentoPaciente(l, a.cpfObrigatorio);
  const logradouro = [l.end_tipo, l.end_logradouro].filter(Boolean).join(" ");
  const resp = l.responsavel_nome || l.paciente_nome;
  const campos = [
    "14", nz(c.competencia, 6), nz(a.numero, 13), nz(c.uf, 2), nz(l.executante_cnes, 7),
    dt(c.hoje), dt(a.validade_inicio), dt(a.validade_fim), nz(c.tipo_atendimento, 2), "3",
    tx(l.paciente_nome, 30), tx(l.mae_nome, 30), tx(logradouro, 30), tx(l.end_numero || "SN", 5), tx(l.end_complemento, 10),
    nz(l.cep, 8), nz(l.ibge, 7), dt(l.nascimento), tx(l.sexo, 1), tx(l.solicitante_nome, 30),
    nz(l.proc_codigo, 10), nz(a.motivo_saida, 2), dt(a.data_saida), tx(a.autorizador_nome, 30),
    doc.tipo === "cns" ? nz(doc.numero, 15) : " ".repeat(15), nz(l.solicitante_cns, 15), nz(a.autorizador_cns, 15),
    tx(l.cid_causas.replace(/\./g, ""), 4), no(l.prontuario, 10), no(l.estab_solicitante_cnes, 7),
    dt(l.data_solicitacao), dt(a.data_autorizacao), tx(a.orgao_emissor, 10), "01", " ".repeat(13),
    nz(l.raca, 2), tx(resp, 30), "010", l.raca === "05" ? nz(l.etnia, 4) : "    ", "   ",
    tx(l.end_bairro, 30), no(l.tel_ddd, 2), no(l.tel_numero, 9), " ".repeat(40), no(l.executante_medico_cns, 15),
    doc.tipo === "cpf" ? nz(doc.numero, 11) : " ".repeat(11), " ".repeat(10), l.situacao_rua === "S" ? "S" : "N",
    "  ", " ", l.sem_cpf === "S" ? "S" : "N",
  ];
  const linha = campos.join("");
  if (linha.length !== 537) throw new Error(`corpo da APAC com ${linha.length} posições (esperado 537)`);
  return linha + CRLF;
}

export function procedimentos(a: ApacExport, c: CabecalhoExport): string {
  return procedimentosDe(a.laudo).map((p) => {
    const linha = [
      "13", nz(c.competencia, 6), nz(a.numero, 13), nz(p.codigo, 10), nz(p.cbo, 6), nz(p.qtd, 7),
      " ".repeat(14), " ".repeat(6), "    ", "    ", no(p.srv, 3), no(p.clf, 3), " ".repeat(8), " ".repeat(4), no(p.terc, 7),
    ].join("");
    if (linha.length !== 97) throw new Error(`linha de procedimento com ${linha.length} posições (esperado 97)`);
    return linha + CRLF;
  }).join("");
}

export function laudoGeral(a: ApacExport, c: CabecalhoExport): string {
  const l = a.laudo;
  const dtiden = a.oci && /^0901/.test(l.proc_codigo) && l.data_diagnostico ? dt(l.data_diagnostico) : " ".repeat(8);
  const linha = ["06", nz(c.competencia, 6), nz(a.numero, 13), tx(l.cid_principal.replace(/\./g, ""), 4), tx(l.cid_secundario.replace(/\./g, ""), 4), dtiden].join("");
  return linha + CRLF;
}

/** Campo de controle: (soma dos números das APAC + códigos dos procedimentos + quantidades) mod 1111 + 1111. */
export function controle(apacs: ApacExport[]): string {
  let soma = 0n;
  for (const a of apacs) {
    soma += BigInt(nz(a.numero, 13));
    for (const p of procedimentosDe(a.laudo)) soma += BigInt(nz(p.codigo, 10)) + BigInt(p.qtd || 1);
  }
  return String(Number(soma % 1111n) + 1111).padStart(4, "0");
}

export function cabecalho(apacs: ApacExport[], c: CabecalhoExport): string {
  const linha = [
    "01", "#APAC", nz(c.competencia, 6), nz(apacs.length, 6), controle(apacs), tx(c.orgao_nome, 30), tx(c.orgao_sigla, 6),
    nz(c.orgao_cnpj, 14), tx(c.destino_nome, 40), tx(c.destino_tipo || "M", 1), dt(c.hoje), tx(c.versao, 15),
  ].join("");
  if (linha.length !== 137) throw new Error(`cabeçalho com ${linha.length} posições (esperado 137)`);
  return linha + CRLF;
}

export function arquivoApac(apacs: ApacExport[], c: CabecalhoExport): string {
  let s = cabecalho(apacs, c);
  for (const a of apacs) s += corpo(a, c) + procedimentos(a, c) + laudoGeral(a, c);
  return s;
}
