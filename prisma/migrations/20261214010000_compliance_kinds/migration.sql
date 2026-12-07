-- T20: three reminder-type kinds beside the five filings. Kept in a migration of its own so the new values are never
-- used in the same transaction that adds them.
ALTER TYPE "ComplianceKind" ADD VALUE 'BONUS';
ALTER TYPE "ComplianceKind" ADD VALUE 'MINWAGE';
ALTER TYPE "ComplianceKind" ADD VALUE 'LICENCE';
