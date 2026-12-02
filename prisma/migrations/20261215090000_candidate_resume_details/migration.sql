-- T38: keep the rest of what a resume says on the candidate. Safe to run twice (IF NOT EXISTS), so it can be applied by hand and recorded later.
ALTER TABLE "Candidate" ADD COLUMN IF NOT EXISTS "currentTitle" TEXT;
ALTER TABLE "Candidate" ADD COLUMN IF NOT EXISTS "summary" TEXT;
ALTER TABLE "Candidate" ADD COLUMN IF NOT EXISTS "workHistory" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Candidate" ADD COLUMN IF NOT EXISTS "certifications" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Candidate" ADD COLUMN IF NOT EXISTS "languages" TEXT[] DEFAULT ARRAY[]::TEXT[];
