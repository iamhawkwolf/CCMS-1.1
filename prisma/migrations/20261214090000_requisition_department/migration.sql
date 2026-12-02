-- T30: the department a requisition is for. Additive and nullable, so it is safe on a database that already has requisitions.
-- IF NOT EXISTS so it can also be run by hand (e.g. in the Neon SQL editor) before `prisma migrate deploy` records it.
ALTER TABLE "Requisition" ADD COLUMN IF NOT EXISTS "department" TEXT;
