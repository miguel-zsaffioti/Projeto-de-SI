-- Diária média própria de cada período (na planilha do OTO, cada período tem a sua).
-- AlterTable
ALTER TABLE "execucao_calculo" ADD COLUMN     "diarias_medias_usadas" JSONB;

-- CreateTable
CREATE TABLE "diaria_media_periodo" (
    "periodo_id" BIGINT NOT NULL,
    "categoria" "categoria_diaria" NOT NULL,
    "metodo" "metodo_diaria" NOT NULL,
    "valor_diaria_media" DECIMAL(12,2) NOT NULL,
    "atualizado_por" BIGINT NOT NULL,
    "atualizado_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "diaria_media_periodo_pkey" PRIMARY KEY ("periodo_id","categoria","metodo")
);

-- AddForeignKey
ALTER TABLE "diaria_media_periodo" ADD CONSTRAINT "diaria_media_periodo_periodo_id_fkey" FOREIGN KEY ("periodo_id") REFERENCES "periodo_referencia"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diaria_media_periodo" ADD CONSTRAINT "diaria_media_periodo_atualizado_por_fkey" FOREIGN KEY ("atualizado_por") REFERENCES "administrador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "diaria_media_periodo"
    ADD CONSTRAINT "ck_diaria_media_periodo_valor" CHECK ("valor_diaria_media" >= 0);
