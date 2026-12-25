import {usePermission} from '../../../components/dashboard/campaigns/ReleaseUI';
import { DashboardPagination, ConfirmAction, ImportResult } from "../../../components/dashboard/common/DashboardControls";
import { downloadServerCsv, unwrapCommerceRecord, versionOf } from "../../../services/dashboard/commerceHelpers";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  Briefcase,
  Download,
  Plus,
  RefreshCw,
  Upload,
} from "lucide-react";

import {
  servicesApi,
} from "../../../services/dashboard/services.api.js";

import {
  staffApi,
} from "../../../services/dashboard/staff.api.js";

import {
  EmptyState,
  FieldInput,
  FieldSelect,
  FieldTextarea,
  FormField,
  Modal,
  PageHeader,
  Panel,
} from "../../../components/dashboard/common/DashboardUI";

import {
  useDashboardToast,
} from "../../../components/dashboard/common/DashboardToastProvider";

import {
  getDashboardFormErrors,
} from "../../../components/dashboard/common/dashboardFormErrors";

import {
  parseCsv,
} from "../../../utils/csv";

import "./Servicespage.css";

const newForm = () => ({
  name: "",
  description: "",
  link: "",
  pricing_type: "Flat",
  price: "",
  duration: "",
  visibility: "Visible",
  show_price: true,
  bookable: true,
  is_active: true,
  assigned_staff_ids: [],
  intake_fields: [],
});

function serviceRecords(response) {
  const data = response?.data || response;

  const records = Array.isArray(data)
    ? data
    : data?.items ||
      data?.results ||
      data?.services ||
      [];

  return Array.isArray(records) ? records : [];
}

function isActive(service) {
  return (
    service.is_active !== false &&
    service.active !== false &&
    String(
      service.status || ""
    ).toLowerCase() !== "inactive"
  );
}

function validateService(form, pricingOptions) {
  const errors = {};

  if (!form.name.trim()) {
    errors.name = "Service name is required.";
  } else if (form.name.trim().length > 120) {
    errors.name = "Use 120 characters or fewer.";
  }

  if (form.link.trim()) {
    try {
      const url = new URL(form.link.trim());

      if (
        !["http:", "https:"].includes(
          url.protocol
        )
      ) {
        errors.link =
          "Use a valid HTTP or HTTPS link.";
      }
    } catch {
      errors.link =
        "Enter a valid link starting with https://.";
    }
  }

  if (
    form.pricing_type === "Flat" &&
    form.price !== "" &&
    (!Number.isFinite(Number(form.price)) ||
      Number(form.price) < 0)
  ) {
    errors.price =
      "Price must be zero or greater.";
  }

  if (
    form.pricing_type === "Options / packages"
  ) {
    const named = pricingOptions.filter(
      (option) => option.label.trim()
    );

    if (!named.length) {
      errors.pricing_options =
        "Add at least one named package.";
    } else if (
      named.some(
        (option) =>
          option.price === "" ||
          !Number.isFinite(
            Number(option.price)
          ) ||
          Number(option.price) < 0
      )
    ) {
      errors.pricing_options =
        "Every named package needs a valid price.";
    }
  }

  if (form.pricing_type === "Flat" && form.price === "") errors.price = "Enter a price.";
  if (form.bookable && !form.duration.trim()) errors.duration = "Duration is required for bookings.";
  return errors;
}

