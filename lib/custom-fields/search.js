import { Prisma } from "@prisma/client";

import prisma from "@/lib/prisma";

// Search / filter records by their `customFields` JSON column.
// Works for any module: pass the module table name (the @@map name, e.g. "Production").
// PostgreSQL only (uses jsonb functions).

const TABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const SLUG = /^[a-zA-Z0-9_-]+$/;

const table = (name) => {
  if (!TABLE_NAME.test(String(name))) throw new Error("Invalid table name.");
  return Prisma.raw(`"${name}"`);
};

// "%text%" with LIKE wildcards escaped
const likePattern = (value) =>
  `%${String(value).trim().replace(/[\\%_]/g, "\\$&")}%`;

export function parseCustomFieldFilters(raw) {
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** IDs of records where ANY custom field VALUE contains `term` (case-insensitive). */
export async function findIdsByCustomFieldSearch(tableName, term) {
  const text = String(term ?? "").trim();
  if (!text) return [];

  const rows = await prisma.$queryRaw(Prisma.sql`
    SELECT t."id"
    FROM ${table(tableName)} t
    WHERE t."deletedAt" IS NULL
      AND t."customFields" IS NOT NULL
      AND CASE
            WHEN jsonb_typeof(t."customFields"::jsonb) = 'object'
            THEN EXISTS (
              SELECT 1
              FROM jsonb_each_text(t."customFields"::jsonb) kv
              WHERE kv.value ILIKE ${likePattern(text)}
            )
            ELSE FALSE
          END
  `);

  return rows.map((row) => String(row.id));
}

/**
 * filters = { slug: "text" }  ->  IDs matching ALL filters (case-insensitive contains).
 * Returns null when there is no usable filter (so the caller applies nothing).
 */
export async function findIdsByCustomFieldFilters(tableName, filters) {
  if (!filters || typeof filters !== "object" || Array.isArray(filters)) return null;

  const entries = Object.entries(filters).filter(
    ([slug, value]) => SLUG.test(slug) && String(value ?? "").trim() !== ""
  );

  if (!entries.length) return null;

  const conditions = entries.map(
    ([slug, value]) =>
      Prisma.sql`t."customFields"::jsonb ->> ${slug}::text ILIKE ${likePattern(value)}`
  );

  const rows = await prisma.$queryRaw(Prisma.sql`
    SELECT t."id"
    FROM ${table(tableName)} t
    WHERE t."deletedAt" IS NULL
      AND jsonb_typeof(t."customFields"::jsonb) = 'object'
      AND ${Prisma.join(conditions, " AND ")}
  `);

  return rows.map((row) => String(row.id));
}