-- T39: upload resumes from the Candidates tab. A resume waiting for review no longer has to belong to a requisition,
-- and a candidate can keep its original file. Safe to run twice, so it can be applied by hand and recorded later.
ALTER TABLE "ResumeUpload" ALTER COLUMN "requisitionId" DROP NOT NULL;
ALTER TABLE "Candidate" ADD COLUMN IF NOT EXISTS "resumeKey" TEXT;
ALTER TABLE "Candidate" ADD COLUMN IF NOT EXISTS "resumeName" TEXT;
ALTER TABLE "Candidate" ADD COLUMN IF NOT EXISTS "resumeSha256" TEXT;
