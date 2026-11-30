import { NextResponse } from "next/server";

import { checkMenuAccess } from "@/lib/module-access";
import { getAuthenticatedUser } from "@/lib/auth-user";
import { getCustomFieldModule } from "@/lib/custom-fields/modules";
import {
  getModuleFields,
  getModuleSelection,
  saveModuleSelection,
} from "@/lib/custom-fields/server";

const fail = (message, status = 400) =>
  NextResponse.json({ success: false, message }, { status });

// Validates the module key + menu permission for every request.
async function resolveModule(params) {
  const { module: key } = await params;
  const config = getCustomFieldModule(key);

  if (!config) return { response: fail("Unknown module.", 404) };

  const accessError = await checkMenuAccess(config.menu);
  if (accessError) return { response: accessError };

  return { key };
}

// GET /api/custom-field-selection/:module
// -> { fields: all definitions, selectedFields: global remembered ids }
export async function GET(_request, { params }) {
  try {
    const { key, response } = await resolveModule(params);
    if (response) return response;

    const [fields, selectedFields] = await Promise.all([
      getModuleFields(key),
      getModuleSelection(key),
    ]);

    return NextResponse.json({ success: true, data: { fields, selectedFields } });
  } catch (error) {
    console.error("CUSTOM FIELD SELECTION GET ERROR", error);
    return fail(error.message || "Failed to load custom fields.", 500);
  }
}

// PUT /api/custom-field-selection/:module   body: { selectedFields: [ids] }
// Called ONLY from Add forms. Replaces the module's global list.
export async function PUT(request, { params }) {
  try {
    const { key, response } = await resolveModule(params);
    if (response) return response;

    const body = await request.json();

    if (!Array.isArray(body.selectedFields)) {
      return fail("selectedFields must be an array of CustomField IDs.");
    }

    const user = await getAuthenticatedUser();
    if (!user?.id) return fail("Unauthorized. Please log in again.", 401);

    const result = await saveModuleSelection(key, body.selectedFields, user.id);
    if (result.error) return fail(result.error);

    return NextResponse.json({
      success: true,
      message: "Custom field selection saved.",
      data: { selectedFields: result.selectedFields },
    });
  } catch (error) {
    console.error("CUSTOM FIELD SELECTION PUT ERROR", error);
    return fail(error.message || "Failed to save custom field selection.", 500);
  }
}