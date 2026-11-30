import prisma from "@/lib/prisma";
import { getCustomFieldModule } from "./modules";

const toIds = (value) =>
  Array.isArray(value)
    ? [...new Set(value.map((id) => String(id).trim()).filter(Boolean))]
    : [];

/** All non-deleted field definitions of a module (disabled ones included, flagged by `disabled`). */
export async function getModuleFields(moduleKey) {
  const { fieldto } = getCustomFieldModule(moduleKey);

  return prisma.customField.findMany({
    where: { fieldto, deletedAt: null },
    orderBy: { fieldOrder: "asc" },
  });
}

/** The module's GLOBAL remembered field ids (CustomFieldModuleSelection.selectedFields). */
export async function getModuleSelection(moduleKey) {
  const row = await prisma.customFieldModuleSelection.findUnique({
    where: { moduleKey },
    select: { selectedFields: true },
  });

  return toIds(row?.selectedFields);
}

/** Replace the module's GLOBAL list. Returns { error } or { selectedFields }. */
export async function saveModuleSelection(moduleKey, ids, userId) {
  const { fieldto } = getCustomFieldModule(moduleKey);
  const selectedFields = toIds(ids);
  const user = String(userId);

  const valid = selectedFields.length
    ? await prisma.customField.findMany({
        where: { id: { in: selectedFields }, fieldto, deletedAt: null },
        select: { id: true },
      })
    : [];

  if (valid.length !== selectedFields.length) {
    return { error: "One or more selected custom fields are invalid for this module." };
  }

  await prisma.customFieldModuleSelection.upsert({
    where: { moduleKey },
    create: { moduleKey, selectedFields, createdBy: user, updatedBy: user },
    update: { selectedFields, updatedBy: user },
  });

  return { selectedFields };
}