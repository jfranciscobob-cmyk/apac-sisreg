// Preenche o formulário oficial "APAC – Laudo de Solicitação/Autorização" (2 páginas) por cima do PDF original.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { dataBR, RACAS, documentoPaciente, type Laudo } from "../shared/laudo";

export type Autorizacao = {
  autorizador_nome?: string | null; autorizador_cns?: string | null; orgao_emissor?: string | null; numero_apac?: string | null;
  data_autorizacao?: string | null; validade_inicio?: string | null; validade_fim?: string | null;
};

const H = 842.04;
const COR = rgb(0, 0, 0);

let modelo: ArrayBuffer | null = null;
export function esquecerModelo() { modelo = null; }
async function carregarModelo() {
  if (!modelo) {
    const r = await fetch("/api?r=modelo", { credentials: "same-origin" });
    if (r.status === 404) throw new Error("o modelo do laudo ainda não foi enviado (Cadastros → Modelo do laudo APAC).");
    if (!r.ok) throw new Error("não foi possível carregar o modelo do laudo.");
    modelo = await r.arrayBuffer();
  }
  return modelo;
}

// Remove caracteres que a fonte padrão (WinAnsi) não desenha
const limpo = (s: unknown) => String(s ?? "").replace(/[^\x20-\x7E -ÿ]/g, " ").replace(/\s+/g, " ").trim().toUpperCase();
const dig = (s: unknown) => String(s ?? "").replace(/\D/g, "");

type Ctx = { page: PDFPage; f: PDFFont; fb: PDFFont };

/** Texto em uma linha, encolhendo a letra até caber na largura. */
function texto(c: Ctx, s: unknown, x: number, base: number, larg: number, tam = 9, negrito = false) {
  const v = limpo(s);
  if (!v) return;
  const font = negrito ? c.fb : c.f;
  let t = tam;
  while (t > 5 && font.widthOfTextAtSize(v, t) > larg) t -= 0.25;
  let out = v;
  while (font.widthOfTextAtSize(out, t) > larg && out.length > 1) out = out.slice(0, -1);
  c.page.drawText(out, { x, y: H - base, size: t, font, color: COR });
}

/** Texto em várias linhas dentro de uma caixa. */
function paragrafo(c: Ctx, s: unknown, x: number, topo: number, larg: number, alt: number, tam = 8) {
  const v = limpo(s);
  if (!v) return;
  let t = tam;
  for (; t >= 5; t -= 0.5) {
    const linhas = quebrar(c.f, v, t, larg);
    if (linhas.length * t * 1.2 <= alt) {
      linhas.forEach((l, i) => c.page.drawText(l, { x, y: H - (topo + t + i * t * 1.2), size: t, font: c.f, color: COR }));
      return;
    }
  }
  const linhas = quebrar(c.f, v, 5, larg).slice(0, Math.floor(alt / 6));
  linhas.forEach((l, i) => c.page.drawText(l, { x, y: H - (topo + 5 + i * 6), size: 5, font: c.f, color: COR }));
}

function quebrar(f: PDFFont, s: string, t: number, larg: number) {
  const out: string[] = []; let linha = "";
  for (const p of s.split(" ")) {
    const tentativa = linha ? linha + " " + p : p;
    if (f.widthOfTextAtSize(tentativa, t) <= larg) linha = tentativa;
    else { if (linha) out.push(linha); linha = p; }
  }
  if (linha) out.push(linha);
  return out;
}

/** Um dígito por quadrinho. */
function celulas(c: Ctx, s: unknown, x0: number | number[], passo: number, n: number, base: number, tam = 10, letras = false) {
  const d = (letras ? limpo(s).replace(/[^A-Z0-9]/g, "") : dig(s)).slice(0, n);
  for (let i = 0; i < d.length; i++) {
    const w = c.fb.widthOfTextAtSize(d[i]!, tam);
    const x = Array.isArray(x0) ? x0[i]! : x0 + i * passo;
    c.page.drawText(d[i]!, { x: x + (passo - w) / 2, y: H - base, size: tam, font: c.fb, color: COR });
  }
}

function data(c: Ctx, iso: string | null | undefined, xd: number, xm: number, xa: number, base: number, tam = 9) {
  const b = dataBR(iso);
  const m = b.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return;
  c.page.drawText(m[1]!, { x: xd, y: H - base, size: tam, font: c.fb, color: COR });
  c.page.drawText(m[2]!, { x: xm, y: H - base, size: tam, font: c.fb, color: COR });
  c.page.drawText(m[3]!, { x: xa, y: H - base, size: tam, font: c.fb, color: COR });
}

function marcaX(c: Ctx, x: number, base: number) {
  c.page.drawText("X", { x, y: H - base, size: 10, font: c.fb, color: COR });
}

function telefone(c: Ctx, ddd: string, num: string, x0: number, passo: number, base: number) {
  celulas(c, ddd, x0, passo, 2, base, 9);
  const n = dig(num);
  if (n.length <= 8) celulas(c, n, x0 + 2 * passo, passo, 8, base, 9);
  else texto(c, n.replace(/^(\d{5})(\d{4})$/, "$1-$2"), x0 + 2 * passo + 4, base, passo * 8 - 6, 9);
}

