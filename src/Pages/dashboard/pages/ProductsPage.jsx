import {usePermission} from '../../../components/dashboard/campaigns/ReleaseUI';

import {
  DashboardPagination,
  ConfirmAction,
  ImportResult,
} from "../../../components/dashboard/common/DashboardControls";
import { downloadServerCsv, newRequestKey, unwrapCommerceRecord, versionOf } from "../../../services/dashboard/commerceHelpers";
import {
  productsApi,
} from "../../../services/dashboard/products.api.js";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  Download,
  FileDown,
  Package,
  Plus,
  Upload,
} from "lucide-react";

import {
  EmptyState,
  FieldInput,
  FieldSelect,
  FieldTextarea,
  FormField,
  Modal,
  PageHeader,
  Panel,
  useNotice,
} from "../../../components/dashboard/common/DashboardUI";

import {
  getDashboardFormErrors,
} from "../../../components/dashboard/common/dashboardFormErrors";

import {
  downloadCsv,
  parseCsv,
} from "../../../utils/csv";

const productHeaders = [
  "Product Name",
  "Description",
  "Price",
  "Stock",
  "Category",
  "SKU",
  "Product Link",
  "Visibility",
  "Active",
];

const emptyForm = {
  name: "",
  description: "",
  price: "",
  stock: "",
  category: "",
  sku: "",
  link: "",
  visibility: "Public",
  is_active: true,
};

function productRecords(response) {
  return Array.isArray(response)
    ? response
    : response?.items ||
        response?.results ||
        response?.products ||
        [];
}

function isActive(product) {
  return (
    product.is_active !== false &&
    product.active !== false &&
    String(
      product.status || ""
    ).toLowerCase() !== "inactive"
  );
}

function productPrice(product) {
  if (
    product.price === undefined ||
    product.price === null ||
    product.price === ""
  ) {
    return "—";
  }

  return `${product.currency || ""} ${Number(
    product.price
  ).toLocaleString()}`;
}

function productStock(product) {
  if (
    !Object.prototype.hasOwnProperty.call(
      product,
      "stock"
    )
  ) {
    return "—";
  }

  return product.stock === "" ||
    product.stock === null
    ? "Unlimited"
    : product.stock;
}

