import { NextResponse } from "next/server";

import { Prisma } from "@prisma/client";

import prisma from "@/lib/prisma";
import { checkMenuAccess } from "@/lib/module-access";
import { systemLog } from "@/services/system-log";
import { getAuthenticatedUser } from "@/lib/auth-user";

// ======================================================
// HELPERS
// ======================================================

const fail = (message, status = 400) =>
  NextResponse.json({ success: false, message }, { status });

const getClientIp = (request) =>
  request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;

const isValidId = (value) =>
  typeof value === "string" && value.trim().length > 0;

// ======================================================
// DEPARTMENT / STAFF HELPERS
// ======================================================

const lowerFirst = (value) => value.charAt(0).toLowerCase() + value.slice(1);

// Converts an id from the URL / request to the column type.
const castId = (value, type) => {
  if (type === "Int" || type === "Float") return Number(value);
  if (type === "BigInt") return BigInt(value);
  return value;
};

// Returns a unique list of trimmed text ids, or null if not an array.
const normalizeIdList = (value) => {
  if (!Array.isArray(value)) return null;

  return [
    ...new Set(
      value
        .filter((id) => id !== null && id !== undefined)
        .map((id) => String(id).trim())
        .filter(Boolean),
    ),
  ];
};

const getDataModelModels = () => {
  if (Prisma?.dmmf?.datamodel?.models) return Prisma.dmmf.datamodel.models;

  const runtime = prisma._runtimeDataModel?.models;

  return runtime
    ? Object.entries(runtime).map(([name, model]) => ({
      name,
      fields: model.fields,
    }))
    : [];
};

// Finds how staff are linked to departments by reading the Prisma
// models, so no model name has to be hardcoded. Checked in order:
//   1. StaffUser has a relation field to Department (one or many)
//   2. StaffUser has a department column (single value or list)
//   3. A separate link model points to both StaffUser and Department
const findStaffDepartmentLink = () => {
  const models = getDataModelModels();

  const staffModel = models.find((model) => /^staffuser$/i.test(model.name));
  const deptModel = models.find((model) => /^department$/i.test(model.name));

  const staffFields = staffModel?.fields || [];

  const idField = (model) => model?.fields?.find((field) => field.isId);
  const fieldType = (model, name) =>
    model?.fields?.find((field) => field.name === name)?.type || "String";

  // 1. Relation field on StaffUser -> Department
  const relation = staffFields.find(
    (field) =>
      field.kind === "object" && deptModel && field.type === deptModel.name,
  );

  if (relation) {
    return {
      type: "relation",
      field: relation.name,
      isList: Boolean(relation.isList),
      deptIdName: idField(deptModel)?.name || "id",
      deptIdType: idField(deptModel)?.type || "String",
    };
  }

  // 2. Department column on StaffUser (departmentId, departmentIds, deptId)
  const column = staffFields.find(
    (field) => field.kind !== "object" && /^(dept|department)/i.test(field.name),
  );

  if (column) {
    return {
      type: "column",
      field: column.name,
      isList: Boolean(column.isList),
      fieldType: column.type,
    };
  }

  // 3. Link model that points to both StaffUser and Department
  for (const model of models) {
    if (model === staffModel || model === deptModel) continue;

    const toStaff = model.fields.find(
      (field) =>
        field.kind === "object" &&
        staffModel &&
        field.type === staffModel.name &&
        field.relationFromFields?.length,
    );

    const toDept = model.fields.find(
      (field) =>
        field.kind === "object" &&
        deptModel &&
        field.type === deptModel.name &&
        field.relationFromFields?.length,
    );

    if (toStaff && toDept) {
      const departmentField = toDept.relationFromFields[0];

      return {
        type: "join",
        model: model.name,
        staffField: toStaff.relationFromFields[0],
        departmentField,
        departmentType: fieldType(model, departmentField),
      };
    }
  }

  console.error(
    "STAFF DEPARTMENT LINK NOT FOUND. StaffUser fields:",
    staffFields.map((field) => `${field.name}:${field.type}`),
  );

  return null;
};

let cachedLink;
const getStaffDepartmentLink = () =>
  (cachedLink ??= findStaffDepartmentLink());

const getStaffIdType = () =>
  getDataModelModels()
    .find((model) => /^staffuser$/i.test(model.name))
    ?.fields?.find((field) => field.isId)?.type || "String";

