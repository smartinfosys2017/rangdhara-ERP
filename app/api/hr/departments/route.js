import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { checkMenuAccess } from "@/lib/module-access";
import { systemLog } from "@/services/system-log";
import { getAuthenticatedUser } from "@/lib/auth-user";
import { randomUUID } from "crypto";

function generateReferenceCode() {
  return `DEPT-${Date.now().toString(36).toUpperCase()}-${randomUUID()
    .split("-")[0]
    .toUpperCase()}`;
}

// ======================================================
// NORMALIZE CUSTOM FIELDS
// ======================================================

function normalizeCustomFields(value) {
  if (value === undefined) return undefined;
  if (value === null) return Prisma.DbNull;

  if (
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw new Error("Custom fields must be a valid JSON object.");
  }

  return JSON.parse(JSON.stringify(value));
}

// ======================================================
// GET CREATOR / UPDATER NAMES
// ======================================================

async function attachUserNames(departments) {
  const userIds = [
    ...new Set(
      departments
        .flatMap((item) => [item.createby, item.updateby])
        .filter(Boolean)
        .map(String),
    ),
  ];

  const users = userIds.length
    ? await prisma.user.findMany({
      where: {
        id: { in: userIds },
      },
      select: {
        id: true,
        name: true,
      },
    })
    : [];

  const userMap = new Map(
    users.map((user) => [
      String(user.id),
      user.name || "-",
    ]),
  );

  return departments.map((item) => ({
    ...item,
    createdByName: userMap.get(String(item.createby)) || "-",
    updatedByName: userMap.get(String(item.updateby)) || "-",
  }));
}


// ======================================================
// GET - FETCH DEPARTMENTS
// ======================================================

export async function GET(request) {
  try {
    const accessError = await checkMenuAccess("department");
    if (accessError) return accessError;

    const { searchParams } = new URL(request.url);

    const id = searchParams.get("id");

    const page = Math.max(
      Number(searchParams.get("page") || 1),
      1,
    );

    const limit = Math.min(
      Math.max(Number(searchParams.get("limit") || 10), 1),
      100,
    );

    const sort = searchParams.get("sort") || "name";
    const dir = searchParams.get("dir") === "desc" ? "desc" : "asc";
    const query = searchParams.get("query")?.trim() || "";

    // USER FILTERS
    const createdBy = searchParams.get("createdBy")?.trim() || "";
    const updatedBy = searchParams.get("updatedBy")?.trim() || "";

    // DATE FILTERS
    const createdFrom = searchParams.get("createdFrom")?.trim() || "";
    const createdTo = searchParams.get("createdTo")?.trim() || "";
    const updatedFrom = searchParams.get("updatedFrom")?.trim() || "";
    const updatedTo = searchParams.get("updatedTo")?.trim() || "";

    // ==================================================
    // DATE VALIDATION AND RANGE
    // India local timezone: UTC +05:30
    // ==================================================

    const getDateRange = (from, to, label) => {
      const range = {};

      const parseDate = (value, type) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
          throw new Error(`Invalid ${label} ${type} date.`);
        }

        const date = new Date(`${value}T00:00:00+05:30`);

        if (
          Number.isNaN(date.getTime()) ||
          date.toISOString().slice(0, 10) !== value
        ) {
          throw new Error(`Invalid ${label} ${type} date.`);
        }

        return date;
      };

      if (from) {
        range.gte = parseDate(from, "start");
      }

      if (to) {
        const endDate = parseDate(to, "end");

        // Include the complete selected end date.
        endDate.setTime(endDate.getTime() + 24 * 60 * 60 * 1000);

        range.lt = endDate;
      }

      return Object.keys(range).length ? range : undefined;
    };

    // ==================================================
    // GET SINGLE DEPARTMENT
    // ==================================================

    if (id) {
      const departmentId = Number(id);

      if (!Number.isInteger(departmentId) || departmentId <= 0) {
        return NextResponse.json(
          {
            success: false,
            message: "Valid department ID is required.",
          },
          { status: 400 },
        );
      }

      const department = await prisma.department.findUnique({
        where: { id: departmentId },
      });

      if (!department) {
        return NextResponse.json(
          {
            success: false,
            message: "Department not found.",
          },
          { status: 404 },
        );
      }

      const [data] = await attachUserNames([department]);

      return NextResponse.json({
        success: true,
        data,
      });
    }

    // ==================================================
    // BUILD WHERE CONDITIONS
    // ==================================================

    const where = {};

    // ==================================================
    // CUSTOM FIELD + DEPARTMENT NAME SEARCH
    // ==================================================

    if (query) {
      // Search department name using Prisma.
      // Search all customFields JSON keys and values using PostgreSQL.
      const matchingCustomFieldRows = await prisma.$queryRaw`
        SELECT d."id"
        FROM "Department" AS d
        WHERE d."customFields" IS NOT NULL
          AND CAST(d."customFields" AS TEXT) ILIKE ${`%${query}%`}
      `;

      const matchingCustomFieldIds =
        matchingCustomFieldRows.map((row) => row.id);

      where.OR = [
        {
          name: {
            contains: query,
            mode: "insensitive",
          },
        },
        {
          id: {
            in: matchingCustomFieldIds,
          },
        },
      ];
    }

    // ==================================================
    // CREATED BY FILTER
    // ==================================================

    if (createdBy) {
      where.createby = createdBy;
    }

    // ==================================================
    // UPDATED BY FILTER
    // ==================================================

    if (updatedBy) {
      where.updateby = updatedBy;
    }

    // ==================================================
    // CREATED DATE FILTER
    // ==================================================

    const createdAtRange = getDateRange(
      createdFrom,
      createdTo,
      "created",
    );

    if (createdAtRange) {
      where.createdAt = createdAtRange;
    }

    // ==================================================
    // UPDATED DATE FILTER
    // ==================================================

    const updatedAtRange = getDateRange(
      updatedFrom,
      updatedTo,
      "updated",
    );

    if (updatedAtRange) {
      where.updatedAt = updatedAtRange;
    }

    // ==================================================
    // SORT
    // ==================================================

    const allowedSortFields = [
      "id",
      "name",
      "createdAt",
      "updatedAt",
    ];

    const sortField = allowedSortFields.includes(sort)
      ? sort
      : "name";

    const orderBy = {
      [sortField]: dir,
    };

    // ==================================================
    // FETCH DEPARTMENTS
    // ==================================================

    const [total, departments] = await Promise.all([
      prisma.department.count({
        where,
      }),

      prisma.department.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    // ==================================================
    // ATTACH CREATOR AND UPDATER NAMES
    // ==================================================

    const data = await attachUserNames(departments);

    return NextResponse.json({
      success: true,
      data,

      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },

      filters: {
        query,
        createdBy,
        updatedBy,
        createdFrom,
        createdTo,
        updatedFrom,
        updatedTo,
      },

      sorting: {
        sort: sortField,
        dir,
      },
    });

  } catch (error) {
    console.error("GET DEPARTMENT ERROR:", error);

    return NextResponse.json(
      {
        success: false,
        message: error?.message || "Failed to fetch departments.",
      },
      { status: 500 },
    );
  }
}