export default function ProductsPage() {
  const canWrite=usePermission("products:write"); const canExport=usePermission("products:export");
  const [products, setProducts] =
    useState([]);

  const [isLoading, setIsLoading] =
    useState(true);

  const [loadError, setLoadError] =
    useState("");

  const [isOpen, setIsOpen] =
    useState(false);

  const [isSaving, setIsSaving] =
    useState(false);

  const [isImporting, setIsImporting] =
    useState(false);

  const [category, setCategory] =
    useState("All Categories");

  const [status, setStatus] =
    useState("All Status");

  const [form, setForm] =
    useState(emptyForm);

  const [photo, setPhoto] =
    useState(null);

  const [fieldErrors, setFieldErrors] =
    useState({});

  const [formError, setFormError] =
    useState("");

  const [search, setSearch] = useState("");
  const [stockFilter, setStockFilter] = useState("");
  const [visibilityFilter, setVisibilityFilter] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState(null);
  const [editing, setEditing] = useState(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [confirmImageRemoval,setConfirmImageRemoval]=useState(false);
  const importKey=useRef(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [importResult, setImportResult] = useState(null);
  const requestVersion = useRef(0);
  const csvRef = useRef(null);
  const filters = useMemo(() => ({ q: search.trim(), category: category === "All Categories" ? undefined : category, is_active: status === "All Status" ? undefined : status === "Active", in_stock: stockFilter === "" ? undefined : stockFilter === "true", price_visibility: visibilityFilter, sort }), [search, category, status, stockFilter, visibilityFilter, sort]);

  const {
    showNotice,
    Notice,
  } = useNotice();

  const loadProducts = useCallback(async () => {
    const seq = ++requestVersion.current;
    setIsLoading(true);
    setLoadError("");

    try {
      const response =
        await productsApi.request({ query: { ...filters, page, page_size: 20 } });
      if (seq !== requestVersion.current) return;
      setTotal(response.total ?? 0);
      setSummary(response.summary ?? null);
      if (page > 1 && response.total <= (page - 1) * 20) setPage(Math.max(1, Math.ceil(response.total / 20)));

      setProducts(
        productRecords(response)
      );
    } catch (error) {
      if (seq !== requestVersion.current) return;
      setProducts([]); setSummary(null); setTotal(0);

      setLoadError(
        error.message
      );
    } finally {
      if (seq === requestVersion.current) setIsLoading(false);
    }
  }, [filters, page]);

  useEffect(() => {
    loadProducts();
    return () => { requestVersion.current += 1; };
  }, [loadProducts]);

  const visible = products;
  const changeFilter = (setter, value) => { setPage(1); setter(value); };

  const update = (key, value) => {
    setForm((current) => ({
      ...current,
      [key]: value,
    }));

    setFieldErrors((current) => ({
      ...current,
      [key]: "",
    }));

    setFormError("");
  };

  const openProductForm = () => {
    setEditing(null); setForm(emptyForm); setPhoto(null); setRemoveImage(false);
    setFieldErrors({});
    setFormError("");
    setIsOpen(true);
  };

  const editProduct = async (item) => {
    try {
      const data = unwrapCommerceRecord(await productsApi.request({ id: item.id ?? item.product_id }), "product");
      setEditing(data); setPhoto(null); setRemoveImage(false); setFieldErrors({}); setFormError("");
      setForm({ name: data.name ?? "", description: data.description ?? "", price: String(data.price ?? ""), stock: String(data.stock ?? ""), category: data.category ?? "", sku: data.sku ?? "", link: data.product_link ?? "", visibility: data.price_visibility ?? "Public", is_active: data.is_active !== false });
      setIsOpen(true);
    } catch (error) { showNotice(error.message, "error"); }
  };
  const deleteProduct = async () => {
    if (deleting) return;
    setDeleting(true); setDeleteError("");
    try { await productsApi.request({ method: "DELETE", id: confirmDelete.id ?? confirmDelete.product_id }); setConfirmDelete(null); showNotice("Product deleted or archived.", "success"); await loadProducts(); }
    catch (error) { setDeleteError(error.message); showNotice(error.message, "error"); }
    finally { setDeleting(false); }
  };

  /* ==================================
     SAVE PRODUCT
     Existing backend request unchanged
  ================================== */

  const saveProduct = async (event) => {
    event.preventDefault();
    if (isSaving) return;

    setFormError("");
    setFieldErrors({});

    const validation = {};

    if (!form.name.trim()) {
      validation.name =
        "Enter a product name.";
    }

    if (
      !form.price ||
      !Number.isFinite(Number(form.price)) ||
      Number(form.price) < 0
    ) {
      validation.price =
        "Enter a valid price of zero or more.";
    }

    if (form.link.trim()) {
      try {
        const url = new URL(
          form.link.trim()
        );

        if (
          !["http:", "https:"].includes(
            url.protocol
          )
        ) {
          validation.link =
            "Enter a valid website URL.";
        }
      } catch {
        validation.link =
          "Enter a valid website URL (https://...).";
      }
    }

    if (
      form.stock !== "" &&
      (!Number.isInteger(Number(form.stock)) ||
        Number(form.stock) < 0)
    ) {
      validation.stock =
        "Stock must be a whole number of zero or more.";
    }

    if (Object.keys(validation).length) {
      setFieldErrors(validation);

      showNotice(
        "Please correct the highlighted product fields.",
        "warning"
      );

      return;
    }

    setIsSaving(true);

    try {
      const payload = new FormData();

      Object.entries({
        name: form.name.trim(),
        description: form.description.trim(),
        price: form.price,

        stock:
          form.stock === ""
            ? ""
            : form.stock,

        category: form.category.trim(),
        sku: form.sku.trim(),

        product_link:
          form.link.trim(),

        price_visibility:
          form.visibility,
        is_active: String(form.is_active),
      }).forEach(([key, value]) =>
        payload.append(key, value)
      );

      if (editing) {
        payload.append("expected_version", String(versionOf(editing)));
        payload.append("remove_image", String(removeImage));
      }
      if (photo) payload.append("image", photo);

      await productsApi.request({
        method: editing ? "PATCH" : "POST",
        id: editing?.id ?? editing?.product_id,
        body: payload,
      });

      setForm(emptyForm);
      setPhoto(null);
      setIsOpen(false);

      showNotice(
        "Product saved successfully.",
        "success"
      );

      await loadProducts();
    } catch (error) {
      const {
        fields,
        summary,
      } = getDashboardFormErrors(error, {
        product_link: "link",
        price_visibility: "visibility",
        image: "photo",
      });

      setFieldErrors(fields);
      setFormError(summary);

      showNotice(
        "Product could not be saved. Check the form for details.",
        "error"
      );
    } finally {
      setIsSaving(false);
    }
  };

  /* ==================================
     CSV EXPORT
  ================================== */

  const exportProducts = async () => {
    try { downloadServerCsv(await productsApi.request({ action: "export", query: filters, csv: true }), "bellbee-products.csv"); showNotice("CSV exported.", "success"); }
    catch (error) { showNotice(error.message, "error"); }
  };

  /* ==================================
     CSV IMPORT
  ================================== */

  const importCsv = async (event) => {
    const file =
      event.target.files?.[0];

    if (!file) return;

    setIsImporting(true);

    try {
      const records = parseCsv(
        await file.text()
      );

      const imported = records
        .map((record) => ({
          name:
            record["product name"] ||
            record.name ||
            record.title ||
            "",

          description:
            record.description || "",

          price: record.price || "",
          stock: record.stock || "",
          category: record.category || "",
          sku: record.sku || "",

          product_link:
            record["product link"] ||
            record.link ||
            "",

          price_visibility:
            record.visibility || "Public",

          is_active:
            !["no", "false", "0", "inactive"].includes(String(record.active || "yes").toLowerCase().trim()),
        }));

      if (!imported.length) {
        throw new Error(
          "No products were imported. Check that your CSV has a Product Name or Name column."
        );
      }

      const signature=JSON.stringify(imported);
      if(importKey.current?.signature!==signature) importKey.current={signature,key:newRequestKey()};
      const result = await productsApi.request({
        method: "POST",
        action: "import",
        body: {
          products: imported,
          idempotency_key: importKey.current.key,
        },
      });

      importKey.current=null;
      setImportResult(result);
      showNotice(`Created ${result?.created_count ?? 0}; failed ${result?.failed_count ?? 0}.`, result?.failed_count ? "warning" : "success");

      await loadProducts();
    } catch (error) {
      showNotice(
        error.message ||
          "The CSV could not be read. Please check the file format.",
        "error"
      );
    } finally {
      setIsImporting(false);
      event.target.value = "";
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="MANAGE"
        title="Products"
        description="Manage the catalog your AI assistant uses to answer product questions and take orders."
        actions={
          <>
            {canWrite && <button
              type="button"
              className="dp-secondary-button"
              onClick={() =>
                csvRef.current?.click()
              }
              disabled={isImporting}
            >
              <Upload size={14} />
              {isImporting
                ? "Importing…"
                : "Import CSV"}
            </button>}

            <button
              type="button"
              className="dp-secondary-button"
              onClick={() =>
                downloadCsv(
                  "bellbee-products-template.csv",
                  productHeaders
                )
              }
            >
              <FileDown size={14} />
              Template CSV
            </button>

            {canExport && <button
              type="button"
              className="dp-secondary-button"
              onClick={exportProducts}
              disabled={isLoading}
            >
              <Download size={14} />
              Export CSV
            </button>}

            {canWrite && <button
              type="button"
              className="dp-primary-button"
              onClick={openProductForm}
            >
              <Plus size={15} />
              Add product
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

      {Notice}

      {loadError && (
        <div
          className="dp-inline-notice dp-api-error"
          role="status"
        >
          {loadError}
        </div>
      )}

      <ImportResult result={importResult} />
      {summary && <Panel><div className="dp-toolbar" style={{flexWrap:"wrap"}}>{[["Products",summary.total_products],["Active",summary.active_products],["Inactive",summary.inactive_products],["Out of stock",summary.out_of_stock],["AI ready",summary.ai_ready_count]].map(([label,value]) => <span key={label}>{label}: <strong>{value ?? "—"}</strong></span>)}</div></Panel>}
      <Panel>
        <div className="dp-toolbar dp-toolbar-between bb-dashboard-filters">
          <input type="search" aria-label="Search products" placeholder="Search name or SKU" value={search} onChange={e => changeFilter(setSearch, e.target.value)} />
          <input aria-label="Filter category" placeholder="Category (all if empty)" value={category === "All Categories" ? "" : category} onChange={e => changeFilter(setCategory, e.target.value || "All Categories")} />
          <select value={status} aria-label="Status" onChange={e => changeFilter(setStatus, e.target.value)}><option>All Status</option><option>Active</option><option>Inactive</option></select>
          <select value={stockFilter} aria-label="Stock" onChange={e => changeFilter(setStockFilter, e.target.value)}><option value="">All stock</option><option value="true">In stock</option><option value="false">Out of stock</option></select>
          <select value={visibilityFilter} aria-label="Price visibility" onChange={e => changeFilter(setVisibilityFilter, e.target.value)}><option value="">All visibility</option><option>Public</option><option>Ask first</option><option>Private</option></select>
          <select value={sort} aria-label="Sort" onChange={e => changeFilter(setSort, e.target.value)}>{[["newest","Newest"],["oldest","Oldest"],["name_asc","Name A–Z"],["price_asc","Price low to high"],["price_desc","Price high to low"]].map(([v,l]) => <option key={v} value={v}>{l}</option>)}</select>
        </div>

        {isLoading ? (
          <div className="dp-api-empty-state">
            Loading products…
          </div>
        ) : visible.length ? (
          <div className="dp-data-list">
            <div className="dp-data-list-heading">
              <span>Product</span>
              <span>Category</span>
              <span>Price</span>
              <span>Stock</span>
              <span>Status</span>
            </div>

            {visible.map((item) => (
              <div
                className="dp-data-list-row"
                key={
                  item.id ||
                  item.product_id
                }
              >
                <div>
                  <strong>
                    {item.name}
                  </strong>

                  <small>
                    {item.sku || ""}
                  </small>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {canWrite && <button type="button" className="dp-text-button" onClick={() => editProduct(item)}>View / Edit</button>}
                    {canWrite && <button type="button" className="dp-text-button" onClick={() => { setDeleteError(""); setConfirmDelete(item); }}>Delete / Archive</button>}
                  </div>
                </div>

                <span>
                  {item.category || "—"}
                </span>

                <span>
                  {productPrice(item)}
                </span>

                <span>
                  {productStock(item)}
                </span>

                <span
                  className={`dp-status-pill ${
                    isActive(item)
                      ? "success"
                      : "neutral"
                  }`}
                >
                  {isActive(item)
                    ? "Active"
                    : "Inactive"}
                </span>
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="dp-api-empty-state">
            <Package size={22} />

            <strong>
              Products could not be loaded
            </strong>

            <p>
              Check your connection and reload the catalogue.
            </p>
          </div>
        ) : (
          <EmptyState
            icon={Package}
            title="No products yet"
            description="Add your first product so the AI can show it to customers on WhatsApp."
            buttonText="Add your first product"
            onAction={openProductForm}
          />
        )}
        <DashboardPagination page={page} total={total} onChange={setPage} disabled={isLoading} />
      </Panel>
      {confirmDelete && <ConfirmAction title="Delete or archive product?" description={confirmDelete.name} busy={deleting} error={deleteError} onClose={() => setConfirmDelete(null)} onConfirm={deleteProduct} />}

      {isOpen && (
        <Modal
          title={editing ? "Product details / edit" : "Add product"}
          description="Add details your AI can use when customers ask about your products."
          error={formError}
          onClose={() =>
            !isSaving && setIsOpen(false)
          }
          footer={
            <>
              <button
                type="button"
                className="dp-secondary-button"
                onClick={() =>
                  setIsOpen(false)
                }
                disabled={isSaving}
              >
                Cancel
              </button>

              <button
                type="submit"
                form="product-form"
                className="dp-primary-button"
                disabled={isSaving}
              >
                {isSaving
                  ? "Saving…"
                  : "Save product"}

                <Plus size={14} />
              </button>
            </>
          }
        >
          <form
            id="product-form"
            className="dp-form-grid"
            onSubmit={saveProduct}
            noValidate
          >
            <label className="dp-form-full"><input type="checkbox" checked={form.is_active} onChange={e => update("is_active", e.target.checked)} /> Active product</label>
            {editing?.image_url && <div className="dp-form-full"><img src={editing.image_url} alt="Current product" style={{maxWidth:120,maxHeight:120}} /><label><input type="checkbox" checked={removeImage} onChange={e => e.target.checked ? setConfirmImageRemoval(true) : setRemoveImage(false)} /> Remove current image</label></div>}
            <FormField
              label="Product photo"
              className="dp-form-full"
              error={fieldErrors.photo}
              hint="JPG, PNG or WEBP. Maximum 5 MB."
            >
              <FieldInput
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const file =
                    event.target.files?.[0] ||
                    null;

                  if (
                    file &&
                    (![
                      "image/jpeg",
                      "image/png",
                      "image/webp",
                    ].includes(file.type) ||
                      file.size >
                        5 * 1024 * 1024)
                  ) {
                    setFieldErrors(
                      (current) => ({
                        ...current,
                        photo:
                          "Choose a JPG, PNG or WEBP image up to 5 MB.",
                      })
                    );

                    setPhoto(null);
                    event.target.value = "";
                    return;
                  }

                  setPhoto(file);
                  if (file) setRemoveImage(false);

                  setFieldErrors(
                    (current) => ({
                      ...current,
                      photo: "",
                    })
                  );
                }}
              />
            </FormField>

            <FormField
              label="Product name"
              error={fieldErrors.name}
            >
              <FieldInput
                aria-invalid={Boolean(
                  fieldErrors.name
                )}
                value={form.name}
                onChange={(event) =>
                  update(
                    "name",
                    event.target.value
                  )
                }
                required
                maxLength={160}
              />
            </FormField>

            <FormField
              label="Price (workspace currency)"
              error={fieldErrors.price}
            >
              <FieldInput
                type="number"
                min="0"
                step="0.01"
                aria-invalid={Boolean(
                  fieldErrors.price
                )}
                value={form.price}
                onChange={(event) =>
                  update(
                    "price",
                    event.target.value
                  )
                }
                required
              />
            </FormField>

            <FormField
              label="Description"
              error={fieldErrors.description}
              className="dp-form-full"
            >
              <FieldTextarea
                rows={3}
                maxLength={2000}
                value={form.description}
                onChange={(event) =>
                  update(
                    "description",
                    event.target.value
                  )
                }
                placeholder="Describe your product..."
              />

              <small>
                {form.description.length}
                /2000 characters
              </small>
            </FormField>

            <FormField
              label="Stock"
              error={fieldErrors.stock}
              hint="Leave blank for unlimited stock."
            >
              <FieldInput
                type="number"
                min="0"
                aria-invalid={Boolean(
                  fieldErrors.stock
                )}
                value={form.stock}
                onChange={(event) =>
                  update(
                    "stock",
                    event.target.value
                  )
                }
              />
            </FormField>

            <FormField
              label="Category"
              error={fieldErrors.category}
            >
              <FieldInput
                value={form.category}
                onChange={(event) =>
                  update(
                    "category",
                    event.target.value
                  )
                }
                placeholder="e.g. Clothing"
              />
            </FormField>

            <FormField
              label="SKU"
              error={fieldErrors.sku}
            >
              <FieldInput
                value={form.sku}
                onChange={(event) =>
                  update(
                    "sku",
                    event.target.value
                  )
                }
              />
            </FormField>

            <FormField
              label="Product link (optional)"
              error={fieldErrors.link}
            >
              <FieldInput
                type="url"
                value={form.link}
                onChange={(event) =>
                  update(
                    "link",
                    event.target.value
                  )
                }
                placeholder="https://"
              />
            </FormField>

            <FormField
              label="Price visibility"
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
                <option>Public</option>
                <option>Ask first</option>
                <option>Private</option>
              </FieldSelect>
            </FormField>
          </form>
        </Modal>
      )}
      {confirmImageRemoval && <ConfirmAction title="Remove current image?" description="The image is removed only when you save the product." onClose={()=>setConfirmImageRemoval(false)} onConfirm={()=>{setRemoveImage(true);setPhoto(null);setConfirmImageRemoval(false);}}/>}
    </>
  );
}