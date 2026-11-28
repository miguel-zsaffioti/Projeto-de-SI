-- CreateEnum
CREATE TYPE "tipo_pesquisa" AS ENUM ('CONSOLIDADA', 'EXPECTATIVA');

-- CreateEnum
CREATE TYPE "status_pesquisa" AS ENUM ('ABERTA', 'ENCERRADA', 'CANCELADA');

-- CreateEnum
CREATE TYPE "tipo_dado_periodo" AS ENUM ('REALIZADO', 'ESPERADO');

-- CreateEnum
CREATE TYPE "tipo_hospedagem" AS ENUM ('HOTEL', 'RESORT', 'POUSADA', 'FLAT', 'HOSTEL', 'OUTRO');

-- CreateEnum
CREATE TYPE "canal_contato" AS ENUM ('EMAIL', 'WHATSAPP', 'OUTRO');

-- CreateEnum
CREATE TYPE "status_convite" AS ENUM ('PENDENTE', 'ENVIADO', 'RESPONDIDO');

-- CreateEnum
CREATE TYPE "canal_envio" AS ENUM ('EMAIL', 'WHATSAPP');

-- CreateEnum
CREATE TYPE "status_envio" AS ENUM ('PREPARADO', 'ENVIADO', 'FALHOU');

-- CreateEnum
CREATE TYPE "preferencia_boletim" AS ENUM ('NAO_QUERO', 'WHATSAPP', 'EMAIL', 'OUTRO');

-- CreateEnum
CREATE TYPE "tipo_autor_alteracao" AS ENUM ('ESTABELECIMENTO', 'ADMINISTRADOR');

-- CreateEnum
CREATE TYPE "metodo_diaria" AS ENUM ('ARITMETICA', 'PONDERADA');

-- CreateEnum
CREATE TYPE "categoria_diaria" AS ENUM ('HOTEL', 'RESORT', 'POUSADA', 'GERAL');

-- CreateEnum
CREATE TYPE "status_calculo" AS ENUM ('EM_EXECUCAO', 'CONCLUIDO', 'FALHOU');

-- CreateEnum
CREATE TYPE "status_importacao" AS ENUM ('PREVIA', 'IMPORTADA', 'FALHOU');

