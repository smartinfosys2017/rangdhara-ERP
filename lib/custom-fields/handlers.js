import { NextResponse } from "next/server";

import { checkMenuAccess } from "@/lib/module-access";
import { getAuthenticatedUser } from "@/lib/auth-user";

import { getCustomFieldModule } from "./modules";
import {
  getModuleFields,
  getModuleSelection,
  saveModuleSelection,
} from "./server";

const fail = (message, status = 400) =>
  NextResponse.json({ success: false, message }, { status });

/**
 * Builds GET + PUT for one module. Each module's route file is just:
 *
 *   const handlers = createCustomFieldSelectionHandlers("production");
 *   export const GET = handlers.GET;
 *   export const PUT = handlers.PUT;
 *
 * GET -> { fields: all definitions of the module, selectedFields: remembered ids }
 * PUT -> { selectedFields: [ids] }  (called only from Add forms)
 */
export function createCustomFieldSelectionHandlers(moduleKey) {
  const config = getCustomFieldModule(moduleKey);

  const guard = async () => {
    if (!config) return fail(`Custom fields are not registered for "${moduleKey}".`, 500);
    return checkMenuAccess(config.menu); // returns a response when access is denied
  };

  async function GET() {
    try {
      const denied = await guard();
      if (denied) return denied;

      const [fields, selectedFields] = await Promise.all([
        getModuleFields(moduleKey),
        getModuleSelection(moduleKey),
      ]);

      return NextResponse.json({ success: true, data: { fields, selectedFields } });
    } catch (error) {
      console.error(`CUSTOM FIELD SELECTION GET ERROR (${moduleKey})`, error);
      return fail(error.message || "Failed to load custom fields.", 500);
    }
  }

  async function PUT(request) {
    try {
      const denied = await guard();
      if (denied) return denied;

      const body = await request.json();

      if (!Array.isArray(body.selectedFields)) {
        return fail("selectedFields must be an array of CustomField IDs.");
      }

      const user = await getAuthenticatedUser();
      if (!user?.id) return fail("Unauthorized. Please log in again.", 401);

      const result = await saveModuleSelection(moduleKey, body.selectedFields, user.id);
      if (result.error) return fail(result.error);

      return NextResponse.json({
        success: true,
        message: "Custom field selection saved.",
        data: { selectedFields: result.selectedFields },
      });
    } catch (error) {
      console.error(`CUSTOM FIELD SELECTION PUT ERROR (${moduleKey})`, error);
      return fail(error.message || "Failed to save custom field selection.", 500);
    }
  }

  return { GET, PUT };
}