// Leitura dos agendamentos no SISREG (API Elasticsearch do Ministério da Saúde)
import { semAcento, type DadosSisreg, type ProcSisreg } from "../shared/laudo";

const BASE = "https://sisreg-es.saude.gov.br";
const INDICE = "marcacao-ambulatorial-ms-tres-lagoas";

const CAMPOS = [
  "codigo_solicitacao", "codigo_marcacao", "chave_confirmacao", "status_solicitacao", "situacao", "sigla_situacao",
  "data_solicitacao", "data_aprovacao", "data_marcacao", "data_cancelamento",
  "codigo_unidade_solicitante", "nome_unidade_solicitante", "nome_operador_solicitante",
  "codigo_unidade_executante", "nome_unidade_executante", "nome_profissional_executante", "municipio_unidade_executante",
  "no_usuario", "cns_usuario", "cpf_usuario", "dt_nascimento_usuario", "sexo_usuario", "no_mae_usuario", "telefone",
  "tipo_logradouro_paciente_residencia", "endereco_paciente_residencia", "numero_paciente_residencia",
  "complemento_paciente_residencia", "bairro_paciente_residencia", "municipio_paciente_residencia",
  "uf_paciente_residencia", "cep_paciente_residencia",
  "nome_medico_solicitante", "numero_crm", "cpf_profissional_solicitante",
  "codigo_cid_solicitado", "descricao_cid_solicitado", "codigo_cid_agendado", "descricao_cid_agendado",
  "codigo_sigtap_procedimento", "descricao_sigtap_procedimento", "codigo_interno_procedimento", "descricao_interna_procedimento",
  "marcacao_executada", "st_falta_registrada", "data_confirmacao", "codigo_marcacao",
  "laudo",
];

