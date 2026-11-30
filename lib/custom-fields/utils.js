// Pure helpers shared by every module. Change value logic HERE only.

export const hasOwn = (obj, key) =>
  Object.prototype.hasOwnProperty.call(obj ?? {}, key);

export const normalizeFieldType = (type) =>
  String(type || "").trim().toLowerCase().replace(/[-\s]/g, "_");

export const isMultiSelectField = (type) =>
  ["multiselect", "multi_select", "multiple_select", "multiple"].includes(
    normalizeFieldType(type)
  );

export const isMultiFileField = (type) =>
  ["multi_file", "multi_image", "multi_attachment"].includes(
    normalizeFieldType(type)
  );

export const isFileField = (type) =>
  ["file", "image"].includes(normalizeFieldType(type)) || isMultiFileField(type);

export const isRequiredField = (field) =>
  field?.required === true ||
  field?.required === 1 ||
  field?.required === "1" ||
  field?.required === "true";

export const getColumnClass = (bsColumn) => {
  const match = String(bsColumn || "12").trim().match(/(?:col-md-)?(\d+)/);
  const column = Number(match?.[1] || 12);
  return `col-md-${column >= 1 && column <= 12 ? column : 12}`;
};

export const parseSavedValues = (saved) => {
  if (!saved) return {};
  if (typeof saved === "object" && !Array.isArray(saved)) return saved;

  if (typeof saved === "string") {
    try {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch (error) {
      console.error("CUSTOM FIELD JSON PARSE ERROR:", error);
    }
  }

  return {};
};

export const normalizeArray = (value) => {
  if (Array.isArray(value)) {
    return value
      .filter((i) => i !== null && i !== undefined && String(i).trim() !== "")
      .map(String);
  }

  if (value === null || value === undefined || value === "") return [];

  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map(String);
    } catch {
      // comma separated
    }
    return value.split(",").map((i) => i.trim()).filter(Boolean);
  }

  return [];
};

export const getDefaultValue = (field) => {
  if (!field) return "";

  const type = normalizeFieldType(field.type);
  const dv = field.defaultValue;

  if (isMultiSelectField(type) || isMultiFileField(type)) return normalizeArray(dv);

  if (type === "checkbox") return normalizeArray(dv);

  if (["file", "image"].includes(type)) return dv ?? "";
  if (type === "colorpicker") return dv || "#000000";

  return dv ?? "";
};

export const normalizeSavedValue = (field, value) => {
  const type = normalizeFieldType(field?.type);

  if (isMultiSelectField(type) || isMultiFileField(type)) return normalizeArray(value);

  if (type === "checkbox") return normalizeArray(value);

  return value ?? "";
};

export const isEmptyCustomFieldValue = (value, type) => {
  if (normalizeFieldType(type) === "checkbox") {
    return !Array.isArray(value) || value.length === 0;
  }

  if (Array.isArray(value)) return value.length === 0;

  return value === null || value === undefined || String(value).trim() === "";
};

/** Labels of required fields (present in this form) that are empty. */
export const validateRequiredCustomFields = (fields = [], values = {}) => {
  const saved = parseSavedValues(values);

  return fields
    .filter((f) => f?.slug && isRequiredField(f) && hasOwn(saved, f.slug))
    .filter((f) =>
      isEmptyCustomFieldValue(normalizeSavedValue(f, saved[f.slug]), f.type)
    )
    .map((f) => f.label || f.name || f.slug);
};

/** Definition for a value saved on a record whose field no longer exists. */
export const buildHistoricalField = (slug) => ({
  id: null,
  slug,
  name: slug,
  label: slug,
  type: "input",
  isRecordSpecific: true,
});

export const formatCustomFieldValue = (field, value) => {
  if (normalizeFieldType(field?.type) === "checkbox" && typeof value === "boolean") {
    return value ? "Yes" : "No";
  }
  if (Array.isArray(value)) return value.join(", ");
  return String(value ?? "");
};