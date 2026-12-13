# APAC · Central de Regulação de Três Lagoas

Transforma os agendamentos do SISREG em **Laudos APAC** (Laudo de Solicitação/Autorização), para o médico autorizador
conferir, autorizar e informar o número da APAC.

## Fluxo
1. **Robô** (1x por dia e no botão "Buscar no SISREG agora"): lê na API do SISREG (`marcacao-ambulatorial-ms-tres-lagoas`)
   os agendamentos dos procedimentos configurados em *Cadastros → Procedimentos que geram APAC*, a partir da data configurada,
   e cria/atualiza uma APAC por solicitação (código SISREG).
2. **Revisar** (operador): confere o laudo, corrige o que faltar (raça/cor, CNS do médico solicitante…) e envia ao médico.
   As correções ficam em `ajustes` e vencem o que vem do SISREG nas próximas leituras.
3. **Autorizar** (médico): autoriza (número digitado ou próximo da faixa cadastrada, com dígito verificador), nega ou devolve.
4. **Autorizadas**: imprime os laudos em PDF (formulário oficial preenchido) e baixa planilha.
5. **Encerrar e exportar**: data de saída (último procedimento realizado, lido do SISREG) + motivo de saída, e geração do
   arquivo texto no layout de exportação APAC/SIA (registros 01, 14, 13 e 06) por competência.

## APAC sem OCI e APAC de OCI
- **Sem OCI**: o procedimento agendado no SISREG é o principal (ex.: SADT por imagem do PATE, atributo 065, 5º dígito 7).
- **OCI**: o principal é o código do Grupo 09 (cadastro de OCIs); os agendamentos do SISREG viram secundários, com a
  consulta 03.01.01.007-2 (ou teleconsulta) + pelo menos um outro; dá para juntar vários agendamentos do mesmo paciente.

## Regras conferidas (LERNOTAS APAC até 04.04 e Manual PMAE)
5º dígito por tipo (7 = PMAE/PATE; 0 recusado), CPF obrigatório (atributo 058, exceto indígena; nunca CPF e CNS juntos),
raça/cor 99 recusada, validade a partir do 1º procedimento com 3 competências (atributo 054 excluído em 04/2026),
data de autorização ≤ início da validade, solicitação ≤ início, autorização ≥ solicitação, CNS do solicitante ≠ autorizador,
motivos de saída 1.1/1.2/1.4/1.5/4.x, caráter 01 eletivo, APAC única (tipo 3), sexo I aceito.

Agendamento cancelado no SISREG: a APAC não decidida vira "cancelada"; a já autorizada fica marcada "cancelado no SISREG".

## O que o SISREG não envia
- Raça/cor → padrão configurável (99 = sem informação), corrigível na revisão.
- CNS do profissional solicitante → cadastro de médicos (CRM → CNS), feito uma vez por médico.
- Código IBGE → buscado na API oficial do IBGE (cache na tabela `municipios_ibge`).

## Tecnologia
- Site: Vite + React (cores em hex e build es2019 por causa do Chrome 109 do Windows 7).
- API: uma função Node na Vercel (`server/index.ts`, rotas por `/api?r=<rota>`), empacotada por `build-api.mjs`
  (Build Output API v3, com o robô diário em `crons`).
- Banco: Neon (projeto "APAC SISREG"), esquema em `db/schema.sql`.
- PDF: `src/pdf.ts` preenche o formulário oficial enviado em *Cadastros → Modelo do laudo APAC* (pdf-lib, no navegador).

## Variáveis de ambiente (Vercel)
`DATABASE_URL`, `AUTH_SECRET`, `CRON_SECRET`, `SETUP_TOKEN` (código da 1ª instalação),
`SISREG_USUARIO`, `SISREG_SENHA` (mesma credencial da API do SISREG usada no portal da regulação).

## Raça/cor a partir do SISREG (coletor)
O SISREG tem a raça/cor mas não a envia pela API, e a página dele tem CSP `connect-src` que bloqueia
qualquer chamada ao sistema APAC. Por isso a raça é trazida por um **coletor** (bookmarklet, `coletor/coletor-raca.src.js`)
que roda dentro da sessão logada do SISREG: lê a ficha de cada paciente em `cgi-bin/cadweb50` (etapa DETALHAR),
extrai Raça/Etnia e devolve um JSON `[{id,raca,etnia}]`. O operador cola esse JSON na aba "Raça (SISREG)"
(`raca-gravar`), que mapeia o nome da raça para o código SIGTAP (BRANCA 01, PRETA 02, PARDA 03, AMARELA 04,
INDÍGENA 05) e grava em `ajustes.raca` de todas as APACs pendentes daquele CNS/CPF. Nenhuma chamada cruza as
origens: só entra e sai texto. Etnia de indígena fica como pendência (a APAC exige o código de 4 dígitos).