// Returns a Prisma `where` for staff in the given departments, or null.
const buildStaffDepartmentWhere = async (departmentIds) => {
  const link = getStaffDepartmentLink();

  if (!link) return null;

  if (link.type === "relation") {
    const ids = departmentIds.map((id) => castId(id, link.deptIdType));
    const match = { [link.deptIdName]: { in: ids } };

    return {
      [link.field]: link.isList ? { some: match } : { is: match },
    };
  }

  if (link.type === "join") {
    const rows = await prisma[lowerFirst(link.model)].findMany({
      where: {
        [link.departmentField]: {
          in: departmentIds.map((id) => castId(id, link.departmentType)),
        },
      },
      select: { [link.staffField]: true },
    });

    return {
      id: { in: [...new Set(rows.map((row) => row[link.staffField]))] },
    };
  }

  const ids = departmentIds.map((id) => castId(id, link.fieldType));

  return { [link.field]: link.isList ? { hasSome: ids } : { in: ids } };
};

const validateStaff = async (staffIds, departmentIds) => {
  const staffWhere = await buildStaffDepartmentWhere(departmentIds);

  if (!staffWhere) return "Could not verify staff departments.";

  const staffIdType = getStaffIdType();

  const count = await prisma.staffUser.count({
    where: {
      AND: [
        staffWhere,
        { id: { in: staffIds.map((id) => castId(id, staffIdType)) } },
      ],
      isTrashed: false,
    },
  });

  return count === staffIds.length
    ? null
    : "One or more selected staff members are not in the selected departments.";
};

const parseDate = (value) => {
  if (!value) return null;

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? null : date;
};

const validDate = (value) => {
  if (!value) return null;

  const date = new Date(`${value}T00:00:00.000Z`);

  return Number.isNaN(date.getTime()) ? null : date;
};

const validateQuantity = (value) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

// Same rule as the location route: customFields must be a plain object.
const isValidCustomFields = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const CUSTOM_FIELDS_ERROR = "customFields must be a valid object.";

const getDateRange = (from, to) => {
  const start = validDate(from);
  const end = validDate(to);

  if ((from && !start) || (to && !end)) {
    return { error: "Invalid date filter." };
  }

  if (start && end && start > end) {
    return {
      error: "The From date cannot be after the To date.",
    };
  }

  return {
    range:
      start || end
        ? {
          ...(start ? { gte: start } : {}),
          ...(end
            ? {
              lt: new Date(end.getTime() + 24 * 60 * 60 * 1000),
            }
            : {}),
        }
        : undefined,
  };
};

// ======================================================
// PRODUCTION DATE RANGE AND DUPLICATE CHECK
// ======================================================

const DUPLICATE_PRODUCTION_MESSAGE =
  "This item is already added for this date. Please select another date or item.";

const getProductionDayRange = (value) => {
  const date = parseDate(value);

  if (!date) return null;

  const start = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );

  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);

  return { start, end };
};

const findDuplicateProduction = async ({
  productionDate,
  itemId,
  excludeId = null,
}) => {
  if (!productionDate || !itemId) return null;

  const range = getProductionDayRange(productionDate);

  if (!range) return null;

  return prisma.production.findFirst({
    where: {
      itemId: String(itemId),
      deletedAt: null,
      productionDate: {
        gte: range.start,
        lt: range.end,
      },
      ...(excludeId ? { id: { not: String(excludeId) } } : {}),
    },
    select: {
      id: true,
    },
  });
};

// ======================================================
// FILTERS
// ======================================================

