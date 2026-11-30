// ======================================================
// THE ONLY PLACE YOU REGISTER A MODULE
// ------------------------------------------------------
// key     : name passed to useModuleCustomFields({ module })  (also saved as moduleKey in the DB)
// fieldto : CustomField.fieldto of that module's field definitions.
//           Must be one of the VALID_FIELD_TO values in your custom_fields API:
//           company, transaction, inventory, users, customers, candidate, employee, tasks, production
// menu    : menu key passed to checkMenuAccess()
// api     : the module's OWN endpoint (a 3-line route file in that module's api folder)
// ======================================================
export const CUSTOM_FIELD_MODULES = {
  production: {
    label: "Production",
    fieldto: "production",
    menu: "production",
    api: "/api/production/custom-fields",
  },
};

export const getCustomFieldModule = (key) =>
  Object.prototype.hasOwnProperty.call(CUSTOM_FIELD_MODULES, key)
    ? CUSTOM_FIELD_MODULES[key]
    : null;