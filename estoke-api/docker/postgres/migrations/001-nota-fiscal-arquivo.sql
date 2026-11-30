-- =====================================================================
-- 001 - Guarda o PDF original da nota fiscal no bucket (Cloudflare R2)
--
-- O 01-schema.sql só roda na PRIMEIRA subida do volume, então banco que já
-- existe precisa desta migração. Rodar com:
--
--   docker compose exec -T db psql -U estoke -d estoke \
--     < docker/postgres/migrations/001-nota-fiscal-arquivo.sql
--
-- É idempotente: rodar duas vezes não quebra nada.
-- =====================================================================

ALTER TABLE NOTA_FISCAL
    ADD COLUMN IF NOT EXISTS ARQUIVO_CHAVE   TEXT,
    ADD COLUMN IF NOT EXISTS ARQUIVO_NOME    VARCHAR(255),
    ADD COLUMN IF NOT EXISTS ARQUIVO_TAMANHO INTEGER,
    ADD COLUMN IF NOT EXISTS ARQUIVO_HASH    CHAR(64);

COMMENT ON COLUMN NOTA_FISCAL.ARQUIVO_CHAVE
    IS 'Chave do objeto no bucket. Nulo quando a nota foi cadastrada sem PDF.';
COMMENT ON COLUMN NOTA_FISCAL.ARQUIVO_HASH
    IS 'SHA-256 do PDF, para conferir integridade e identificar reenvio.';
