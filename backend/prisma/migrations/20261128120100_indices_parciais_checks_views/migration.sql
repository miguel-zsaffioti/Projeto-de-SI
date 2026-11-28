-- Regras do banco que o schema.prisma não consegue expressar.
-- Origem: database/schema.sql (schema de referência). Com esta migration, o banco criado
-- pelo Prisma fica igual ao de referência: índices únicos parciais, CHECKs e views.

-- -----------------------------------------------------------------------------
-- Índices únicos parciais
-- -----------------------------------------------------------------------------

-- Só um contato principal por canal em cada estabelecimento.
CREATE UNIQUE INDEX "uq_contato_principal_por_canal"
    ON "contato_estabelecimento" ("estabelecimento_id", "canal")
    WHERE "principal" = TRUE;

-- Só um conjunto de parâmetros de cálculo ativo por vez (UC10 / RN20).
CREATE UNIQUE INDEX "uq_um_conjunto_parametros_ativo"
    ON "conjunto_parametros_calculo" ("ativo")
    WHERE "ativo" = TRUE;

-- -----------------------------------------------------------------------------
-- CHECKs
-- -----------------------------------------------------------------------------

ALTER TABLE "estabelecimento"
    ADD CONSTRAINT "ck_estabelecimento_total_uh" CHECK ("total_uh" >= 0),
    ADD CONSTRAINT "ck_estabelecimento_leitos" CHECK (
        ("leitos_min_por_uh" IS NULL AND "leitos_max_por_uh" IS NULL)
        OR ("leitos_min_por_uh" >= 0 AND "leitos_max_por_uh" >= "leitos_min_por_uh")
    );

ALTER TABLE "inventario_rhc"
    ADD CONSTRAINT "ck_rhc_total_uh" CHECK ("total_uh" >= 0),
    ADD CONSTRAINT "ck_rhc_leitos" CHECK ("leitos_min_por_uh" >= 0 AND "leitos_max_por_uh" >= "leitos_min_por_uh");

ALTER TABLE "pesquisa"
    ADD CONSTRAINT "ck_pesquisa_prazo" CHECK ("prazo_resposta" > "aberta_em"),
    ADD CONSTRAINT "ck_pesquisa_encerramento" CHECK ("status" <> 'ENCERRADA' OR "encerrada_em" IS NOT NULL);

ALTER TABLE "periodo_referencia"
    ADD CONSTRAINT "ck_periodo_datas" CHECK ("data_fim" >= "data_inicio");

ALTER TABLE "pesquisa_periodo"
    ADD CONSTRAINT "ck_pesquisa_periodo_ordem" CHECK ("ordem_exibicao" > 0);

-- WhatsApp nunca é enviado pelo sistema: só fica PREPARADO (RN04).
ALTER TABLE "tentativa_envio"
    ADD CONSTRAINT "ck_tentativa_whatsapp" CHECK ("canal" <> 'WHATSAPP' OR "status" = 'PREPARADO');

ALTER TABLE "resposta_pesquisa"
    ADD CONSTRAINT "ck_resposta_email_boletim" CHECK ("preferencia_boletim" <> 'EMAIL' OR "email_confirmacao" IS NOT NULL);

ALTER TABLE "resposta_ocupacao"
    ADD CONSTRAINT "ck_taxa_ocupacao" CHECK ("taxa_ocupacao" IS NULL OR "taxa_ocupacao" BETWEEN 0 AND 100);

ALTER TABLE "historico_resposta"
    ADD CONSTRAINT "ck_historico_autor" CHECK (
        ("tipo_autor" = 'ESTABELECIMENTO' AND "administrador_id" IS NULL)
        OR ("tipo_autor" = 'ADMINISTRADOR' AND "administrador_id" IS NOT NULL)
    );

ALTER TABLE "conjunto_parametros_calculo"
    ADD CONSTRAINT "ck_percentual_day_use" CHECK ("percentual_day_use" >= 0 AND "percentual_day_use" < 100);

ALTER TABLE "parametro_diaria_media"
    ADD CONSTRAINT "ck_valor_diaria_media" CHECK ("valor_diaria_media" >= 0);

ALTER TABLE "importacao_historica"
    ADD CONSTRAINT "ck_importacao_data" CHECK ("status" <> 'IMPORTADA' OR "importada_em" IS NOT NULL);

-- -----------------------------------------------------------------------------
-- Views de apoio
-- -----------------------------------------------------------------------------

-- Acompanhamento de respondentes e pendentes por pesquisa (UC06).
CREATE VIEW "vw_acompanhamento_pesquisa" AS
SELECT
    p.id AS pesquisa_id,
    p.tipo AS tipo_pesquisa,
    p.status AS status_pesquisa,
    e.id AS estabelecimento_id,
    e.codigo_interno,
    e.nome_fantasia,
    cp.status AS status_convite,
    cp.ultimo_envio_em,
    rp.id AS resposta_id,
    rp.enviada_em AS respondida_em
FROM convite_pesquisa cp
JOIN pesquisa p ON p.id = cp.pesquisa_id
JOIN estabelecimento e ON e.id = cp.estabelecimento_id
LEFT JOIN resposta_pesquisa rp ON rp.convite_id = cp.id;

-- Indicadores agregados (calculados e importados) para exportação ao Power BI (UC12).
-- Só resultados agregados: nenhuma resposta individual sai por aqui (RNF03 / RN22).
CREATE VIEW "vw_indicadores_exportacao" AS
SELECT
    pr.id AS periodo_id,
    pr.nome AS periodo_nome,
    pr.data_inicio,
    pr.data_fim,
    'CALCULADO'::VARCHAR(20) AS origem,
    ec.id AS registro_origem_id,
    ec.calculado_em AS registrado_em,
    ic.codigo_indicador,
    ic.chave_dimensao,
    ic.valor,
    ic.unidade
FROM indicador_calculado ic
JOIN execucao_calculo ec ON ec.id = ic.execucao_calculo_id
JOIN pesquisa_periodo pp ON pp.pesquisa_id = ec.pesquisa_id AND pp.periodo_id = ec.periodo_id
JOIN periodo_referencia pr ON pr.id = pp.periodo_id
WHERE ec.status = 'CONCLUIDO'
UNION ALL
SELECT
    pr.id AS periodo_id,
    pr.nome AS periodo_nome,
    pr.data_inicio,
    pr.data_fim,
    'IMPORTADO'::VARCHAR(20) AS origem,
    ih.id AS registro_origem_id,
    imp.importada_em AS registrado_em,
    ih.codigo_indicador,
    ih.chave_dimensao,
    ih.valor,
    ih.unidade
FROM indicador_historico ih
JOIN importacao_historica imp ON imp.id = ih.importacao_id
JOIN periodo_referencia pr ON pr.id = ih.periodo_id
WHERE imp.status = 'IMPORTADA';
