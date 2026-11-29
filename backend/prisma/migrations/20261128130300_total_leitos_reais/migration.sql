-- Leitos reais do inventário (coluna LEITOS da aba MH da planilha do OTO).
-- AlterTable
ALTER TABLE "estabelecimento" ADD COLUMN     "total_leitos" INTEGER;

-- AlterTable
ALTER TABLE "inventario_rhc" ADD COLUMN     "total_leitos" INTEGER;

ALTER TABLE "estabelecimento"
    ADD CONSTRAINT "ck_estabelecimento_total_leitos" CHECK ("total_leitos" >= 0);

ALTER TABLE "inventario_rhc"
    ADD CONSTRAINT "ck_rhc_total_leitos" CHECK ("total_leitos" >= 0);
