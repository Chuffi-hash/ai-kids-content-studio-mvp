-- Add a durable idempotency key for pipeline jobs such as AI Director.
-- NULL values remain unrestricted so existing generation jobs are unaffected.
ALTER TABLE "GenerationJob"
  ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "GenerationJob_idempotencyKey_key"
  ON "GenerationJob"("idempotencyKey");
