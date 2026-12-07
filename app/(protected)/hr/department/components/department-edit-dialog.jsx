'use client';

import { useEffect, useState } from 'react';
import { RiCheckboxCircleFill, RiErrorWarningFill } from '@remixicon/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { LoaderCircleIcon } from 'lucide-react';

import { apiFetch } from '@/lib/api';

import { Alert, AlertIcon, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MultiSelect } from '@/components/ui/multi-select';
import { SelectSearch } from '@/components/ui/select-search';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

import DepartmentCustomFields, {
  validateRequiredCustomFields,
} from '../../custom-fields/import-custom-fields';

// NOTE: change this to your roles list endpoint (must return id + name).
const ROLE_ENDPOINT = '/api/user-management/roles?limit=1000';

// Staff list for a role (loaded every time the role changes)
const STAFF_BY_ROLE_ENDPOINT = '/api/user-management/users';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^\+?[0-9\s\-()]{7,20}$/;

// Staff -> role id (only used as an edit-mode fallback when the department has no linked role).
const getStaffRoleId = (person) =>
  String(
    person?.roleId ??
      person?.user?.roleId ??
      person?.user?.role?.id ??
      person?.role?.id ??
      '',
  );

const EMPTY_VALUES = {
  name: '',
  description: '',
  departmentEmail: '',
  departmentMobile: '',
  departmentWhatsapp: '',
  roleId: '',
  staffIds: [],
  isDefault: 'false',
  enableNameInTicketSection: false,
};

const toFormValues = (department) =>
  department
    ? {
        name: department.name || '',
        description: department.description || '',
        departmentEmail: department.departmentEmail || '',
        departmentMobile: department.departmentMobile || '',
        departmentWhatsapp: department.departmentWhatsapp || '',
        // Single role: first linked role of the department
        roleId: String(
          department.roles?.[0]?.id ??
            department.roleId ??
            getStaffRoleId(department.staff?.[0]),
        ),
        staffIds: (department.staff || []).map((s) => String(s.id ?? s)),
        isDefault: department.isDefault ? 'true' : 'false',
        enableNameInTicketSection: Boolean(department.enableNameInTicketSection),
      }
    : EMPTY_VALUES;

