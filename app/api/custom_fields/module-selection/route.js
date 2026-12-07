import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getAuthenticatedUser } from "@/lib/auth-user";

const MODULE_FIELD_MAP = {
  // INVENTORY
  brand_manufacturer: "inventory",
  item_group: "inventory",
  location: "inventory",
  issue_receipt: "inventory",
  unit: "inventory",
  item_master: "inventory",
  item_rate: "inventory",
  "machine-master": "inventory",
  transaction_type: "inventory",
  product_type: "inventory",

  // HUMAN RESOURCE
  department: "human_resource",
  shift: "human_resource",
  "break-time": "human_resource",
  holiday: "human_resource",
  position: "human_resource",

  // PRODUCTION
  production: "production",

  // Company
  company: "company",

  // Roles (selection + order is stored PER ROLE)
  roles: "roles",
  users: "users",
};

// Only these modules store a separate selection for each record.
// All other modules keep ONE selection per module (recordKey = "").
const RECORD_KEY_MODULES = ["roles"];

const getRecordKey = (moduleKey, rawRecordKey) =>
  RECORD_KEY_MODULES.includes(moduleKey)
    ? String(rawRecordKey ?? "").trim()
    : "";

// ======================================================
// GET - FETCH SELECTED CUSTOM FIELDS (ordered)
// ======================================================

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);

    const moduleKey = String(searchParams.get("moduleKey") || "")
      .trim()
      .toLowerCase();

    if (!Object.prototype.hasOwnProperty.call(MODULE_FIELD_MAP, moduleKey)) {
      return NextResponse.json(
        { success: false, message: "Invalid moduleKey." },
        { status: 400 },
      );
    }

    const recordKey = getRecordKey(moduleKey, searchParams.get("recordKey"));

    // Roles must always say WHICH role.
    if (RECORD_KEY_MODULES.includes(moduleKey) && !recordKey) {
      return NextResponse.json(
        { success: false, message: "recordKey is required." },
        { status: 400 },
      );
    }

    let selection = await prisma.customFieldModuleSelection.findFirst({
      where: { moduleKey, recordKey },
    });

    if (!selection && RECORD_KEY_MODULES.includes(moduleKey)) {
      const user = await getAuthenticatedUser();
      const userId = user?.id ? String(user.id) : null;

      selection = await prisma.customFieldModuleSelection.create({
        data: {
          moduleKey,
          recordKey,
          selectedFields: [],
          createdBy: userId,
          updatedBy: userId,
        },
      });
    }

    return NextResponse.json({
      success: true,
      message: "Custom field selection fetched successfully.",
      moduleKey,
      recordKey,
      moduleField: MODULE_FIELD_MAP[moduleKey],
      data: selection?.selectedFields || [],
    });
  } catch (error) {
    console.error("CUSTOM FIELD MODULE GET ERROR:", error);

    return NextResponse.json(
      {
        success: false,
        message: error?.message || "Failed to load selected custom fields.",
      },
      { status: 500 },
    );
  }
}

// ======================================================
// PUT - SAVE SELECTED CUSTOM FIELDS (keeps the order)
// ======================================================

export async function PUT(request) {
  try {
    const body = await request.json();

    const moduleKey = String(body.moduleKey || "").trim().toLowerCase();

    // Automatically identify fieldto from moduleKey.
    const moduleField = MODULE_FIELD_MAP[moduleKey];

    if (!moduleField) {
      return NextResponse.json(
        { success: false, message: "Invalid moduleKey." },
        { status: 400 },
      );
    }

    const recordKey = getRecordKey(moduleKey, body.recordKey);

    if (RECORD_KEY_MODULES.includes(moduleKey) && !recordKey) {
      return NextResponse.json(
        { success: false, message: "recordKey is required." },
        { status: 400 },
      );
    }

    if (
      body.selectedFields !== undefined &&
      !Array.isArray(body.selectedFields)
    ) {
      return NextResponse.json(
        { success: false, message: "selectedFields must be an array." },
        { status: 400 },
      );
    }

    // Remove blanks/duplicates but KEEP the order sent by the client.
    const selectedFields = Array.isArray(body.selectedFields)
      ? [
        ...new Set(
          body.selectedFields
            .map((field) => String(field).trim())
            .filter(Boolean),
        ),
      ]
      : [];

    const user = await getAuthenticatedUser();

    if (!user?.id) {
      return NextResponse.json(
        { success: false, message: "Unauthorized. Please log in again." },
        { status: 401 },
      );
    }

    // Validate active custom fields belonging to the correct category.
    const validFields = selectedFields.length
      ? await prisma.customField.findMany({
        where: {
          fieldto: moduleField,
          slug: { in: selectedFields },
          disabled: false,
          deletedAt: null,
        },
        select: { slug: true },
      })
      : [];

    const validSet = new Set(validFields.map((field) => field.slug));

    // IMPORTANT: findMany returns rows in database order, NOT the
    // requested order. Rebuild from selectedFields so the sort order
    // chosen by the user is preserved.
    const orderedSlugs = selectedFields.filter((slug) => validSet.has(slug));

    if (orderedSlugs.length !== selectedFields.length) {
      return NextResponse.json(
        {
          success: false,
          message: "One or more selected custom fields are invalid.",
          moduleKey,
          moduleField,
          requestedFields: selectedFields,
          validFields: orderedSlugs,
        },
        { status: 400 },
      );
    }

    const existingSelection =
      await prisma.customFieldModuleSelection.findFirst({
        where: { moduleKey, recordKey },
        select: { id: true },
      });

    const selection = existingSelection
      ? await prisma.customFieldModuleSelection.update({
        where: { id: existingSelection.id },
        data: {
          selectedFields: orderedSlugs,
          updatedBy: String(user.id),
        },
      })
      : await prisma.customFieldModuleSelection.create({
        data: {
          moduleKey,
          recordKey,
          selectedFields: orderedSlugs,
          createdBy: String(user.id),
          updatedBy: String(user.id),
        },
      });

    return NextResponse.json({
      success: true,
      message: existingSelection
        ? "Custom field selection updated successfully."
        : "Custom field selection saved successfully.",
      moduleKey,
      recordKey,
      moduleField,
      data: selection.selectedFields,
    });
  } catch (error) {
    console.error("CUSTOM FIELD MODULE PUT ERROR:", error);

    return NextResponse.json(
      {
        success: false,
        message: error?.message || "Failed to save custom field selection.",
      },
      { status: 500 },
    );
  }
}