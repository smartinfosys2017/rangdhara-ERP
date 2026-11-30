
-- Add department and staff IDs
ALTER TABLE "Production"
ADD COLUMN "departmentIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "staffIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Remove selectedFields only if it exists
ALTER TABLE "Production"
DROP COLUMN IF EXISTS "selectedFields";
