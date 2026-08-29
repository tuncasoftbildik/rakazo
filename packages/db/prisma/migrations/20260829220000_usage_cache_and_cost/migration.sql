-- Carry cache reads and the provider-computed cost into usage records.
-- inputTokens already excludes cached tokens, so without cacheReadTokens the
-- cheap 10x-discounted tokens are invisible and spend cannot be reconciled.
ALTER TABLE "usage_records" ADD COLUMN "cacheReadTokens" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "usage_records" ADD COLUMN "cacheWriteTokens" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "usage_records" ADD COLUMN "costUsd" DOUBLE PRECISION NOT NULL DEFAULT 0;