// ======================================================
// POST - CREATE DEPARTMENT
// ======================================================

export async function POST(request) {
  try {
    const accessError = await checkMenuAccess("department");
    if (accessError) return accessError;

    const body = await request.json();

    const name =
      typeof body.name === "string" ? body.name.trim() : "";

    if (!name) {
      return NextResponse.json(
        {
          success: false,
          message: "Department name is required.",
        },
        { status: 400 },
      );
    }

    if (name.length > 255) {
      return NextResponse.json(
        {
          success: false,
          message: "Department name cannot exceed 255 characters.",
        },
        { status: 400 },
      );
    }

    // GET AUTHENTICATED USER
    const user = await getAuthenticatedUser();

    if (!user?.id) {
      return NextResponse.json(
        {
          success: false,
          message: "Unauthorized. Please log in again.",
        },
        { status: 401 },
      );
    }

    // CHECK DUPLICATE
    const existingDepartment = await prisma.department.findFirst({
      where: {
        name: {
          equals: name,
          mode: "insensitive",
        },
      },
    });

    if (existingDepartment) {
      return NextResponse.json(
        {
          success: false,
          message: "A department with this name already exists.",
        },
        { status: 409 },
      );
    }

    const customFields = normalizeCustomFields(body.customFields);

    // CREATE DEPARTMENT
    const department = await prisma.department.create({
      data: {
        name,
        ...(customFields !== undefined && { customFields }),

        createby: String(user.id),
        lastSyncAt: new Date(),
      },
    });

    const referenceCode = generateReferenceCode();

    await systemLog({
      event: "create",
      userId: String(user.id),
      entityId: String(department.id),
      entityType: "hr.department",
      referenceCode,
      description: `Department created: ${department.name}`,
      ipAddress:
        request.headers
          .get("x-forwarded-for")
          ?.split(",")[0]
          ?.trim() || null,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Department created successfully.",
        data: department,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("CREATE DEPARTMENT ERROR:", error);

    return NextResponse.json(
      {
        success: false,
        message: error?.message || "Failed to create department.",
      },
      { status: 500 },
    );
  }
}

// ======================================================
// PUT - UPDATE DEPARTMENT
// ======================================================

export async function PUT(request) {
  try {
    const accessError = await checkMenuAccess("department");
    if (accessError) return accessError;

    const body = await request.json();

    const id = Number(body.id);

    const name =
      typeof body.name === "string" ? body.name.trim() : "";

    if (!id || Number.isNaN(id)) {
      return NextResponse.json(
        {
          success: false,
          message: "Valid department ID is required.",
        },
        { status: 400 },
      );
    }

    if (!name) {
      return NextResponse.json(
        {
          success: false,
          message: "Department name is required.",
        },
        { status: 400 },
      );
    }

    if (name.length > 255) {
      return NextResponse.json(
        {
          success: false,
          message: "Department name cannot exceed 255 characters.",
        },
        { status: 400 },
      );
    }

    // GET AUTHENTICATED USER
    const user = await getAuthenticatedUser();

    if (!user?.id) {
      return NextResponse.json(
        {
          success: false,
          message: "Unauthorized. Please log in again.",
        },
        { status: 401 },
      );
    }

    // CHECK DEPARTMENT
    const existingDepartment = await prisma.department.findUnique({
      where: { id },
    });

    if (!existingDepartment) {
      return NextResponse.json(
        {
          success: false,
          message: "Department not found.",
        },
        { status: 404 },
      );
    }

    // CHECK DUPLICATE NAME
    const duplicate = await prisma.department.findFirst({
      where: {
        name: {
          equals: name,
          mode: "insensitive",
        },
        NOT: { id },
      },
    });

    if (duplicate) {
      return NextResponse.json(
        {
          success: false,
          message: "Another department with this name already exists.",
        },
        { status: 409 },
      );
    }

    // UPDATE DEPARTMENT
    const updateData = {
      name,
      updateby: String(user.id),
      lastSyncAt: new Date(),
    };

    if (
      Object.prototype.hasOwnProperty.call(body, "customFields")
    ) {
      updateData.customFields = normalizeCustomFields(
        body.customFields,
      );
    }

    const department = await prisma.department.update({
      where: { id },
      data: updateData,
    });

    const referenceCode = generateReferenceCode();

    await systemLog({
      event: "update",
      userId: String(user.id),
      entityId: String(department.id),
      entityType: "hr.department",
      referenceCode,
      description: `Department updated: ${department.name}`,
      ipAddress:
        request.headers
          .get("x-forwarded-for")
          ?.split(",")[0]
          ?.trim() || null,
    });

    return NextResponse.json({
      success: true,
      message: "Department updated successfully.",
      data: department,
    });
  } catch (error) {
    console.error("UPDATE DEPARTMENT ERROR:", error);

    return NextResponse.json(
      {
        success: false,
        message: error?.message || "Failed to update department.",
      },
      { status: 500 },
    );
  }
}

// ======================================================
// DELETE - DELETE DEPARTMENT
// ======================================================

export async function DELETE(request) {
  try {
    const accessError = await checkMenuAccess("department");
    if (accessError) return accessError;

    const { searchParams } = new URL(request.url);
    const id = Number(searchParams.get("id"));

    if (!id || Number.isNaN(id)) {
      return NextResponse.json(
        {
          success: false,
          message: "Valid department ID is required.",
        },
        { status: 400 },
      );
    }

    const department = await prisma.department.findUnique({
      where: { id },
    });

    if (!department) {
      return NextResponse.json(
        {
          success: false,
          message: "Department not found.",
        },
        { status: 404 },
      );
    }

    await prisma.department.delete({
      where: { id },
    });

    const user = await getAuthenticatedUser();
    const referenceCode = generateReferenceCode();

    await systemLog({
      event: "delete",
      userId: user?.id ? String(user.id) : null,
      entityId: String(department.id),
      entityType: "hr.department",
      referenceCode,
      description: `Department deleted: ${department.name}`,
      ipAddress:
        request.headers
          .get("x-forwarded-for")
          ?.split(",")[0]
          ?.trim() || null,
    });

    return NextResponse.json({
      success: true,
      message: "Department deleted successfully.",
    });
  } catch (error) {
    console.error("DELETE DEPARTMENT ERROR:", error);

    return NextResponse.json(
      {
        success: false,
        message: error?.message || "Failed to delete department.",
      },
      { status: 500 },
    );
  }
}
