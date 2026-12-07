"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { format } from "date-fns";
import {
    CalendarIcon,
    Check,
    ChevronsUpDown,
    Search,
    Plus,
    Minus,
    Trash2,
} from "lucide-react";

import { Calendar } from "@/components/ui/calendar";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogBody,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
    ScrollArea,
    ScrollBar,
} from "@/components/ui/scroll-area";
import { MultiSelect } from "@/components/ui/multi-select";

import {
    RiCheckboxCircleFill,
    RiErrorWarningFill,
} from "@remixicon/react";

import {
    Alert,
    AlertIcon,
    AlertTitle,
} from "@/components/ui/alert";

import ProductionCustomFields, {
    validateRequiredCustomFields,
} from "./production-custom-fields";

// ======================================================
// API
// ======================================================

const API = {
    dropdowns: "/api/production?type=dropdowns",
    production: "/api/production",
    departments: "/api/hr/departments",
    staff: "/api/production?type=staff",
};

// ======================================================
// HELPERS
// ======================================================

const getToday = () => {
    const date = new Date();
    date.setDate(date.getDate() - 1);
    return format(date, "yyyy-MM-dd");
};

const createEntry = () => ({
    rowId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    departmentIds: [],
    staffIds: [],
    machineId: "",
    itemId: "",
    productionQuantity: "",
    remarks: "",
    customFields: {},
});

const getResponseList = (result) => {
    if (Array.isArray(result)) return result;
    if (Array.isArray(result?.data)) return result.data;
    if (Array.isArray(result?.data?.data)) return result.data.data;
    if (Array.isArray(result?.data?.positions)) return result.data.positions;
    if (Array.isArray(result?.data?.items)) return result.data.items;
    if (Array.isArray(result?.positions)) return result.positions;
    if (Array.isArray(result?.items)) return result.items;
    if (Array.isArray(result?.results)) return result.results;

    return [];
};

const getItemId = (item) =>
    item?.id || item?.ItemMasterid || item?.itemId || "";

const getItemName = (item) =>
    item?.ItemName || item?.itemName || item?.name || "";

const getItemUnitId = (item) =>
    item?.Unitid ||
    item?.unitId ||
    item?.unit?.id ||
    item?.Unit?.id ||
    "";

const getItemUnitLabel = (item, units = []) => {
    const unitId = getItemUnitId(item);

    const unit =
        units.find((record) => String(record.id) === String(unitId)) ||
        item?.unit ||
        item?.Unit ||
        null;

    const unitName =
        unit?.unitName ||
        item?.unitName ||
        item?.UnitName ||
        "";

    const abbreviation =
        unit?.abbreviation ||
        item?.unitAbbreviation ||
        item?.abbreviation ||
        "";

    if (unitName && abbreviation) {
        return `${unitName} (${abbreviation})`;
    }

    return unitName || abbreviation || "";
};


const normalizeText = (value) =>
    String(value || "").trim().toLowerCase();

const machineHasItem = (machine, item) => {
    const itemId = String(getItemId(item));
    const itemName = normalizeText(getItemName(item));

    return (machine.itemDetails || []).some((detail) => {
        const selectedItem = String(detail.Selecteditem || "").trim();

        return (
            selectedItem === itemId ||
            normalizeText(selectedItem) === itemName
        );
    });
};


const getMachineDepartmentIds = (machine) =>
    Array.isArray(machine?.departmentIds)
        ? machine.departmentIds.map(String)
        : [];

const getMachineStaffIds = (machine) =>
    Array.isArray(machine?.staffIds)
        ? machine.staffIds.map(String)
        : [];

const fetchJson = async (url, key) => {
    const response = await fetch(url, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
    });

    const contentType = response.headers.get("content-type") || "";

    if (!contentType.includes("application/json")) {
        throw new Error(
            `Invalid API response from ${url}. HTTP Status: ${response.status}`,
        );
    }

    const result = await response.json();

    if (!response.ok || result.success === false) {
        throw new Error(result.message || `Failed to load ${key}.`);
    }

    return result;
};

const toTitleCase = (value = "") =>
    String(value)
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .replace(/[_-]+/g, " ")
        .toLowerCase()
        .replace(/\b\w/g, (char) => char.toUpperCase());

const capitalizeWords = (value = "") =>
    String(value).replace(/(^|\s)([a-z])/g, (_, space, char) =>
        `${space}${char.toUpperCase()}`,
    );

const formatShiftTime = (value) => {
    if (!value) return "--";

    const match = String(value).match(/(\d{1,2}):(\d{2})/);

    if (!match) return String(value);

    const hours = Number(match[1]);
    const minutes = match[2];
    const period = hours >= 12 ? "PM" : "AM";
    const hour12 = hours % 12 || 12;

    return `${String(hour12).padStart(2, "0")}:${minutes} ${period}`;
};

const getShiftLabel = (shift) =>
    `${shift?.name || ""} (${formatShiftTime(
        shift?.inTime,
    )} - ${formatShiftTime(shift?.outTime)})`;

const getDepartmentName = (department) =>
    department?.name ||
    department?.departmentName ||
    `Department #${department?.id}`;

const getStaffName = (staff, positions = []) => {
    const name =
        `${staff?.firstName || ""} ${staff?.lastName || ""}`.trim() ||
        staff?.email ||
        `Staff #${staff?.id}`;

    const position = positions.find(
        (item) => String(item.id) === String(staff?.positionId)
    );

    const designation =
        position?.positionName ||
        position?.name ||
        "";

    return designation ? `${name} (${designation})` : name;
};
// ======================================================
// TOASTS
// ======================================================

const showSuccessToast = (message) => {
    toast.custom(
        () => (
            <Alert variant="mono" icon="success">
                <AlertIcon>
                    <RiCheckboxCircleFill />
                </AlertIcon>
                <AlertTitle>{message}</AlertTitle>
            </Alert>
        ),
        { position: "top-center" },
    );
};

