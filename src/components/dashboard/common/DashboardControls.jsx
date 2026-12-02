import "./DashboardControls.css";
import { Modal } from "./DashboardUI";

/* ==========================================
   DASHBOARD PAGINATION
   ========================================== */

export function DashboardPagination({
  page,
  total,
  pageSize = 20,
  onChange,
  disabled,
}) {
  const pages = Math.max(
    1,
    Math.ceil(total / pageSize)
  );

  return (
    <div className="bb-dashboard-pagination">
      <span className="bb-dashboard-pagination-info">
        {total} records · Page {page} of {pages}
      </span>

      <div className="bb-dashboard-pagination-buttons">
        <button
          type="button"
          className="dp-secondary-button"
          disabled={disabled || page <= 1}
          onClick={() => onChange(page - 1)}
        >
          Previous
        </button>

        <button
          type="button"
          className="dp-secondary-button"
          disabled={disabled || page >= pages}
          onClick={() => onChange(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}

/* ==========================================
   CONFIRM ACTION MODAL
   ========================================== */

export function ConfirmAction({
  title,
  description,
  busy = false,
  onClose,
  onConfirm,
  error,
}) {
  return (
    <Modal
      title={title}
      description={description}
      error={error}
      onClose={() => {
        if (!busy) {
          onClose();
        }
      }}
      footer={
        <>
          <button
            type="button"
            className="dp-secondary-button"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>

          <button
            type="button"
            className="dp-primary-button"
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? "Working…" : "Confirm"}
          </button>
        </>
      }
    />
  );
}

/* ==========================================
   CSV IMPORT RESULTS
   ========================================== */

const IMPORT_RESULT_FIELDS = [
  {
    key: "total_rows",
    label: "Total rows",
  },
  {
    key: "created_count",
    label: "Created",
  },
  {
    key: "updated_count",
    label: "Updated",
  },
  {
    key: "skipped_count",
    label: "Skipped",
  },
  {
    key: "failed_count",
    label: "Failed",
  },
];

export function ImportResult({ result }) {
  if (!result) {
    return null;
  }

  return (
    <div
      className="dp-inline-notice bb-dashboard-import-result"
      role="status"
    >
      {IMPORT_RESULT_FIELDS.map(({ key, label }) =>
        result[key] != null ? (
          <p key={key}>
            {label}: {result[key]}
          </p>
        ) : null
      )}

      {Array.isArray(result.errors) &&
        result.errors.map((row, index) => (
          <p key={index}>
            Row {row.row ?? "—"}
            {row.field ? ` · ${row.field}` : ""}
            : {row.message || row.code}
          </p>
        ))}
    </div>
  );
}