const getProductionWhere = (searchParams) => {
  const query = searchParams.get("query")?.trim() || "";
  const status = searchParams.get("status") || "all";

  const createdBy = searchParams.get("createdBy") || "";
  const updatedBy = searchParams.get("updatedBy") || "";

  const shiftId = searchParams.get("shiftId") || "";
  const machineId = searchParams.get("machineId") || "";
  const itemId = searchParams.get("itemId") || "";

  const productionRange = getDateRange(
    searchParams.get("productionFrom"),
    searchParams.get("productionTo"),
  );

  const createdRange = getDateRange(
    searchParams.get("createdFrom"),
    searchParams.get("createdTo"),
  );

  const updatedRange = getDateRange(
    searchParams.get("updatedFrom"),
    searchParams.get("updatedTo"),
  );

  if (productionRange.error || createdRange.error || updatedRange.error) {
    return {
      error:
        productionRange.error || createdRange.error || updatedRange.error,
    };
  }

  return {
    where: {
      deletedAt: null,

      ...(query
        ? {
          OR: [
            { remarks: { contains: query, mode: "insensitive" } },
            {
              item: {
                is: { ItemName: { contains: query, mode: "insensitive" } },
              },
            },
            {
              item: {
                is: { SKU: { contains: query, mode: "insensitive" } },
              },
            },
            {
              machine: {
                is: { machineName: { contains: query, mode: "insensitive" } },
              },
            },
            {
              shift: {
                is: { name: { contains: query, mode: "insensitive" } },
              },
            },
          ],
        }
        : {}),

      ...(status === "active"
        ? { status: true }
        : status === "inactive"
          ? { status: false }
          : {}),

      ...(shiftId ? { shiftId } : {}),
      ...(machineId ? { machineId } : {}),
      ...(itemId ? { itemId } : {}),

      ...(productionRange.range
        ? { productionDate: productionRange.range }
        : {}),

      ...(createdRange.range ? { createdAt: createdRange.range } : {}),

      ...(updatedRange.range ? { updatedAt: updatedRange.range } : {}),

      ...(createdBy ? { createby: createdBy } : {}),
      ...(updatedBy ? { updateby: updatedBy } : {}),
    },
  };
};

// ======================================================
// SORTING
// shiftName, machineName and itemName are not columns on
// Production, so they are mapped to the related tables.
// ======================================================

const getOrderBy = (sort, dir) => {
  const primary = (() => {
    switch (sort) {
      case "shiftName":
        return { shift: { name: dir } };

      case "machineName":
        return { machine: { machineName: dir } };

      case "itemName":
        return { item: { ItemName: dir } };

      case "id":
      case "productionDate":
      case "productionQuantity":
      case "remarks":
      case "status":
      case "createdAt":
      case "updatedAt":
        return { [sort]: dir };

      default:
        return { createdAt: dir };
    }
  })();

  // Stable order so pages never repeat or skip rows.
  return [primary, { id: "asc" }];
};

// ======================================================
// PRISMA SELECT
// ======================================================

const productionSelect = {
  id: true,
  productionDate: true,
  shiftId: true,
  departmentIds: true,
  staffIds: true,
  machineId: true,
  itemId: true,
  productionQuantity: true,
  remarks: true,
  customFields: true,
  status: true,
  createby: true,
  updateby: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  lastSyncAt: true,

  shift: {
    select: {
      id: true,
      name: true,
      inTime: true,
      outTime: true,
    },
  },

  machine: {
    select: {
      id: true,
      machineName: true,
      machineCode: true,
      machineNumber: true,
    },
  },

  item: {
    select: {
      id: true,
      ItemName: true,
      SKU: true,
      Unitid: true,
    },
  },
};

// ======================================================
// ATTACH UNIT DETAILS
// The unit is added to item.unit and also to the top-level
// unit field, which the list, view and copy dialogs read.
// ======================================================

const attachItemUnit = async (productions) => {
  const isArray = Array.isArray(productions);

  const records = isArray
    ? productions
    : productions
      ? [productions]
      : [];

  if (!records.length) {
    return isArray ? [] : null;
  }

  const unitIds = [
    ...new Set(
      records
        .map((production) => production.item?.Unitid)
        .filter(Boolean)
        .map(String),
    ),
  ];

  const units = unitIds.length
    ? await prisma.unit.findMany({
      where: { id: { in: unitIds } },
      select: {
        id: true,
        unitName: true,
        abbreviation: true,
      },
    })
    : [];

  const unitMap = new Map(units.map((unit) => [String(unit.id), unit]));

  const result = records.map((production) => {
    if (!production.item) {
      return { ...production, unit: null };
    }

    const unit = unitMap.get(String(production.item.Unitid)) || null;

    return {
      ...production,
      unit,
      item: {
        ...production.item,
        unit,
      },
    };
  });

  return isArray ? result : result[0];
};

// ======================================================
// ATTACH CREATOR AND UPDATER NAMES
// ======================================================

