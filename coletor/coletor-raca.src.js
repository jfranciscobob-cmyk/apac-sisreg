// Coletor de raça/cor do SISREG — roda DENTRO da página do SISREG (bookmarklet).
// O SISREG bloqueia (CSP connect-src) qualquer chamada ao sistema APAC, então este coletor
// não fala com o APAC: lê as raças e devolve um texto que o operador cola no APAC.
(function () {
  if (window.__coletorRaca) { window.__coletorRaca.focus(); return; }
  var norm = function (s) { return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim(); };
  var R = { BRANCA: "01", PRETA: "02", PARDA: "03", AMARELA: "04", INDIGENA: "05" };

  async function lerFicha(id) {
    var body = new URLSearchParams({ nu_cns: id, etapa: "DETALHAR", standalone: "1", nome_paciente: "", nome_mae: "", dt_nascimento: "", uf_nasc: "", mun_nasc: "", uf_res: "", mun_res: "", sexo: "", url: "" });
    var t = await fetch("/cgi-bin/cadweb50", { method: "POST", credentials: "include", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: body }).then(function (r) { return r.text(); });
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

  // painel
  var p = document.createElement("div");
  window.__coletorRaca = p;
  p.setAttribute("style", "position:fixed;top:12px;right:12px;width:360px;z-index:2147483647;background:#fff;border:2px solid #1e4f8a;border-radius:8px;font:13px Arial,sans-serif;color:#1e293b;box-shadow:0 4px 18px #0005");
  p.innerHTML =
    '<div style="background:#1e4f8a;color:#fff;padding:7px 10px;border-radius:5px 5px 0 0;font-weight:bold">Coletor de raça/cor — SISREG'
    + '<span id="cr_x" style="float:right;cursor:pointer">✕</span></div>'
    + '<div style="padding:10px">'
    + '<div style="font-size:12px;color:#475569;margin-bottom:4px">1) Cole os CNS/CPF que o sistema APAC listou (um por linha):</div>'
    + '<textarea id="cr_in" style="width:100%;height:70px;font:12px monospace"></textarea>'
    + '<button id="cr_go" style="margin-top:6px;padding:6px 12px;background:#1e4f8a;color:#fff;border:0;border-radius:5px;cursor:pointer">Ler raças no SISREG</button>'
    + ' <span id="cr_st" style="font-size:12px;color:#475569"></span>'
    + '<div id="cr_res" style="display:none;margin-top:8px">'
    + '<div style="font-size:12px;color:#475569;margin-bottom:4px">2) Copie este resultado e cole no sistema APAC:</div>'
    + '<textarea id="cr_out" style="width:100%;height:90px;font:11px monospace" readonly></textarea>'
    + '<button id="cr_cp" style="margin-top:4px;padding:6px 12px;border:1px solid #1e4f8a;background:#fff;color:#1e4f8a;border-radius:5px;cursor:pointer">Copiar resultado</button>'
    + ' <span id="cr_cpok" style="font-size:12px;color:#047857"></span>'
    + '<div id="cr_tab" style="margin-top:6px;max-height:150px;overflow:auto;font-size:12px"></div>'
    + '</div></div>';
  document.body.appendChild(p);
  var $ = function (id) { return p.querySelector("#" + id); };
  p.focus = function () { $("cr_in").focus(); };
  $("cr_x").onclick = function () { p.remove(); window.__coletorRaca = null; };

  $("cr_go").onclick = async function () {
    var ids = ($("cr_in").value.match(/\d{11}|\d{15}/g) || []);
    var vistos = {}, lista = [];
    ids.forEach(function (x) { if (!vistos[x]) { vistos[x] = 1; lista.push(x); } });
    if (!lista.length) { $("cr_st").textContent = "nenhum CNS/CPF válido (11 ou 15 dígitos)"; return; }
    $("cr_go").disabled = true;
    var out = [], tab = "";
    for (var i = 0; i < lista.length; i++) {
      $("cr_st").textContent = "lendo " + (i + 1) + " de " + lista.length + "…";
      var f;
      try { f = await lerFicha(lista[i]); } catch (e) { f = { id: lista[i], nome: "", raca: "", raca_txt: "ERRO", etnia: "", achou: false }; }
      out.push({ id: f.id, raca: f.raca, raca_txt: f.raca_txt, etnia: f.etnia });
      tab += '<div style="border-bottom:1px solid #eee;padding:2px 0">' + f.id + " · " + (f.nome || "<i>não encontrado</i>") + " · <b>" + (f.raca_txt || "—") + "</b>" + (f.raca ? "" : ' <span style="color:#b91c1c">(sem código)</span>') + "</div>";
      await new Promise(function (r) { setTimeout(r, 250); });
    }
    $("cr_out").value = JSON.stringify(out);
    $("cr_tab").innerHTML = tab;
    $("cr_res").style.display = "";
    var ok = out.filter(function (x) { return x.raca; }).length;
    $("cr_st").textContent = "pronto: " + ok + " de " + lista.length + " com raça";
    $("cr_go").disabled = false;
  };
  $("cr_cp").onclick = function () {
    var ta = $("cr_out"); ta.select();
    var done = function () { $("cr_cpok").textContent = "copiado!"; };
    if (navigator.clipboard) navigator.clipboard.writeText(ta.value).then(done, function () { document.execCommand("copy"); done(); });
    else { document.execCommand("copy"); done(); }
  };
  $("cr_in").focus();
})();
