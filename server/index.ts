// API do sistema APAC (uma única função Vercel: /api?r=<rota>)
import type { IncomingMessage, ServerResponse } from "node:http";
import { neon } from "@neondatabase/serverless";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { buscarAgendamentos } from "./sisreg";
import { numeroComDv, conferirNumeroApac, validadePadrao, semAcento } from "../shared/laudo";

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
    for (let i = 0; i < linhas.length; i += 300) {
      const lote = JSON.stringify(linhas.slice(i, i + 300));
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
              status = CASE WHEN x.cancelada THEN 'cancelada' WHEN a.status = 'cancelada' AND a.cancelada_sisreg THEN 'a_revisar' ELSE a.status END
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

// ---------------- rotas ----------------
const LIST_COLS = `id, codigo_solicitacao, status, sisreg, ajustes, paciente_nome, procedimento, data_marcacao, executante, situacao_sisreg,
  cancelada_sisreg, numero_apac, autorizador_nome, autorizador_cns, orgao_emissor, data_autorizacao, validade_inicio, validade_fim,
  motivo_negativa, atualizado_em, sisreg_lido_em`;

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
    const status = q.get("status");
    const busca = (q.get("q") ?? "").trim();
    const mes = q.get("mes"); // AAAA-MM (data da marcação)
    const conds: string[] = []; const params: unknown[] = [];
    if (status) { params.push(status.split(",")); conds.push(`status = ANY($${params.length})`); }
    if (mes) { params.push(mes + "-01"); conds.push(`data_marcacao >= $${params.length}::date AND data_marcacao < ($${params.length}::date + interval '1 month')`); }
    if (busca) {
      const d = busca.replace(/\D/g, "");
      params.push(`%${busca.toUpperCase()}%`);
      const iNome = params.length;
      if (d.length >= 6) { params.push(d); conds.push(`(upper(paciente_nome) LIKE $${iNome} OR codigo_solicitacao = $${params.length} OR paciente_cns = $${params.length} OR numero_apac = $${params.length})`); }
      else conds.push(`upper(paciente_nome) LIKE $${iNome}`);
    }
    const where = conds.length ? "WHERE " + conds.join(" AND ") : "";
    const linhas = await sql.query(`SELECT ${LIST_COLS} FROM apacs ${where} ORDER BY data_marcacao NULLS LAST, id LIMIT 800`, params);
    const contagem = await sql`SELECT status, count(*)::int AS n, count(*) FILTER (WHERE cancelada_sisreg)::int AS canc FROM apacs GROUP BY status`;
    return enviar(res, 200, { apacs: linhas, contagem });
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
    const profissionais = await sql`SELECT * FROM profissionais ORDER BY nome`;
    const cfg = await sql`SELECT chave, valor FROM configuracao`;
    const faixas = await sql`SELECT *, (fim - proximo + 1) AS restantes FROM faixas_apac ORDER BY id DESC`;
    const buscas = await sql`SELECT b.*, u.nome FROM buscas_sisreg b LEFT JOIN usuarios u ON u.id = b.usuario_id ORDER BY b.id DESC LIMIT 15`;
    const [modelo] = await sql`SELECT enviado_em FROM arquivos WHERE nome = 'laudo-apac'`;
    const usuarios = eu.papel === "admin" ? await sql`SELECT id, email, nome, papel, cns, conselho, ativo, trocar_senha, ultimo_login FROM usuarios ORDER BY nome` : [];
    return enviar(res, 200, { procedimentos, profissionais, configuracao: Object.fromEntries(cfg.map((c) => [(c as { chave: string }).chave, (c as { valor: unknown }).valor])), faixas, buscas, usuarios, modelo_em: (modelo as { enviado_em: string } | undefined)?.enviado_em ?? null });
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

  // --- autorização (médico) ---
  if (r === "apac-autorizar") {
    const eu = exigir(u, "medico");
    if (!eu.cns || eu.cns.replace(/\D/g, "").length !== 15) throw new Erro(400, "Cadastre o seu CNS (15 dígitos) em Minha conta antes de autorizar.");
    const itens = (corpo.itens as { id: number; numero?: string }[]) ?? [];
    const dataAut = String(corpo.data_autorizacao || hojeMS());
    const [vm] = await sql`SELECT valor FROM configuracao WHERE chave = 'validade_meses'`;
    const meses = Number((vm as { valor: number } | undefined)?.valor ?? 3);
    const ini = String(corpo.validade_inicio || dataAut);
    const fim = String(corpo.validade_fim || validadePadrao(ini, meses));
    const [oe] = await sql`SELECT valor FROM configuracao WHERE chave = 'orgao_emissor'`;
    const orgao = String(corpo.orgao_emissor || (oe as { valor: string } | undefined)?.valor || "");
    const feitas: { id: number; numero: string }[] = []; const erros: { id: number; erro: string }[] = [];
    for (const it of itens) {
      try {
        const [a] = await sql`SELECT status, cancelada_sisreg FROM apacs WHERE id = ${Number(it.id)}`;
        if (!a) throw new Error("não encontrada");
        if ((a as { status: string }).status !== "pronta") throw new Error("não está pronta para autorização");
        let numero = String(it.numero ?? "").replace(/\D/g, "");
        if (!numero) {
          const [f] = await sql`UPDATE faixas_apac SET proximo = proximo + 1
            WHERE id = (SELECT id FROM faixas_apac WHERE ativa AND proximo <= fim ORDER BY id LIMIT 1) RETURNING proximo - 1 AS n`;
          if (!f) throw new Error("informe o número da APAC (não há faixa de numeração com números livres)");
          numero = numeroComDv(String((f as { n: string }).n));
        } else {
          const aviso = conferirNumeroApac(numero);
          if (aviso && numero.length !== 13) throw new Error(aviso);
        }
        const [dup] = await sql`SELECT id FROM apacs WHERE numero_apac = ${numero}`;
        if (dup) throw new Error(`número ${numero} já usado em outra APAC`);
        await sql`UPDATE apacs SET status = 'autorizada', numero_apac = ${numero}, autorizador_id = ${eu.id}, autorizador_nome = ${eu.nome},
            autorizador_cns = ${eu.cns}, orgao_emissor = ${orgao}, data_autorizacao = ${dataAut}, validade_inicio = ${ini}, validade_fim = ${fim},
            motivo_negativa = null, atualizado_em = now() WHERE id = ${Number(it.id)}`;
        await evento(Number(it.id), eu.id, "autorizada", { numero, dv_confere: !conferirNumeroApac(numero) });
        feitas.push({ id: Number(it.id), numero });
      } catch (e) { erros.push({ id: Number(it.id), erro: (e as Error).message }); }
    }
    return enviar(res, 200, { feitas, erros });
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
    const [a] = await sql`SELECT numero_apac FROM apacs WHERE id = ${Number(corpo.id)}`;
    await sql`UPDATE apacs SET status = 'pronta', numero_apac = null, data_autorizacao = null, validade_inicio = null, validade_fim = null,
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
    await sql`INSERT INTO procedimentos_apac (sigtap, nome, ativo, quantidade, servico, classificacao, observacao)
      VALUES (${sig}, ${String(corpo.nome ?? "").trim()}, ${corpo.ativo !== false}, ${Number(corpo.quantidade ?? 1)}, ${String(corpo.servico ?? "") || null},
              ${String(corpo.classificacao ?? "") || null}, ${String(corpo.observacao ?? "") || null})
      ON CONFLICT (sigtap) DO UPDATE SET nome = EXCLUDED.nome, ativo = EXCLUDED.ativo, quantidade = EXCLUDED.quantidade,
        servico = EXCLUDED.servico, classificacao = EXCLUDED.classificacao, observacao = EXCLUDED.observacao`;
    await evento(null, eu.id, "procedimento_salvo", { sigtap: sig, ativo: corpo.ativo !== false });
    return enviar(res, 200, { ok: true });
  }
  if (r === "profissional-salvar") {
    const eu = exigir(u, "operador");
    const crm = String(corpo.crm ?? "").replace(/\D/g, "") || null;
    const cpf = String(corpo.cpf ?? "").replace(/\D/g, "") || null;
    const cns = String(corpo.cns ?? "").replace(/\D/g, "") || null;
    if (!crm && !cpf) throw new Erro(400, "Informe o CRM ou o CPF do profissional.");
    if (cns && cns.length !== 15) throw new Erro(400, "O CNS tem 15 dígitos.");
    if (corpo.id) await sql`UPDATE profissionais SET crm = ${crm}, cpf = ${cpf}, nome = ${String(corpo.nome).trim()}, cns = ${cns}, atualizado_em = now() WHERE id = ${Number(corpo.id)}`;
    else {
      const [ex] = await sql`SELECT id FROM profissionais WHERE (crm IS NOT NULL AND crm = ${crm}) OR (cpf IS NOT NULL AND cpf = ${cpf}) LIMIT 1`;
      if (ex) await sql`UPDATE profissionais SET crm = coalesce(${crm}, crm), cpf = coalesce(${cpf}, cpf), nome = ${String(corpo.nome).trim()}, cns = ${cns}, atualizado_em = now() WHERE id = ${(ex as { id: number }).id}`;
      else await sql`INSERT INTO profissionais (crm, cpf, nome, cns) VALUES (${crm}, ${cpf}, ${String(corpo.nome).trim()}, ${cns})`;
    }
    await evento(null, eu.id, "profissional_salvo", { crm });
    return enviar(res, 200, { ok: true });
  }
  if (r === "config-salvar") {
    const eu = exigir(u, "admin");
    const chave = String(corpo.chave);
    if (!["orgao_emissor", "data_inicial_busca", "validade_meses", "raca_padrao"].includes(chave)) throw new Erro(400, "Configuração inválida.");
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