const showErrorToast = (message) => {
    toast.custom(
        (t) => (
            <Alert
                variant="mono"
                icon="destructive"
                close={true}
                onClose={() => toast.dismiss(t)}
            >
                <AlertIcon>
                    <RiErrorWarningFill />
                </AlertIcon>
                <AlertTitle>{message}</AlertTitle>
            </Alert>
        ),
        { position: "top-center" },
    );
};

// ======================================================
// SEARCHABLE DROPDOWN
// ======================================================

function SearchableDropdown({
    label,
    placeholder,
    searchPlaceholder,
    value,
    options,
    getOptionId,
    getOptionLabel,
    getOptionDescription,
    onChange,
    disabled,
    loading,
    error,
}) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState("");

    const filteredOptions = useMemo(() => {
        const query = search.trim().toLowerCase();

        if (!query) return options;

        return options.filter((option) => {
            const optionLabel = String(getOptionLabel(option) || "");
            const description = String(
                getOptionDescription?.(option) || "",
            );

            return `${optionLabel} ${description}`
                .toLowerCase()
                .includes(query);
        });
    }, [options, search, getOptionLabel, getOptionDescription]);

    const selected = options.find(
        (option) =>
            String(getOptionId(option)) === String(value),
    );

    return (
        <div className="min-w-0 space-y-1.5">
            <label className="block text-xs font-medium">
                {toTitleCase(label)}{" "}
                <span className="text-destructive">*</span>
            </label>

            <Popover
                open={open}
                onOpenChange={(nextOpen) => {
                    setOpen(nextOpen);
                    if (!nextOpen) setSearch("");
                }}
            >
                <PopoverTrigger asChild>
                    <Button
                        type="button"
                        variant="outline"
                        role="combobox"
                        aria-expanded={open}
                        disabled={disabled || loading}
                        className="h-9 w-full justify-between px-2.5 text-xs font-normal"
                    >
                        <span className="min-w-0 flex-1 truncate text-left">
                            {loading
                                ? "Loading..."
                                : selected
                                    ? capitalizeWords(
                                        getOptionLabel(selected) || "",
                                    )
                                    : placeholder}
                        </span>

                        <ChevronsUpDown className="ml-1 size-3.5 shrink-0 opacity-50" />
                    </Button>
                </PopoverTrigger>

                <PopoverContent
                    align="start"
                    className="w-[var(--radix-popover-trigger-width)] p-0"
                >
                    <div className="flex items-center border-b px-3">
                        <Search className="mr-2 size-4 shrink-0 text-muted-foreground" />

                        <Input
                            value={search}
                            onChange={(event) =>
                                setSearch(event.target.value)
                            }
                            placeholder={searchPlaceholder}
                            className="h-10 border-0 shadow-none focus-visible:ring-0"
                        />
                    </div>

                    <div className="max-h-56 overflow-y-auto overscroll-contain">
                        <div className="p-1">
                            <button
                                type="button"
                                onClick={() => {
                                    onChange("");
                                    setOpen(false);
                                    setSearch("");
                                }}
                                className="flex w-full items-center justify-between rounded-sm px-3 py-2 text-left text-sm hover:bg-accent"
                            >
                                <span className="text-muted-foreground">
                                    {placeholder}
                                </span>

                                <Check
                                    className={`size-4 ${!value
                                        ? "opacity-100"
                                        : "opacity-0"
                                        }`}
                                />
                            </button>

                            {filteredOptions.length > 0 ? (
                                filteredOptions.map((option) => {
                                    const optionId = getOptionId(option);

                                    return (
                                        <button
                                            key={optionId}
                                            type="button"
                                            onClick={() => {
                                                onChange(String(optionId));
                                                setOpen(false);
                                                setSearch("");
                                            }}
                                            className="flex w-full items-center justify-between gap-2 rounded-sm px-3 py-2 text-left text-sm hover:bg-accent"
                                        >
                                            <span className="min-w-0 flex-1 truncate">
                                                {capitalizeWords(
                                                    getOptionLabel(option) || "",
                                                )}
                                            </span>

                                            <Check
                                                className={`size-4 shrink-0 ${String(value) ===
                                                    String(optionId)
                                                    ? "opacity-100"
                                                    : "opacity-0"
                                                    }`}
                                            />
                                        </button>
                                    );
                                })
                            ) : (
                                <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                                    No options found.
                                </p>
                            )}
                        </div>
                    </div>
                </PopoverContent>
            </Popover>

            {error && (
                <p className="text-xs text-destructive">{error}</p>
            )}
        </div>
    );
}

// ======================================================
// COMPONENT
// ======================================================