-- CreateTable
CREATE TABLE "administrador" (
    "id" BIGSERIAL NOT NULL,
    "nome" VARCHAR(150) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "senha_hash" TEXT NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "administrador_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "estabelecimento" (
    "id" BIGSERIAL NOT NULL,
    "codigo_interno" VARCHAR(80) NOT NULL,
    "nome_fantasia" VARCHAR(200) NOT NULL,
    "tipo_hospedagem" "tipo_hospedagem" NOT NULL,
    "total_uh" INTEGER NOT NULL,
    "leitos_min_por_uh" DECIMAL(7,2),
    "leitos_max_por_uh" DECIMAL(7,2),
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "atualizado_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "estabelecimento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contato_estabelecimento" (
    "id" BIGSERIAL NOT NULL,
    "estabelecimento_id" BIGINT NOT NULL,
    "canal" "canal_contato" NOT NULL,
    "valor" VARCHAR(254) NOT NULL,
    "principal" BOOLEAN NOT NULL DEFAULT false,
    "criado_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contato_estabelecimento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventario_rhc" (
    "id" BIGSERIAL NOT NULL,
    "total_uh" INTEGER NOT NULL,
    "leitos_min_por_uh" DECIMAL(7,2) NOT NULL,
    "leitos_max_por_uh" DECIMAL(7,2) NOT NULL,
    "atualizado_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventario_rhc_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pesquisa" (
    "id" BIGSERIAL NOT NULL,
    "tipo" "tipo_pesquisa" NOT NULL,
    "status" "status_pesquisa" NOT NULL DEFAULT 'ABERTA',
    "criada_por" BIGINT NOT NULL,
    "aberta_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "prazo_resposta" TIMESTAMPTZ NOT NULL,
    "encerrada_em" TIMESTAMPTZ,
    "criada_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pesquisa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "periodo_referencia" (
    "id" BIGSERIAL NOT NULL,
    "nome" VARCHAR(160) NOT NULL,
    "data_inicio" DATE NOT NULL,
    "data_fim" DATE NOT NULL,
    "tipo_dado" "tipo_dado_periodo" NOT NULL,

    CONSTRAINT "periodo_referencia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pesquisa_periodo" (
    "pesquisa_id" BIGINT NOT NULL,
    "periodo_id" BIGINT NOT NULL,
    "ordem_exibicao" INTEGER NOT NULL,

    CONSTRAINT "pesquisa_periodo_pkey" PRIMARY KEY ("pesquisa_id","periodo_id")
);

-- CreateTable
CREATE TABLE "convite_pesquisa" (
    "id" BIGSERIAL NOT NULL,
    "pesquisa_id" BIGINT NOT NULL,
    "estabelecimento_id" BIGINT NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "status" "status_convite" NOT NULL DEFAULT 'PENDENTE',
    "criado_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultimo_envio_em" TIMESTAMPTZ,

    CONSTRAINT "convite_pesquisa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tentativa_envio" (
    "id" BIGSERIAL NOT NULL,
    "convite_id" BIGINT NOT NULL,
    "canal" "canal_envio" NOT NULL,
    "status" "status_envio" NOT NULL,
    "iniciado_por" BIGINT,
    "tentado_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "mensagem_erro" TEXT,
    "identificador_provedor" VARCHAR(200),

    CONSTRAINT "tentativa_envio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resposta_pesquisa" (
    "id" BIGSERIAL NOT NULL,
    "pesquisa_id" BIGINT NOT NULL,
    "estabelecimento_id" BIGINT NOT NULL,
    "convite_id" BIGINT NOT NULL,
    "enviada_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizada_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "preferencia_boletim" "preferencia_boletim" NOT NULL,
    "email_confirmacao" VARCHAR(254),

    CONSTRAINT "resposta_pesquisa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resposta_ocupacao" (
    "resposta_id" BIGINT NOT NULL,
    "pesquisa_id" BIGINT NOT NULL,
    "periodo_id" BIGINT NOT NULL,
    "taxa_ocupacao" DECIMAL(5,2),

    CONSTRAINT "resposta_ocupacao_pkey" PRIMARY KEY ("resposta_id","periodo_id")
);

-- CreateTable
CREATE TABLE "historico_resposta" (
    "id" BIGSERIAL NOT NULL,
    "resposta_id" BIGINT NOT NULL,
    "periodo_id" BIGINT,
    "campo_alterado" VARCHAR(100) NOT NULL,
    "valor_anterior" TEXT,
    "valor_novo" TEXT,
    "tipo_autor" "tipo_autor_alteracao" NOT NULL,
    "administrador_id" BIGINT,
    "alterado_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "historico_resposta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conjunto_parametros_calculo" (
    "id" BIGSERIAL NOT NULL,
    "percentual_day_use" DECIMAL(5,2) NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT false,
    "criado_por" BIGINT NOT NULL,
    "criado_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "observacao" TEXT,

    CONSTRAINT "conjunto_parametros_calculo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parametro_diaria_media" (
    "conjunto_parametros_id" BIGINT NOT NULL,
    "categoria" "categoria_diaria" NOT NULL,
    "metodo" "metodo_diaria" NOT NULL,
    "valor_diaria_media" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "parametro_diaria_media_pkey" PRIMARY KEY ("conjunto_parametros_id","categoria","metodo")
);

-- CreateTable
CREATE TABLE "execucao_calculo" (
    "id" BIGSERIAL NOT NULL,
    "pesquisa_id" BIGINT NOT NULL,
    "periodo_id" BIGINT NOT NULL,
    "conjunto_parametros_id" BIGINT NOT NULL,
    "executado_por" BIGINT NOT NULL,
    "status" "status_calculo" NOT NULL DEFAULT 'EM_EXECUCAO',
    "calculado_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "mensagem_erro" TEXT,

    CONSTRAINT "execucao_calculo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "indicador_calculado" (
    "id" BIGSERIAL NOT NULL,
    "execucao_calculo_id" BIGINT NOT NULL,
    "codigo_indicador" VARCHAR(100) NOT NULL,
    "chave_dimensao" VARCHAR(100) NOT NULL DEFAULT 'TOTAL',
    "valor" DECIMAL(20,6) NOT NULL,
    "unidade" VARCHAR(40) NOT NULL,

    CONSTRAINT "indicador_calculado_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "importacao_historica" (
    "id" BIGSERIAL NOT NULL,
    "administrador_id" BIGINT NOT NULL,
    "nome_arquivo" VARCHAR(255) NOT NULL,
    "hash_arquivo_sha256" CHAR(64),
    "status" "status_importacao" NOT NULL DEFAULT 'PREVIA',
    "enviada_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "importada_em" TIMESTAMPTZ,
    "detalhes" JSONB,

    CONSTRAINT "importacao_historica_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "indicador_historico" (
    "id" BIGSERIAL NOT NULL,
    "importacao_id" BIGINT NOT NULL,
    "periodo_id" BIGINT NOT NULL,
    "codigo_indicador" VARCHAR(100) NOT NULL,
    "chave_dimensao" VARCHAR(100) NOT NULL DEFAULT 'TOTAL',
    "valor" DECIMAL(20,6) NOT NULL,
    "unidade" VARCHAR(40) NOT NULL,

    CONSTRAINT "indicador_historico_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "administrador_email_key" ON "administrador"("email");

-- CreateIndex
CREATE UNIQUE INDEX "estabelecimento_codigo_interno_key" ON "estabelecimento"("codigo_interno");

-- CreateIndex
CREATE UNIQUE INDEX "contato_estabelecimento_estabelecimento_id_canal_valor_key" ON "contato_estabelecimento"("estabelecimento_id", "canal", "valor");

-- CreateIndex
CREATE INDEX "ix_pesquisa_status_prazo" ON "pesquisa"("status", "prazo_resposta");

-- CreateIndex
CREATE UNIQUE INDEX "periodo_referencia_nome_data_inicio_data_fim_tipo_dado_key" ON "periodo_referencia"("nome", "data_inicio", "data_fim", "tipo_dado");

-- CreateIndex
CREATE UNIQUE INDEX "pesquisa_periodo_pesquisa_id_ordem_exibicao_key" ON "pesquisa_periodo"("pesquisa_id", "ordem_exibicao");

-- CreateIndex
CREATE UNIQUE INDEX "convite_pesquisa_token_hash_key" ON "convite_pesquisa"("token_hash");

-- CreateIndex
CREATE INDEX "ix_convite_pesquisa_status" ON "convite_pesquisa"("pesquisa_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "convite_pesquisa_pesquisa_id_estabelecimento_id_key" ON "convite_pesquisa"("pesquisa_id", "estabelecimento_id");

-- CreateIndex
CREATE INDEX "ix_tentativa_envio_convite" ON "tentativa_envio"("convite_id", "tentado_em" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "resposta_pesquisa_convite_id_key" ON "resposta_pesquisa"("convite_id");

-- CreateIndex
CREATE INDEX "ix_resposta_pesquisa_enviada" ON "resposta_pesquisa"("pesquisa_id", "enviada_em");

-- CreateIndex
CREATE UNIQUE INDEX "resposta_pesquisa_pesquisa_id_estabelecimento_id_key" ON "resposta_pesquisa"("pesquisa_id", "estabelecimento_id");

-- CreateIndex
CREATE INDEX "ix_historico_resposta_data" ON "historico_resposta"("resposta_id", "alterado_em" DESC);

-- CreateIndex
CREATE INDEX "ix_execucao_calculo_periodo" ON "execucao_calculo"("pesquisa_id", "periodo_id", "calculado_em" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "indicador_calculado_execucao_calculo_id_codigo_indicador_ch_key" ON "indicador_calculado"("execucao_calculo_id", "codigo_indicador", "chave_dimensao");

-- CreateIndex
CREATE INDEX "ix_indicador_historico_periodo" ON "indicador_historico"("periodo_id", "codigo_indicador");

-- CreateIndex
CREATE UNIQUE INDEX "indicador_historico_importacao_id_periodo_id_codigo_indicad_key" ON "indicador_historico"("importacao_id", "periodo_id", "codigo_indicador", "chave_dimensao");

-- AddForeignKey
ALTER TABLE "contato_estabelecimento" ADD CONSTRAINT "contato_estabelecimento_estabelecimento_id_fkey" FOREIGN KEY ("estabelecimento_id") REFERENCES "estabelecimento"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pesquisa" ADD CONSTRAINT "pesquisa_criada_por_fkey" FOREIGN KEY ("criada_por") REFERENCES "administrador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pesquisa_periodo" ADD CONSTRAINT "pesquisa_periodo_pesquisa_id_fkey" FOREIGN KEY ("pesquisa_id") REFERENCES "pesquisa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pesquisa_periodo" ADD CONSTRAINT "pesquisa_periodo_periodo_id_fkey" FOREIGN KEY ("periodo_id") REFERENCES "periodo_referencia"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "convite_pesquisa" ADD CONSTRAINT "convite_pesquisa_pesquisa_id_fkey" FOREIGN KEY ("pesquisa_id") REFERENCES "pesquisa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "convite_pesquisa" ADD CONSTRAINT "convite_pesquisa_estabelecimento_id_fkey" FOREIGN KEY ("estabelecimento_id") REFERENCES "estabelecimento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tentativa_envio" ADD CONSTRAINT "tentativa_envio_convite_id_fkey" FOREIGN KEY ("convite_id") REFERENCES "convite_pesquisa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tentativa_envio" ADD CONSTRAINT "tentativa_envio_iniciado_por_fkey" FOREIGN KEY ("iniciado_por") REFERENCES "administrador"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resposta_pesquisa" ADD CONSTRAINT "resposta_pesquisa_convite_id_fkey" FOREIGN KEY ("convite_id") REFERENCES "convite_pesquisa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resposta_ocupacao" ADD CONSTRAINT "resposta_ocupacao_resposta_id_fkey" FOREIGN KEY ("resposta_id") REFERENCES "resposta_pesquisa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resposta_ocupacao" ADD CONSTRAINT "resposta_ocupacao_pesquisa_id_periodo_id_fkey" FOREIGN KEY ("pesquisa_id", "periodo_id") REFERENCES "pesquisa_periodo"("pesquisa_id", "periodo_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historico_resposta" ADD CONSTRAINT "historico_resposta_resposta_id_fkey" FOREIGN KEY ("resposta_id") REFERENCES "resposta_pesquisa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historico_resposta" ADD CONSTRAINT "historico_resposta_administrador_id_fkey" FOREIGN KEY ("administrador_id") REFERENCES "administrador"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historico_resposta" ADD CONSTRAINT "historico_resposta_resposta_id_periodo_id_fkey" FOREIGN KEY ("resposta_id", "periodo_id") REFERENCES "resposta_ocupacao"("resposta_id", "periodo_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conjunto_parametros_calculo" ADD CONSTRAINT "conjunto_parametros_calculo_criado_por_fkey" FOREIGN KEY ("criado_por") REFERENCES "administrador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parametro_diaria_media" ADD CONSTRAINT "parametro_diaria_media_conjunto_parametros_id_fkey" FOREIGN KEY ("conjunto_parametros_id") REFERENCES "conjunto_parametros_calculo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "execucao_calculo" ADD CONSTRAINT "execucao_calculo_pesquisa_id_periodo_id_fkey" FOREIGN KEY ("pesquisa_id", "periodo_id") REFERENCES "pesquisa_periodo"("pesquisa_id", "periodo_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "execucao_calculo" ADD CONSTRAINT "execucao_calculo_conjunto_parametros_id_fkey" FOREIGN KEY ("conjunto_parametros_id") REFERENCES "conjunto_parametros_calculo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "execucao_calculo" ADD CONSTRAINT "execucao_calculo_executado_por_fkey" FOREIGN KEY ("executado_por") REFERENCES "administrador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "indicador_calculado" ADD CONSTRAINT "indicador_calculado_execucao_calculo_id_fkey" FOREIGN KEY ("execucao_calculo_id") REFERENCES "execucao_calculo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "importacao_historica" ADD CONSTRAINT "importacao_historica_administrador_id_fkey" FOREIGN KEY ("administrador_id") REFERENCES "administrador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "indicador_historico" ADD CONSTRAINT "indicador_historico_importacao_id_fkey" FOREIGN KEY ("importacao_id") REFERENCES "importacao_historica"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "indicador_historico" ADD CONSTRAINT "indicador_historico_periodo_id_fkey" FOREIGN KEY ("periodo_id") REFERENCES "periodo_referencia"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