export default function ServicesPage() {
  const canWrite=usePermission("services:write"); const canExport=usePermission("services:export");
  const toast = useDashboardToast();

  const [services, setServices] =
    useState([]);

  const [status, setStatus] =
    useState("All Status");

  const [isOpen, setIsOpen] =
    useState(false);

  const [isLoading, setIsLoading] =
    useState(true);

  const [isSaving, setIsSaving] =
    useState(false);

  const [isImporting, setIsImporting] =
    useState(false);

  const [loadError, setLoadError] =
    useState("");

  const [form, setForm] =
    useState(newForm);

  const [staffMembers, setStaffMembers] =
    useState([]);

  const [pricingOptions, setPricingOptions] =
    useState([
      {
        label: "",
        price: "",
      },
    ]);

  const [newIntakeField, setNewIntakeField] =
    useState("");

  const [fieldErrors, setFieldErrors] =
    useState({});

  const [formError, setFormError] =
    useState("");

  const [search, setSearch] = useState("");
  const [visibility, setVisibility] = useState("");
  const [pricing, setPricing] = useState("");
  const [bookable, setBookable] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState(null);
  const [editing, setEditing] = useState(null);
  const [removeField, setRemoveField] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [importResult, setImportResult] = useState(null);
  const sequence = useRef(0);
  const csvRef = useRef(null);
  const filters = useMemo(() => ({q: search.trim(), visibility, pricing_type: pricing, is_bookable: bookable === "" ? undefined : bookable === "true", is_active: status === "All Status" ? undefined : status === "Active", sort}), [search, visibility, pricing, bookable, status, sort]);
  const changeFilter = (setter, value) => { setPage(1); setter(value); };

  /* -----------------------------------
     LOAD SERVICES
  ----------------------------------- */

  const loadServices = useCallback(
    async ({ notify = false } = {}) => {
      const seq = ++sequence.current;
      setIsLoading(true);
      setLoadError("");

      try {
        const response =
          await servicesApi.request({ query: { ...filters, page, page_size: 20 } });
        if (seq !== sequence.current) return;
        setTotal(response.total ?? 0); setSummary(response.summary ?? null);
        if (page > 1 && response.total <= (page - 1) * 20) setPage(Math.max(1, Math.ceil(response.total / 20)));

        setServices(
          serviceRecords(response)
        );

        if (notify) {
          toast.success(
            "Services refreshed",
            "Latest catalogue data loaded."
          );
        }
      } catch (error) {
        if (seq !== sequence.current) return;
        const message =
          error?.message ||
          "Unable to load services.";

        setLoadError(message);

        // Keep the last successfully loaded data.

        if (notify) {
          toast.error(
            "Services refresh failed",
            message
          );
        }
      } finally {
        if (seq === sequence.current) setIsLoading(false);
      }
    },
    [toast, filters, page]
  );

  useEffect(() => {
    loadServices();
    return () => { sequence.current += 1; };
  }, [loadServices]);

  // AI Brain approvals may change services without visiting this page first.
  // React to same-tab approvals; mounting this route also always re-fetches.
  useEffect(() => {
    const onBrainApproval = () => { void loadServices(); };
    window.addEventListener('bellbee:services-catalog-updated', onBrainApproval);
    return () => window.removeEventListener('bellbee:services-catalog-updated', onBrainApproval);
  }, [loadServices]);

  /* -----------------------------------
     LOAD ASSIGNED STAFF
  ----------------------------------- */

  useEffect(() => {
    if (
      !isOpen ||
      !staffApi.isConfigured()
    ) {
      return undefined;
    }

    let active = true;

    staffApi
      .request()
      .then((response) => {
        if (!active) return;

        const data =
          response?.data || response;

        setStaffMembers(
          Array.isArray(data)
            ? data
            : data?.staff ||
              data?.items ||
              data?.results ||
              []
        );
      })
      .catch((error) => {
        if (active) {
          toast.error(
            "Unable to load staff",
            error?.message ||
              "Please try again."
          );
        }
      });

    return () => {
      active = false;
    };
  }, [isOpen, toast]);

  /* -----------------------------------
     FILTER SERVICES
  ----------------------------------- */

  const visible = services;

  /* -----------------------------------
     UPDATE FORM INPUT
  ----------------------------------- */

  function update(key, value) {
    setForm((current) => ({
      ...current,
      [key]: value,
    }));

    setFieldErrors((current) => ({
      ...current,
      [key]: "",
    }));

    setFormError("");
  }

  function openForm() {
    setEditing(null); setForm(newForm()); setPricingOptions([{label:"",price:""}]); setNewIntakeField("");
    setFieldErrors({});
    setFormError("");
    setIsOpen(true);
  }

  async function editService(item) {
    try {
      const data = unwrapCommerceRecord(await servicesApi.request({id: item.id ?? item.service_id}), "service");
      setEditing(data);
      setForm({name: data.name ?? "", description: data.description ?? "", link: data.link ?? "", pricing_type: ({flat:"Flat",packages:"Options / packages",on_request:"On request"})[data.pricing_type] ?? "Flat", price: String(data.price ?? ""), duration: data.duration ? String(data.duration) : (data.duration_minutes != null ? `${data.duration_minutes} minutes` : ""), visibility: data.visibility === "hidden" ? "Hidden" : "Visible", show_price: data.show_price === true, bookable: data.is_bookable === true, is_active: data.is_active !== false, assigned_staff_ids: data.assigned_staff_ids ?? [], intake_fields: data.intake_fields ?? []});
      setPricingOptions((data.pricing_options ?? []).map(option => ({label:option.name ?? "",price:String(option.price ?? "")})));
      setNewIntakeField(""); setFieldErrors({}); setFormError(""); setIsOpen(true);
    } catch (error) { toast.error("Service details unavailable", error.message); }
  }
  async function deleteService() {
    if (deleting) return;
    setDeleting(true); setDeleteError("");
    try { await servicesApi.request({method:"DELETE",id:confirmDelete.id ?? confirmDelete.service_id}); setConfirmDelete(null); toast.success("Service deleted or archived"); await loadServices(); }
    catch(error) { setDeleteError(error.message); toast.error("Service could not be removed",error.message); }
    finally { setDeleting(false); }
  }

  function changePackage(index, field, value) {
    setPricingOptions((items) =>
      items.map((item, i) =>
        i === index
          ? {
              ...item,
              [field]: value,
            }
          : item
      )
    );

    setFieldErrors((current) => ({
      ...current,
      pricing_options: "",
    }));

    setFormError("");
  }

  /* -----------------------------------
     SAVE SERVICE
     ORIGINAL AXIOS PAYLOAD PRESERVED
  ----------------------------------- */

  async function saveService(event) {
    event.preventDefault();

    if (isSaving) return;

    setFieldErrors({});
    setFormError("");

    const errors = validateService(
      form,
      pricingOptions
    );

    if (Object.keys(errors).length) {
      setFieldErrors(errors);

      toast.warning(
        "Review service details",
        "Please correct the highlighted fields."
      );

      return;
    }

    setIsSaving(true);

    const pending = toast.loading(
      "Saving service",
      "Sending your details to Bellbee…"
    );

    try {
      await servicesApi.request({
        method: editing ? "PATCH" : "POST",
        id: editing?.id ?? editing?.service_id,

        body: {
          ...(editing ? {expected_version: versionOf(editing)} : {}),
          name: form.name.trim(),

          description:
            form.description.trim(),

          link:
            form.link.trim() || null,

          pricing_type: form.pricing_type === "Options / packages" ? "packages" : form.pricing_type.toLowerCase().replaceAll(" ", "_"),

          price:
            form.pricing_type !== "Flat" || form.price === ""
              ? null
              : Number(form.price),

          duration:
            form.duration.trim() || null,

          visibility:
            form.visibility.toLowerCase(),

          is_active:
            form.is_active,

          show_price:
            form.show_price,

          is_bookable:
            form.bookable,

          assigned_staff_ids:
            form.assigned_staff_ids,

          intake_fields:
            form.intake_fields,

          ...(form.pricing_type ===
          "Options / packages"
            ? {
                pricing_options:
                  pricingOptions
                    .filter((item) =>
                      item.label.trim()
                    )
                    .map((item) => ({
                      name: item.label.trim(),

                      price: Number(
                        item.price
                      ),
                    })),
              }
            : {}),
        },
      });

      toast.update(
        pending,
        "success",
        "Service saved successfully",
        "Backend accepted your changes."
      );

      setForm(newForm());

      setPricingOptions([
        {
          label: "",
          price: "",
        },
      ]);

      setNewIntakeField("");

      setIsOpen(false);

      await loadServices();
    } catch (error) {
      const parsed =
        getDashboardFormErrors(error, {
          is_bookable: "bookable",
          pricing_options:
            "pricing_options",
        });

      setFieldErrors(parsed.fields);
      setFormError(parsed.summary);

      toast.update(
        pending,
        "error",
        "Service was not saved",
        "Review the error message inside the form."
      );
    } finally {
      setIsSaving(false);
    }
  }

  /* -----------------------------------
     EXPORT CSV
  ----------------------------------- */

  async function exportServices() {
    try { downloadServerCsv(await servicesApi.request({action:"export",query:filters,csv:true}),"bellbee-services.csv"); toast.success("CSV exported"); }
    catch(error) { toast.error("Export failed",error.message); }
  }

  /* -----------------------------------
     IMPORT CSV
  ----------------------------------- */

  async function importCsv(event) {
    const file =
      event.target.files?.[0];

    if (!file || isImporting) {
      return;
    }

    setIsImporting(true);

    const pending = toast.loading(
      "Importing services",
      "Checking and uploading your CSV…"
    );

    try {
      const records = parseCsv(
        await file.text()
      );

      const imported = records
        .map((record) => ({
          name:
            record.name ||
            record["service name"] ||
            "",

          description:
            record.description || "",

          link:
            record.link || "",

          pricing_type:
            (/package/i.test(record["pricing type"] || "") ? "packages" : String(record["pricing type"] || "flat").trim().toLowerCase().replaceAll(" ","_")),

          price:
            record.price || null,

          duration:
            record.duration || "",

          visibility:
            String(record.status || "visible").toLowerCase(),
        }));

      if (!imported.length) {
        throw new Error(
          "No services found. Check for a Name or Service Name column."
        );
      }

      const result = await servicesApi.request({
        method: "POST",
        action: "import",

        body: {
          services: imported,
        },
      });

      setImportResult(result);
      toast.update(pending, result?.failed_count ? "warning" : "success", "Import processed", `Created ${result?.created_count ?? "—"}; failed ${result?.failed_count ?? "—"}.`);

      await loadServices();
    } catch (error) {
      toast.update(
        pending,
        "error",
        "Import failed",
        error?.message ||
          "Please check your CSV file."
      );
    } finally {
      setIsImporting(false);

      event.target.value = "";
    }
  }

  /* -----------------------------------
     PAGE
  ----------------------------------- */

  return (
    <main className="bb-services-premium">
      <PageHeader
        eyebrow="YOUR BUSINESS CATALOGUE"
        title="Services"
        description="Manage the services your AI assistant lets customers discover and book."
        actions={
          <>
            <button
              type="button"
              className="dp-secondary-button"
              onClick={() =>
                loadServices({
                  notify: true,
                })
              }
              disabled={isLoading}
            >
              <RefreshCw size={15} />

              {isLoading
                ? "Loading…"
                : "Refresh"}
            </button>

            {canWrite && <button
              type="button"
              className="dp-secondary-button"
              onClick={() =>
                csvRef.current?.click()
              }
              disabled={isImporting}
            >
              <Upload size={15} />

              {isImporting
                ? "Importing…"
                : "Import CSV"}
            </button>}

            {canExport && <button
              type="button"
              className="dp-secondary-button"
              onClick={exportServices}
              disabled={isLoading}
            >
              <Download size={15} />

              Export CSV
            </button>}

            {canWrite && <button
              type="button"
              className="dp-primary-button"
              onClick={openForm}
            >
              <Plus size={15} />

              Add service
            </button>}
          </>
        }
      />

      <input
        ref={csvRef}
        type="file"
        accept=".csv,text/csv"
        className="dp-visually-hidden"
        onChange={canWrite ? importCsv : undefined}
      />

      {loadError && (
        <div
          className="dp-inline-notice dp-api-error bb-services-error"
          role="alert"
        >
          {loadError}
        </div>
      )}

      <ImportResult result={importResult} />
      {summary && <Panel><div className="dp-toolbar" style={{flexWrap:"wrap"}}>{Object.entries(summary).filter(([key,value]) => typeof value === "number").map(([key,value]) => <span key={key}>{key.replaceAll("_"," ")}: <strong>{value}</strong></span>)}</div></Panel>}
      <Panel className="bb-services-list-panel">
        <div className="bb-services-heading">
          <div>
            <span>
              YOUR SERVICES
            </span>

            <h2>
              Service catalogue
            </h2>
          </div>

          <span className="bb-services-count">
            {isLoading
              ? "Loading…"
              : `${
                  visible.length
                } displayed`}
          </span>
        </div>

        <div className="dp-toolbar dp-toolbar-between bb-dashboard-filters">
          <input type="search" aria-label="Search services" value={search} placeholder="Search services" onChange={e => changeFilter(setSearch,e.target.value)} />
          <select aria-label="Visibility" value={visibility} onChange={e => changeFilter(setVisibility,e.target.value)}><option value="">All visibility</option><option value="visible">Visible</option><option value="hidden">Hidden</option></select>
          <select aria-label="Pricing type" value={pricing} onChange={e => changeFilter(setPricing,e.target.value)}><option value="">All pricing</option><option value="flat">Flat</option><option value="packages">Packages</option><option value="on_request">On request</option></select>
          <select aria-label="Bookable" value={bookable} onChange={e => changeFilter(setBookable,e.target.value)}><option value="">All booking types</option><option value="true">Bookable</option><option value="false">Not bookable</option></select>
          <select aria-label="Sort services" value={sort} onChange={e => changeFilter(setSort,e.target.value)}><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="name_asc">Name A–Z</option></select>
          <select
            aria-label="Filter services by status"
            value={status}
            onChange={(event) =>
              changeFilter(setStatus, event.target.value)
            }
          >
            <option>
              All Status
            </option>

            <option>
              Active
            </option>

            <option>
              Inactive
            </option>
          </select>
        </div>

        {isLoading ? (
          <div
            className="dp-api-empty-state"
            role="status"
          >
            Loading services…
          </div>
        ) : loadError &&
          !services.length ? (
          <div className="dp-api-empty-state">
            <Briefcase size={24} />

            <strong>
              Unable to load services
            </strong>

            <p>
              Check your connection and use Refresh.
            </p>
          </div>
        ) : visible.length ? (
          <div className="bb-services-table-scroll">
            <div className="dp-data-list">
              <div className="dp-data-list-heading">
                <span>Service</span>
                <span>Pricing</span>
                <span>Duration</span>
                <span>Visibility</span>
              </div>

              {visible.map(
                (item, index) => (
                  <div
                    className="dp-data-list-row"
                    key={
                      item.id ||
                      item.service_id ||
                      index
                    }
                  >
                    <div>
                      <strong>
                        {item.name}
                      </strong>

                      <small>
                        {item.description ||
                          "No description added"}
                      </small>
                      <div style={{display:"flex", gap:8, flexWrap:"wrap"}}>{canWrite && <button type="button" className="dp-text-button" onClick={() => editService(item)}>View / Edit</button>}{canWrite && <button type="button" className="dp-text-button" onClick={() => {setDeleteError("");setConfirmDelete(item);}}>Delete / Archive</button>}</div>
                    </div>

                    <span>
                      {item.price != null
                        ? `${item.currency || ""} ${Number(
                            item.price
                          ).toLocaleString()}`
                        : "On request"}
                    </span>

                    <span>
                      {item.duration || (item.duration_minutes != null ? `${item.duration_minutes} min` : "Not set")}
                    </span>

                    <span
                      className={`dp-status-pill ${
                        item.visibility !== "hidden" && isActive(item)
                          ? "success"
                          : "neutral"
                      }`}
                    >
                      {item.visibility === "hidden" ? "Hidden" : "Visible"}
                    </span>
                  </div>
                )
              )}
            </div>
          </div>
        ) : (
          <EmptyState
            icon={Briefcase}
            title={
              services.length
                ? "No matching services"
                : "No services yet"
            }
            description={
              services.length
                ? "Change the status filter to see more results."
                : "Add your first service so customers can discover and book it in chat."
            }
            buttonText="Add service"
            onAction={openForm}
          />
        )}
        <DashboardPagination page={page} total={total} onChange={setPage} disabled={isLoading} />
      </Panel>
      {confirmDelete && <ConfirmAction title="Delete or archive service?" description={confirmDelete.name} busy={deleting} error={deleteError} onClose={() => setConfirmDelete(null)} onConfirm={deleteService} />}

      <p className="dp-form-note bb-services-footnote">
        Assigned staff and opening hours
        are managed under AI Brain →
        Hours & Staff.
      </p>

      {isOpen && (
        <Modal
          title={editing ? "Service details / edit" : "Add service"}
          description="Set the details your AI uses for customer enquiries and bookings."
          error={formError}
          onClose={() => {
            if (!isSaving) {
              setIsOpen(false);
            }
          }}
          footer={
            <>
              <button
                type="button"
                className="dp-secondary-button"
                disabled={isSaving}
                onClick={() =>
                  setIsOpen(false)
                }
              >
                Cancel
              </button>

              <button
                type="submit"
                form="service-form"
                className="dp-primary-button"
                disabled={isSaving}
              >
                {isSaving
                  ? "Saving…"
                  : "Save service"}

                <Plus size={14} />
              </button>
            </>
          }
        >
          <form
            id="service-form"
            className="dp-form-grid bb-service-form"
            onSubmit={saveService}
            noValidate
          >
            <FormField
              label="Service name"
              error={fieldErrors.name}
            >
              <FieldInput
                value={form.name}
                required
                maxLength={120}
                aria-invalid={Boolean(
                  fieldErrors.name
                )}
                onChange={(event) =>
                  update(
                    "name",
                    event.target.value
                  )
                }
              />
            </FormField>

            <FormField
              label="Pricing type"
              error={fieldErrors.pricing_type}
            >
              <FieldSelect
                value={form.pricing_type}
                onChange={(event) =>
                  update(
                    "pricing_type",
                    event.target.value
                  )
                }
              >
                <option>
                  Flat
                </option>

                <option>
                  Options / packages
                </option>

                <option>
                  On request
                </option>
              </FieldSelect>
            </FormField>

            <FormField
              label="Description"
              className="dp-form-full"
              error={fieldErrors.description}
            >
              <FieldTextarea
                rows={3}
                maxLength={500}
                value={form.description}
                placeholder="Describe this service..."
                onChange={(event) =>
                  update(
                    "description",
                    event.target.value
                  )
                }
              />

              <small>
                {form.description.length}
                /500 characters
              </small>
            </FormField>

            {form.pricing_type === "Flat" && (
              <FormField
                label="Price (workspace currency)"
                error={fieldErrors.price}
              >
                <FieldInput
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.price}
                  aria-invalid={Boolean(
                    fieldErrors.price
                  )}
                  onChange={(event) =>
                    update(
                      "price",
                      event.target.value
                    )
                  }
                />
              </FormField>
            )}

            {form.pricing_type ===
              "Options / packages" && (
              <div className="dp-form-full dp-service-options">
                <strong>
                  Pricing options / packages
                </strong>

                {pricingOptions.map(
                  (option, index) => (
                    <div
                      className="dp-service-option-row"
                      key={index}
                    >
                      <FieldInput
                        aria-label={`Package ${
                          index + 1
                        } name`}
                        placeholder="Package name"
                        value={option.label}
                        onChange={(event) =>
                          changePackage(
                            index,
                            "label",
                            event.target.value
                          )
                        }
                      />

                      <FieldInput
                        type="number"
                        min="0"
                        step="0.01"
                        aria-label={`Package ${
                          index + 1
                        } price`}
                        placeholder="Price (workspace currency)"
                        value={option.price}
                        onChange={(event) =>
                          changePackage(
                            index,
                            "price",
                            event.target.value
                          )
                        }
                      />

                      <button
                        type="button"
                        className="dp-text-button"
                        onClick={() => setRemoveField({kind:"package",index})}
                      >
                        Remove
                      </button>
                    </div>
                  )
                )}

                {fieldErrors.pricing_options && (
                  <small
                    className="dp-field-error"
                    role="alert"
                  >
                    {fieldErrors.pricing_options}
                  </small>
                )}

                <button
                  type="button"
                  className="dp-secondary-button"
                  onClick={() =>
                    setPricingOptions(
                      (items) => [
                        ...items,
                        {
                          label: "",
                          price: "",
                        },
                      ]
                    )
                  }
                >
                  <Plus size={14} />

                  Add option
                </button>
              </div>
            )}

            <FormField
              label="Duration"
              hint="Optional"
              error={fieldErrors.duration}
            >
              <FieldInput
                placeholder="e.g. 60 minutes"
                value={form.duration}
                onChange={(event) =>
                  update(
                    "duration",
                    event.target.value
                  )
                }
              />
            </FormField>

            <FormField
              label="Booking / service link"
              error={fieldErrors.link}
            >
              <FieldInput
                type="url"
                placeholder="https://"
                value={form.link}
                aria-invalid={Boolean(
                  fieldErrors.link
                )}
                onChange={(event) =>
                  update(
                    "link",
                    event.target.value
                  )
                }
              />
            </FormField>

            <FormField
              label="Visibility"
              error={fieldErrors.visibility}
            >
              <FieldSelect
                value={form.visibility}
                onChange={(event) =>
                  update(
                    "visibility",
                    event.target.value
                  )
                }
              >
                <option>
                  Visible
                </option>

                <option>
                  Hidden
                </option>
              </FieldSelect>
            </FormField>

            <div className="dp-service-toggles dp-form-full">
              <label>
                <input
                  type="checkbox"
                  checked={form.show_price}
                  onChange={(event) =>
                    update(
                      "show_price",
                      event.target.checked
                    )
                  }
                />

                <span>
                  Show price on booking page
                </span>
              </label>

              <label>
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(event) =>
                    update(
                      "is_active",
                      event.target.checked
                    )
                  }
                />

                <span>
                  Active for public booking
                </span>
              </label>

              <label>
                <input
                  type="checkbox"
                  checked={form.bookable}
                  onChange={(event) =>
                    update(
                      "bookable",
                      event.target.checked
                    )
                  }
                />

                <span>
                  Customers can book this as an appointment
                </span>
              </label>

              {fieldErrors.bookable && (
                <small
                  className="dp-field-error"
                  role="alert"
                >
                  {fieldErrors.bookable}
                </small>
              )}

              {fieldErrors.is_active && (
                <small
                  className="dp-field-error"
                  role="alert"
                >
                  {fieldErrors.is_active}
                </small>
              )}

              {fieldErrors.show_price && (
                <small
                  className="dp-field-error"
                  role="alert"
                >
                  {fieldErrors.show_price}
                </small>
              )}
            </div>

            <div className="dp-service-staff dp-form-full">
              <strong>
                Assigned staff
              </strong>

              {staffMembers.length ? (
                staffMembers.map((staff) => {
                  const id = String(
                    staff.id ||
                      staff.staff_id
                  );

                  return (
                    <label key={id}>
                      <input
                        type="checkbox"
                        checked={form.assigned_staff_ids.includes(
                          id
                        )}
                        onChange={(event) =>
                          update(
                            "assigned_staff_ids",
                            event.target.checked
                              ? [
                                  ...form.assigned_staff_ids,
                                  id,
                                ]
                              : form.assigned_staff_ids.filter(
                                  (value) =>
                                    value !== id
                                )
                          )
                        }
                      />

                      <span>
                        {staff.name ||
                          staff.full_name}
                      </span>
                    </label>
                  );
                })
              ) : (
                <small>
                  Staff will appear when
                  the AI Brain staff API
                  returns records.
                </small>
              )}

              {fieldErrors.assigned_staff_ids && (
                <small
                  className="dp-field-error"
                  role="alert"
                >
                  {fieldErrors.assigned_staff_ids}
                </small>
              )}
            </div>

            <div className="dp-service-intake dp-form-full">
              <strong>
                Customer intake fields
              </strong>

              <div>
                <FieldInput
                  value={newIntakeField}
                  placeholder="e.g. Preferred appointment date"
                  onChange={(event) =>
                    setNewIntakeField(
                      event.target.value
                    )
                  }
                />

                <button
                  type="button"
                  className="dp-secondary-button"
                  onClick={() => {
                    if (!newIntakeField.trim()) {
                      return;
                    }

                    update(
                      "intake_fields",
                      [
                        ...form.intake_fields,
                        newIntakeField.trim(),
                      ]
                    );

                    setNewIntakeField("");
                  }}
                >
                  <Plus size={14} />

                  Add field
                </button>
              </div>

              {form.intake_fields.map(
                (field, index) => (
                  <p
                    key={`${field}-${index}`}
                  >
                    {field}

                    <button
                      type="button"
                      className="dp-text-button"
                      onClick={() => setRemoveField({kind:"intake",index})}
                    >
                      Remove
                    </button>
                  </p>
                )
              )}

              {fieldErrors.intake_fields && (
                <small
                  className="dp-field-error"
                  role="alert"
                >
                  {fieldErrors.intake_fields}
                </small>
              )}
            </div>
          </form>
        </Modal>
      )}
      {removeField && <ConfirmAction title="Remove this field?" description="Changes are applied when you save the service." onClose={()=>setRemoveField(null)} onConfirm={()=>{if(removeField.kind==='package')setPricingOptions(items=>items.filter((_,i)=>i!==removeField.index));else update('intake_fields',form.intake_fields.filter((_,i)=>i!==removeField.index));setRemoveField(null);}}/>}
    </main>
  );
}