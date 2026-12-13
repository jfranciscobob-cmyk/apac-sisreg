// Coletor de raça/cor do SISREG — roda DENTRO da sessão do SISREG (favorito ou colado no Console).
// O SISREG tem a raça/cor mas não a envia pela API e bloqueia (CSP) conversa com o sistema APAC,
// então este coletor lê as raças por chamada MESMA-ORIGEM e devolve um texto para colar no APAC.
// Abre a própria janela (popup) para não depender do frameset/iframe da página do SISREG.
(function () {
  var ORIGEM = location.origin; // https://sisregiii.saude.gov.br
  var norm = function (s) { return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim(); };
  var R = { BRANCA: "01", PRETA: "02", PARDA: "03", AMARELA: "04", INDIGENA: "05" };

  async function lerFicha(id) {
    // Replica exatamente o "Pesquisar" da consulta geral: etapa vazio + btn_pesquisar=Pesquisar.
    var body = new URLSearchParams({ nu_cns: id, nome_paciente: "", nome_mae: "", dt_nascimento: "", uf_nasc: "", mun_nasc: "", uf_res: "", mun_res: "", sexo: "", btn_pesquisar: "Pesquisar", etapa: "", url: "", standalone: "1" });
    var t = await fetch(ORIGEM + "/cgi-bin/cadweb50?standalone=1", { method: "POST", credentials: "include", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: body }).then(function (r) { return r.text(); });
    var d = new DOMParser().parseFromString(t, "text/html");
    var map = {}, rows = [].slice.call(d.querySelectorAll("table.table_listagem tr"));
    for (var r = 0; r < rows.length - 1; r++) {
      var cells = [].slice.call(rows[r].querySelectorAll("td"));
      if (cells.some(function (c) { return c.querySelector("b"); })) {
        var vals = [].slice.call(rows[r + 1].querySelectorAll("td"));
        cells.forEach(function (c, i) { var b = c.querySelector("b"); if (b && vals[i]) map[b.textContent.trim().replace(/:$/, "")] = vals[i].textContent.trim(); });
      }
    }
    var nome = map["Nome"] || "";
    return { id: id, nome: nome === "---" ? "" : nome, raca_txt: map["Raça"] || "", raca: R[norm(map["Raça"])] || "", etnia: map["Etnia"] || "", achou: !!nome && nome !== "---" };
  }

  var w = window.open("", "coletorRacaSisreg", "width=440,height=600,scrollbars=yes,resizable=yes");
  if (!w) { alert("O navegador bloqueou a janela do coletor. Permita pop-ups para o SISREG e clique de novo."); return; }
  w.document.open();
  w.document.write(
    '<!doctype html><html lang="pt-br"><head><meta charset="utf-8"><title>Coletor de raça — SISREG</title>'
    + '<style>body{font:13px Arial,sans-serif;color:#1e293b;margin:0;background:#f1f5f9}'
    + '.top{background:#1e4f8a;color:#fff;padding:10px 12px;font-weight:bold}'
    + '.bd{padding:12px}.mudo{font-size:12px;color:#475569;margin:0 0 4px}'
    + 'textarea{width:100%;box-sizing:border-box;font:12px monospace}'
    + 'button{padding:7px 12px;background:#1e4f8a;color:#fff;border:0;border-radius:5px;cursor:pointer;margin-top:6px}'
    + 'button.sec{background:#fff;color:#1e4f8a;border:1px solid #1e4f8a}'
    + '#tab{margin-top:8px;max-height:180px;overflow:auto;font-size:12px;background:#fff;border:1px solid #e2e8f0;border-radius:5px}'
    + '#tab>div{border-bottom:1px solid #eee;padding:3px 6px}.semcod{color:#b91c1c}</style></head><body>'
    + '<div class="top">Coletor de raça/cor — SISREG</div><div class="bd">'
    + '<p class="mudo">1) Cole os CNS/CPF que o APAC listou (um por linha):</p>'
    + '<textarea id="in" rows="5"></textarea>'
    + '<div><button id="go">Ler raças no SISREG</button> <span id="st" class="mudo"></span></div>'
    + '<div id="res" style="display:none">'
    + '<p class="mudo" style="margin-top:10px">2) Copie este resultado e cole no APAC:</p>'
    + '<textarea id="out" rows="4" readonly></textarea>'
    + '<div><button id="cp" class="sec">Copiar resultado</button> <span id="cpok" class="mudo" style="color:#047857"></span></div>'
    + '<div id="tab"></div></div>'
    + '</div></body></html>'
  );
  w.document.close();
  var $ = function (id) { return w.document.getElementById(id); };
  w.focus();

  $("go").onclick = async function () {
    var ids = ($("in").value.match(/\d{15}|\d{11}/g) || []); // 15 (CNS) antes de 11 (CPF): senão corta o CNS
    var vistos = {}, lista = [];
    ids.forEach(function (x) { if (!vistos[x]) { vistos[x] = 1; lista.push(x); } });
    if (!lista.length) { $("st").textContent = "nenhum CNS/CPF válido (11 ou 15 dígitos)"; return; }
    $("go").disabled = true;
    var out = [], tab = "";
    for (var i = 0; i < lista.length; i++) {
      $("st").textContent = "lendo " + (i + 1) + " de " + lista.length + "…";
      var f;
      try { f = await lerFicha(lista[i]); } catch (e) { f = { id: lista[i], nome: "", raca: "", raca_txt: "ERRO", etnia: "", achou: false }; }
      out.push({ id: f.id, raca: f.raca, raca_txt: f.raca_txt, etnia: f.etnia });
      tab += '<div>' + f.id + " · " + (f.nome || "<i>não encontrado</i>") + " · <b>" + (f.raca_txt || "—") + "</b>" + (f.raca ? "" : ' <span class="semcod">(sem código)</span>') + "</div>";
      if ($("tab")) $("tab").innerHTML = tab;
      await new Promise(function (r) { setTimeout(r, 250); });
    }
    $("out").value = JSON.stringify(out);
    $("res").style.display = "";
    var ok = out.filter(function (x) { return x.raca; }).length;
    $("st").textContent = "pronto: " + ok + " de " + lista.length + " com raça";
    $("go").disabled = false;
  };
  $("cp").onclick = function () {
    var ta = $("out"); ta.select();
    var done = function () { $("cpok").textContent = "copiado!"; };
    try { w.navigator.clipboard.writeText(ta.value).then(done, function () { w.document.execCommand("copy"); done(); }); }
    catch (e) { w.document.execCommand("copy"); done(); }
  };
})();
