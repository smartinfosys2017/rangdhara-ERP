"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { apiFetch } from "@/lib/api";

import { getCustomFieldModule } from "./modules";

import {
  buildHistoricalField,
  getDefaultValue,
  hasOwn,
  normalizeSavedValue,
  parseSavedValues,
  validateRequiredCustomFields,
} from "./utils";

const endpoint = (moduleKey) => {
  const api = getCustomFieldModule(moduleKey)?.api;

  if (!api) {
    throw new Error(`Custom fields are not registered for module "${moduleKey}".`);
  }

  return api;
};

// Values shown when the form opens:
//   1. everything already saved on THIS record (edit mode)
//   2. every globally remembered field the record doesn't have yet -> its default value
function buildInitialValues(definitions, globalIds, saved) {
  const bySlug = new Map(definitions.map((f) => [f.slug, f]));
  const next = {};

  Object.entries(saved).forEach(([slug, value]) => {
    const field = bySlug.get(slug);
    next[slug] = field ? normalizeSavedValue(field, value) : value;
  });

  definitions.forEach((field) => {
    if (
      field.slug &&
      !field.disabled &&
      globalIds.includes(String(field.id)) &&
      !hasOwn(next, field.slug)
    ) {
      next[field.slug] = getDefaultValue(field);
    }
  });

  return next;
}

/**
 * useModuleCustomFields({ module: "production", mode: "add" | "edit", record, enabled })
 *
 * ADD  : starts with the module's global list; persistSelection() saves changes to the global list.
 * EDIT : starts with record values + global list (defaults); changes affect ONLY this record.
 *        (persistSelection is never called in edit mode.)
 */
export function useModuleCustomFields({
  module,
  mode = "add",
  record = null,
  enabled = true,
}) {
  const isEdit = mode === "edit";
  const active = enabled && (!isEdit || Boolean(record));

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [definitions, setDefinitions] = useState([]);
  const [values, setValues] = useState({});

  const recordRef = useRef(record);
  recordRef.current = record;

  // Values the record had when the form opened, so re-checking a field restores them.
  const savedRef = useRef({});

  useEffect(() => {
    if (!active) return;

    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setError(null);

      try {
        const response = await apiFetch(endpoint(module), {
          method: "GET",
          cache: "no-store",
        });
        const result = await response.json().catch(() => ({}));

        if (!response.ok || !result?.success) {
          throw new Error(result?.message || "Failed to load custom fields.");
        }
        if (cancelled) return;

        const defs = Array.isArray(result.data?.fields) ? result.data.fields : [];
        const ids = Array.isArray(result.data?.selectedFields)
          ? result.data.selectedFields.map(String)
          : [];

        const saved = isEdit ? parseSavedValues(recordRef.current?.customFields) : {};

        savedRef.current = saved;
        setDefinitions(defs);
        setValues(buildInitialValues(defs, ids, saved));
      } catch (err) {
        if (cancelled) return;
        console.error("CUSTOM FIELDS LOAD ERROR:", err);
        setError(err.message || "Failed to load custom fields.");
        setDefinitions([]);
        setValues({});
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();

    return () => {
      cancelled = true;
    };
  }, [active, module, isEdit, record?.id]);

  // Definitions + fields saved on this record whose definition was deleted.
  const fields = useMemo(() => {
    if (!isEdit) return definitions;

    const known = new Set(definitions.map((f) => f.slug));
    const historical = Object.keys(parseSavedValues(record?.customFields))
      .filter((slug) => !known.has(slug))
      .map(buildHistoricalField);

    return [...definitions, ...historical];
  }, [definitions, isEdit, record]);

  const selectedSlugs = useMemo(
    () => fields.filter((f) => hasOwn(values, f.slug)).map((f) => f.slug),
    [fields, values]
  );

  const setValue = useCallback(
    (slug, value) => setValues((prev) => ({ ...prev, [slug]: value })),
    []
  );

  // Replace the selection of THIS form.
  const setSelected = useCallback(
    (slugs) => {
      const known = new Map(fields.map((f) => [f.slug, f]));

      setValues((prev) => {
        const next = {};

        [...new Set(slugs)].forEach((slug) => {
          const field = known.get(slug);
          if (!field) return;

          if (hasOwn(prev, slug)) next[slug] = prev[slug];
          else if (hasOwn(savedRef.current, slug)) next[slug] = savedRef.current[slug];
          else next[slug] = getDefaultValue(field);
        });

        return next;
      });
    },
    [fields]
  );

  const clearAll = useCallback(() => setValues({}), []);

  const validate = useCallback(
    () => validateRequiredCustomFields(fields, values),
    [fields, values]
  );

  // ADD MODE ONLY: save this form's list as the module's global list.
  const persistSelection = useCallback(async () => {
    const ids = definitions
      .filter((f) => f.id && hasOwn(values, f.slug))
      .map((f) => String(f.id));

    const response = await apiFetch(endpoint(module), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ selectedFields: ids }),
    });
    const result = await response.json().catch(() => ({}));

    if (!response.ok || !result?.success) {
      throw new Error(result?.message || "Failed to save custom field selection.");
    }

    return ids;
  }, [definitions, values, module]);

  return {
    module,
    mode,
    loading,
    error,
    fields,
    values,
    selectedSlugs,
    setValue,
    setSelected,
    clearAll,
    validate,
    persistSelection,
  };
}