const attachUserNames = async (productions) => {
  const userIds = [
    ...new Set(
      productions
        .flatMap((item) => [item.createby, item.updateby])
        .filter(Boolean)
        .map(String),
    ),
  ];

  const users = userIds.length
    ? await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: {
        id: true,
        name: true,
      },
    })
    : [];

  const userMap = new Map(
    users.map((user) => [String(user.id), user.name || "-"]),
  );

  return productions.map((item) => ({
    ...item,
    createdByName: userMap.get(String(item.createby)) || "-",
    updatedByName: userMap.get(String(item.updateby)) || "-",
  }));
};

// ======================================================
// SYSTEM LOG
// ======================================================

const safeLog = async (payload) => {
  try {
    await systemLog(payload);
  } catch (error) {
    console.error("PRODUCTION LOG ERROR (ignored):", error.message);
  }
};

const logProduction = async ({ request, event, production, user }) => {
  if (!production || !user?.id) return;

  await safeLog({
    event,
    userId: String(user.id),
    entityId: String(production.id),
    entityType: "inventory.production",
    description: `Production ${event === "create"
      ? "created"
      : event === "update"
        ? "updated"
        : "deleted"
      }: ${production.item?.ItemName || production.id}`,
    ipAddress: getClientIp(request),
  });
};

// ======================================================
// REFERENCE VALIDATION
// ======================================================

const findActive = async (model, id) => {
  try {
    return await model.findFirst({
      where: {
        id,
        status: true,
        deletedAt: null,
      },
      select: { id: true },
    });
  } catch (error) {
    console.warn("REFERENCE CHECK FALLBACK:", error.message);

    return model.findFirst({
      where: { id },
      select: { id: true },
    });
  }
};

const validateReferences = async (
  { shiftId, machineId, itemId },
  only = null,
) => {
  const shouldCheck = (field) => !only || only.includes(field);

  if (
    shiftId &&
    shouldCheck("shiftId") &&
    !(await findActive(prisma.shift, shiftId))
  ) {
    return "Selected shift was not found or is inactive.";
  }

  if (
    machineId &&
    shouldCheck("machineId") &&
    !(await findActive(prisma.machineMaster, machineId))
  ) {
    return "Selected machine was not found or is inactive.";
  }

  if (
    itemId &&
    shouldCheck("itemId") &&
    !(await findActive(prisma.itemMaster, itemId))
  ) {
    return "Selected item was not found or is inactive.";
  }

  return null;
};

// Active shifts for the dropdown. Falls back to an unfiltered list if
// the shift table has no status / deletedAt column.
const getShiftOptions = async () => {
  const select = { id: true, name: true, inTime: true, outTime: true };

  try {
    return await prisma.shift.findMany({
      where: { status: true, deletedAt: null },
      select,
      orderBy: { name: "asc" },
    });
  } catch (error) {
    console.warn("SHIFT DROPDOWN FALLBACK:", error.message);

    return prisma.shift.findMany({ select, orderBy: { name: "asc" } });
  }
};

// ======================================================
// GET PRODUCTION LIST / DROPDOWNS / SINGLE / DUPLICATE CHECK
// ======================================================

