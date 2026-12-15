// API do sistema APAC (uma única função Vercel: /api?r=<rota>)
import type { IncomingMessage, ServerResponse } from "node:http";
import { neon } from "@neondatabase/serverless";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { buscarAgendamentos } from "./sisreg";
import { numeroComDv, conferirNumeroApac, validadePadrao, semAcento, laudoFinal, pendencias, pendenciasExportacao,
  quintoDigitoExigido, exigeCpf, datasProcedimentos, MOTIVOS_SAIDA, type Contexto, type DadosSisreg, type ProcSisreg } from "../shared/laudo";
import { arquivoApac, type ApacExport } from "./exportacao";

type Req = IncomingMessage & { body?: unknown; query?: Record<string, string | string[]> };
type Usuario = { id: number; email: string; nome: string; papel: "admin" | "operador" | "medico"; cns: string | null; conselho: string | null; trocar_senha: boolean };

const sql = neon(process.env.DATABASE_URL!);
const COOKIE = "apac_sessao";
const segredo = () => new TextEncoder().encode(process.env.AUTH_SECRET ?? "");

class Erro extends Error { constructor(public status: number, msg: string) { super(msg); } }

function enviar(res: ServerResponse, status: number, corpo: unknown, cabecalhos: Record<string, string> = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cabecalhos });
  res.end(JSON.stringify(corpo));
}

async function lerCorpo(req: Req): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === "object") return req.body as Record<string, unknown>;
  if (typeof req.body === "string") return req.body ? JSON.parse(req.body) : {};
  const partes: Buffer[] = [];
  for await (const p of req) partes.push(p as Buffer);
  const s = Buffer.concat(partes).toString("utf8");
  return s ? JSON.parse(s) : {};
}

function cookie(req: Req, nome: string) {
  const c = req.headers.cookie ?? "";
  for (const p of c.split(";")) { const [k, ...v] = p.trim().split("="); if (k === nome) return decodeURIComponent(v.join("=")); }
  return null;
}

function ip(req: Req) { return String(req.headers["x-forwarded-for"] ?? "").split(",")[0]!.trim() || "?"; }

async function usuarioDa(req: Req): Promise<Usuario | null> {
  const tok = cookie(req, COOKIE);
  if (!tok) return null;
  try {
    const { payload } = await jwtVerify(tok, segredo());
    const r = await sql`SELECT id, email, nome, papel, cns, conselho, trocar_senha FROM usuarios WHERE id = ${Number(payload.sub)} AND ativo`;
    return (r[0] as Usuario) ?? null;
  } catch { return null; }
}

function exigir(u: Usuario | null, ...papeis: Usuario["papel"][]): Usuario {
  if (!u) throw new Erro(401, "Entre no sistema.");
  if (u.trocar_senha) throw new Erro(403, "TROCAR_SENHA");
  if (papeis.length && !papeis.includes(u.papel) && u.papel !== "admin") throw new Erro(403, "Seu perfil não pode fazer isso.");
  return u;
}

async function evento(apacId: number | null, usuarioId: number | null, acao: string, detalhe: unknown = null) {
  await sql`INSERT INTO eventos (apac_id, usuario_id, acao, detalhe) VALUES (${apacId}, ${usuarioId}, ${acao}, ${detalhe === null ? null : JSON.stringify(detalhe)})`;
}

function senhaProvisoria() {
  const a = "abcdefghjkmnpqrstuvwxyz23456789";
  const b = randomBytes(10);
  let s = ""; for (const x of b) s += a[x % a.length];
  return s.slice(0, 5) + "-" + s.slice(5) + "7";
}

function senhaBoa(s: string) { return s.length >= 10 && /[A-Za-z]/.test(s) && /\d/.test(s); }

async function sessao(res: ServerResponse, u: { id: number }) {
  const tok = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(String(u.id)).setIssuedAt().setExpirationTime("12h").sign(segredo());
  return `${COOKIE}=${tok}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200`;
}

const hojeMS = () => new Date(Date.now() - 4 * 3600_000).toISOString().slice(0, 10);

