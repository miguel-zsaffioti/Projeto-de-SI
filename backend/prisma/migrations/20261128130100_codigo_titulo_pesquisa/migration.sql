-- Número e título da pesquisa, como nos formulários do OTO ("001/26 - PESQUISA TO CONSOLIDADA DEZEMBRO...").
ALTER TABLE "pesquisa" ADD COLUMN "codigo" VARCHAR(20), ADD COLUMN "titulo" VARCHAR(200);

-- Pesquisas já existentes: numeradas pela ordem de abertura dentro de cada ano.
UPDATE "pesquisa" p
   SET "codigo" = lpad(n.seq::text, 3, '0') || '/' || to_char(p."aberta_em" AT TIME ZONE 'America/Sao_Paulo', 'YY'),
       "titulo" = 'PESQUISA TAXA DE OCUPAÇÃO - ' || p."tipo"::text
  FROM (
    SELECT id, row_number() OVER (
             PARTITION BY to_char("aberta_em" AT TIME ZONE 'America/Sao_Paulo', 'YY')
             ORDER BY "aberta_em", id
           ) AS seq
      FROM "pesquisa"
  ) n
 WHERE n.id = p.id;

ALTER TABLE "pesquisa" ALTER COLUMN "codigo" SET NOT NULL, ALTER COLUMN "titulo" SET NOT NULL;

CREATE UNIQUE INDEX "pesquisa_codigo_key" ON "pesquisa"("codigo");
