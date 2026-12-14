import { Link, useParams } from "react-router-dom";
import { ArrowLeft, RefreshCw, ShieldCheck } from "lucide-react";
import {
  AdminPageHeader,
  AdminFeedback,
  InfoItem,
  useAdminResource,
  formatDate,
} from "../../components/admin/AdminUI";

export default function AdminCommerceRecordPage({ type }) {
  const { recordId } = useParams();
  const { data, loading, error, reload } = useAdminResource(type, {
    id: recordId,
    list: false,
  });
  const record = data?.[type === "orders" ? "order" : "appointment"] ?? data;
  const fields = [
    [
      "Reference",
      type === "orders"
        ? (record?.order_number ?? record?.order_id ?? record?.id)
        : (record?.appointment_reference ??
          record?.appointment_number ??
          record?.appointment_id ??
          record?.id),
    ],
    ["Workspace", record?.workspace_id],
    ["Status", record?.status],
    ["Source", record?.source],
    ["Created", formatDate(record?.created_at)],
    ["Updated", formatDate(record?.updated_at)],
    ...(type === "appointments"
      ? [["Scheduled", formatDate(record?.start_at)]]
      : []),
  ];
  return (
    <>
      <div className="bb-admin-breadcrumb">
        <Link to={`/admin/${type}`}>
          <ArrowLeft size={15} /> Back
        </Link>
        <span>/</span>
        <strong>Details</strong>
      </div>
      <AdminPageHeader
        title={type === "orders" ? "Order details" : "Appointment details"}
        description="Read-only operational monitoring. Customer and catalogue private data are excluded."
      >
        <button
          className="bb-admin-btn bb-admin-btn-light"
          type="button"
          onClick={reload}
        >
          <RefreshCw size={15} />
          Refresh
        </button>
      </AdminPageHeader>
      <AdminFeedback
        loading={loading}
        error={error}
        onRetry={reload}
        empty={!record}
        emptyTitle="Record unavailable"
      />
      {!loading && !error && record && (
        <section className="dp-panel bb-admin-panel">
          <div className="bb-admin-panel-heading">
            <h2>Operational record</h2>
          </div>
          <div className="bb-admin-details-grid">
            {fields.map(([label, value]) => (
              <InfoItem key={label} label={label} value={value} />
            ))}
          </div>
        </section>
      )}
      <section className="bb-admin-safety">
        <ShieldCheck size={24} />
        <strong>Read only</strong>
        <p>
          No customer names, phones, addresses, prices, items or staff personal
          data are displayed.
        </p>
      </section>
    </>
  );
}
