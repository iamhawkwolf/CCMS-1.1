-- T30: the department a requisition is for. Additive and nullable, so it is safe on a database that already has requisitions.
ALTER TABLE "Requisition" ADD COLUMN "department" TEXT;