export default function ProductionBulkAddDialog({
    open,
    closeDialog,
    onSuccess,
}) {
    const createTab = (name = "Production 1") => ({
        tabId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        name,
        productionDate: getToday(),
        shiftId: "",
        entries: [createEntry()],
    });

    const [tabs, setTabs] = useState([createTab()]);
    const [addTabError, setAddTabError] = useState("");
    const [activeTabId, setActiveTabId] = useState(null);
    const [errors, setErrors] = useState({});
    const [saveErrors, setSaveErrors] = useState({});
    const [saving, setSaving] = useState(false);
    const [loadingDropdowns, setLoadingDropdowns] = useState(false);
    const [positions, setPositions] = useState([]);

    const [shifts, setShifts] = useState([]);
    const [machines, setMachines] = useState([]);
    const [items, setItems] = useState([]);
    const [units, setUnits] = useState([]);
    const [departments, setDepartments] = useState([]);

    const [staffByEntry, setStaffByEntry] = useState({});
    const [loadingStaffByEntry, setLoadingStaffByEntry] = useState({});

    const [customFieldDefinitions, setCustomFieldDefinitions] = useState([]);
    const [commonErrors, setCommonErrors] = useState({});

    const activeTab = tabs.find((tab) => tab.tabId === activeTabId) || tabs[0];

    const entries = activeTab?.entries || [];
    const productionDate = activeTab?.productionDate || "";
    const shiftId = activeTab?.shiftId || "";

    // ======================================================
    // INITIALIZE
    // ======================================================

    useEffect(() => {
        if (!open) return;

        const firstTab = createTab("Production 1");

        setTabs([firstTab]);
        setActiveTabId(firstTab.tabId);

        setErrors({});
        setCommonErrors({});
        setSaveErrors({});
        setStaffByEntry({});
        setLoadingStaffByEntry({});
    }, [open]);

    // ======================================================
    // LOAD DROPDOWNS
    // ======================================================

    useEffect(() => {
        if (!open) return;

        let cancelled = false;

        const loadDropdowns = async () => {
            setLoadingDropdowns(true);

            try {
                const [dropdownResult, departmentResult, positionResult] =
                    await Promise.allSettled([
                        fetchJson(API.dropdowns, "production dropdowns"),
                        fetchJson(API.departments, "departments"),
                        fetchJson(
                            "/api/hr/Position?page=1&limit=10000&sort=createdAt&dir=desc",
                            "positions"
                        ),
                    ]);

                if (cancelled) return;

                if (departmentResult.status === "fulfilled") {
                    setDepartments(
                        getResponseList(departmentResult.value),
                    );
                } else {
                    console.error(
                        "PRODUCTION DEPARTMENTS ERROR:",
                        departmentResult.reason,
                    );
                    setDepartments([]);
                }
                if (positionResult.status === "fulfilled") {
                    setPositions(getResponseList(positionResult.value));
                } else {
                    console.error("PRODUCTION POSITIONS ERROR:", positionResult.reason);
                    setPositions([]);
                }

                if (dropdownResult.status === "fulfilled") {
                    const data = dropdownResult.value?.data || {};
                    setShifts(
                        Array.isArray(data.shifts) ? data.shifts : [],
                    );
                    setMachines(
                        (Array.isArray(data?.machines) ? data.machines : []).map(
                            (machine) => ({
                                ...machine,
                                departmentIds: Array.isArray(machine.departmentIds)
                                    ? machine.departmentIds.map(String)
                                    : [],
                                staffIds: Array.isArray(machine.staffIds)
                                    ? machine.staffIds.map(String)
                                    : [],
                                itemDetails: Array.isArray(machine.itemDetails)
                                    ? machine.itemDetails
                                    : [],
                            })
                        )
                    );
                    setItems(
                        Array.isArray(data.items) ? data.items : [],
                    );
                    setUnits(
                        Array.isArray(data.units) ? data.units : [],
                    );
                } else {
                    console.error(
                        "PRODUCTION DROPDOWNS ERROR:",
                        dropdownResult.reason,
                    );

                    showErrorToast(
                        dropdownResult.reason?.message ||
                        "Failed to load dropdowns.",
                    );

                    setShifts([]);
                    setMachines([]);
                    setItems([]);
                    setUnits([]);
                }
            } finally {
                if (!cancelled) setLoadingDropdowns(false);
            }
        };

        void loadDropdowns();

        return () => {
            cancelled = true;
        };
    }, [open]);

    // ======================================================
    // LOAD STAFF INDEPENDENTLY FOR EACH ENTRY
    // ======================================================

    const staffRequestKey = entries
        .map(
            (entry) =>
                `${entry.rowId}:${entry.departmentIds.join(",")}`,
        )
        .join("|");

    useEffect(() => {
        if (!open) return;

        let cancelled = false;

        const loadStaffForEntries = async () => {
            const requests = entries.map(async (entry) => {
                const departmentKey = entry.departmentIds.join(",");

                if (!departmentKey) {
                    setStaffByEntry((prev) => ({
                        ...prev,
                        [entry.rowId]: [],
                    }));

                    setLoadingStaffByEntry((prev) => ({
                        ...prev,
                        [entry.rowId]: false,
                    }));

                    return;
                }

                setLoadingStaffByEntry((prev) => ({
                    ...prev,
                    [entry.rowId]: true,
                }));

                try {
                    const result = await fetchJson(
                        `${API.staff}&departmentIds=${encodeURIComponent(
                            departmentKey,
                        )}`,
                        "staff",
                    );

                    if (cancelled) return;

                    const list = getResponseList(result);

                    setStaffByEntry((prev) => ({
                        ...prev,
                        [entry.rowId]: list,
                    }));

                    const validIds = new Set(
                        list.map((staff) => String(staff.id)),
                    );

                    setEntries((prev) =>
                        prev.map((current) => {
                            if (current.rowId !== entry.rowId) {
                                return current;
                            }

                            const staffIds = current.staffIds.filter(
                                (id) => validIds.has(String(id)),
                            );

                            return {
                                ...current,
                                staffIds,
                            };
                        }),
                    );
                } catch (error) {
                    if (cancelled) return;

                    console.error(
                        "PRODUCTION STAFF ERROR:",
                        error,
                    );

                    setStaffByEntry((prev) => ({
                        ...prev,
                        [entry.rowId]: [],
                    }));
                } finally {
                    if (!cancelled) {
                        setLoadingStaffByEntry((prev) => ({
                            ...prev,
                            [entry.rowId]: false,
                        }));
                    }
                }
            });

            await Promise.all(requests);
        };

        void loadStaffForEntries();

        return () => {
            cancelled = true;
        };
    }, [open, staffRequestKey]);

    // ======================================================
    // DROPDOWN OPTIONS
    // ======================================================

    const departmentOptions = useMemo(
        () =>
            departments.map((department) => ({
                label: capitalizeWords(
                    getDepartmentName(department),
                ),
                value: String(department.id),
            })),
        [departments],
    );

    const addProductionTab = () => {
        setAddTabError("");

        if (!activeTab?.productionDate) {
            setAddTabError("productionDate");
            return;
        }

        if (!activeTab?.shiftId) {
            setAddTabError("shiftId");
            return;
        }

        const productionDate = activeTab.productionDate.slice(0, 10);
        const shiftId = String(activeTab.shiftId);

        const duplicateTab = tabs.find(
            (tab) =>
                tab.tabId !== activeTabId &&
                tab.productionDate?.slice(0, 10) === productionDate &&
                String(tab.shiftId) === shiftId
        );

        if (duplicateTab) {
            setAddTabError("shiftId");

            return;
        }

        const newTab = createTab(`Production ${tabs.length + 1}`);
        setTabs((prev) => [...prev, newTab]);
        setActiveTabId(newTab.tabId);
    };

    const removeProductionTab = (tabId) => {
        if (tabs.length <= 1) return;

        const remainingTabs = tabs.filter((tab) => tab.tabId !== tabId);

        setTabs(remainingTabs);

        if (activeTabId === tabId) {
            setActiveTabId(remainingTabs[0].tabId);
        }
    };

    const updateActiveTab = (field, value) => {
        setAddTabError("");

        setTabs((prev) =>
            prev.map((tab) =>
                tab.tabId === activeTabId
                    ? { ...tab, [field]: value }
                    : tab
            )
        );

        setCommonErrors((prev) => ({
            ...prev,
            [activeTabId]: {
                ...(prev[activeTabId] || {}),
                [field]: "",
            },
        }));
    };

    const updateActiveTabEntries = (updater) => {
        setTabs((prev) =>
            prev.map((tab) =>
                tab.tabId === activeTabId
                    ? {
                        ...tab,
                        entries:
                            typeof updater === "function"
                                ? updater(tab.entries)
                                : updater,
                    }
                    : tab
            )
        );
    };

    // Keep existing entry handlers working with the active tab.
    const setEntries = (updater) => {
        updateActiveTabEntries(updater);
    };

    // ======================================================
    // ENTRY HELPERS
    // ======================================================

    const updateEntry = (rowId, field, value) => {
        setEntries((prev) =>
            prev.map((entry) =>
                entry.rowId === rowId
                    ? { ...entry, [field]: value }
                    : entry
            )
        );

        setErrors((prev) => ({
            ...prev,
            [rowId]: {
                ...(prev[rowId] || {}),
                [field]: "",
            },
        }));

        setSaveErrors((prev) => {
            const next = { ...prev };
            delete next[rowId];
            return next;
        });
    };

    // Insert a new entry right after the clicked one
    const addEntryAfter = (rowId) => {
        setEntries((prev) => {
            const index = prev.findIndex((entry) => entry.rowId === rowId);
            const next = [...prev];
            next.splice(index + 1, 0, createEntry());
            return next;
        });
    };

    const removeEntry = (rowId) => {
        // Same behaviour as company info: removing the last row resets it
        if (entries.length <= 1) {
            clearEntry(rowId);
            return;
        }

        setEntries((prev) => prev.filter((entry) => entry.rowId !== rowId));

        const dropKey = (setter) =>
            setter((prev) => {
                const next = { ...prev };
                delete next[rowId];
                return next;
            });

        dropKey(setErrors);
        dropKey(setSaveErrors);
        dropKey(setStaffByEntry);
        dropKey(setLoadingStaffByEntry);
    };

    const clearEntry = (rowId) => {
        setEntries((prev) =>
            prev.map((entry) =>
                entry.rowId === rowId
                    ? {
                        ...createEntry(),
                        rowId,
                    }
                    : entry,
            ),
        );

        setErrors((prev) => {
            const next = { ...prev };
            delete next[rowId];
            return next;
        });

        setSaveErrors((prev) => {
            const next = { ...prev };
            delete next[rowId];
            return next;
        });

        setStaffByEntry((prev) => ({
            ...prev,
            [rowId]: [],
        }));

        setLoadingStaffByEntry((prev) => ({
            ...prev,
            [rowId]: false,
        }));
    };

    const handleDepartmentsChange = (rowId, values) => {
        const selected = Array.isArray(values)
            ? values.map(String)
            : [];

        setEntries((prev) =>
            prev.map((entry) =>
                entry.rowId === rowId
                    ? {
                        ...entry,
                        departmentIds: selected,
                        staffIds: selected.length
                            ? entry.staffIds
                            : [],
                    }
                    : entry,
            ),
        );
        setSaveErrors((prev) => {
            const next = { ...prev };
            delete next[rowId];
            return next;
        });
    };

    const handleMachineChange = (rowId, machineId) => {
        const selectedMachine = machines.find(
            (machine) => String(machine.id) === String(machineId)
        );

        console.log("SELECTED MACHINE:", selectedMachine);
        console.log("MACHINE DEPARTMENTS:", selectedMachine?.departmentIds);
        console.log("MACHINE STAFF:", selectedMachine?.staffIds);
        console.log("AVAILABLE DEPARTMENTS:", departments);

        const departmentIds = getMachineDepartmentIds(selectedMachine);
        const staffIds = getMachineStaffIds(selectedMachine);

        console.log("FINAL DEPARTMENT IDS:", departmentIds);
        console.log("FINAL STAFF IDS:", staffIds);

        setEntries((prev) =>
            prev.map((entry) =>
                entry.rowId === rowId
                    ? {
                        ...entry,
                        machineId: machineId || "",
                        departmentIds,
                        staffIds,
                    }
                    : entry
            )
        );

        setErrors((prev) => ({
            ...prev,
            [rowId]: {
                ...(prev[rowId] || {}),
                machineId: "",
            },
        }));

        setSaveErrors((prev) => {
            const next = { ...prev };
            delete next[rowId];
            return next;
        });
    };


    const handleItemChange = (rowId, itemId) => {
        const selectedItem = items.find(
            (item) => String(getItemId(item)) === String(itemId)
        );

        if (!selectedItem) {
            setEntries((prev) =>
                prev.map((entry) =>
                    entry.rowId === rowId
                        ? {
                            ...entry,
                            itemId: "",
                            machineId: "",
                            departmentIds: [],
                            staffIds: [],
                        }
                        : entry
                )
            );
            return;
        }

        // First try the machine assigned directly to the item.
        let matchedMachine = machines.find(
            (machine) =>
                String(machine.id) === String(selectedItem.Machineid)
        );

        // Fallback: match item through machine itemDetails.
        if (!matchedMachine) {
            matchedMachine = machines.find((machine) =>
                machineHasItem(machine, selectedItem)
            );
        }

        const departmentIds = getMachineDepartmentIds(matchedMachine);
        const staffIds = getMachineStaffIds(matchedMachine);

        setEntries((prev) =>
            prev.map((entry) =>
                entry.rowId === rowId
                    ? {
                        ...entry,
                        itemId: String(itemId),
                        unitId: getItemUnitId(selectedItem),
                        machineId: matchedMachine?.id
                            ? String(matchedMachine.id)
                            : "",
                        departmentIds,
                        staffIds,
                    }
                    : entry
            )
        );

        setErrors((prev) => ({
            ...prev,
            [rowId]: {
                ...(prev[rowId] || {}),
                itemId: "",
                machineId: "",
            },
        }));

        setSaveErrors((prev) => {
            const next = { ...prev };
            delete next[rowId];
            return next;
        });
    };

    // ======================================================
    // VALIDATION
    // ======================================================

    const validateEntries = () => {
        const newErrors = {};
        const newCommonErrors = {};
        const submittedCombinations = new Map();

        let valid = true;
        const seenDateShift = new Set();

        for (const tab of tabs) {
            const date = tab.productionDate?.slice(0, 10);
            const shiftId = tab.shiftId ? String(tab.shiftId) : "";

            if (!date || !shiftId) continue;

            const key = `${date}_${shiftId}`;

            if (seenDateShift.has(key)) {
                setCommonErrors((prev) => ({
                    ...prev,
                    [tab.tabId]: {
                        ...(prev[tab.tabId] || {}),
                        shiftId: "This shift is already added for the selected date.",
                    },
                }));

                isValid = false;
            } else {
                seenDateShift.add(key);
            }
        }
        tabs.forEach((tab) => {
            const selectedShift = shifts.find(
                (shift) => String(shift.id) === String(tab.shiftId)
            );

            const tabErrors = {};

            if (!tab.productionDate) {
                tabErrors.productionDate = "Production date is required.";
                valid = false;
            }

            if (!tab.shiftId || !selectedShift) {
                tabErrors.shiftId = "Please select a valid shift.";
                valid = false;
            }

            if (Object.keys(tabErrors).length > 0) {
                newCommonErrors[tab.tabId] = tabErrors;
            }

            tab.entries.forEach((entry) => {
                const rowErrors = {};

                const selectedMachine = machines.find(
                    (machine) =>
                        String(machine.id) === String(entry.machineId)
                );

                const selectedItem = items.find(
                    (item) =>
                        String(getItemId(item)) === String(entry.itemId)
                );

                if (!entry.machineId || !selectedMachine) {
                    rowErrors.machineId = "Please select a valid machine.";
                }

                if (!entry.itemId || !selectedItem) {
                    rowErrors.itemId = "Please select a valid item.";
                }

                // Check duplicate item/date combinations across all tabs.
                if (entry.itemId && tab.productionDate) {
                    const productionDay = tab.productionDate.slice(0, 10);
                    const combinationKey = `${entry.itemId}_${productionDay}`;

                    if (submittedCombinations.has(combinationKey)) {
                        const previousRowId =
                            submittedCombinations.get(combinationKey);

                        const duplicateMessage =
                            "This item is already selected for another entry on this date.";

                        rowErrors.itemId = duplicateMessage;

                        newErrors[previousRowId] = {
                            ...(newErrors[previousRowId] || {}),
                            itemId: duplicateMessage,
                        };

                        valid = false;
                    } else {
                        submittedCombinations.set(
                            combinationKey,
                            entry.rowId
                        );
                    }
                }

                if (entry.productionQuantity === "") {
                    rowErrors.productionQuantity = "Quantity is required.";
                } else if (
                    !Number.isFinite(Number(entry.productionQuantity)) ||
                    Number(entry.productionQuantity) <= 0
                ) {
                    rowErrors.productionQuantity =
                        "Quantity must be greater than 0.";
                }

                const missingCustomFields =
                    validateRequiredCustomFields(
                        customFieldDefinitions,
                        entry.customFields || {}
                    );

                if (missingCustomFields.length > 0) {
                    rowErrors.customFields =
                        `Required: ${missingCustomFields.join(", ")}`;
                }

                if (Object.keys(rowErrors).length > 0) {
                    valid = false;

                    newErrors[entry.rowId] = {
                        ...(newErrors[entry.rowId] || {}),
                        ...rowErrors,
                    };
                }
            });
        });

        setErrors(newErrors);
        setCommonErrors(newCommonErrors);

        if (!valid) {
            showErrorToast(
                "Please complete the common production details and required fields in every entry."
            );
        }

        return valid;
    };

    // ======================================================
    // RESET AND CLOSE
    // ======================================================

    const resetForm = () => {
        const firstTab = createTab("Production 1");

        setTabs([firstTab]);
        setActiveTabId(firstTab.tabId);
        setAddTabError("");

        setErrors({});
        setSaveErrors({});
        setStaffByEntry({});
        setLoadingStaffByEntry({});
        setCommonErrors({});
    };

    const handleClose = () => {
        if (saving) return;

        resetForm();
        closeDialog?.();
    };

    // ======================================================
    // SAVE ALL ENTRIES
    // ======================================================

    const handleSaveAll = async () => {
        if (saving || loadingDropdowns) return;
        if (!validateEntries()) return;

        setSaving(true);

        try {
            const response = await fetch(API.production, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    bulk: true,

                    tabs: tabs.map((tab) => ({
                        tabId: tab.tabId,
                        name: tab.name,
                        productionDate: tab.productionDate?.slice(0, 10),
                        shiftId: tab.shiftId,

                        entries: tab.entries.map((entry) => ({
                            rowId: entry.rowId,

                            machineId: entry.machineId,
                            itemId: String(entry.itemId),

                            productionQuantity: Number(entry.productionQuantity),
                            remarks: entry.remarks?.trim() || "",

                            departmentIds: entry.departmentIds || [],
                            staffIds: entry.staffIds || [],

                            customFields: entry.customFields || {},
                        })),
                    })),
                }),
            });

            const contentType = response.headers.get("content-type") || "";

            if (!contentType.includes("application/json")) {
                throw new Error(
                    `Invalid server response. HTTP Status: ${response.status}`,
                );
            }

            const result = await response.json();

            if (!response.ok || result.success !== true) {
                throw new Error(
                    result.message || "Bulk production save failed.",
                );
            }

            if (!Array.isArray(result.results)) {
                throw new Error("Invalid bulk production response.");
            }

            const successfulRows = result.results.filter(
                (row) => row.success === true,
            );

            const failedRows = result.results.filter(
                (row) => row.success !== true,
            );

            const successfulIds = new Set(
                successfulRows
                    .map((row) => row.rowId)
                    .filter(Boolean)
                    .map(String),
            );

            // ALL ENTRIES SUCCESSFUL
            if (failedRows.length === 0) {
                if (Array.isArray(result.data) && result.data.length > 0) {
                    onSuccess?.(result.data);
                }

                showSuccessToast(
                    `${successfulRows.length} production ${successfulRows.length === 1 ? "entry" : "entries"
                    } added successfully.`,
                );

                resetForm();
                // closeDialog?.();
                return;
            }

            // PARTIAL SUCCESS OR FAILURE
            const errorMap = {};

            failedRows.forEach((row) => {
                if (row.rowId) {
                    errorMap[row.rowId] =
                        row.message || "Unable to save this entry.";
                }
            });

            setSaveErrors(errorMap);

            // Remove only successfully saved rows.
            if (successfulIds.size > 0) {
                setTabs((prev) => {
                    const remainingTabs = prev
                        .map((tab) => ({
                            ...tab,
                            entries: tab.entries.filter(
                                (entry) => !successfulIds.has(String(entry.rowId))
                            ),
                        }))
                        .filter((tab) => tab.entries.length > 0);

                    // If every submitted row was saved, start a fresh first tab.
                    if (remainingTabs.length === 0) {
                        const firstTab = createTab("Production 1");
                        setActiveTabId(firstTab.tabId);
                        return [firstTab];
                    }

                    // Keep the current tab if it still exists; otherwise select the first.
                    if (!remainingTabs.some((tab) => tab.tabId === activeTabId)) {
                        setActiveTabId(remainingTabs[0].tabId);
                    }

                    return remainingTabs;
                });

                showSuccessToast(
                    `${successfulIds.size} production ${successfulIds.size === 1 ? "entry" : "entries"
                    } saved successfully.`,
                );
            }

            showErrorToast(
                `${failedRows.length} ${failedRows.length === 1 ? "entry" : "entries"
                } failed. Please correct the respective entries and try again.`,
            );

            // IMPORTANT:
            // Do not call onSuccess here.
            // The parent callback may close the dialog.
            // Keep the dialog open for failed entries.

        } catch (error) {
            console.error("BULK PRODUCTION ERROR:", error);

            showErrorToast(
                error.message || "Something went wrong while saving entries.",
            );
        } finally {
            setSaving(false);
        }
    };


    // ======================================================
    // RENDER
    // ======================================================

    return (
        <Dialog
            open={open}
            onOpenChange={(value) => {
                if (!value) handleClose();
            }}
        >
            <DialogContent
                className="mx-auto flex w-[calc(100%-1rem)] max-w-[1500px] max-h-[94vh] flex-col gap-0 overflow-hidden px-4 sm:px-6"
                variant="fullscreen"
            >
                <DialogHeader>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <DialogTitle>
                                Bulk Production Entry
                            </DialogTitle>

                            <DialogDescription>
                                Add and manage multiple independent
                                production records.
                            </DialogDescription>
                        </div>
                    </div>
                </DialogHeader>

                <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto py-4 pe-3">
                    <DialogBody className="w-full min-w-0 max-w-full space-y-5">
                        {/* COMMON PRODUCTION DETAILS */}
                        <div className="rounded-md border bg-muted/20 p-4">
                            <div className="mb-4 flex items-start justify-between gap-3">
                                <div>
                                    <h3 className="text-sm font-semibold">
                                        Common Production Details
                                    </h3>

                                    <p className="mt-1 text-xs text-muted-foreground">
                                        Production date and shift will apply to all entries below.
                                    </p>
                                </div>

                                <div className="ml-auto shrink-0 rounded-md border bg-muted/50 px-3 py-1.5 text-sm">
                                    {entries.length === 1 ? "No of entry" : "No of entries"}{" "}
                                    <span className="font-semibold">({entries.length})</span>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">

                                {/* PRODUCTION DATE */}
                                <div className="min-w-0 space-y-1.5">
                                    <label className="block text-xs font-medium">
                                        Production Date
                                        <span className="text-destructive"> *</span>
                                    </label>

                                    <Popover>
                                        <PopoverTrigger asChild>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                className="h-9 w-full justify-between px-2.5 text-xs font-normal"
                                            >
                                                <span className="truncate">
                                                    {productionDate
                                                        ? format(
                                                            new Date(`${productionDate.slice(0, 10)}T00:00:00`),
                                                            "dd MMM yyyy"
                                                        )
                                                        : "Pick a date"}
                                                </span>

                                                <CalendarIcon className="size-3.5 shrink-0 text-muted-foreground" />
                                            </Button>
                                        </PopoverTrigger>

                                        <PopoverContent className="w-auto p-0" align="start">
                                            <Calendar
                                                mode="single"
                                                selected={
                                                    productionDate
                                                        ? new Date(`${productionDate.slice(0, 10)}T00:00:00`)
                                                        : undefined
                                                }
                                                onSelect={(date) => {
                                                    updateActiveTab(
                                                        "productionDate",
                                                        date
                                                            ? `${format(date, "yyyy-MM-dd")}T${productionDate?.slice(11, 16) || format(new Date(), "HH:mm")}`
                                                            : ""
                                                    );
                                                }}
                                                initialFocus
                                            />
                                        </PopoverContent>
                                    </Popover>
                                    {addTabError === "productionDate" && (
                                        <p className="mt-1 text-xs text-destructive">
                                            Please select Production Date.
                                        </p>
                                    )}
                                    {commonErrors[activeTabId]?.productionDate && (
                                        <p className="text-xs text-destructive">
                                            {commonErrors[activeTabId].productionDate}
                                        </p>
                                    )}
                                </div>

                                {/* SHIFT */}
                                <div className="min-w-0 space-y-1.5">
                                    <SearchableDropdown
                                        label="Shift"
                                        placeholder="Select shift"
                                        searchPlaceholder="Search shift..."
                                        value={shiftId}
                                        options={shifts}
                                        getOptionId={(option) => option.id}
                                        getOptionLabel={getShiftLabel}
                                        onChange={(value) => {
                                            updateActiveTab("shiftId", value);
                                        }}
                                        loading={loadingDropdowns}
                                        error={commonErrors[activeTabId]?.shiftId}
                                    />
                                    {addTabError === "shiftId" && (
                                        <p className="mt-1 text-xs text-destructive">
                                            {tabs.some(
                                                (tab) =>
                                                    tab.tabId !== activeTabId &&
                                                    tab.productionDate?.slice(0, 10) ===
                                                    activeTab?.productionDate?.slice(0, 10) &&
                                                    String(tab.shiftId) === String(activeTab?.shiftId)
                                            )
                                                ? "This shift is already added for the selected date. Please select another shift."
                                                : "Please select Shift."}
                                        </p>
                                    )}
                                </div>

                                {/* ADD TAB - SAME POSITION */}
                                <div className="min-w-0 space-y-1.5 flex flex-col items-start justify-end gap-1.5">
                                    {/* <div className=""> */}
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        className="h-9"
                                        onClick={addProductionTab}
                                        disabled={saving}
                                    >
                                        <Plus className="mr-1 size-4" />
                                        Add Tab
                                    </Button>
                                    {/* </div> */}
                                </div>
                            </div>
                        </div>
                        <div className="rounded-md border border-border bg-card shadow-xs">
                            {/* SINGLE SECTION HEADER */}
                            <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-accent/50 px-4 py-3">
                                <div className="flex flex-wrap items-center gap-2">
                                    {tabs.map((tab, index) => (
                                        <div key={tab.tabId} className="flex items-center gap-1">
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={
                                                    activeTabId === tab.tabId
                                                        ? "outline"
                                                        : "default"
                                                }
                                                onClick={() => setActiveTabId(tab.tabId)}
                                            >
                                                {tab.productionDate
                                                    ? format(
                                                        new Date(`${tab.productionDate.slice(0, 10)}T00:00:00`),
                                                        "dd MMM yyyy"
                                                    )
                                                    : "Select Date"}

                                                <span className="ml-1 text-xs opacity-75">
                                                    ({tab.entries.length})
                                                </span>
                                            </Button>

                                            {tabs.length > 1 && (
                                                <Button
                                                    type="button"
                                                    size="icon"
                                                    variant="ghost"
                                                    className="size-7"
                                                    onClick={() => removeProductionTab(tab.tabId)}
                                                    disabled={saving}
                                                    title="Remove tab"
                                                >
                                                    <Trash2 className="size-3.5" />
                                                </Button>
                                            )}
                                        </div>
                                    ))}
                                </div>

                            </div>
                            {entries.map((entry, index) => {
                                const rowErrors =
                                    errors[entry.rowId] || {};

                                const selectedItem = items.find(
                                    (item) =>
                                        String(getItemId(item)) ===
                                        String(entry.itemId),
                                );

                                const unitLabel = selectedItem
                                    ? getItemUnitLabel(selectedItem, units)
                                    : "";

                                const staffList =
                                    staffByEntry[entry.rowId] || [];

                                const staffOptions = staffList.map((staff) => ({
                                    label: capitalizeWords(getStaffName(staff, positions)),
                                    value: String(staff.id),
                                }));

                                return (
                                    <div
                                        key={entry.rowId}
                                        className=""
                                    >
                                        {saveErrors[entry.rowId] && (
                                            <div className="mx-4 mt-3 rounded-md border border-destructive/30 bg-destructive/5 p-3">
                                                <div className="flex items-start gap-2">
                                                    <RiErrorWarningFill className="mt-0.5 size-4 shrink-0 text-destructive" />

                                                    <div className="min-w-0">
                                                        <p className="text-xs font-semibold text-destructive">
                                                            Unable to save this production entry
                                                        </p>

                                                        <p className="mt-1 text-xs text-destructive">
                                                            {saveErrors[entry.rowId]}
                                                        </p>
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        <div className="flex w-full min-w-0 items-start gap-3 p-2">
                                            {/* HORIZONTAL SCROLLABLE ENTRY FIELDS */}
                                            <div className="min-w-0 flex-1">
                                                <ScrollArea className="w-full min-w-0">
                                                    <div className="flex w-max min-w-max items-start gap-3">

                                                        {/* ITEM */}
                                                        <div className="w-[200px] shrink-0">
                                                            <SearchableDropdown
                                                                label="Item"
                                                                placeholder="Select item"
                                                                searchPlaceholder="Search item..."
                                                                value={entry.itemId}
                                                                options={items}
                                                                getOptionId={getItemId}
                                                                getOptionLabel={getItemName}
                                                                onChange={(value) =>
                                                                    handleItemChange(entry.rowId, value)
                                                                }
                                                                loading={loadingDropdowns}
                                                                disabled={items.length === 0}
                                                                error={rowErrors.itemId}
                                                            />
                                                        </div>

                                                        {/* MACHINE */}
                                                        <div className="w-[200px] shrink-0">
                                                            <SearchableDropdown
                                                                label="Machine"
                                                                placeholder="Select machine"
                                                                searchPlaceholder="Search machine..."
                                                                value={entry.machineId}
                                                                options={machines}
                                                                getOptionId={(option) => option.id}
                                                                getOptionLabel={(option) =>
                                                                    `${option.machineName || ""} (${option.machineCode || ""})`
                                                                }
                                                                onChange={(value) =>
                                                                    handleMachineChange(entry.rowId, value)
                                                                }
                                                                loading={loadingDropdowns}
                                                                error={rowErrors.machineId}
                                                            />
                                                        </div>

                                                        {/* DEPARTMENT */}
                                                        <div className="w-[200px] shrink-0 space-y-1.5">
                                                            <label className="block text-xs font-medium">
                                                                Department
                                                            </label>

                                                            <MultiSelect
                                                                options={departmentOptions}
                                                                value={entry.departmentIds}
                                                                onValueChange={(values) =>
                                                                    handleDepartmentsChange(entry.rowId, values)
                                                                }
                                                                placeholder="Select departments"
                                                                searchPlaceholder="Search departments..."
                                                                className="w-full"
                                                                disabled={loadingDropdowns}
                                                            />
                                                        </div>

                                                        {/* STAFF */}
                                                        <div className="w-[200px] shrink-0 space-y-1.5">
                                                            <label className="block text-xs font-medium">
                                                                Staff
                                                            </label>

                                                            <MultiSelect
                                                                options={staffOptions}
                                                                value={entry.staffIds}
                                                                onValueChange={(values) =>
                                                                    updateEntry(
                                                                        entry.rowId,
                                                                        "staffIds",
                                                                        Array.isArray(values) ? values.map(String) : [],
                                                                    )
                                                                }
                                                                placeholder={
                                                                    entry.departmentIds.length
                                                                        ? "Select staff"
                                                                        : "Select department first"
                                                                }
                                                                searchPlaceholder="Search staff..."
                                                                emptyMessage="No staff found in selected departments."
                                                                className="w-full"
                                                                disabled={
                                                                    loadingDropdowns ||
                                                                    loadingStaffByEntry[entry.rowId] ||
                                                                    !entry.departmentIds.length
                                                                }
                                                            />
                                                        </div>

                                                        {/* QUANTITY */}
                                                        <div className="w-[180px] shrink-0 space-y-1.5">
                                                            <label className="block text-xs font-medium">
                                                                Quantity <span className="text-destructive">*</span>
                                                            </label>

                                                            <div className="relative">
                                                                <Input
                                                                    type="number"
                                                                    min="0"
                                                                    step="any"
                                                                    value={entry.productionQuantity}
                                                                    placeholder="Enter quantity"
                                                                    onChange={(event) =>
                                                                        updateEntry(
                                                                            entry.rowId,
                                                                            "productionQuantity",
                                                                            event.target.value,
                                                                        )
                                                                    }
                                                                    className={`h-9 text-xs ${unitLabel ? "pr-24" : ""}`}
                                                                />

                                                                {unitLabel && (
                                                                    <span className="pointer-events-none absolute right-2 top-1/2 max-w-[45%] -translate-y-1/2 truncate text-xs text-muted-foreground">
                                                                        {unitLabel}
                                                                    </span>
                                                                )}
                                                            </div>

                                                            {rowErrors.productionQuantity && (
                                                                <p className="text-xs text-destructive">
                                                                    {rowErrors.productionQuantity}
                                                                </p>
                                                            )}
                                                        </div>

                                                        {/* REMARKS */}
                                                        <div className="w-[220px] shrink-0 space-y-1.5">
                                                            <label className="block text-xs font-medium">
                                                                Remarks
                                                            </label>

                                                            <Textarea
                                                                value={entry.remarks}
                                                                placeholder="Enter remarks..."
                                                                rows={1}
                                                                onChange={(event) =>
                                                                    updateEntry(
                                                                        entry.rowId,
                                                                        "remarks",
                                                                        event.target.value,
                                                                    )
                                                                }
                                                                className="min-h-9 resize-y text-xs"
                                                            />
                                                        </div>

                                                        {/* CUSTOM FIELDS */}
                                                        <div className="w-max shrink-0 space-y-2">
                                                            <ProductionCustomFields
                                                                moduleKey="production"
                                                                moduleField="production"
                                                                layout="horizontal-6"
                                                                allowFieldSelection={false}
                                                                values={entry.customFields || {}}
                                                                onChange={(values) =>
                                                                    updateEntry(
                                                                        entry.rowId,
                                                                        "customFields",
                                                                        values,
                                                                    )
                                                                }
                                                                onFieldsLoaded={setCustomFieldDefinitions}
                                                            />

                                                            {rowErrors.customFields && (
                                                                <p className="text-xs text-destructive">
                                                                    {rowErrors.customFields}
                                                                </p>
                                                            )}
                                                        </div>

                                                    </div>

                                                    <ScrollBar orientation="horizontal" />
                                                </ScrollArea>
                                            </div>

                                            {/* ADD / REMOVE BUTTONS - OUTSIDE SCROLL */}
                                            <div className="flex shrink-0 items-center gap-2 pt-[22px]">
                                                {index > 0 && (
                                                    <Button
                                                        type="button"
                                                        variant="destructive"
                                                        size="icon"
                                                        className="size-9"
                                                        title="Remove Entry"
                                                        onClick={() => removeEntry(entry.rowId)}
                                                        disabled={saving}
                                                    >
                                                        <Minus className="size-4" />
                                                    </Button>
                                                )}
                                                {index === entries.length - 1 && (
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="icon"
                                                        className="size-9"
                                                        title="Add Entry"
                                                        onClick={() => addEntryAfter(entry.rowId)}
                                                        disabled={saving}
                                                    >
                                                        <Plus className="size-4" />
                                                    </Button>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </DialogBody>
                </div>

                {/* FOOTER */}
                <DialogFooter className="gap-2 border-t pt-4">
                    <div className="text-sm text-muted-foreground">
                        {tabs.reduce((total, tab) => total + tab.entries.length, 0) === 1
                            ? "No of total entry "
                            : "No of total entries "}
                        ({tabs.reduce((total, tab) => total + tab.entries.length, 0)})
                    </div>

                    <Button
                        type="button"
                        variant="outline"
                        onClick={handleClose}
                        disabled={saving}
                    >
                        Cancel
                    </Button>

                    <Button
                        type="button"
                        onClick={handleSaveAll}
                        disabled={saving || loadingDropdowns}
                    >
                        {saving
                            ? "Saving Entries..."
                            : loadingDropdowns
                                ? "Loading..."
                                : "Save All Entries"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog >
    );
}