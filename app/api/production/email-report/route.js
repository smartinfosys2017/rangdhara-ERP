// app/api/production/email-report/route.js

import { NextResponse } from "next/server";
import * as XLSX from "xlsx";

import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/sendemail";
import { getAuthenticatedUser } from "@/lib/auth-user";

export const runtime = "nodejs";

// ---------------------------------------------------
// HELPERS
// ---------------------------------------------------

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function formatDateTime(value) {
    if (!value) return "";

    const date = new Date(value);

    return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("en-IN");
}

function formatDate(value) {
    if (!value) return "";

    const date = new Date(value);

    return Number.isNaN(date.getTime())
        ? ""
        : date.toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
        });
}

function parseDate(value, fieldName) {
    if (!value) return null;

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        throw new Error(`Invalid date provided for ${fieldName}.`);
    }

    return date;
}

function endOfDateExclusive(value, fieldName) {
    const date = parseDate(value, fieldName);

    if (!date) return null;

    date.setDate(date.getDate() + 1);

    return date;
}

function normalizeRecipients(input) {
    const list = Array.isArray(input) ? input : String(input ?? "").split(",");

    return [
        ...new Set(list.map((email) => String(email).trim()).filter(Boolean)),
    ];
}

const getShiftName = (item) => item?.shift?.name || "";
const getMachineName = (item) => item?.machine?.machineName || "";
const getMachineCode = (item) => item?.machine?.machineCode || "";
const getItemName = (item) => item?.item?.ItemName || "";
// Change these to match your schema.prisma (what the Production table stores)
const CREATED_BY_FIELD = "createby";
const UPDATED_BY_FIELD = "updateby";

function getUserDisplayName(u) {
    return (
        u?.name ||
        u?.fullName ||
        [u?.firstName, u?.lastName].filter(Boolean).join(" ") ||
        u?.username ||
        u?.email ||
        ""
    );
}

async function buildUserNameMap(records) {
    const ids = [
        ...new Set(
            records
                .flatMap((r) => [r?.[CREATED_BY_FIELD], r?.[UPDATED_BY_FIELD]])
                .filter(Boolean)
                .map(String),
        ),
    ];

    if (ids.length === 0) return new Map();

    const users = await prisma.user.findMany({
        where: { id: { in: ids } },
    });

    return new Map(users.map((u) => [String(u.id), getUserDisplayName(u)]));
}
// ---------------------------------------------------
// POST
// ---------------------------------------------------

