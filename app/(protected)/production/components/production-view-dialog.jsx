"use client";

import {
  Calendar,
  CheckCircle,
  Clock,
  Factory,
  FileText,
  Package,
  User,
  XCircle,
} from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogBody,
  DialogTitle,
} from "@/components/ui/dialog";

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";

// =======================================================
// HELPERS
// =======================================================

const formatDate = (value) => {
  if (!value) return "-";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "-";

  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const formatValue = (value) => {
  if (value === null || value === undefined || value === "") {
    return "-";
  }

  return String(value);
};

// =======================================================
// COMPONENT
// =======================================================

export default function ProductionViewDialog({ open, closeDialog, item }) {
  if (!item) {
    return null;
  }

  const machineCode = item.machine?.machineCode || item.machineCode;
  const itemSku = item.item?.SKU || item.itemSKU;
  const unitAbbreviation =
    item.unit?.abbreviation || item.unitAbbreviation || "";

  const quantity = formatValue(item.productionQuantity);

  return (
    <Dialog open={open} onOpenChange={closeDialog}>
      <DialogContent
        className="mx-auto flex w-[calc(100%-2rem)] max-w-[486px] max-h-[90vh] flex-col gap-0 overflow-hidden px-4 sm:px-6 md:px-10"
        variant="fullscreen"
      >
        <DialogHeader>
          <DialogTitle>Production Details</DialogTitle>

          <DialogDescription>
            View complete production information.
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="min-h-0 flex-1 py-0 mb-5 ps-0 pe-3 -me-7">
          <DialogBody className="space-y-6">
            {/* PRODUCTION DATE */}
            <div className="rounded-lg border p-4">
              <div className="mb-2 flex items-center gap-2 font-semibold">
                <Calendar className="h-4 w-4" />
                Production Date
              </div>

              <p className="text-sm">{formatDate(item.productionDate)}</p>
            </div>

            {/* SHIFT */}
            <div className="rounded-lg border p-4">
              <div className="mb-2 flex items-center gap-2 font-semibold">
                <Clock className="h-4 w-4" />
                Shift
              </div>

              <p className="text-sm">
                {formatValue(item.shift?.name || item.shiftName)}
              </p>
            </div>

            {/* MACHINE */}
            <div className="rounded-lg border p-4">
              <div className="mb-2 flex items-center gap-2 font-semibold">
                <Factory className="h-4 w-4" />
                Machine
              </div>

              <p className="text-sm">
                {formatValue(item.machine?.machineName || item.machineName)}
              </p>

              {machineCode && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Machine Code: {machineCode}
                </p>
              )}
            </div>

            {/* ITEM */}
            <div className="rounded-lg border p-4">
              <div className="mb-2 flex items-center gap-2 font-semibold">
                <Package className="h-4 w-4" />
                Item
              </div>

              <p className="text-sm">
                {formatValue(item.item?.ItemName || item.itemName)}
              </p>

              {itemSku && (
                <p className="mt-1 text-xs text-muted-foreground">
                  SKU: {itemSku}
                </p>
              )}
            </div>

            {/* PRODUCTION QUANTITY */}
            <div className="rounded-lg border p-4">
              <div className="mb-2 flex items-center gap-2 font-semibold">
                <Package className="h-4 w-4" />
                Production Quantity
              </div>

              <p className="text-sm">
                {quantity}
                {quantity !== "-" && unitAbbreviation
                  ? ` ${unitAbbreviation}`
                  : ""}
              </p>
            </div>

            {/* REMARKS */}
            <div className="rounded-lg border p-4">
              <div className="mb-2 flex items-center gap-2 font-semibold">
                <FileText className="h-4 w-4" />
                Remarks
              </div>

              <p className="whitespace-pre-wrap break-words text-sm">
                {formatValue(item.remarks)}
              </p>
            </div>

            {/* STATUS */}
            <div className="rounded-lg border p-4">
              <div className="mb-2 flex items-center gap-2 font-semibold">
                {item.status ? (
                  <CheckCircle className="h-4 w-4 text-green-600" />
                ) : (
                  <XCircle className="h-4 w-4 text-red-600" />
                )}
                Status
              </div>

              <p className="text-sm">{item.status ? "Active" : "Inactive"}</p>
            </div>

            {/* CREATED AND UPDATED DATES */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-lg border p-4">
                <div className="mb-2 flex items-center gap-2 font-semibold">
                  <Calendar className="h-4 w-4" />
                  Created Date
                </div>

                <p className="text-sm">{formatDate(item.createdAt)}</p>
              </div>

              <div className="rounded-lg border p-4">
                <div className="mb-2 flex items-center gap-2 font-semibold">
                  <Calendar className="h-4 w-4" />
                  Updated Date
                </div>

                <p className="text-sm">{formatDate(item.updatedAt)}</p>
              </div>
            </div>

            {/* CREATED BY AND UPDATED BY */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-lg border p-4">
                <div className="mb-2 flex items-center gap-2 font-semibold">
                  <User className="h-4 w-4" />
                  Created By
                </div>

                <p className="break-words text-sm">
                  {formatValue(item.createdByName)}
                </p>
              </div>

              <div className="rounded-lg border p-4">
                <div className="mb-2 flex items-center gap-2 font-semibold">
                  <User className="h-4 w-4" />
                  Updated By
                </div>

                <p className="break-words text-sm">
                  {formatValue(item.updatedByName)}
                </p>
              </div>
            </div>

            {/* ID */}
            <div className="rounded-lg border p-4">
              <div className="mb-2 font-semibold">ID</div>

              <p className="break-all text-sm text-muted-foreground">
                {item.id || "-"}
              </p>
            </div>
          </DialogBody>
        </ScrollArea>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={closeDialog}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}