export async function GET(request) {
  try {
    const accessError = await checkMenuAccess("production");

    if (accessError) return accessError;

    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type");

    // ---------------- CHECK DUPLICATE ----------------

    if (type === "check-duplicate") {
      const productionDate = searchParams.get("productionDate");
      const itemId = searchParams.get("itemId");
      const excludeId = searchParams.get("excludeId");

      if (!productionDate || !itemId) {
        return fail("Production date and item are required.");
      }

      if (!parseDate(productionDate)) {
        return fail("A valid production date is required.");
      }

      const duplicate = await findDuplicateProduction({
        productionDate,
        itemId,
        excludeId,
      });

      return NextResponse.json({
        success: true,
        isDuplicate: Boolean(duplicate),
        message: duplicate
          ? DUPLICATE_PRODUCTION_MESSAGE
          : "No duplicate production found.",
      });
    }

    // ---------------- DROPDOWNS ----------------

    if (type === "dropdowns") {
      const [items, machines, units, shifts] = await Promise.all([
        prisma.itemMaster.findMany({
          where: { deletedAt: null, status: true },
          select: {
            id: true,
            ItemName: true,
            SKU: true,
            Unitid: true,
          },
          orderBy: { ItemName: "asc" },
        }),

        prisma.machineMaster.findMany({
          where: { deletedAt: null, status: true },
          select: {
            id: true,
            machineName: true,
            machineCode: true,
            machineNumber: true,
          },
          orderBy: { machineName: "asc" },
        }),

        prisma.unit.findMany({
          where: { deletedAt: null },
          select: {
            id: true,
            unitName: true,
            abbreviation: true,
          },
          orderBy: { unitName: "asc" },
        }),

        getShiftOptions(),
      ]);

      const unitMap = new Map(units.map((unit) => [String(unit.id), unit]));

      const itemsWithUnits = items.map((item) => ({
        ...item,
        unit: unitMap.get(String(item.Unitid)) || null,
      }));

      return NextResponse.json({
        success: true,
        message: "Production dropdowns fetched successfully.",
        data: {
          items: itemsWithUnits,
          machines,
          units,
          shifts,
        },
      });
    }

    // ---------------- STAFF BY DEPARTMENTS ----------------
    // /api/production?type=staff&departmentIds=1,2,3

    if (type === "staff") {
      const departmentIds = (searchParams.get("departmentIds") || "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);

      if (!departmentIds.length) {
        return NextResponse.json({
          success: true,
          message: "No departments selected.",
          data: [],
        });
      }

      const staffWhere = await buildStaffDepartmentWhere(departmentIds);

      if (!staffWhere) {
        return fail(
          "Could not find how staff are linked to departments. Please check the staff and department models.",
          500,
        );
      }

      const staff = await prisma.staffUser.findMany({
        where: { ...staffWhere, isTrashed: false, isActive: true },
        select: { id: true, firstName: true, lastName: true, email: true },
        orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      });

      return NextResponse.json({
        success: true,
        message: "Staff fetched successfully.",
        data: staff,
      });
    }

    // ---------------- SINGLE PRODUCTION ----------------

    const id = searchParams.get("id");

    if (id) {
      const production = await prisma.production.findFirst({
        where: { id, deletedAt: null },
        select: productionSelect,
      });

      if (!production) {
        return fail("Production not found.", 404);
      }

      const withUnit = await attachItemUnit(production);
      const [data] = await attachUserNames([withUnit]);

      return NextResponse.json({
        success: true,
        message: "Production fetched successfully.",
        data,
      });
    }

    // ---------------- LIST ----------------

    const page = Math.max(
      1,
      Number.parseInt(searchParams.get("page") || "1", 10) || 1,
    );

    const requestedLimit = Number.parseInt(
      searchParams.get("limit") || "10",
      10,
    );

    const limit = Math.min(
      10000,
      Math.max(1, Number.isFinite(requestedLimit) ? requestedLimit : 10),
    );

    const sort = searchParams.get("sort") || "createdAt";
    const dir = searchParams.get("dir") === "asc" ? "asc" : "desc";

    const keyword = (
      searchParams.get("query") ||
      searchParams.get("search") ||
      ""
    ).trim();

    const filterResult = getProductionWhere(searchParams);

    if (filterResult.error) {
      return fail(filterResult.error, 400);
    }

    const where = { ...filterResult.where };

    // Search inside customFields (same approach as location).
    if (keyword) {
      const customFieldMatches = await prisma.$queryRaw`
        SELECT DISTINCT
          p."id"::text AS "id"
        FROM public.production AS p
        CROSS JOIN LATERAL jsonb_path_query(
          p."customFields"::jsonb,
          '$.**'
        ) AS json_value(value)
        WHERE
          p."deletedAt" IS NULL
          AND p."customFields" IS NOT NULL
          AND jsonb_typeof(json_value.value) IN (
            'string',
            'number',
            'boolean'
          )
          AND (json_value.value #>> '{}')
              ILIKE ${`%${keyword}%`}
      `;

      const customFieldIds = customFieldMatches.map((item) => item.id);

      // Production fields + related item/machine/shift + customFields.
      where.OR = [
        { remarks: { contains: keyword, mode: "insensitive" } },
        {
          item: {
            is: { ItemName: { contains: keyword, mode: "insensitive" } },
          },
        },
        {
          item: {
            is: { SKU: { contains: keyword, mode: "insensitive" } },
          },
        },
        {
          machine: {
            is: { machineName: { contains: keyword, mode: "insensitive" } },
          },
        },
        {
          shift: {
            is: { name: { contains: keyword, mode: "insensitive" } },
          },
        },
        {
          id: {
            in: customFieldIds,
          },
        },
      ];
    }

    const [total, productions] = await Promise.all([
      prisma.production.count({ where }),

      prisma.production.findMany({
        where,
        select: productionSelect,
        orderBy: getOrderBy(sort, dir),
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    const withUnits = await attachItemUnit(productions);
    const data = await attachUserNames(withUnits);

    return NextResponse.json({
      success: true,
      message: "Productions fetched successfully.",
      data,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("PRODUCTION LIST ERROR", error);

    return fail(error.message || "Failed to fetch productions.", 500);
  }
}

// ======================================================
// CREATE PRODUCTION
// ======================================================

export async function POST(request) {
  try {
    const accessError = await checkMenuAccess("production");

    if (accessError) return accessError;

    const body = await request.json();

    const productionQuantity = body.productionQuantity ?? 0;

    if (!validateQuantity(productionQuantity)) {
      return fail("A valid production quantity is required.");
    }

    if (body.status !== undefined && typeof body.status !== "boolean") {
      return fail("A valid status (true or false) is required.");
    }

    const shiftId = body.shiftId ? String(body.shiftId).trim() : null;
    const machineId = body.machineId ? String(body.machineId).trim() : null;
    const itemId = body.itemId ? String(body.itemId).trim() : null;

    if (!itemId) {
      return fail("Please select an item.");
    }

    for (const [label, value] of [
      ["Shift", shiftId],
      ["Machine", machineId],
      ["Item", itemId],
    ]) {
      if (value && !isValidId(value)) {
        return fail(`Invalid ${label} ID.`);
      }
    }

    // Validate customFields (same as location).
    let submittedCustomFields = {};

    if (body.customFields !== undefined) {
      if (!isValidCustomFields(body.customFields)) {
        return fail(CUSTOM_FIELDS_ERROR);
      }

      submittedCustomFields = body.customFields;
    }

    // Department and staff are required.
    const departmentIds = normalizeIdList(body.departmentIds);

    if (!departmentIds || departmentIds.length === 0) {
      return fail("Please select at least one department.");
    }

    const staffIds = normalizeIdList(body.staffIds);

    if (!staffIds || staffIds.length === 0) {
      return fail("Please select at least one staff member.");
    }

    const staffError = await validateStaff(staffIds, departmentIds);

    if (staffError) {
      return fail(staffError);
    }

    const referenceError = await validateReferences({
      shiftId,
      machineId,
      itemId,
    });

    if (referenceError) {
      return fail(referenceError);
    }

    let productionDate = new Date();

    if (body.productionDate !== undefined) {
      productionDate = parseDate(body.productionDate);

      if (!productionDate) {
        return fail("A valid production date is required.");
      }
    }

    const user = await getAuthenticatedUser();

    if (!user?.id) {
      return fail("Unauthorized. Please log in again.", 401);
    }

    const duplicate = await findDuplicateProduction({
      productionDate,
      itemId,
    });

    if (duplicate) {
      return fail(DUPLICATE_PRODUCTION_MESSAGE, 409);
    }

    const production = await prisma.production.create({
      data: {
        productionDate,
        shiftId,
        departmentIds,
        staffIds,
        machineId,
        itemId,
        productionQuantity,
        remarks: body.remarks ? String(body.remarks).trim() || null : null,
        status: body.status ?? true,
        lastSyncAt: new Date(),
        customFields: submittedCustomFields,
        createby: String(user.id),
        updateby: String(user.id),
      },
      select: productionSelect,
    });

    const productionWithUnit = await attachItemUnit(production);

    await logProduction({
      request,
      event: "create",
      production: productionWithUnit,
      user,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Production created successfully.",
        data: productionWithUnit,
        sync: true,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("PRODUCTION CREATE ERROR", error);

    return fail(error.message || "Failed to create production.", 500);
  }
}

// ======================================================
// UPDATE PRODUCTION
// ======================================================

export async function PUT(request) {
  try {
    const accessError = await checkMenuAccess("production");

    if (accessError) return accessError;

    const body = await request.json();

    if (!body.id) {
      return fail("Production ID is required.");
    }

    const user = await getAuthenticatedUser();

    if (!user?.id) {
      return fail("Unauthorized. Please log in again.", 401);
    }

    const productionId = String(body.id);

    const existing = await prisma.production.findFirst({
      where: { id: productionId, deletedAt: null },
      select: {
        id: true,
        productionDate: true,
        shiftId: true,
        machineId: true,
        itemId: true,
        customFields: true,
        departmentIds: true,
        staffIds: true,
      },
    });

    if (!existing) {
      return fail("Production not found.", 404);
    }

    const updateData = {
      lastSyncAt: new Date(),
      updateby: String(user.id),
    };

    // Production date
    if (body.productionDate !== undefined) {
      const productionDate = parseDate(body.productionDate);

      if (!productionDate) {
        return fail("A valid production date is required.");
      }

      updateData.productionDate = productionDate;
    }

    // Quantity
    if (body.productionQuantity !== undefined) {
      if (!validateQuantity(body.productionQuantity)) {
        return fail("A valid production quantity is required.");
      }

      updateData.productionQuantity = body.productionQuantity;
    }

    // Remarks
    if (body.remarks !== undefined) {
      updateData.remarks = body.remarks
        ? String(body.remarks).trim() || null
        : null;
    }

    // Status
    if (body.status !== undefined) {
      if (typeof body.status !== "boolean") {
        return fail("A valid status (true or false) is required.");
      }

      updateData.status = body.status;
    }

    // References
    const changedReferences = [];

    for (const [field, label] of [
      ["shiftId", "Shift"],
      ["machineId", "Machine"],
      ["itemId", "Item"],
    ]) {
      if (body[field] === undefined) continue;

      const value =
        body[field] === null || body[field] === ""
          ? null
          : String(body[field]).trim();

      if (value !== null && !isValidId(value)) {
        return fail(`Invalid ${label} ID.`);
      }

      updateData[field] = value;

      if (String(existing[field] ?? "") !== String(value ?? "")) {
        changedReferences.push(field);
      }
    }

    const finalReferences = {
      shiftId:
        updateData.shiftId !== undefined ? updateData.shiftId : existing.shiftId,
      machineId:
        updateData.machineId !== undefined
          ? updateData.machineId
          : existing.machineId,
      itemId:
        updateData.itemId !== undefined ? updateData.itemId : existing.itemId,
    };

    if (!finalReferences.itemId) {
      return fail("Please select an item.");
    }

    const referenceError = await validateReferences(
      finalReferences,
      changedReferences,
    );

    if (referenceError) {
      return fail(referenceError);
    }

    // Duplicate item + date
    const duplicate = await findDuplicateProduction({
      productionDate: updateData.productionDate ?? existing.productionDate,
      itemId: finalReferences.itemId,
      excludeId: productionId,
    });

    if (duplicate) {
      return fail(DUPLICATE_PRODUCTION_MESSAGE, 409);
    }

    // Validate customFields (same as location).
    if (
      body.customFields !== undefined &&
      !isValidCustomFields(body.customFields)
    ) {
      return fail(CUSTOM_FIELDS_ERROR);
    }

    if (body.customFields !== undefined) {
      updateData.customFields = body.customFields;
    }

    // Department and staff (validated together against final values).
    if (body.departmentIds !== undefined || body.staffIds !== undefined) {
      const departmentIds =
        body.departmentIds !== undefined
          ? normalizeIdList(body.departmentIds)
          : existing.departmentIds;

      const staffIds =
        body.staffIds !== undefined
          ? normalizeIdList(body.staffIds)
          : existing.staffIds;

      if (!departmentIds?.length) {
        return fail("Please select at least one department.");
      }

      if (!staffIds?.length) {
        return fail("Please select at least one staff member.");
      }

      const staffError = await validateStaff(staffIds, departmentIds);

      if (staffError) return fail(staffError);

      updateData.departmentIds = departmentIds;
      updateData.staffIds = staffIds;
    }

    // Update Production
    const updated = await prisma.production.update({
      where: { id: productionId },
      data: updateData,
      select: productionSelect,
    });

    const updatedWithUnit = await attachItemUnit(updated);

    await logProduction({
      request,
      event: "update",
      production: updatedWithUnit,
      user,
    });

    return NextResponse.json({
      success: true,
      message: "Production updated successfully.",
      data: updatedWithUnit,
      sync: true,
    });
  } catch (error) {
    console.error("PRODUCTION UPDATE ERROR", error);

    return fail(error.message || "Failed to update production.", 500);
  }
}

// ======================================================
// PATCH PRODUCTION STATUS
// Supports { id, status } and { ids: [], status }.
// ======================================================

export async function PATCH(request) {
  try {
    const accessError = await checkMenuAccess("production");

    if (accessError) return accessError;

    const body = await request.json();

    if (typeof body.status !== "boolean") {
      return fail("A valid status (true or false) is required.");
    }

    const ids = [
      ...new Set(
        (Array.isArray(body.ids) ? body.ids : body.id ? [body.id] : [])
          .filter((id) => id !== null && id !== undefined && String(id).trim())
          .map(String),
      ),
    ];

    if (!ids.length) {
      return fail("At least one Production ID is required.");
    }

    const user = await getAuthenticatedUser();

    if (!user?.id) {
      return fail("Unauthorized. Please log in again.", 401);
    }

    const existingProductions = await prisma.production.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: {
        id: true,
        item: { select: { ItemName: true } },
      },
    });

    if (!existingProductions.length) {
      return fail("No active productions were found.", 404);
    }

    const updateResult = await prisma.production.updateMany({
      where: {
        id: { in: existingProductions.map((item) => item.id) },
        deletedAt: null,
      },
      data: {
        status: body.status,
        updateby: String(user.id),
        lastSyncAt: new Date(),
      },
    });

    for (const item of existingProductions) {
      await safeLog({
        event: "update",
        userId: String(user.id),
        entityId: String(item.id),
        entityType: "inventory.production",
        description: `Production marked ${body.status ? "active" : "inactive"
          }: ${item.item?.ItemName || item.id}`,
        ipAddress: getClientIp(request),
      });
    }

    return NextResponse.json({
      success: true,
      message: `Production(s) marked ${body.status ? "active" : "inactive"}.`,
      count: updateResult.count,
      sync: true,
    });
  } catch (error) {
    console.error("PRODUCTION STATUS UPDATE ERROR", error);

    return fail(error.message || "Failed to update production status.", 500);
  }
}

// ======================================================
// DELETE PRODUCTION(S) - SOFT DELETE
// Supports { id } and { ids: [] }.
// ======================================================

export async function DELETE(request) {
  try {
    const accessError = await checkMenuAccess("production");

    if (accessError) return accessError;

    const body = await request.json();

    const ids = [
      ...new Set(
        (Array.isArray(body.ids) ? body.ids : body.id ? [body.id] : [])
          .filter((id) => id !== null && id !== undefined && String(id).trim())
          .map(String),
      ),
    ];

    if (!ids.length) {
      return fail("At least one Production ID is required.");
    }

    const user = await getAuthenticatedUser();

    if (!user?.id) {
      return fail("Unauthorized. Please log in again.", 401);
    }

    const existingProductions = await prisma.production.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: {
        id: true,
        item: { select: { ItemName: true } },
      },
    });

    if (!existingProductions.length) {
      return fail("No active productions were found to delete.", 404);
    }

    const now = new Date();

    const deleteResult = await prisma.production.updateMany({
      where: {
        id: { in: existingProductions.map((item) => item.id) },
        deletedAt: null,
      },
      data: {
        deletedAt: now,
        updateby: String(user.id),
        lastSyncAt: now,
      },
    });

    for (const item of existingProductions) {
      await safeLog({
        event: "delete",
        userId: String(user.id),
        entityId: String(item.id),
        entityType: "inventory.production",
        description: `Production deleted: ${item.item?.ItemName || item.id}`,
        ipAddress: getClientIp(request),
      });
    }

    return NextResponse.json({
      success: true,
      message:
        deleteResult.count === 1
          ? "Production deleted successfully."
          : `${deleteResult.count} production(s) deleted successfully.`,
      count: deleteResult.count,
      sync: true,
    });
  } catch (error) {
    console.error("PRODUCTION DELETE ERROR", error);

    return fail(error.message || "Failed to delete production(s).", 500);
  }
}