export async function POST(request) {
    try {
        // 1. Authentication
        const user = await getAuthenticatedUser();

        if (!user) {
            return NextResponse.json(
                {
                    success: false,
                    message: "Unauthorized. Please sign in again.",
                },
                { status: 401 },
            );
        }

        // 2. Request body
        const body = await request.json();

        const {
            recipients,
            to,
            subject,
            message = "",
            attachExcel = true,
            selectedIds = [],
            filters = {},
        } = body;

        const recipientEmails = normalizeRecipients(recipients ?? to);

        if (recipientEmails.length === 0) {
            return NextResponse.json(
                {
                    success: false,
                    message: "Please provide at least one recipient email address.",
                },
                { status: 400 },
            );
        }

        const invalidEmails = recipientEmails.filter(
            (email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
        );

        if (invalidEmails.length > 0) {
            return NextResponse.json(
                {
                    success: false,
                    message: "One or more recipient email addresses are invalid.",
                    invalidEmails,
                },
                { status: 400 },
            );
        }

        if (!String(subject ?? "").trim()) {
            return NextResponse.json(
                {
                    success: false,
                    message: "Email subject is required.",
                },
                { status: 400 },
            );
        }

        if (
            !Array.isArray(selectedIds) ||
            selectedIds.some(
                (id) => id === null || id === undefined || typeof id !== "string",
            )
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "selectedIds must be an array of production IDs.",
                },
                { status: 400 },
            );
        }

        if (typeof attachExcel !== "boolean") {
            return NextResponse.json(
                {
                    success: false,
                    message: "attachExcel must be true or false.",
                },
                { status: 400 },
            );
        }

        // 3. Read filters
        const query = String(filters?.query ?? "").trim();

        const status = String(filters?.status ?? "all")
            .trim()
            .toLowerCase();

        const createdFrom = parseDate(filters?.createdFrom, "createdFrom");
        const createdTo = endOfDateExclusive(filters?.createdTo, "createdTo");
        const updatedFrom = parseDate(filters?.updatedFrom, "updatedFrom");
        const updatedTo = endOfDateExclusive(filters?.updatedTo, "updatedTo");

        if (createdFrom && createdTo && createdFrom >= createdTo) {
            return NextResponse.json(
                { success: false, message: "The creation date range is invalid." },
                { status: 400 },
            );
        }

        if (updatedFrom && updatedTo && updatedFrom >= updatedTo) {
            return NextResponse.json(
                { success: false, message: "The update date range is invalid." },
                { status: 400 },
            );
        }

        if (!["all", "active", "inactive"].includes(status)) {
            return NextResponse.json(
                {
                    success: false,
                    message: "Status must be all, active, or inactive.",
                },
                { status: 400 },
            );
        }

        // 4. Build Prisma filters
        const where = {
            deletedAt: null,
        };

        // Same search fields as the list page: item name, machine name, remarks
        if (query) {
            where.OR = [
                {
                    item: {
                        ItemName: { contains: query, mode: "insensitive" },
                    },
                },
                {
                    machine: {
                        machineName: { contains: query, mode: "insensitive" },
                    },
                },
                {
                    remarks: { contains: query, mode: "insensitive" },
                },
            ];
        }

        if (status === "active") {
            where.status = true;
        } else if (status === "inactive") {
            where.status = false;
        }

        if (selectedIds.length > 0) {
            where.id = { in: selectedIds };
        }

        if (createdFrom || createdTo) {
            where.createdAt = {};
            if (createdFrom) where.createdAt.gte = createdFrom;
            if (createdTo) where.createdAt.lt = createdTo;
        }

        if (updatedFrom || updatedTo) {
            where.updatedAt = {};
            if (updatedFrom) where.updatedAt.gte = updatedFrom;
            if (updatedTo) where.updatedAt.lt = updatedTo;
        }

        // 5. Fetch productions
        // NOTE: adjust model name / relation names to match your schema.prisma
        const productions = await prisma.Production.findMany({
            where,
            orderBy: {
                createdAt: "desc",
            },
            include: {
                shift: { select: { name: true } },
                machine: { select: { machineName: true, machineCode: true } },
                item: { select: { ItemName: true, SKU: true } },
            },
        });

        if (productions.length === 0) {
            return NextResponse.json(
                {
                    success: false,
                    message: "No production records match the selected IDs and filters.",
                },
                { status: 404 },
            );
        }
        const userNames = await buildUserNameMap(productions);

        const resolveUser = (value) =>
            value ? userNames.get(String(value)) || String(value) : "";

        // 6. Generate Excel attachment
        let attachments = [];
        let fileName = null;

        if (attachExcel) {
            const rows = productions.map((item) => ({
                ID: item.id,
                "Production Date": formatDate(item.productionDate),
                Shift: getShiftName(item),
                "Machine Name": getMachineName(item),
                "Machine Code": getMachineCode(item),
                "Item Name": getItemName(item),
                "Production Quantity": item.productionQuantity ?? "",
                Remarks: item.remarks ?? "",
                Status: item.status ? "Active" : "Inactive",
                "Created Date": formatDateTime(item.createdAt),
                "Created By": resolveUser(item[CREATED_BY_FIELD]),
                "Updated Date": formatDateTime(item.updatedAt),
                "Updated By": resolveUser(item[UPDATED_BY_FIELD]),
            }));

            const worksheet = XLSX.utils.json_to_sheet(rows);

            worksheet["!cols"] = [
                { wch: 38 }, // ID
                { wch: 16 }, // Production Date
                { wch: 18 }, // Shift
                { wch: 24 }, // Machine Name
                { wch: 16 }, // Machine Code
                { wch: 28 }, // Item Name
                { wch: 20 }, // Production Quantity
                { wch: 32 }, // Remarks
                { wch: 12 }, // Status
                { wch: 22 }, // Created Date
                { wch: 20 }, // Created By
                { wch: 22 }, // Updated Date
                { wch: 20 }, // Updated By
            ];

            const workbook = XLSX.utils.book_new();

            XLSX.utils.book_append_sheet(workbook, worksheet, "Production");

            const excelBuffer = XLSX.write(workbook, {
                type: "buffer",
                bookType: "xlsx",
            });

            fileName = `production-report-${new Date()
                .toISOString()
                .slice(0, 10)}.xlsx`;

            attachments = [
                {
                    filename: fileName,
                    content: excelBuffer,
                    contentType:
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                },
            ];
        }

        // 7. Build email content
        const plainMessage = String(message || "").trim();

        const defaultMessage = "Please find the Production report for your review.";

        const emailText = [
            plainMessage || defaultMessage,
            "",
            `Total production records: ${productions.length}`,
            attachExcel ? `Attachment: ${fileName}` : "No Excel attachment included.",
            "",
            "Regards,",
            "Production Management Team",
        ].join("\n");

        const safeMessage = escapeHtml(plainMessage || defaultMessage).replace(
            /\r\n|\r|\n/g,
            "<br>",
        );

        const emailHtml = `
      <div style="font-family:Arial,sans-serif;color:#333;line-height:1.7">
        <h2 style="margin-bottom:16px">Production Report</h2>

        <p>${safeMessage}</p>

        <p>
          <strong>Total production records:</strong>
          ${productions.length}
        </p>

        <p>
          ${attachExcel
                ? "The Excel report is attached to this email."
                : "No Excel attachment was requested."
            }
        </p>

        <p>Regards,<br>Production Management Team</p>
      </div>
    `;

        // 8. Send email
        const result = await sendEmail({
            to: recipientEmails.join(", "),
            subject: String(subject).trim(),
            text: emailText,
            html: emailHtml,
            attachments,
        });

        // 9. Return result
        return NextResponse.json({
            success: true,
            message: result.queued
                ? "Production report email added to the queue."
                : "Production report email sent successfully.",
            status: result.status,
            queued: result.queued,
            sent: result.sent,
            queueId: result.queueId,
            recipients: recipientEmails,
            productionCount: productions.length,
            attachmentIncluded: attachments.length > 0,
            fileName,
            filters: {
                query,
                status,
                createdFrom: filters?.createdFrom || "",
                createdTo: filters?.createdTo || "",
                updatedFrom: filters?.updatedFrom || "",
                updatedTo: filters?.updatedTo || "",
            },
        });
    } catch (error) {
        console.error("[PRODUCTION_EMAIL_REPORT]", error);

        return NextResponse.json(
            {
                success: false,
                message:
                    error.message || "Failed to generate or send the production report.",
            },
            { status: 500 },
        );
    }
}