function pagina1(c: Ctx, l: Laudo, cpfObrigatorio: boolean) {
  // Estabelecimento solicitante
  texto(c, l.estab_solicitante_nome, 36, 99, 410);
  celulas(c, l.estab_solicitante_cnes, 460.1, 14.6, 7, 99);
  // Paciente
  texto(c, l.paciente_nome, 36, 143, 348, 10, true);
  texto(c, l.prontuario, 393, 143, 78);
  marcaX(c, l.situacao_rua === "S" ? 526 : 551, 143);
  const doc = documentoPaciente(l, cpfObrigatorio).numero;
  celulas(c, doc, 32.2, 17.7, 15, 168);
  data(c, l.nascimento, 307, 334, 357, 168);
  if (l.sexo === "M") marcaX(c, 413, 165);
  if (l.sexo === "F") marcaX(c, 443, 165);
  texto(c, l.raca ? `${l.raca} ${RACAS[l.raca] ?? ""}` : "", 458, 168, 52, 7);
  texto(c, l.etnia, 515, 168, 46, 7);
  texto(c, l.mae_nome, 36, 191, 362);
  telefone(c, l.tel_ddd, l.tel_numero, 404.3, 15.75, 192.5);
  texto(c, l.responsavel_nome, 36, 214, 362);
  telefone(c, l.resp_ddd, l.resp_numero, 405.2, 15.75, 217);
  texto(c, [[l.end_tipo, l.end_logradouro].filter(Boolean).join(" "), l.end_numero, l.end_complemento, l.end_bairro].filter(Boolean).join(", "), 36, 236, 524);
  texto(c, l.municipio, 36, 261, 318);
  texto(c, dig(l.ibge), 360, 261, 72, 10, true);
  celulas(c, l.uf, 438, 14.9, 2, 262, 9, true);
  celulas(c, l.cep, [470.5, 481.7, 492.9, 504.2, 515.3, 526.6, 538.6, 549.8], 11.2, 8, 262, 9);
  // Procedimento principal
  celulas(c, l.proc_codigo, 32.5, 16.87, 10, 305);
  celulas(c, l.servico, 204.8, 15.53, 3, 305, 9);
  celulas(c, l.classificacao, 253.2, 15.53, 3, 305, 9);
  paragrafo(c, l.proc_nome, 306, 293, 200, 16, 7.5);
  texto(c, String(l.proc_qtd || ""), 530, 305, 30, 10, true);
  // Secundários (até 10)
  const fundos = [351.2, 377.6, 404.1, 430.5, 456.9, 485.0, 511.0, 539.1, 565.8, 592.5];
  l.secundarios.slice(0, 10).forEach((s, i) => {
    const b = fundos[i]! - 2.5;
    celulas(c, s.codigo, 32.5, 18, 10, b);
    texto(c, s.nome, 220, b, 290, 7.5);
    texto(c, String(s.qtd || 1), 530, b, 30, 10, true);
  });
  // Justificativa
  paragrafo(c, l.diag_descricao, 36, 652, 298, 18, 8);
  texto(c, l.cid_principal, 344, 666, 54, 10, true);
  texto(c, l.cid_secundario, 405, 666, 62, 10, true);
  texto(c, l.cid_causas, 474, 666, 88, 10, true);
  paragrafo(c, l.observacoes, 37, 684, 524, 122, 8.5);
}

function pagina2(c: Ctx, l: Laudo, a: Autorizacao | null) {
  texto(c, l.solicitante_nome, 33, 109, 260);
  data(c, l.data_solicitacao, 305, 330, 352, 109);
  celulas(c, l.solicitante_cns, 28.8, 23.58, 15, 139);
  if (a?.numero_apac) {
    texto(c, a.autorizador_nome, 30, 186, 248);
    texto(c, a.orgao_emissor, 288, 186, 94, 10, true);
    const n = dig(a.numero_apac);
    const w = c.fb.widthOfTextAtSize(n, 15);
    c.page.drawText(n, { x: 387 + (170 - w) / 2, y: H - 199, size: 15, font: c.fb, color: COR });
    celulas(c, a.autorizador_cns, 28.8, 23.58, 15, 208);
    data(c, a.data_autorizacao, 33, 57, 80, 235);
    data(c, a.validade_inicio, 397, 418, 439, 235, 8);
    data(c, a.validade_fim, 486, 507, 528, 235, 8);
  }
  texto(c, l.executante_nome, 30, 278, 382);
  celulas(c, l.executante_cnes, 432, 15.7, 7, 278);
}

export async function gerarLaudos(itens: { laudo: Laudo; aut: Autorizacao | null; codigo?: string; cpf?: boolean }[]): Promise<Uint8Array> {
  const base = await PDFDocument.load(await carregarModelo());
  const out = await PDFDocument.create();
  const f = await out.embedFont(StandardFonts.Helvetica);
  const fb = await out.embedFont(StandardFonts.HelveticaBold);
  for (const it of itens) {
    const [p1, p2] = await out.copyPages(base, [0, 1]);
    out.addPage(p1!); out.addPage(p2!);
    pagina1({ page: p1!, f, fb }, it.laudo, !!it.cpf);
    pagina2({ page: p2!, f, fb }, it.laudo, it.aut);
    if (it.codigo) {
      p2!.drawText(`SISREG ${it.codigo} · gerado em ${new Date().toLocaleString("pt-BR")}`, { x: 30, y: H - 312, size: 6, font: f, color: rgb(0.45, 0.45, 0.45) });
    }
  }
  out.setTitle("Laudos APAC");
  return out.save();
}

export async function abrirPdf(bytes: Uint8Array, nome = "laudos-apac.pdf") {
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const w = window.open(url, "_blank");
  if (!w) { const a = document.createElement("a"); a.href = url; a.download = nome; a.click(); }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
