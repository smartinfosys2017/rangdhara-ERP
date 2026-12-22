"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";

const formatDate = (value) => {
  if (!value) return "-";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "-"
    : d.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
};

const approvalVariant = (status) => {
  switch (String(status || "").toUpperCase()) {
    case "APPROVED":
      return "success";
    case "REJECTED":
      return "destructive";
    case "CLOSED":
      return "secondary";
    default:
      return "warning";
  }
};

export default function RequisitionSlipViewDialog({
  open,
  closeDialog,
  record,
}) {
  if (!record) return null;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && closeDialog?.()}>
      <DialogContent className="flex max-h-[90vh] w-[95vw] max-w-[960px] flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b px-6 py-4">
          <DialogTitle className="flex items-center gap-3 flex-wrap">
            <span>Requisition Slip: {record.requisitionNumber}</span>
            <Badge variant={approvalVariant(record.approvalStatus)} size="sm">
              {record.approvalStatus || "PENDING"}
            </Badge>
            <Badge variant={record.status ? "success" : "secondary"} size="sm">
              {record.status ? "Active" : "Inactive"}
            </Badge>
          </DialogTitle>
        </DialogHeader>

        <ScrollArea className="max-h-[calc(90vh-140px)]">
          <DialogBody className="space-y-6 px-6 py-5">
            <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2 lg:grid-cols-3 text-sm">
              <div>
                <div className="text-xs text-muted-foreground">
                  Requisition Date
                </div>
                <div className="font-medium">
                  {formatDate(record.requisitionDate)}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Department</div>
                <div className="font-medium">{record.departmentName || "-"}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">
                  Delivery Within Days
                </div>
                <div className="font-medium">
                  {record.deliveryWithinDays ?? 0} day(s)
                </div>
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <div className="text-xs text-muted-foreground">Purpose</div>
                <div className="font-medium">{record.purpose || "-"}</div>
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <div className="text-xs text-muted-foreground">Remarks</div>
                <div className="whitespace-pre-wrap">{record.remarks || "-"}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Created By</div>
                <div>{record.createdByName || "-"}</div>
                <div className="text-xs text-muted-foreground">
                  {formatDate(record.createdAt)}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Updated By</div>
                <div>{record.updatedByName || "-"}</div>
                <div className="text-xs text-muted-foreground">
                  {formatDate(record.updatedAt)}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-sm font-semibold">
                Items ({record.items?.length || 0})
              </h4>
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2.5 text-left">#</th>
                      <th className="px-3 py-2.5 text-left">Item Group</th>
                      <th className="px-3 py-2.5 text-left">Item Name</th>
                      <th className="px-3 py-2.5 text-left">Condition</th>
                      <th className="px-3 py-2.5 text-left">Brand / Mfr.</th>
                      <th className="px-3 py-2.5 text-right">Qty</th>
                      <th className="px-3 py-2.5 text-left">Display Units</th>
                      <th className="px-3 py-2.5 text-left">Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(record.items || []).map((item, idx) => (
                      <tr key={item.id || idx} className="border-t">
                        <td className="px-3 py-2.5">{idx + 1}</td>
                        <td className="px-3 py-2.5">{item.groupName || "-"}</td>
                        <td className="px-3 py-2.5 font-medium">
                          {item.itemName || "-"}
                        </td>
                        <td className="px-3 py-2.5">
                          {item.itemConditionName || "-"}
                        </td>
                        <td className="px-3 py-2.5">
                          {item.brandLabel || "-"}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap font-medium">
                          {item.qty}{" "}
                          <span className="text-muted-foreground">
                            {item.unitAbbreviation || item.unitName || ""}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          {(item.displayUnits || [])
                            .filter(
                              (du) =>
                                du.qty !== "" &&
                                du.qty !== null &&
                                du.qty !== undefined
                            )
                            .map(
                              (du) =>
                                `${du.qty} ${du.abbreviation || du.unitName}`
                            )
                            .join(", ") || "-"}
                        </td>
                        <td className="px-3 py-2.5">{item.remarks || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </DialogBody>
        </ScrollArea>

        <DialogFooter className="shrink-0 border-t px-6 py-4">
          <Button type="button" variant="outline" onClick={closeDialog}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