const DepartmentEditDialog = ({ open, closeDialog, department, onSuccess }) => {
  const queryClient = useQueryClient();

  // Custom fields
  const [customFieldDefinitions, setCustomFieldDefinitions] = useState([]);
  const [customFields, setCustomFields] = useState({});

  // Role + staff options
  const [roleOptions, setRoleOptions] = useState([]);
  const [rolesLoading, setRolesLoading] = useState(false);
  const [staffOptions, setStaffOptions] = useState([]);
  const [staffLoading, setStaffLoading] = useState(false);

  const form = useForm({
    defaultValues: EMPTY_VALUES,
    mode: 'onSubmit',
  });

  const selectedRoleId = form.watch('roleId');

  // Populate form when the selected department changes
  useEffect(() => {
    form.reset(toFormValues(department));
    setCustomFields(department?.customFields ?? {});
    setCustomFieldDefinitions([]);
  }, [department, form]);

  // Load roles only while dialog is open
  useEffect(() => {
    if (!open) return;

    let cancelled = false;

    const loadRoles = async () => {
      try {
        setRolesLoading(true);
        const response = await apiFetch(ROLE_ENDPOINT);
        const result = await response.json().catch(() => ({}));

        if (!response.ok || result.success === false) {
          throw new Error(result.message || 'Failed to load roles');
        }

        const roles = Array.isArray(result)
          ? result
          : Array.isArray(result.data)
            ? result.data
            : [];

        if (!cancelled) {
          setRoleOptions(
            roles.map((role) => ({
              value: String(role.id),
              label: role.name || String(role.id),
            })),
          );
        }
      } catch (error) {
        console.error('DEPARTMENT ROLE LOAD ERROR:', error);
        if (!cancelled) {
          setRoleOptions([]);
          toast.error(error.message || 'Failed to load roles.');
        }
      } finally {
        if (!cancelled) setRolesLoading(false);
      }
    };

    void loadRoles();

    return () => {
      cancelled = true;
    };
  }, [open]);

  // Every time the role changes, load the staff of that role
  useEffect(() => {
    if (!open) return;

    if (!selectedRoleId) {
      setStaffOptions([]);
      return;
    }

    let cancelled = false;

    const loadStaffByRole = async () => {
      try {
        setStaffLoading(true);

        const params = new URLSearchParams({
          page: '1',
          limit: '1000',
          sort: 'createdAt',
          dir: 'desc',
          roleId: selectedRoleId,
        });

        const response = await apiFetch(`${STAFF_BY_ROLE_ENDPOINT}?${params.toString()}`);
        const result = await response.json().catch(() => ({}));

        if (!response.ok || result.success === false) {
          throw new Error(result.message || 'Failed to load staff');
        }

        const users = Array.isArray(result)
          ? result
          : Array.isArray(result.data)
            ? result.data
            : Array.isArray(result.data?.users)
              ? result.data.users
              : [];

        if (!cancelled) {
          setStaffOptions(
            users.map((person) => ({
              // Department.staff is a StaffUser relation: prefer the staff id if the API returns one
              value: String(person.staffId ?? person.staff?.id ?? person.id),
              label:
                person.name ||
                person.fullName ||
                [person.firstName, person.lastName].filter(Boolean).join(' ') ||
                person.email ||
                'Staff member',
            })),
          );
        }
      } catch (error) {
        console.error('DEPARTMENT STAFF LOAD ERROR:', error);

        if (!cancelled) {
          setStaffOptions([]);
          toast.error(error.message || 'Failed to load staff.');
        }
      } finally {
        if (!cancelled) setStaffLoading(false);
      }
    };

    void loadStaffByRole();

    return () => {
      cancelled = true;
    };
  }, [open, selectedRoleId]);

  const visibleStaffOptions = staffOptions;

  // Mutation
  const mutation = useMutation({
    mutationFn: async (payload) => {
      const response = await apiFetch('/api/hr/departments', {
        method: department ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(department ? { id: department.id, ...payload } : payload),
      });

      let result = {};

      try {
        result = await response.json();
      } catch {
        result = {};
      }

      if (!response.ok || !result.success) {
        throw new Error(result?.message || 'Unable to save department.');
      }

      return result;
    },

    onSuccess: async (result) => {
      toast.custom(
        () => (
          <Alert variant="mono" icon="success" close={false}>
            <AlertIcon>
              <RiCheckboxCircleFill />
            </AlertIcon>
            <AlertTitle>
              {result?.message ||
                (department
                  ? 'Department updated successfully'
                  : 'Department added successfully')}
            </AlertTitle>
          </Alert>
        ),
        { position: 'top-center' },
      );

      queryClient.invalidateQueries({ queryKey: ['support-departments'] });

      form.reset(EMPTY_VALUES);

      if (onSuccess) {
        await onSuccess(result?.data || result?.department || result);
      }

      closeDialog();
    },

    onError: (error) => {
      toast.custom(
        () => (
          <Alert variant="mono" icon="destructive" close={false}>
            <AlertIcon>
              <RiErrorWarningFill />
            </AlertIcon>
            <AlertTitle>{error.message}</AlertTitle>
          </Alert>
        ),
        { position: 'top-center' },
      );
    },
  });

  const isProcessing = mutation.status === 'pending';

  // Submit
  const handleSubmit = (values) => {
    let hasError = false;

    const name = values.name?.trim();
    const email = values.departmentEmail?.trim();
    const mobile = values.departmentMobile?.trim();
    const whatsapp = values.departmentWhatsapp?.trim();

    if (!name) {
      form.setError('name', { type: 'manual', message: 'Department name is required.' });
      hasError = true;
    } else if (name.length > 255) {
      form.setError('name', {
        type: 'manual',
        message: 'Department name must not exceed 255 characters.',
      });
      hasError = true;
    }

    if (email && !EMAIL_REGEX.test(email)) {
      form.setError('departmentEmail', { type: 'manual', message: 'Enter a valid email address.' });
      hasError = true;
    }

    if (mobile && !PHONE_REGEX.test(mobile)) {
      form.setError('departmentMobile', { type: 'manual', message: 'Enter a valid mobile number.' });
      hasError = true;
    }

    if (whatsapp && !PHONE_REGEX.test(whatsapp)) {
      form.setError('departmentWhatsapp', {
        type: 'manual',
        message: 'Enter a valid WhatsApp number.',
      });
      hasError = true;
    }

    if ((values.staffIds || []).length > 0 && !values.roleId) {
      form.setError('roleId', { type: 'manual', message: 'Select a role for the chosen staff.' });
      hasError = true;
    }

    if (hasError) return;

    const missingCustomFields = validateRequiredCustomFields(
      customFieldDefinitions,
      customFields,
    );

    if (missingCustomFields.length > 0) {
      toast.error(
        `Please fill in required custom fields: ${missingCustomFields.join(', ')}`,
      );
      return;
    }

    mutation.mutate({
      name,
      description: values.description?.trim() || null,
      departmentEmail: email || null,
      departmentMobile: mobile || null,
      departmentWhatsapp: whatsapp || null,
      roleId: values.roleId || null,
      staffIds: values.staffIds || [],
      isDefault: values.isDefault === 'true',
      enableNameInTicketSection: Boolean(values.enableNameInTicketSection),
      customFields: customFields ?? {},
    });
  };

  // Close
  const handleClose = () => {
    if (isProcessing) return;
    form.reset(EMPTY_VALUES);
    closeDialog();
  };

  const customFieldsChanged =
    JSON.stringify(customFields) !== JSON.stringify(department?.customFields || {});

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) handleClose();
      }}
    >
      <DialogContent
        variant="fullscreen"
        className="mx-auto flex h-[90vh] max-h-[90vh] w-[calc(100%-2rem)] max-w-[486px] flex-col gap-0 overflow-hidden px-4 sm:px-6 md:px-10"
      >
        <DialogHeader className="shrink-0 pb-5">
          <DialogTitle>{department ? 'Edit Department' : 'Add Department'}</DialogTitle>
          <DialogDescription>
            {department ? 'Update department information.' : 'Create a new department.'}
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(handleSubmit)}
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <ScrollArea className="min-h-0 flex-1 pe-3 -me-3">
              <DialogBody className="space-y-6 pb-5">
                {/* 1. DEPARTMENT NAME */}
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Department Name <span className="text-destructive">*</span>
                      </FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Enter department name"
                          {...field}
                          disabled={isProcessing}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* 2. DESCRIPTION */}
                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Description</FormLabel>
                      <FormControl>
                        <Textarea
                          rows={3}
                          placeholder="Enter description"
                          {...field}
                          disabled={isProcessing}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* 3. DEPARTMENT EMAIL */}
                <FormField
                  control={form.control}
                  name="departmentEmail"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Department Email</FormLabel>
                      <FormControl>
                        <Input
                          type="email"
                          placeholder="department@company.com"
                          {...field}
                          disabled={isProcessing}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* 4. DEPARTMENT MOBILE */}
                <FormField
                  control={form.control}
                  name="departmentMobile"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Department Mobile</FormLabel>
                      <FormControl>
                        <Input
                          type="tel"
                          placeholder="+91 98765 43210"
                          {...field}
                          disabled={isProcessing}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* 5. DEPARTMENT WHATSAPP */}
                <FormField
                  control={form.control}
                  name="departmentWhatsapp"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Department WhatsApp</FormLabel>
                      <FormControl>
                        <Input
                          type="tel"
                          placeholder="+91 98765 43210"
                          {...field}
                          disabled={isProcessing}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* 6. SELECT ROLE (SINGLE) */}
                <FormField
                  control={form.control}
                  name="roleId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Select Role</FormLabel>
                      <SelectSearch
                        options={roleOptions}
                        value={field.value}
                        onValueChange={(value) => {
                          const next = String(value ?? '');
                          if (next === field.value) return;

                          field.onChange(next);
                          // Staff list depends on role, so reset the staff selection
                          form.setValue('staffIds', [], { shouldDirty: true });
                        }}
                        placeholder="Select role"
                        searchPlaceholder="Search roles..."
                        emptyMessage="No roles found."
                        disabled={isProcessing || rolesLoading}
                      />
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* 7. SELECT STAFF (MULTIPLE, BASED ON ROLE) */}
                <FormField
                  control={form.control}
                  name="staffIds"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Select Staff</FormLabel>
                      <MultiSelect
                        options={visibleStaffOptions}
                        value={field.value || []}
                        onValueChange={(next) =>
                          field.onChange(Array.isArray(next) ? next.map(String) : [])
                        }
                        placeholder={selectedRoleId ? 'Select staff' : 'Select role first'}
                        searchPlaceholder="Search staff..."
                        className="w-full"
                        disabled={isProcessing || staffLoading || !selectedRoleId}
                      />
                      {selectedRoleId && !staffLoading && !visibleStaffOptions.length && (
                        <p className="text-xs text-muted-foreground">
                          No staff found for this role.
                        </p>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* 8. DEFAULT */}
                <FormField
                  control={form.control}
                  name="isDefault"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Default</FormLabel>
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        disabled={isProcessing}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="true">Yes</SelectItem>
                          <SelectItem value="false">No</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* 9. TICKET SETTINGS (static for now) */}
                <div className="space-y-4 border-t pt-5">
                  <div>
                    <h3 className="text-base font-semibold">Ticket Settings</h3>
                    <p className="text-sm text-muted-foreground">
                      Ticket-related options for this department.
                    </p>
                  </div>

                  <FormField
                    control={form.control}
                    name="enableNameInTicketSection"
                    render={({ field }) => (
                      <FormItem>
                        <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/30">
                          <Checkbox
                            className="mt-0.5"
                            checked={Boolean(field.value)}
                            onCheckedChange={(checked) => field.onChange(checked === true)}
                            disabled={isProcessing}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium">
                              Show department name in ticket section
                            </span>
                            <span className="mt-1 block text-xs text-muted-foreground">
                              Enable this to display the department name on tickets.
                            </span>
                          </span>
                        </label>
                      </FormItem>
                    )}
                  />

                  <div className="space-y-2">
                    <Label>Ticket Management Managers</Label>
                    <Input disabled placeholder="Coming soon" />
                  </div>

                  <div className="space-y-2">
                    <Label>Map Ticket Types</Label>
                    <Input disabled placeholder="Coming soon" />
                  </div>
                </div>

                {/* CUSTOM FIELDS */}
                <div className="space-y-4 border-t pt-5">
                  <div>
                    <h3 className="text-base font-semibold">Custom Fields</h3>
                    <p className="text-sm text-muted-foreground">
                      Additional department information.
                    </p>
                  </div>

                  <DepartmentCustomFields
                    moduleKey="department"
                    moduleField="human_resource"
                    values={customFields}
                    onChange={setCustomFields}
                    onFieldsLoaded={(loadedFields) => {
                      setCustomFieldDefinitions(loadedFields);
                    }}
                  />
                </div>
              </DialogBody>
            </ScrollArea>

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleClose}
                disabled={isProcessing}
              >
                Cancel
              </Button>

              <Button
                type="submit"
                disabled={(!form.formState.isDirty && !customFieldsChanged) || isProcessing}
              >
                {isProcessing && <LoaderCircleIcon className="animate-spin" />}
                {department ? 'Update Department' : 'Add Department'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
};

export default DepartmentEditDialog;