const t = (v: unknown) => (v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ").trim());
const vazio = (v: unknown) => { const s = t(v); return s === "" || s === "---" ? null : s; };

/** As datas do SISREG vêm marcadas "Z", mas são hora local: usar a parte da data como está. */
const dia = (v: unknown) => { const m = t(v).match(/^(\d{4}-\d{2}-\d{2})/); return m ? m[1]! : null; };
const hora = (v: unknown) => { const m = t(v).match(/T(\d{2}:\d{2})/); return m ? m[1]! : null; };

export function ibgeDe(MUNICIPIOS: Record<string, string>, municipio: string | null, uf: string | null): string | null {
  if (!municipio) return null;
  let bruto = municipio.trim();
  let u = (uf ?? "").toUpperCase().trim();
  const m = bruto.match(/^(.*?)\s*[-\/]\s*([A-Za-z]{2})$/);
  if (m) { bruto = m[1]!.trim(); u = u || m[2]!.toUpperCase(); }
  const nome = semAcento(bruto);
  if (u && MUNICIPIOS[`${nome}|${u}`]) return MUNICIPIOS[`${nome}|${u}`]!;
  if (!u) {
    const achados = Object.entries(MUNICIPIOS).filter(([k]) => k.startsWith(nome + "|"));
    if (achados.length === 1) return achados[0]![1];
    const ms = MUNICIPIOS[`${nome}|MS`];
    if (ms) return ms;
  }
  return null;
}

function justificativa(laudo: unknown): string | null {
  const lista = Array.isArray(laudo) ? laudo : laudo ? [laudo] : [];
  const partes = lista
    .filter((l: Record<string, unknown>) => /SOLICITANTE|OPERADOR/i.test(t(l?.tipo_perfil)))
    .sort((a: Record<string, unknown>, b: Record<string, unknown>) => t(a.data_observacao).localeCompare(t(b.data_observacao)))
    .map((l: Record<string, unknown>) => t(l.observacao))
    .filter(Boolean);
  const unicas = [...new Set(partes)];
  return unicas.length ? unicas.join(" | ") : null;
}

async function consultar(corpo: unknown) {
  const usuario = process.env.SISREG_USUARIO;
  const senha = process.env.SISREG_SENHA;
  if (!usuario || !senha) throw new Error("Usuário/senha da API do SISREG não configurados (SISREG_USUARIO / SISREG_SENHA).");
  const res = await fetch(`${BASE}/${INDICE}/_search`, {
    method: "POST",
    headers: { Authorization: "Basic " + Buffer.from(`${usuario}:${senha}`).toString("base64"), "Content-Type": "application/json" },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(40_000),
  });
  const txt = await res.text();
  if (!res.ok) throw new Error(`SISREG respondeu HTTP ${res.status}`);
  return JSON.parse(txt);
}

/** Busca as marcações dos procedimentos configurados a partir de uma data e agrupa por solicitação. */
export async function buscarAgendamentos(codigos: string[], desde: string, municipios: (ufs: string[]) => Promise<Record<string, string>>, limiteDocs = 20000): Promise<DadosSisreg[]> {
  if (!codigos.length) return [];
  const PAGINA = 4000; // páginas maiores = menos idas ao SISREG (ES permite até max_result_window, padrão 10000)
  const docs: Record<string, unknown>[] = [];
  let cursor: unknown[] | null = null;
  while (docs.length < limiteDocs) {
    const corpo: Record<string, unknown> = {
      size: PAGINA,
      _source: CAMPOS,
      query: { bool: { filter: [
        { terms: { codigo_sigtap_procedimento: codigos } },
        { range: { data_marcacao: { gte: `${desde}T00:00:00Z` } } },
      ] } },
      sort: [{ codigo_solicitacao: "asc" }, { codigo_marcacao: "asc" }],
    };
    if (cursor) corpo.search_after = cursor;
    const r = await consultar(corpo);
    const hits = r?.hits?.hits ?? [];
    for (const h of hits) docs.push(h._source ?? {});
    if (hits.length < PAGINA) break;
    cursor = hits[hits.length - 1].sort;
  }
  const ufs = [...new Set(docs.map((d) => t(d.uf_paciente_residencia).toUpperCase()).filter((u) => /^[A-Z]{2}$/.test(u)))];
  if (!ufs.includes("MS")) ufs.push("MS");
  return agrupar(docs, await municipios(ufs));
}

export function agrupar(docs: Record<string, unknown>[], MUNICIPIOS: Record<string, string> = {}): DadosSisreg[] {
  const por = new Map<string, Record<string, unknown>[]>();
  for (const d of docs) {
    const c = t(d.codigo_solicitacao);
    if (!c) continue;
    if (!por.has(c)) por.set(c, []);
    por.get(c)!.push(d);
  }
  const out: DadosSisreg[] = [];
  for (const [codigo, lista] of por) {
    // marcação ativa (não cancelada) mais recente vence como cabeçalho
    const ativas = lista.filter((d) => !vazio(d.data_cancelamento) && !/CANCEL/i.test(t(d.status_solicitacao)));
    const s = (ativas.length ? ativas : lista).slice().sort((a, b) => t(b.data_marcacao).localeCompare(t(a.data_marcacao)))[0]!;
    const municipio = vazio(s.municipio_paciente_residencia);
    const uf = vazio(s.uf_paciente_residencia);
    const endereco = [
      [vazio(s.tipo_logradouro_paciente_residencia), vazio(s.endereco_paciente_residencia)].filter(Boolean).join(" "),
      vazio(s.numero_paciente_residencia),
      vazio(s.complemento_paciente_residencia),
      vazio(s.bairro_paciente_residencia),
    ].filter(Boolean).join(", ");
    const procs = new Map<string, ProcSisreg>();
    const ordem = [...lista].sort((a, b) => Number(!!vazio(a.data_cancelamento)) - Number(!!vazio(b.data_cancelamento)));
    for (const d of ordem) {
      const cod = t(d.codigo_sigtap_procedimento).replace(/\D/g, "");
      if (!cod || procs.has(cod)) continue;
      const cancelado = !!vazio(d.data_cancelamento) || /CANCEL/i.test(t(d.status_solicitacao));
      procs.set(cod, {
        sigtap: cod, nome: vazio(d.descricao_sigtap_procedimento),
        interno: vazio(d.codigo_interno_procedimento), nome_interno: vazio(d.descricao_interna_procedimento),
        data: dia(d.data_marcacao), executado: t(d.marcacao_executada) === "1", falta: t(d.st_falta_registrada) === "1",
        cancelado, profissional: vazio(d.nome_profissional_executante),
      });
    }
    out.push({
      codigo_solicitacao: codigo,
      chave_confirmacao: vazio(s.chave_confirmacao),
      situacao: vazio(s.status_solicitacao),
      cancelada: ativas.length === 0,
      data_solicitacao: dia(s.data_solicitacao),
      data_aprovacao: dia(s.data_aprovacao),
      data_marcacao: dia(s.data_marcacao),
      hora_marcacao: hora(s.data_marcacao),
      solicitante: { nome: vazio(s.nome_unidade_solicitante), cnes: vazio(s.codigo_unidade_solicitante), operador: vazio(s.nome_operador_solicitante) },
      executante: { nome: vazio(s.nome_unidade_executante), cnes: vazio(s.codigo_unidade_executante),
        profissional: vazio(s.nome_profissional_executante), municipio: vazio(s.municipio_unidade_executante) },
      paciente: {
        nome: vazio(s.no_usuario), cns: vazio(s.cns_usuario), cpf: vazio(s.cpf_usuario),
        nascimento: dia(s.dt_nascimento_usuario), sexo: vazio(s.sexo_usuario), mae: vazio(s.no_mae_usuario),
        telefone: vazio(s.telefone), endereco: endereco || null, municipio, uf,
        cep: vazio(s.cep_paciente_residencia), ibge: ibgeDe(MUNICIPIOS, municipio, uf),
        tipo_logradouro: vazio(s.tipo_logradouro_paciente_residencia), logradouro: vazio(s.endereco_paciente_residencia),
        numero: vazio(s.numero_paciente_residencia), complemento: vazio(s.complemento_paciente_residencia),
        bairro: vazio(s.bairro_paciente_residencia),
      },
      medico: { nome: vazio(s.nome_medico_solicitante), crm: vazio(s.numero_crm), cpf: vazio(s.cpf_profissional_solicitante) },
      cid: {
        codigo: vazio(s.codigo_cid_solicitado) ?? vazio(s.codigo_cid_agendado),
        descricao: vazio(s.descricao_cid_solicitado) ?? vazio(s.descricao_cid_agendado),
      },
      procedimentos: [...procs.values()],
      justificativa: justificativa(s.laudo),
    });
  }
  return out;
}