// ---------------- municípios (código IBGE, API oficial do IBGE com cache no banco) ----------------
async function municipios(ufs: string[]): Promise<Record<string, string>> {
  const tem = await sql`SELECT DISTINCT uf FROM municipios_ibge WHERE uf = ANY(${ufs})`;
  const faltam = ufs.filter((u) => !tem.some((x) => (x as { uf: string }).uf === u));
  for (const uf of faltam) {
    try {
      const r = await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf}/municipios`, { signal: AbortSignal.timeout(15000) });
      if (!r.ok) continue;
      const lista = (await r.json()) as { id: number; nome: string }[];
      if (!lista.length) continue;
      await sql`INSERT INTO municipios_ibge (codigo, nome_busca, uf)
        SELECT * FROM unnest(${lista.map((m) => String(m.id))}::text[], ${lista.map((m) => semAcento(m.nome))}::text[], ${lista.map(() => uf)}::text[])
        ON CONFLICT (codigo) DO NOTHING`;
    } catch { /* sem código IBGE para essa UF: fica como pendência no laudo */ }
  }
  const linhas = await sql`SELECT codigo, nome_busca, uf FROM municipios_ibge WHERE uf = ANY(${ufs})`;
  return Object.fromEntries(linhas.map((m) => { const x = m as { codigo: string; nome_busca: string; uf: string }; return [`${x.nome_busca}|${x.uf}`, x.codigo]; }));
}

// ---------------- robô ----------------
async function sincronizar(origem: string, usuarioId: number | null) {
  const [b] = await sql`INSERT INTO buscas_sisreg (origem, usuario_id) VALUES (${origem}, ${usuarioId}) RETURNING id`;
  const buscaId = (b as { id: number }).id;
  try {
    const procs = await sql`SELECT sigtap FROM procedimentos_apac WHERE ativo`;
    const codigos = procs.map((p) => String((p as { sigtap: string }).sigtap));
    const [cfg] = await sql`SELECT valor FROM configuracao WHERE chave = 'data_inicial_busca'`;
    const desde = String((cfg as { valor: string } | undefined)?.valor ?? "2026-11-01");
    const lista = await buscarAgendamentos(codigos, desde, municipios);
    let novas = 0, atualizadas = 0, canceladas = 0;
    const linhas = lista.map((s) => ({
      codigo: s.codigo_solicitacao, dados: s, cancelada: !!s.cancelada,
      nome: s.paciente?.nome ?? null, cns: s.paciente?.cns ?? null,
      proc: s.procedimentos?.find((p) => codigos.includes(p.sigtap))?.sigtap ?? s.procedimentos?.[0]?.sigtap ?? null,
      data: s.data_marcacao ?? null, exec: s.executante?.nome ?? null, situacao: s.situacao ?? null,
    }));
    for (let i = 0; i < linhas.length; i += 1000) {
      const lote = JSON.stringify(linhas.slice(i, i + 1000));
      // 1) novas (não cria APAC de agendamento já cancelado)
      const n = await sql`WITH x AS (SELECT * FROM jsonb_to_recordset(${lote}::jsonb)
            AS t(codigo text, dados jsonb, cancelada boolean, nome text, cns text, proc text, data date, exec text, situacao text))
          INSERT INTO apacs (codigo_solicitacao, sisreg, paciente_nome, paciente_cns, procedimento, data_marcacao, executante, situacao_sisreg)
          SELECT codigo, dados, nome, cns, proc, data, exec, situacao FROM x WHERE NOT cancelada
          ON CONFLICT (codigo_solicitacao) DO NOTHING RETURNING id`;
      novas += n.length;
      if (n.length) await sql`INSERT INTO eventos (apac_id, acao, detalhe) SELECT unnest(${n.map((r) => (r as { id: number }).id)}::bigint[]), 'criada_do_sisreg', ${JSON.stringify({ origem })}::jsonb`;
      // 2) ainda não decididas: atualiza com o SISREG (as correções feitas na tela ficam em "ajustes" e continuam valendo)
      const u = await sql`WITH x AS (SELECT * FROM jsonb_to_recordset(${lote}::jsonb)
            AS t(codigo text, dados jsonb, cancelada boolean, nome text, cns text, proc text, data date, exec text, situacao text))
          UPDATE apacs a SET sisreg = x.dados, paciente_nome = x.nome, paciente_cns = x.cns, procedimento = x.proc, data_marcacao = x.data,
              executante = x.exec, situacao_sisreg = x.situacao, cancelada_sisreg = x.cancelada, sisreg_lido_em = now(), atualizado_em = now(),
              status = CASE WHEN a.status = 'agrupada' THEN a.status WHEN x.cancelada THEN 'cancelada'
                            WHEN a.status = 'cancelada' AND a.cancelada_sisreg THEN 'a_revisar' ELSE a.status END
          FROM x WHERE a.codigo_solicitacao = x.codigo AND a.status NOT IN ('autorizada','negada') AND a.sisreg IS DISTINCT FROM x.dados
          RETURNING a.id, (x.cancelada AND NOT old.cancelada_sisreg) AS cancelou`;
      atualizadas += u.length;
      const novasCanc = u.filter((r) => (r as { cancelou: boolean }).cancelou).map((r) => (r as { id: number }).id);
      // 3) já decididas: só marca se o SISREG cancelou o agendamento
      const d = await sql`WITH x AS (SELECT * FROM jsonb_to_recordset(${lote}::jsonb) AS t(codigo text, cancelada boolean, situacao text))
          UPDATE apacs a SET cancelada_sisreg = true, situacao_sisreg = x.situacao, sisreg_lido_em = now()
          FROM x WHERE a.codigo_solicitacao = x.codigo AND x.cancelada AND NOT a.cancelada_sisreg AND a.status IN ('autorizada','negada')
          RETURNING a.id`;
      canceladas += novasCanc.length + d.length;
      // 4) execução (realizado/falta) de todos, inclusive das já autorizadas — usada no encerramento
      await sql`WITH x AS (SELECT * FROM jsonb_to_recordset(${lote}::jsonb) AS t(codigo text, dados jsonb))
          UPDATE apacs a SET execucao = x.dados->'procedimentos'
          FROM x WHERE a.codigo_solicitacao = x.codigo AND a.execucao IS DISTINCT FROM x.dados->'procedimentos'`;
      if (novasCanc.length) await sql`INSERT INTO eventos (apac_id, acao) SELECT unnest(${novasCanc}::bigint[]), 'cancelada_no_sisreg'`;
      if (d.length) await sql`INSERT INTO eventos (apac_id, acao) SELECT unnest(${d.map((r) => (r as { id: number }).id)}::bigint[]), 'cancelada_no_sisreg_apos_autorizacao'`;
    }
    await sql`UPDATE buscas_sisreg SET fim = now(), lidos = ${lista.length}, novas = ${novas}, atualizadas = ${atualizadas}, canceladas = ${canceladas} WHERE id = ${buscaId}`;
    return { lidos: lista.length, novas, atualizadas, canceladas, procedimentos: codigos.length, desde };
  } catch (e) {
    await sql`UPDATE buscas_sisreg SET fim = now(), erro = ${(e as Error).message} WHERE id = ${buscaId}`;
    throw new Erro(502, (e as Error).message);
  }
}

// ---------------- contexto das regras ----------------
type Cfg = Record<string, unknown>;
async function contexto(): Promise<{ ctx: Omit<Contexto, "tipo" | "oci_codigo" | "extras">; cfg: Cfg }> {
  const [procs, profs, ocis, cfgL] = await Promise.all([
    sql`SELECT * FROM procedimentos_apac`, sql`SELECT * FROM profissionais`, sql`SELECT * FROM ocis`, sql`SELECT chave, valor FROM configuracao`,
  ]);
  const cfg = Object.fromEntries(cfgL.map((c) => [(c as { chave: string }).chave, (c as { valor: unknown }).valor]));
  const s = (k: string) => String(cfg[k] ?? "");
  return { ctx: { procs: procs as never, profs: profs as never, ocis: ocis as never, racaPadrao: String(cfg.raca_padrao ?? ""),
    enderecoRef: { tipo: s("end_ref_tipo"), logradouro: s("end_ref_logradouro"), numero: s("end_ref_numero"), bairro: s("end_ref_bairro"), cep: s("end_ref_cep") } }, cfg };
}
type LinhaApac = {
  id: number; status: string; tipo: "simples" | "oci"; oci_codigo: string | null; sisreg: DadosSisreg; ajustes: Record<string, unknown>;
  extras: DadosSisreg[]; execucao: ProcSisreg[] | null; data_marcacao: string | null; numero_apac: string | null;
  validade_inicio: string | null; validade_fim: string | null; data_autorizacao: string | null; data_saida: string | null; motivo_saida: string | null;
  autorizador_nome: string | null; autorizador_cns: string | null; orgao_emissor: string | null; paciente_nome: string | null;
  exportacao_id: number | null; cancelada_sisreg: boolean;
};
function laudoDa(a: LinhaApac, base: Omit<Contexto, "tipo" | "oci_codigo" | "extras">) {
  const ctx: Contexto = { ...base, tipo: a.tipo, oci_codigo: a.oci_codigo, extras: a.extras ?? [] };
  return { laudo: laudoFinal(a.sisreg, a.ajustes as never, ctx), ctx };
}
/** procedimentos com execução mais recente (coluna execucao vale também para as já autorizadas) */
function procsExecucao(a: LinhaApac): ProcSisreg[] {
  const proprios = a.execucao ?? a.sisreg.procedimentos ?? [];
  return [...proprios, ...(a.extras ?? []).flatMap((x) => x.procedimentos ?? [])];
}
const isoDia = (v: unknown) => (v ? new Date(v as string).toISOString().slice(0, 10) : null);

// ---------------- rotas ----------------
const LIST_COLS = `id, codigo_solicitacao, tipo, oci_codigo, agrupadas, agrupada_em, execucao, data_saida, motivo_saida, encerrada_em,
  competencia, exportacao_id,
  (SELECT coalesce(jsonb_agg(b.sisreg), '[]'::jsonb) FROM apacs b WHERE b.codigo_solicitacao = ANY(apacs.agrupadas)) AS extras, status, sisreg, ajustes, paciente_nome, procedimento, data_marcacao, executante, situacao_sisreg,
  cancelada_sisreg, numero_apac, autorizador_nome, autorizador_cns, orgao_emissor, data_autorizacao, validade_inicio, validade_fim,
  motivo_negativa, atualizado_em, sisreg_lido_em`;

const LIMITE_LISTA = 2000; // máximo de linhas trazidas por vez para a tela

/** Monta o WHERE da listagem de APACs a partir dos filtros (mesma lógica em /apacs e no envio em massa). */
function condsApac(f: { status?: string | null; q?: string | null; mes?: string | null; proc?: string | null; medico?: string | null; exec?: string | null; sit?: string | null }) {
  const conds: string[] = []; const params: unknown[] = [];
  if (f.status) { params.push(String(f.status).split(",")); conds.push(`status = ANY($${params.length})`); }
  if (f.mes) { params.push(f.mes + "-01"); conds.push(`data_marcacao >= $${params.length}::date AND data_marcacao < ($${params.length}::date + interval '1 month')`); }
  const busca = (f.q ?? "").trim();
  if (busca) {
    const d = busca.replace(/\D/g, "");
    params.push(`%${busca.toUpperCase()}%`);
    const iNome = params.length;
    if (d.length >= 6) { params.push(d); conds.push(`(upper(paciente_nome) LIKE $${iNome} OR codigo_solicitacao = $${params.length} OR paciente_cns = $${params.length} OR numero_apac = $${params.length})`); }
    else conds.push(`upper(paciente_nome) LIKE $${iNome}`);
  }
  if (f.proc) { params.push(f.proc); conds.push(`procedimento = $${params.length}`); }
  if (f.medico) { params.push(f.medico); conds.push(`sisreg->'medico'->>'nome' = $${params.length}`); }
  if (f.exec) { params.push(f.exec); conds.push(`sisreg->'executante'->>'cnes' = $${params.length}`); }
  if (f.sit) {
    const P = `coalesce(execucao, sisreg->'procedimentos', '[]'::jsonb)`;
    const temExec = `${P} @> '[{"executado":true}]'::jsonb`;
    const temFalta = `${P} @> '[{"falta":true}]'::jsonb`;
    if (f.sit === "executada") conds.push(temExec);
    else if (f.sit === "falta") conds.push(`cancelada_sisreg = false AND NOT (${temExec}) AND ${temFalta}`);
    else if (f.sit === "cancelada") conds.push(`cancelada_sisreg = true`);
    else if (f.sit === "agendada") conds.push(`cancelada_sisreg = false AND NOT (${temExec}) AND NOT (${temFalta})`);
  }
  return { where: conds.length ? "WHERE " + conds.join(" AND ") : "", params };
}

async function rota(r: string, req: Req, res: ServerResponse) {
  const metodo = req.method ?? "GET";
  const corpo = metodo === "POST" ? await lerCorpo(req) : {};
  const q = new URL(req.url ?? "/", "http://x").searchParams;

  // --- sem login ---
  if (r === "setup-status") {
    const [n] = await sql`SELECT count(*)::int AS n FROM usuarios`;
    return enviar(res, 200, { precisa: (n as { n: number }).n === 0 });
  }
  if (r === "setup") {
    const [n] = await sql`SELECT count(*)::int AS n FROM usuarios`;
    if ((n as { n: number }).n > 0) throw new Erro(403, "O sistema já foi configurado.");
    const tok = String(corpo.token ?? ""), esperado = process.env.SETUP_TOKEN ?? "";
    if (!esperado || tok.length !== esperado.length || !timingSafeEqual(Buffer.from(tok), Buffer.from(esperado))) throw new Erro(403, "Código de instalação incorreto.");
    const senha = String(corpo.senha ?? "");
    if (!senhaBoa(senha)) throw new Erro(400, "A senha precisa de 10 caracteres ou mais, com letras e números.");
    const [u] = await sql`INSERT INTO usuarios (email, nome, senha_hash, papel, trocar_senha) VALUES
      (${String(corpo.email).trim().toLowerCase()}, ${String(corpo.nome).trim()}, ${await bcrypt.hash(senha, 10)}, 'admin', false) RETURNING id`;
    await evento(null, (u as { id: number }).id, "instalacao");
    return enviar(res, 200, { ok: true }, { "Set-Cookie": await sessao(res, u as { id: number }) });
  }
  if (r === "login") {
    const email = String(corpo.email ?? "").trim().toLowerCase();
    const [t] = await sql`SELECT count(*)::int AS n FROM login_tentativas WHERE NOT ok AND em > now() - interval '15 minutes' AND (chave = ${email} OR chave = ${ip(req)})`;
    if ((t as { n: number }).n >= 8) throw new Erro(429, "Muitas tentativas erradas. Espere 15 minutos.");
    const [u] = await sql`SELECT id, senha_hash FROM usuarios WHERE email = ${email} AND ativo`;
    const ok = !!u && await bcrypt.compare(String(corpo.senha ?? ""), (u as { senha_hash: string }).senha_hash);
    await sql`INSERT INTO login_tentativas (chave, ok) VALUES (${email}, ${ok}), (${ip(req)}, ${ok})`;
    if (!ok) throw new Erro(401, "E-mail ou senha incorretos.");
    await sql`UPDATE usuarios SET ultimo_login = now() WHERE id = ${(u as { id: number }).id}`;
    return enviar(res, 200, { ok: true }, { "Set-Cookie": await sessao(res, u as { id: number }) });
  }
  if (r === "sair") return enviar(res, 200, { ok: true }, { "Set-Cookie": `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` });
  if (r === "cron") {
    const auth = String(req.headers.authorization ?? "");
    if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) throw new Erro(401, "Não autorizado.");
    return enviar(res, 200, await sincronizar("automatico", null));
  }

  const u = await usuarioDa(req);
  if (r === "eu") return enviar(res, 200, { usuario: u });
  if (r === "trocar-senha") {
    if (!u) throw new Erro(401, "Entre no sistema.");
    const [x] = await sql`SELECT senha_hash FROM usuarios WHERE id = ${u.id}`;
    if (!await bcrypt.compare(String(corpo.atual ?? ""), (x as { senha_hash: string }).senha_hash)) throw new Erro(400, "Senha atual incorreta.");
    const nova = String(corpo.nova ?? "");
    if (!senhaBoa(nova)) throw new Erro(400, "A senha precisa de 10 caracteres ou mais, com letras e números.");
    await sql`UPDATE usuarios SET senha_hash = ${await bcrypt.hash(nova, 10)}, trocar_senha = false WHERE id = ${u.id}`;
    return enviar(res, 200, { ok: true });
  }

  // --- leitura ---
  if (r === "apacs") {
    exigir(u);
    let { where, params } = condsApac({ status: q.get("status"), q: q.get("q"), mes: q.get("mes"), proc: q.get("proc"), medico: q.get("medico"), exec: q.get("exec"), sit: q.get("sit") });
    if (q.get("oci")) { // só agendamentos cujo procedimento compõe alguma OCI (fora consulta/teleconsulta)
      const [cc] = await sql`SELECT array_agg(DISTINCT c) AS cods FROM ocis o, unnest(o.compativeis) c WHERE o.ativo AND c NOT IN ('0301010072','0301010307','0301010048','0301010315')` as unknown as { cods: string[] | null }[];
      params.push(cc?.cods ?? []); where = (where ? where + " AND " : "WHERE ") + `procedimento = ANY($${params.length})`;
    }
    const contagem = await sql`SELECT status, count(*)::int AS n, count(*) FILTER (WHERE cancelada_sisreg)::int AS canc FROM apacs GROUP BY status`;
    // valido: "ok" = só sem pendência grave; "ajuste" = só com pendência grave; vazio = todas (sem calcular laudo por linha)
    const valido = q.get("valido");
    if (valido === "ok" || valido === "ajuste") {
      const todas = await sql.query(`SELECT ${LIST_COLS} FROM apacs ${where} ORDER BY data_marcacao NULLS LAST, id LIMIT 20000`, params) as unknown as LinhaApac[];
      const { ctx: base } = await contexto();
      const comGrave: LinhaApac[] = [], semGrave: LinhaApac[] = [];
      for (const a of todas) { const { laudo, ctx } = laudoDa(a, base); (pendencias(laudo, ctx).some((p) => p.grave) ? comGrave : semGrave).push(a); }
      const sel = valido === "ajuste" ? comGrave : semGrave;
      return enviar(res, 200, { apacs: sel.slice(0, LIMITE_LISTA), contagem, total: sel.length, ok: semGrave.length, ajuste: comGrave.length });
    }
    const linhas = await sql.query(`SELECT ${LIST_COLS} FROM apacs ${where} ORDER BY data_marcacao NULLS LAST, id LIMIT ${LIMITE_LISTA}`, params);
    const [tot] = await sql.query(`SELECT count(*)::int AS n FROM apacs ${where}`, params) as unknown as { n: number }[];
    return enviar(res, 200, { apacs: linhas, contagem, total: tot?.n ?? linhas.length });
  }
  if (r === "apacs-filtros") {
    exigir(u);
    const status = q.get("status");
    const cond = status ? sql`WHERE status = ANY(${status.split(",")}) AND` : sql`WHERE`;
    const procedimentos = await sql`SELECT procedimento AS codigo, min(sisreg->'procedimentos'->0->>'nome') AS nome, count(*)::int AS n
      FROM apacs ${cond} procedimento IS NOT NULL GROUP BY procedimento ORDER BY n DESC`;
    const medicos = await sql`SELECT sisreg->'medico'->>'nome' AS nome, sisreg->'medico'->>'crm' AS crm, count(*)::int AS n
      FROM apacs ${cond} sisreg->'medico'->>'nome' IS NOT NULL GROUP BY 1, 2 ORDER BY 1`;
    const executantes = await sql`SELECT sisreg->'executante'->>'cnes' AS cnes, min(sisreg->'executante'->>'nome') AS nome, count(*)::int AS n
      FROM apacs ${cond} sisreg->'executante'->>'cnes' IS NOT NULL GROUP BY 1 ORDER BY 2`;
    const profs = await sql`SELECT crm, cpf, nome, eh_medico FROM profissionais`;
    const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();
    const porCrm = new Map<string, boolean>(); const porNome = new Map<string, boolean>();
    for (const p of profs as { crm: string | null; nome: string; eh_medico: boolean }[]) {
      if (p.crm) porCrm.set(p.crm.replace(/\D/g, ""), p.eh_medico);
      porNome.set(norm(p.nome), p.eh_medico);
    }
    const medicosClass = (medicos as { nome: string; crm: string | null; n: number }[]).map((m) => {
      const c = m.crm ? porCrm.get(m.crm.replace(/\D/g, "")) : undefined;
      const eh = c !== undefined ? c : porNome.get(norm(m.nome ?? ""));
      return { ...m, eh_medico: eh === undefined ? null : eh };
    });
    return enviar(res, 200, { procedimentos, medicos: medicosClass, executantes });
  }
  if (r === "apac") {
    exigir(u);
    const id = Number(q.get("id"));
    const [a] = await sql.query(`SELECT ${LIST_COLS} FROM apacs WHERE id = $1`, [id]);
    if (!a) throw new Erro(404, "APAC não encontrada.");
    const ev = await sql`SELECT e.acao, e.detalhe, e.em, u.nome FROM eventos e LEFT JOIN usuarios u ON u.id = e.usuario_id WHERE e.apac_id = ${id} ORDER BY e.em DESC LIMIT 50`;
    return enviar(res, 200, { apac: a, eventos: ev });
  }
  if (r === "cadastros") {
    const eu = exigir(u);
    const procedimentos = await sql`SELECT * FROM procedimentos_apac ORDER BY sigtap`;
    const ocis = await sql`SELECT * FROM ocis ORDER BY codigo`;
    const profissionais = await sql`SELECT * FROM profissionais ORDER BY nome`;
    const cfg = await sql`SELECT chave, valor FROM configuracao`;
    const faixas = await sql`SELECT *, (fim - proximo + 1) AS restantes FROM faixas_apac ORDER BY id DESC`;
    const buscas = await sql`SELECT b.*, u.nome FROM buscas_sisreg b LEFT JOIN usuarios u ON u.id = b.usuario_id ORDER BY b.id DESC LIMIT 15`;
    const [modelo] = await sql`SELECT enviado_em FROM arquivos WHERE nome = 'laudo-apac'`;
    const usuarios = eu.papel === "admin" ? await sql`SELECT id, email, nome, papel, cns, conselho, ativo, trocar_senha, ultimo_login FROM usuarios ORDER BY nome` : [];
    return enviar(res, 200, { procedimentos, profissionais, configuracao: Object.fromEntries(cfg.map((c) => [(c as { chave: string }).chave, (c as { valor: unknown }).valor])), faixas, buscas, usuarios, ocis, modelo_em: (modelo as { enviado_em: string } | undefined)?.enviado_em ?? null });
  }

  // --- modelo oficial do laudo (PDF em branco, enviado uma vez pelo administrador) ---
  if (r === "modelo") {
    exigir(u);
    const [m] = await sql`SELECT conteudo_b64 FROM arquivos WHERE nome = 'laudo-apac'`;
    if (!m) throw new Erro(404, "MODELO_AUSENTE");
    const buf = Buffer.from((m as { conteudo_b64: string }).conteudo_b64, "base64");
    res.writeHead(200, { "Content-Type": "application/pdf", "Cache-Control": "private, max-age=3600" });
    return res.end(buf);
  }
  if (r === "modelo-enviar") {
    const eu = exigir(u, "admin");
    const b64 = String(corpo.base64 ?? "");
    const buf = Buffer.from(b64, "base64");
    if (buf.length < 5000 || buf.length > 3_000_000 || buf.subarray(0, 5).toString() !== "%PDF-") throw new Erro(400, "Envie o PDF do formulário APAC (Laudo de Solicitação/Autorização).");
    await sql`INSERT INTO arquivos (nome, conteudo_b64, enviado_por) VALUES ('laudo-apac', ${b64}, ${eu.id})
      ON CONFLICT (nome) DO UPDATE SET conteudo_b64 = EXCLUDED.conteudo_b64, enviado_em = now(), enviado_por = EXCLUDED.enviado_por`;
    await evento(null, eu.id, "modelo_laudo_enviado", { bytes: buf.length });
    return enviar(res, 200, { ok: true });
  }

  // --- robô ---
  if (r === "sincronizar") { const eu = exigir(u, "operador"); return enviar(res, 200, await sincronizar("manual", eu.id)); }

  // --- revisão (operador) ---
  if (r === "apac-ajustar") {
    const eu = exigir(u, "operador");
    const id = Number(corpo.id);
    const [a] = await sql`SELECT status FROM apacs WHERE id = ${id}`;
    if (!a) throw new Erro(404, "APAC não encontrada.");
    if (["autorizada", "negada"].includes((a as { status: string }).status)) throw new Erro(409, "APAC já decidida pelo médico: peça ao administrador para reabrir.");
    const ajustes = (corpo.ajustes ?? {}) as Record<string, unknown>;
    await sql`UPDATE apacs SET ajustes = ${JSON.stringify(ajustes)}, atualizado_em = now() WHERE id = ${id}`;
    await evento(id, eu.id, "ajustada", { campos: Object.keys(ajustes) });
    return enviar(res, 200, { ok: true });
  }
  if (r === "apac-status") {
    const eu = exigir(u, "operador");
    const ids = (corpo.ids as number[]).map(Number);
    const para = String(corpo.status);
    if (!["pronta", "a_revisar", "cancelada"].includes(para)) throw new Erro(400, "Situação inválida.");
    const r2 = await sql`UPDATE apacs SET status = ${para}, atualizado_em = now() WHERE id = ANY(${ids}) AND status IN ('a_revisar','pronta','cancelada') RETURNING id`;
    for (const x of r2) await evento((x as { id: number }).id, eu.id, `status_${para}`, corpo.motivo ? { motivo: corpo.motivo } : null);
    return enviar(res, 200, { alteradas: r2.length });
  }

  // Envia ao médico TODAS as "a revisar" que batem no filtro (só as sem pendência grave), sem depender do teto da tela.
  if (r === "apac-enviar-filtro") {
    const eu = exigir(u, "operador");
    let { where, params } = condsApac({ status: "a_revisar", q: corpo.q as string, mes: corpo.mes as string, proc: corpo.proc as string, medico: corpo.medico as string, exec: corpo.exec as string, sit: corpo.sit as string });
    if (corpo.oci) {
      const [cc] = await sql`SELECT array_agg(DISTINCT c) AS cods FROM ocis o, unnest(o.compativeis) c WHERE o.ativo AND c NOT IN ('0301010072','0301010307','0301010048','0301010315')` as unknown as { cods: string[] | null }[];
      params.push(cc?.cods ?? []); where = (where ? where + " AND " : "WHERE ") + `procedimento = ANY($${params.length})`;
    }
    const linhas = await sql.query(`SELECT ${LIST_COLS} FROM apacs ${where} ORDER BY id LIMIT 20000`, params) as unknown as LinhaApac[];
    const { ctx: base } = await contexto();
    const validos: number[] = []; let comPendencia = 0;
    for (const a of linhas) {
      const { laudo, ctx } = laudoDa(a, base);
      if (pendencias(laudo, ctx).some((p) => p.grave)) comPendencia++;
      else validos.push(a.id);
    }
    if (validos.length) {
      await sql`UPDATE apacs SET status = 'pronta', atualizado_em = now() WHERE id = ANY(${validos}) AND status = 'a_revisar'`;
      await sql`INSERT INTO eventos (apac_id, usuario_id, acao) SELECT unnest(${validos}::bigint[]), ${eu.id}, 'status_pronta'`;
    }
    return enviar(res, 200, { enviadas: validos.length, com_pendencia: comPendencia, total: linhas.length });
  }

  // --- autorização (médico) ---
  if (r === "apac-autorizar") {
    const eu = exigir(u, "medico");
    if (!eu.cns || eu.cns.replace(/\D/g, "").length !== 15) throw new Erro(400, "Cadastre o seu CNS (15 dígitos) em Minha conta antes de autorizar.");
    const itens = (corpo.itens as { id: number; numero?: string }[]) ?? [];
    const dataAut = String(corpo.data_autorizacao || hojeMS());
    const { ctx: base, cfg } = await contexto();
    const meses = Number(cfg.validade_meses ?? 3);
    const uf = String(cfg.uf ?? "50");
    const orgao = String(corpo.orgao_emissor || cfg.orgao_emissor || "");
    const feitas: { id: number; numero: string; aviso?: string }[] = []; const erros: { id: number; erro: string }[] = [];
    for (const it of itens) {
      try {
        const [a] = await sql.query(`SELECT ${LIST_COLS} FROM apacs WHERE id = $1`, [Number(it.id)]) as unknown as LinhaApac[];
        if (!a) throw new Error("não encontrada");
        if (a.status !== "pronta") throw new Error("não está pronta para autorização");
        const { laudo, ctx } = laudoDa(a, base);
        const graves = pendencias(laudo, ctx).filter((p) => p.grave);
        if (graves.length) throw new Error("laudo com pendência: " + graves.map((p) => p.rotulo).join("; "));
        if (laudo.solicitante_cns.replace(/\D/g, "") === eu.cns.replace(/\D/g, "")) throw new Error("o CNS do médico solicitante não pode ser igual ao do autorizador");
        const datas = datasProcedimentos(procsExecucao(a), a.data_marcacao ? isoDia(a.data_marcacao) : null);
        const ini = String(corpo.validade_inicio || datas.primeiro || dataAut);
        const fimV = String(corpo.validade_fim || validadePadrao(ini, a.tipo === "oci" ? 2 : meses)); // OCI: validade fixa de 2 competências
        if (dataAut > ini) throw new Error(`a data da autorização (${dataAut.split("-").reverse().join("/")}) não pode ser depois do início da validade (${ini.split("-").reverse().join("/")}, data do 1º procedimento)`);
        if (laudo.data_solicitacao && laudo.data_solicitacao > ini) throw new Error("a data da solicitação não pode ser depois do início da validade");
        if (laudo.data_solicitacao && dataAut < laudo.data_solicitacao) throw new Error("a data da autorização não pode ser antes da data da solicitação");
        if (fimV < ini) throw new Error("fim da validade antes do início");
        const quinto = quintoDigitoExigido(a.tipo, laudo.proc_codigo, base.procs);
        let numero = String(it.numero ?? "").replace(/\D/g, "");
        if (!numero) {
          const faixas = await sql`SELECT id, proximo, fim FROM faixas_apac WHERE ativa AND proximo <= fim ORDER BY id`;
          const faixa = (faixas as { id: number; proximo: string }[]).find((f) => !quinto || String(f.proximo).padStart(12, "0")[4] === quinto);
          if (!faixa) throw new Error(quinto ? `informe o número (não há faixa com 5º dígito ${quinto} e números livres)` : "informe o número da APAC (não há faixa com números livres)");
          const [f] = await sql`UPDATE faixas_apac SET proximo = proximo + 1 WHERE id = ${faixa.id} AND proximo <= fim RETURNING proximo - 1 AS n`;
          if (!f) throw new Error("faixa esgotada, tente de novo");
          numero = numeroComDv(String((f as { n: string }).n));
        }
        const conf = conferirNumeroApac(numero, { uf, quinto, ano: ini.slice(0, 4) });
        if (conf.erro) throw new Error(conf.erro);
        const [dup] = await sql`SELECT id FROM apacs WHERE numero_apac = ${numero}`;
        if (dup) throw new Error(`número ${numero} já usado em outra APAC`);
        await sql`UPDATE apacs SET status = 'autorizada', numero_apac = ${numero}, autorizador_id = ${eu.id}, autorizador_nome = ${eu.nome},
            autorizador_cns = ${eu.cns}, orgao_emissor = ${orgao}, data_autorizacao = ${dataAut}, validade_inicio = ${ini}, validade_fim = ${fimV},
            motivo_negativa = null, atualizado_em = now() WHERE id = ${Number(it.id)}`;
        await evento(Number(it.id), eu.id, "autorizada", { numero, aviso: conf.aviso ?? null, validade: [ini, fimV] });
        feitas.push({ id: Number(it.id), numero, aviso: conf.aviso });
      } catch (e) { erros.push({ id: Number(it.id), erro: (e as Error).message }); }
    }
    return enviar(res, 200, { feitas, erros });
  }
  if (r === "apac-tipo") {
    const eu = exigir(u, "operador");
    const id = Number(corpo.id), tipo = String(corpo.tipo);
    if (!["simples", "oci"].includes(tipo)) throw new Erro(400, "Tipo inválido.");
    const oci = tipo === "oci" ? String(corpo.oci_codigo ?? "") : null;
    if (oci) { const [o] = await sql`SELECT codigo FROM ocis WHERE codigo = ${oci} AND ativo`; if (!o) throw new Erro(400, "OCI não cadastrada ou inativa."); }
    const [a] = await sql`SELECT status, agrupadas FROM apacs WHERE id = ${id}`;
    if (!a || !["a_revisar", "pronta"].includes((a as { status: string }).status)) throw new Erro(409, "Só dá para mudar o tipo antes da autorização.");
    if (tipo === "simples" && ((a as { agrupadas: string[] }).agrupadas ?? []).length) throw new Erro(409, "Separe os agendamentos juntados antes de voltar para APAC sem OCI.");
    // muda o principal: descarta correções feitas no procedimento
    await sql`UPDATE apacs SET tipo = ${tipo}, oci_codigo = ${oci}, status = 'a_revisar', atualizado_em = now(),
        ajustes = ajustes - 'proc_codigo' - 'proc_nome' - 'proc_qtd' - 'secundarios' - 'servico' - 'classificacao' - 'cbo_principal'
      WHERE id = ${id}`;
    await evento(id, eu.id, "tipo_alterado", { tipo, oci });
    return enviar(res, 200, { ok: true });
  }
  if (r === "apac-mesmo-paciente") {
    exigir(u);
    const id = Number(q.get("id"));
    const [a] = await sql`SELECT sisreg FROM apacs WHERE id = ${id}`;
    if (!a) throw new Erro(404, "APAC não encontrada.");
    const p = (a as { sisreg: DadosSisreg }).sisreg.paciente ?? {};
    const cns = (p.cns ?? "").replace(/\D/g, ""), cpf = (p.cpf ?? "").replace(/\D/g, "");
    const lista = await sql`SELECT id, codigo_solicitacao, status, data_marcacao, executante, procedimento, agrupada_em,
        sisreg->'procedimentos' AS procedimentos FROM apacs
      WHERE id <> ${id} AND ((${cns} <> '' AND sisreg->'paciente'->>'cns' = ${cns}) OR (${cpf} <> '' AND sisreg->'paciente'->>'cpf' = ${cpf}))
      ORDER BY data_marcacao DESC NULLS LAST LIMIT 50`;
    return enviar(res, 200, { lista });
  }
  if (r === "apac-juntar") {
    const eu = exigir(u, "operador");
    const id = Number(corpo.id); const outros = ((corpo.outros as number[]) ?? []).map(Number).filter((x) => x !== id);
    const [a] = await sql`SELECT tipo, status, sisreg FROM apacs WHERE id = ${id}`;
    if (!a) throw new Erro(404, "APAC não encontrada.");
    const A = a as { tipo: string; status: string; sisreg: DadosSisreg };
    if (A.tipo !== "oci") throw new Erro(409, "Juntar agendamentos só vale para OCI: mude o tipo para OCI primeiro.");
    if (!["a_revisar", "pronta"].includes(A.status)) throw new Erro(409, "Só antes da autorização.");
    const cns = (A.sisreg.paciente?.cns ?? "").replace(/\D/g, ""), cpf = (A.sisreg.paciente?.cpf ?? "").replace(/\D/g, "");
    const ok = await sql`UPDATE apacs SET status = 'agrupada', agrupada_em = ${id}, atualizado_em = now()
      WHERE id = ANY(${outros}) AND status IN ('a_revisar','pronta') AND agrupada_em IS NULL AND agrupadas = '{}'
        AND ((${cns} <> '' AND sisreg->'paciente'->>'cns' = ${cns}) OR (${cpf} <> '' AND sisreg->'paciente'->>'cpf' = ${cpf}))
      RETURNING id, codigo_solicitacao`;
    const cods = ok.map((x) => (x as { codigo_solicitacao: string }).codigo_solicitacao);
    if (cods.length) {
      await sql`UPDATE apacs SET agrupadas = (SELECT array_agg(DISTINCT c) FROM unnest(agrupadas || ${cods}::text[]) c), status = 'a_revisar',
          ajustes = ajustes - 'secundarios', atualizado_em = now() WHERE id = ${id}`;
      for (const x of ok) await evento((x as { id: number }).id, eu.id, "juntada_na_oci", { apac: id });
      await evento(id, eu.id, "agendamentos_juntados", { codigos: cods });
    }
    return enviar(res, 200, { juntados: cods.length, ignorados: outros.length - cods.length });
  }
  if (r === "apac-separar") {
    const eu = exigir(u, "operador");
    const id = Number(corpo.id), codigo = String(corpo.codigo);
    const [a] = await sql`SELECT status FROM apacs WHERE id = ${id}`;
    if (!a || !["a_revisar", "pronta"].includes((a as { status: string }).status)) throw new Erro(409, "Só antes da autorização.");
    await sql`UPDATE apacs SET agrupadas = array_remove(agrupadas, ${codigo}), ajustes = ajustes - 'secundarios', status = 'a_revisar', atualizado_em = now() WHERE id = ${id}`;
    const [b] = await sql`UPDATE apacs SET status = 'a_revisar', agrupada_em = NULL, atualizado_em = now() WHERE codigo_solicitacao = ${codigo} AND agrupada_em = ${id} RETURNING id`;
    await evento(id, eu.id, "agendamento_separado", { codigo });
    if (b) await evento((b as { id: number }).id, eu.id, "separada_da_oci", { apac: id });
    return enviar(res, 200, { ok: true });
  }
  if (r === "apac-encerrar") {
    const eu = exigir(u, "operador");
    const itens = (corpo.itens as { id: number; data_saida?: string; motivo?: string }[]) ?? [];
    const forcar = corpo.forcar === true;
    const { cfg } = await contexto();
    const feitas: number[] = []; const erros: { id: number; erro: string }[] = [];
    for (const it of itens) {
      try {
        const [a] = await sql.query(`SELECT ${LIST_COLS} FROM apacs WHERE id = $1`, [Number(it.id)]) as unknown as LinhaApac[];
        if (!a || a.status !== "autorizada") throw new Error("só APAC autorizada pode ser encerrada");
        if (a.exportacao_id) throw new Error("já exportada para o SIA — desfaça a exportação para mudar");
        const motivo = String(it.motivo || corpo.motivo || cfg.motivo_saida_padrao || "");
        if (!MOTIVOS_SAIDA[motivo]) throw new Error("motivo de saída inválido para APAC do programa (use 1.1, 1.2, 1.4, 1.5 ou 4.x)");
        const datas = datasProcedimentos(procsExecucao(a));
        if (!forcar && !it.data_saida && !datas.todosExecutados)
          throw new Error(`nem todos os procedimentos constam como realizados no SISREG${datas.faltas ? ` (${datas.faltas} falta)` : ""} — se a OCI não foi concluída, ela vai para BPA-I`);
        const saida = String(it.data_saida || datas.ultimo || "");
        if (!saida) throw new Error("informe a data de saída (data do último procedimento)");
        const vi = isoDia(a.validade_inicio)!, vf = isoDia(a.validade_fim)!;
        if (saida < vi || saida > vf) throw new Error(`a data de saída tem de estar dentro da validade (${vi.split("-").reverse().join("/")} a ${vf.split("-").reverse().join("/")})`);
        await sql`UPDATE apacs SET data_saida = ${saida}, motivo_saida = ${motivo}, encerrada_em = now(), atualizado_em = now() WHERE id = ${a.id}`;
        await evento(a.id, eu.id, "encerrada", { data_saida: saida, motivo, forcado: forcar || !!it.data_saida });
        feitas.push(a.id);
      } catch (e) { erros.push({ id: Number(it.id), erro: (e as Error).message }); }
    }
    return enviar(res, 200, { feitas, erros });
  }
  if (r === "exportar") {
    const eu = exigir(u, "operador");
    const competencia = String(corpo.competencia ?? "").replace(/\D/g, "");
    if (!/^20\d{2}(0[1-9]|1[0-2])$/.test(competencia)) throw new Erro(400, "Informe a competência no formato AAAAMM.");
    const cnes = String(corpo.cnes ?? "").replace(/\D/g, "");
    const simular = corpo.simular === true;
    const { ctx: base, cfg } = await contexto();
    const iniCmp = `${competencia.slice(0, 4)}-${competencia.slice(4)}-01`;
    const fimCmp = validadePadrao(iniCmp, 1);
    const linhas = await sql.query(`SELECT ${LIST_COLS} FROM apacs WHERE status = 'autorizada' AND exportacao_id IS NULL
        AND validade_inicio <= $1::date AND validade_fim >= $2::date ORDER BY numero_apac`, [fimCmp, iniCmp]) as unknown as LinhaApac[];
    const incluidas: ApacExport[] = []; const ids: number[] = [];
    const ignoradas: { id: number; paciente: string | null; numero: string | null; motivos: string[] }[] = [];
    for (const a of linhas) {
      const { laudo, ctx } = laudoDa(a, base);
      if (cnes && laudo.executante_cnes !== cnes) continue;
      const motivos = [...pendencias(laudo, ctx).filter((p) => p.grave).map((p) => p.rotulo), ...pendenciasExportacao(laudo, {
        numero_apac: a.numero_apac, data_saida: isoDia(a.data_saida), motivo_saida: a.motivo_saida,
        validade_inicio: isoDia(a.validade_inicio), validade_fim: isoDia(a.validade_fim) })];
      if (a.data_saida && isoDia(a.data_saida)! > fimCmp) motivos.push("data de saída depois desta competência");
      if (a.cancelada_sisreg) motivos.push("agendamento cancelado no SISREG — confira antes");
      if (motivos.length) { ignoradas.push({ id: a.id, paciente: a.paciente_nome, numero: a.numero_apac, motivos }); continue; }
      ids.push(a.id);
      incluidas.push({
        numero: a.numero_apac!, laudo, cpfObrigatorio: exigeCpf(a.tipo, laudo.proc_codigo, base.procs),
        validade_inicio: isoDia(a.validade_inicio)!, validade_fim: isoDia(a.validade_fim)!, data_autorizacao: isoDia(a.data_autorizacao)!,
        data_saida: isoDia(a.data_saida)!, motivo_saida: a.motivo_saida!, autorizador_nome: a.autorizador_nome ?? "",
        autorizador_cns: a.autorizador_cns ?? "", orgao_emissor: a.orgao_emissor ?? String(cfg.orgao_emissor ?? ""), oci: a.tipo === "oci",
      });
    }
    if (simular || !incluidas.length) return enviar(res, 200, { simulacao: true, quantidade: incluidas.length, ignoradas });
    const conteudo = arquivoApac(incluidas, {
      competencia, uf: String(cfg.uf ?? "50"), orgao_nome: String(cfg.orgao_nome ?? ""), orgao_sigla: String(cfg.orgao_sigla ?? ""),
      orgao_cnpj: String(cfg.orgao_cnpj ?? ""), destino_nome: String(cfg.destino_nome ?? ""), destino_tipo: String(cfg.destino_tipo ?? "M"),
      tipo_atendimento: String(cfg.tipo_atendimento ?? "00"), hoje: hojeMS(), versao: "APACSISREG 1.0",
    });
    const arquivo = `APAC_${competencia}${cnes ? "_" + cnes : ""}_${hojeMS().replace(/-/g, "")}.txt`;
    const [x] = await sql`INSERT INTO exportacoes (competencia, cnes, quantidade, arquivo, conteudo, gerado_por)
      VALUES (${competencia}, ${cnes || null}, ${incluidas.length}, ${arquivo}, ${conteudo}, ${eu.id}) RETURNING id`;
    const expId = (x as { id: number }).id;
    await sql`UPDATE apacs SET exportacao_id = ${expId}, competencia = ${competencia} WHERE id = ANY(${ids})`;
    for (const id of ids) await evento(id, eu.id, "exportada", { competencia, exportacao: expId });
    return enviar(res, 200, { id: expId, arquivo, quantidade: incluidas.length, ignoradas });
  }
  if (r === "exportacoes") {
    exigir(u);
    const lista = await sql`SELECT e.id, e.competencia, e.cnes, e.quantidade, e.arquivo, e.gerado_em, e.desfeita_em, u.nome
      FROM exportacoes e LEFT JOIN usuarios u ON u.id = e.gerado_por ORDER BY e.id DESC LIMIT 60`;
    return enviar(res, 200, { lista });
  }
  if (r === "exportacao-arquivo") {
    exigir(u, "operador");
    const [x] = await sql`SELECT arquivo, conteudo FROM exportacoes WHERE id = ${Number(q.get("id"))}`;
    if (!x) throw new Erro(404, "Exportação não encontrada.");
    const X = x as { arquivo: string; conteudo: string };
    res.writeHead(200, { "Content-Type": "text/plain; charset=windows-1252", "Content-Disposition": `attachment; filename="${X.arquivo}"`, "Cache-Control": "no-store" });
    return res.end(Buffer.from(X.conteudo, "latin1"));
  }
  if (r === "exportacao-desfazer") {
    const eu = exigir(u, "admin");
    const id = Number(corpo.id);
    await sql`UPDATE exportacoes SET desfeita_em = now() WHERE id = ${id} AND desfeita_em IS NULL`;
    const lib = await sql`UPDATE apacs SET exportacao_id = NULL, competencia = NULL WHERE exportacao_id = ${id} RETURNING id`;
    for (const a of lib) await evento((a as { id: number }).id, eu.id, "exportacao_desfeita", { exportacao: id });
    return enviar(res, 200, { liberadas: lib.length });
  }
  if (r === "oci-salvar") {
    const eu = exigir(u, "admin");
    const cod = String(corpo.codigo ?? "").replace(/\D/g, "");
    if (!/^09\d{8}$/.test(cod)) throw new Erro(400, "O código da OCI tem 10 dígitos e começa com 09.");
    const lista = (v: unknown) => String(Array.isArray(v) ? v.join(",") : v ?? "").split(/[\s,;]+/).map((x) => x.replace(/\D/g, "")).filter((x) => x.length === 10);
    await sql`INSERT INTO ocis (codigo, nome, valor, gatilhos, compativeis, um_de, exige_consulta, cbo_principal, ativo, observacao)
      VALUES (${cod}, ${String(corpo.nome ?? "").trim()}, ${corpo.valor ? Number(String(corpo.valor).replace(",", ".")) : null}, ${lista(corpo.gatilhos)}, ${lista(corpo.compativeis)},
              ${lista(corpo.um_de)}, ${corpo.exige_consulta !== false}, ${String(corpo.cbo_principal ?? "").replace(/\D/g, "") || null}, ${corpo.ativo !== false},
              ${String(corpo.observacao ?? "") || null})
      ON CONFLICT (codigo) DO UPDATE SET nome = EXCLUDED.nome, valor = EXCLUDED.valor, gatilhos = EXCLUDED.gatilhos, compativeis = EXCLUDED.compativeis,
        um_de = EXCLUDED.um_de, exige_consulta = EXCLUDED.exige_consulta, cbo_principal = EXCLUDED.cbo_principal, ativo = EXCLUDED.ativo, observacao = EXCLUDED.observacao`;
    await evento(null, eu.id, "oci_salva", { codigo: cod });
    return enviar(res, 200, { ok: true });
  }
  // --- raça/cor a partir do SISREG (coletor roda dentro do SISREG; aqui só entra/sai texto) ---
  if (r === "raca-pendentes") {
    exigir(u, "operador");
    const linhas = await sql`SELECT coalesce(nullif(sisreg->'paciente'->>'cns',''), sisreg->'paciente'->>'cpf') AS id,
        min(paciente_nome) AS nome, count(*)::int AS apacs
      FROM apacs
      WHERE status IN ('a_revisar','pronta') AND coalesce(ajustes->>'raca','') = ''
        AND coalesce(nullif(sisreg->'paciente'->>'cns',''), sisreg->'paciente'->>'cpf') IS NOT NULL
      GROUP BY 1 ORDER BY 2`;
    return enviar(res, 200, { lista: linhas });
  }
  if (r === "raca-gravar") {
    const eu = exigir(u, "operador");
    let itens = corpo.itens as { id?: string; raca?: string; etnia?: string }[] | undefined;
    if (!itens && typeof corpo.texto === "string") { try { itens = JSON.parse(corpo.texto); } catch { throw new Erro(400, "Texto do coletor inválido — copie de novo do SISREG."); } }
    if (!Array.isArray(itens)) throw new Erro(400, "Cole o resultado do coletor.");
    let gravadas = 0, pacientes = 0; const semRaca: string[] = [];
    for (const it of itens) {
      const id = String(it.id ?? "").replace(/\D/g, "");
      const raca = String(it.raca ?? "").replace(/\D/g, "");
      if (!id) continue;
      if (!["01", "02", "03", "04", "05"].includes(raca)) { semRaca.push(id); continue; }
      const etnia = raca === "05" ? String(it.etnia ?? "").trim() : "";
      const r2 = await sql`UPDATE apacs SET ajustes = jsonb_strip_nulls(ajustes || ${JSON.stringify({ raca, ...(etnia && /^\d{3,4}$/.test(etnia) ? { etnia } : {}) })}::jsonb), atualizado_em = now()
        WHERE status IN ('a_revisar','pronta') AND coalesce(ajustes->>'raca','') = ''
          AND coalesce(nullif(sisreg->'paciente'->>'cns',''), sisreg->'paciente'->>'cpf') = ${id} RETURNING id`;
      if (r2.length) { pacientes++; gravadas += r2.length; for (const a of r2) await evento((a as { id: number }).id, eu.id, "raca_do_sisreg", { raca, etnia: etnia || null }); }
    }
    return enviar(res, 200, { pacientes, gravadas, sem_raca: semRaca.length });
  }
  if (r === "apac-negar") {
    const eu = exigir(u, "medico");
    const motivo = String(corpo.motivo ?? "").trim();
    if (motivo.length < 5) throw new Erro(400, "Escreva o motivo da negativa.");
    const r2 = await sql`UPDATE apacs SET status = 'negada', motivo_negativa = ${motivo}, autorizador_id = ${eu.id}, autorizador_nome = ${eu.nome},
        atualizado_em = now() WHERE id = ${Number(corpo.id)} AND status = 'pronta' RETURNING id`;
    if (!r2.length) throw new Erro(409, "A APAC não está pronta para decisão.");
    await evento(Number(corpo.id), eu.id, "negada", { motivo });
    return enviar(res, 200, { ok: true });
  }
  if (r === "apac-devolver") {
    const eu = exigir(u, "medico");
    const motivo = String(corpo.motivo ?? "").trim();
    const r2 = await sql`UPDATE apacs SET status = 'a_revisar', atualizado_em = now() WHERE id = ${Number(corpo.id)} AND status = 'pronta' RETURNING id`;
    if (!r2.length) throw new Erro(409, "A APAC não está pronta para decisão.");
    await evento(Number(corpo.id), eu.id, "devolvida_para_revisao", { motivo });
    return enviar(res, 200, { ok: true });
  }
  if (r === "apac-reabrir") {
    const eu = exigir(u, "admin");
    const motivo = String(corpo.motivo ?? "").trim();
    if (motivo.length < 5) throw new Erro(400, "Escreva o motivo.");
    const [a] = await sql`SELECT numero_apac, exportacao_id FROM apacs WHERE id = ${Number(corpo.id)}`;
    if ((a as { exportacao_id: number | null })?.exportacao_id) throw new Erro(409, "APAC já exportada para o SIA: desfaça a exportação antes.");
    await sql`UPDATE apacs SET status = 'pronta', numero_apac = null, data_saida = null, motivo_saida = null, encerrada_em = null, data_autorizacao = null, validade_inicio = null, validade_fim = null,
        motivo_negativa = null, atualizado_em = now() WHERE id = ${Number(corpo.id)}`;
    await evento(Number(corpo.id), eu.id, "reaberta", { motivo, numero_anterior: (a as { numero_apac: string | null })?.numero_apac ?? null });
    return enviar(res, 200, { ok: true });
  }
  if (r === "apac-impressa") {
    const eu = exigir(u);
    for (const id of (corpo.ids as number[]) ?? []) await evento(Number(id), eu.id, "laudo_impresso");
    return enviar(res, 200, { ok: true });
  }

  // --- cadastros ---
  if (r === "minha-conta") {
    const eu = exigir(u);
    const cns = String(corpo.cns ?? "").replace(/\D/g, "") || null;
    if (cns && cns.length !== 15) throw new Erro(400, "O CNS tem 15 dígitos.");
    await sql`UPDATE usuarios SET cns = ${cns}, conselho = ${String(corpo.conselho ?? "").trim() || null}, nome = ${String(corpo.nome ?? eu.nome).trim()} WHERE id = ${eu.id}`;
    return enviar(res, 200, { ok: true });
  }
  if (r === "procedimento-salvar") {
    const eu = exigir(u, "admin");
    const sig = String(corpo.sigtap ?? "").replace(/\D/g, "");
    if (sig.length !== 10) throw new Erro(400, "O código SIGTAP tem 10 dígitos.");
    const quinto = String(corpo.quinto_digito ?? "").replace(/\D/g, "").slice(0, 1) || null;
    if (quinto === "0") throw new Erro(400, "O 5º dígito 0 não é aceito.");
    await sql`INSERT INTO procedimentos_apac (sigtap, nome, ativo, quantidade, servico, classificacao, observacao, quinto_digito, cbo, exige_cpf)
      VALUES (${sig}, ${String(corpo.nome ?? "").trim()}, ${corpo.ativo !== false}, ${Number(corpo.quantidade ?? 1)}, ${String(corpo.servico ?? "") || null},
              ${String(corpo.classificacao ?? "") || null}, ${String(corpo.observacao ?? "") || null}, ${quinto},
              ${String(corpo.cbo ?? "").replace(/\D/g, "") || null}, ${corpo.exige_cpf !== false})
      ON CONFLICT (sigtap) DO UPDATE SET nome = EXCLUDED.nome, ativo = EXCLUDED.ativo, quantidade = EXCLUDED.quantidade,
        servico = EXCLUDED.servico, classificacao = EXCLUDED.classificacao, observacao = EXCLUDED.observacao,
        quinto_digito = EXCLUDED.quinto_digito, cbo = EXCLUDED.cbo, exige_cpf = EXCLUDED.exige_cpf`;
    await evento(null, eu.id, "procedimento_salvo", { sigtap: sig, ativo: corpo.ativo !== false });
    return enviar(res, 200, { ok: true });
  }
  if (r === "profissional-salvar") {
    const eu = exigir(u, "operador");
    const crm = String(corpo.crm ?? "").replace(/\D/g, "") || null;
    const cpf = String(corpo.cpf ?? "").replace(/\D/g, "") || null;
    const cns = String(corpo.cns ?? "").replace(/\D/g, "") || null;
    if (!crm && !cpf && !corpo.so_nome) throw new Erro(400, "Informe o CRM ou o CPF do profissional.");
    if (cns && cns.length !== 15) throw new Erro(400, "O CNS tem 15 dígitos.");
    const cbo = String(corpo.cbo ?? "").replace(/\D/g, "") || null;
    const ehMedico = corpo.eh_medico !== false;
    if (corpo.id) await sql`UPDATE profissionais SET crm = ${crm}, cpf = ${cpf}, nome = ${String(corpo.nome).trim()}, cns = ${cns}, cbo = ${cbo}, eh_medico = ${ehMedico}, atualizado_em = now() WHERE id = ${Number(corpo.id)}`;
    else {
      const [ex] = await sql`SELECT id FROM profissionais WHERE (crm IS NOT NULL AND crm = ${crm}) OR (cpf IS NOT NULL AND cpf = ${cpf}) LIMIT 1`;
      if (ex) await sql`UPDATE profissionais SET crm = coalesce(${crm}, crm), cpf = coalesce(${cpf}, cpf), nome = ${String(corpo.nome).trim()}, cns = ${cns}, cbo = coalesce(${cbo}, cbo), eh_medico = ${ehMedico}, atualizado_em = now() WHERE id = ${(ex as { id: number }).id}`;
      else await sql`INSERT INTO profissionais (crm, cpf, nome, cns, cbo, eh_medico) VALUES (${crm}, ${cpf}, ${String(corpo.nome).trim()}, ${cns}, ${cbo}, ${ehMedico})`;
    }
    await evento(null, eu.id, "profissional_salvo", { crm });
    return enviar(res, 200, { ok: true });
  }
  if (r === "config-salvar") {
    const eu = exigir(u, "admin");
    const chave = String(corpo.chave);
    if (!["orgao_emissor", "data_inicial_busca", "validade_meses", "raca_padrao", "uf", "orgao_nome", "orgao_sigla",
      "orgao_cnpj", "destino_nome", "destino_tipo", "tipo_atendimento", "motivo_saida_padrao",
      "end_ref_tipo", "end_ref_logradouro", "end_ref_numero", "end_ref_bairro", "end_ref_cep"].includes(chave)) throw new Erro(400, "Configuração inválida.");
    await sql`INSERT INTO configuracao (chave, valor) VALUES (${chave}, ${JSON.stringify(corpo.valor)}) ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor`;
    await evento(null, eu.id, "configuracao", { chave, valor: corpo.valor });
    return enviar(res, 200, { ok: true });
  }
  if (r === "faixa-salvar") {
    const eu = exigir(u, "admin");
    const base = (v: unknown) => { const d = String(v ?? "").replace(/\D/g, ""); return d.length === 13 ? d.slice(0, 12) : d; };
    const ini = base(corpo.inicio), fim = base(corpo.fim);
    if (ini.length !== 12 || fim.length !== 12 || BigInt(fim) < BigInt(ini)) throw new Erro(400, "Informe o primeiro e o último número da faixa (12 ou 13 dígitos).");
    if (corpo.id) await sql`UPDATE faixas_apac SET descricao = ${String(corpo.descricao ?? "")}, ativa = ${corpo.ativa !== false} WHERE id = ${Number(corpo.id)}`;
    else await sql`INSERT INTO faixas_apac (descricao, inicio, fim, proximo) VALUES (${String(corpo.descricao ?? "")}, ${ini}, ${fim}, ${ini})`;
    await evento(null, eu.id, "faixa_salva", { inicio: ini, fim });
    return enviar(res, 200, { ok: true });
  }
  if (r === "usuario-salvar") {
    const eu = exigir(u, "admin");
    const papel = String(corpo.papel);
    if (!["admin", "operador", "medico"].includes(papel)) throw new Erro(400, "Perfil inválido.");
    const cns = String(corpo.cns ?? "").replace(/\D/g, "") || null;
    if (corpo.id) {
      if (Number(corpo.id) === eu.id && (papel !== "admin" || corpo.ativo === false)) throw new Erro(400, "Você não pode tirar o seu próprio acesso de administrador.");
      await sql`UPDATE usuarios SET nome = ${String(corpo.nome).trim()}, papel = ${papel}, cns = ${cns}, conselho = ${String(corpo.conselho ?? "") || null},
        ativo = ${corpo.ativo !== false} WHERE id = ${Number(corpo.id)}`;
      await evento(null, eu.id, "usuario_alterado", { id: corpo.id, papel, ativo: corpo.ativo !== false });
      return enviar(res, 200, { ok: true });
    }
    const senha = senhaProvisoria();
    await sql`INSERT INTO usuarios (email, nome, senha_hash, papel, cns, conselho) VALUES
      (${String(corpo.email).trim().toLowerCase()}, ${String(corpo.nome).trim()}, ${await bcrypt.hash(senha, 10)}, ${papel}, ${cns}, ${String(corpo.conselho ?? "") || null})`;
    await evento(null, eu.id, "usuario_criado", { email: corpo.email, papel });
    return enviar(res, 200, { ok: true, senha_provisoria: senha });
  }
  if (r === "usuario-senha") {
    const eu = exigir(u, "admin");
    const senha = senhaProvisoria();
    await sql`UPDATE usuarios SET senha_hash = ${await bcrypt.hash(senha, 10)}, trocar_senha = true WHERE id = ${Number(corpo.id)}`;
    await evento(null, eu.id, "usuario_nova_senha", { id: corpo.id });
    return enviar(res, 200, { senha_provisoria: senha });
  }
  throw new Erro(404, "Rota inexistente.");
}

export default async function handler(req: Req, res: ServerResponse) {
  try {
    const url = new URL(req.url ?? "/", "http://x");
    const r = url.searchParams.get("r") ?? url.pathname.replace(/^\/api\/?/, "");
    await rota(r.replace(/\/$/, ""), req, res);
  } catch (e) {
    const err = e as Erro;
    if (!(e instanceof Erro)) console.error(e);
    const msg = e instanceof Erro ? err.message : /duplicate key.*email/i.test(String(err.message)) ? "Já existe usuário com esse e-mail." : "Erro no servidor: " + String(err.message).slice(0, 200);
    enviar(res, e instanceof Erro ? err.status : 500, { erro: msg });
  }
}
