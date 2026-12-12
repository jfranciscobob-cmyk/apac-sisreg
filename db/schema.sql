-- Sistema APAC a partir dos agendamentos do SISREG (Central de Regulação de Três Lagoas)

CREATE TABLE usuarios (
  id            bigserial PRIMARY KEY,
  email         text NOT NULL UNIQUE,
  nome          text NOT NULL,
  senha_hash    text NOT NULL,
  papel         text NOT NULL CHECK (papel IN ('admin','operador','medico')),
  cns           text,                -- CNS do profissional (médico autorizador)
  conselho      text,                -- ex.: CRM-MS 12345
  ativo         boolean NOT NULL DEFAULT true,
  trocar_senha  boolean NOT NULL DEFAULT true,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  ultimo_login  timestamptz
);

CREATE TABLE login_tentativas (
  id     bigserial PRIMARY KEY,
  chave  text NOT NULL,             -- e-mail ou IP
  ok     boolean NOT NULL,
  em     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_tentativas_chave_em ON login_tentativas (chave, em);

-- Procedimentos que geram laudo APAC (configurados pela Central)
CREATE TABLE procedimentos_apac (
  sigtap         varchar(10) PRIMARY KEY,
  nome           text NOT NULL,
  ativo          boolean NOT NULL DEFAULT true,
  quantidade     integer NOT NULL DEFAULT 1,
  servico        text,
  classificacao  text,
  observacao     text,
  criado_em      timestamptz NOT NULL DEFAULT now()
);

-- Médicos solicitantes: o SISREG traz CRM/CPF mas não o CNS do profissional
CREATE TABLE profissionais (
  id         bigserial PRIMARY KEY,
  crm        text,
  cpf        text,
  nome       text NOT NULL,
  cns        text,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX profissionais_crm ON profissionais (crm) WHERE crm IS NOT NULL;
CREATE UNIQUE INDEX profissionais_cpf ON profissionais (cpf) WHERE cpf IS NOT NULL;

CREATE TABLE configuracao (
  chave  text PRIMARY KEY,
  valor  jsonb NOT NULL
);
INSERT INTO configuracao VALUES
  ('orgao_emissor', '"M500830"'),
  ('data_inicial_busca', '"2026-11-01"'),
  ('validade_meses', '3'),
  ('raca_padrao', '"99"');

-- Faixa de numeração APAC recebida (o médico pode digitar ou usar o próximo da faixa)
CREATE TABLE faixas_apac (
  id        bigserial PRIMARY KEY,
  descricao text,
  inicio    bigint NOT NULL,       -- 12 primeiros dígitos (sem o DV)
  fim       bigint NOT NULL,
  proximo   bigint NOT NULL,
  ativa     boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE apacs (
  id                  bigserial PRIMARY KEY,
  codigo_solicitacao  text NOT NULL UNIQUE,
  status              text NOT NULL DEFAULT 'a_revisar'
                       CHECK (status IN ('a_revisar','pronta','autorizada','negada','cancelada')),
  sisreg              jsonb NOT NULL,             -- dados lidos do SISREG (atualizados pelo robô)
  ajustes             jsonb NOT NULL DEFAULT '{}', -- correções feitas na tela (vencem o SISREG)
  paciente_nome       text,
  paciente_cns        text,
  procedimento        text,                       -- SIGTAP principal
  data_marcacao       date,
  executante          text,
  situacao_sisreg     text,
  cancelada_sisreg    boolean NOT NULL DEFAULT false,
  numero_apac         text UNIQUE,
  autorizador_id      bigint REFERENCES usuarios(id),
  autorizador_nome    text,
  autorizador_cns     text,
  orgao_emissor       text,
  data_autorizacao    date,
  validade_inicio     date,
  validade_fim        date,
  motivo_negativa     text,
  criado_em           timestamptz NOT NULL DEFAULT now(),
  atualizado_em       timestamptz NOT NULL DEFAULT now(),
  sisreg_lido_em      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX apacs_status ON apacs (status, data_marcacao);
CREATE INDEX apacs_nome ON apacs (paciente_nome);

CREATE TABLE eventos (
  id         bigserial PRIMARY KEY,
  apac_id    bigint REFERENCES apacs(id),
  usuario_id bigint REFERENCES usuarios(id),
  acao       text NOT NULL,
  detalhe    jsonb,
  em         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX eventos_apac ON eventos (apac_id, em);

CREATE TABLE buscas_sisreg (
  id           bigserial PRIMARY KEY,
  inicio       timestamptz NOT NULL DEFAULT now(),
  fim          timestamptz,
  origem       text,
  usuario_id   bigint,
  lidos        integer,
  novas        integer,
  atualizadas  integer,
  canceladas   integer,
  erro         text
);


CREATE TABLE municipios_ibge (codigo char(7) PRIMARY KEY, nome_busca text NOT NULL, uf char(2) NOT NULL);
CREATE INDEX municipios_uf ON municipios_ibge (uf);

CREATE TABLE arquivos (nome text PRIMARY KEY, conteudo_b64 text NOT NULL, enviado_em timestamptz NOT NULL DEFAULT now(), enviado_por bigint REFERENCES usuarios(id));
