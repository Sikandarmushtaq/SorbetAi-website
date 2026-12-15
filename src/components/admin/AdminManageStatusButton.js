import { useRef, useState } from "react";
import { Settings } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { isPlatformSuperadmin } from "../../services/auth.api";
import { adminApi, unwrapRecord } from "../../services/admin/adminApi";
import { isAdminPreviewEnabled } from "../../services/admin/adminPreviewData";
import { errorText } from "../../services/profileIdentity.api";
import { Modal } from "../dashboard/common/DashboardUI";
import { AdminStatus, getName } from "./AdminUI";
import { useAdminToast } from "./AdminToastProvider";
import "../../Pages/admin/AdminDeletionRequestsPage.css";

const labels = {
  active: "Reactivate account",
  inactive: "Deactivate account",
  suspended: "Suspend account",
};
const transitions = {
  active: ["inactive", "suspended"],
  pending: ["inactive", "suspended"],
  inactive: ["active", "suspended"],
  suspended: ["active", "inactive"],
};
const deletionStates = [
  "pending_verification",
  "pending_review",
  "approved",
  "processing",
];
const protectedAccount = (target, user) => {
  const id = target?.id ?? target?.user_id;
  return (
    !id ||
    !user?.id ||
    String(id) === String(user.id) ||
    isPlatformSuperadmin(target) ||
    target?.is_platform_admin === true ||
    String(target?.role || "").toLowerCase() === "platform_admin"
  );
};
const accountStatus = (target) =>
  String(
    target?.status ||
      target?.account_status ||
      (target?.is_suspended === true
        ? "suspended"
        : target?.is_verified === false
          ? "pending"
          : target?.is_active === false
            ? "inactive"
            : target?.is_active === true
              ? "active"
              : ""),
  ).toLowerCase();
const optionsFor = (target) =>
  (transitions[accountStatus(target)] || []).filter(
    (next) => next !== "active" || target?.is_verified !== false,
  );

export default function AdminManageStatusButton({ target, onRefresh }) {
  const { user } = useAuth();
  const toast = useAdminToast();
  const id = target?.id ?? target?.user_id;
  const [open, setOpen] = useState(false);
  const [record, setRecord] = useState(null);
  const [next, setNext] = useState("");
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const generation = useRef(0);
  const allowed =
    !isAdminPreviewEnabled &&
    isPlatformSuperadmin(user) &&
    !protectedAccount(target, user) &&
    adminApi.isConfigured("users") &&
    optionsFor(target).length > 0;
  const deletionActive =
    deletionStates.includes(target?.deletion_status) ||
    deletionStates.includes(record?.deletion_status);
  const options = optionsFor(record);
  const show = async () => {
    const request = ++generation.current;
    setOpen(true);
    setRecord(null);
    setNext("");
    setReason("");
    setError("");
    setLoading(true);
    try {
      const current = unwrapRecord(await adminApi.get("users", id), "user");
      if (request !== generation.current) return;
      if (
        String(current?.id ?? current?.user_id) !== String(id) ||
        protectedAccount(current, user) ||
        !optionsFor(current).length
      ) {
        throw new Error("Account status cannot be managed for this user.");
      }
      setRecord(current);
    } catch (err) {
      if (request === generation.current) setError(errorText(err));
    } finally {
      if (request === generation.current) setLoading(false);
    }
  };
  const close = () => {
    if (lock.current) return;
    generation.current += 1;
    setOpen(false);
    setError("");
  };
  const submit = async () => {
    if (
      lock.current ||
      !allowed ||
      !record ||
      !options.includes(next) ||
      deletionActive ||
      reason.trim().length > 500
    )
      return;
    lock.current = true;
    setBusy(true);
    setError("");
    const toastId = toast.loading(
      "Updating account status",
      "Waiting for backend confirmation…",
    );
    let updated = false;
    try {
      await adminApi.updateUserStatus(id, {
        status: next,
        reason: reason.trim(),
      });
      updated = true;
      toast.success(
        "Account status updated",
        next === "active"
          ? "Access restored. The user must sign in again."
          : "Account access blocked and existing sessions revoked.",
      );
      setOpen(false);
    } catch (err) {
      const message =
        err?.status === 409
          ? "The server rejected this status change. Verify the account or refresh its details before trying again."
          : errorText(err);
      setError(message);
      toast.error("Status update failed", message);
      if (
        err?.status === 409 ||
        err?.status === 404 ||
        err?.code === "INVALID_USER_STATUS_RESPONSE"
      )
        setRecord(null);
    } finally {
      lock.current = false;
      setBusy(false);
      toast.dismiss(toastId);
    }
    if (updated) onRefresh?.();
  };
  if (!allowed) return null;
  return (
    <>
      <button
        type="button"
        className="bb-admin-btn bb-admin-btn-light"
        disabled={deletionActive}
        onClick={show}
      >
        <Settings size={15} /> Manage status
      </button>
      {open && (
        <Modal
          title="Manage account status"
          description="Change access without deleting the user's business data."
          onClose={close}
          error={error}
          footer={
            <>
              <button
                type="button"
                className="bb-admin-btn bb-admin-btn-light"
                onClick={close}
                disabled={busy}
              >
                Cancel
              </button>
              <button
                type="button"
                className="bb-admin-btn bb-admin-btn-primary"
                onClick={submit}
                disabled={
                  busy ||
                  loading ||
                  !record ||
                  !options.includes(next) ||
                  deletionActive ||
                  reason.trim().length > 500
                }
              >
                {busy ? "Updating…" : "Confirm update"}
              </button>
            </>
          }
        >
          <div className="bb-direct-delete">
            <div className="bb-deletion-person-card">
              <small>Account</small>
              <strong>{getName(record || target)}</strong>
              <span>{(record || target)?.email || "Email not reported"}</span>
              <AdminStatus value={accountStatus(record || target)} />
            </div>
            {loading ? (
              <p role="status">Checking current account status…</p>
            ) : record ? (
              <>
                <label className="bb-own-field">
                  New status (required)
                  <select
                    value={next}
                    disabled={busy || deletionActive}
                    onChange={(e) => {
                      setNext(e.target.value);
                      setError("");
                    }}
                  >
                    <option value="">Select an action</option>
                    {options.map((value) => (
                      <option key={value} value={value}>
                        {labels[value]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="bb-own-field">
                  Reason (optional)
                  <textarea
                    value={reason}
                    maxLength={500}
                    disabled={busy || deletionActive}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Enter an administrative reason…"
                  />
                </label>
                <small>
                  {reason.length}/500 characters. Suspension reasons are stored
                  by the backend.
                </small>
                {deletionActive ? (
                  <p role="alert">
                    An account deletion operation is already active.
                  </p>
                ) : (
                  next && (
                    <p className="bb-deletion-info">
                      {next === "active"
                        ? "Restore account access. Email verification must already be complete."
                        : "This action blocks login and revokes active and refresh sessions. Business data is not deleted."}
                    </p>
                  )
                )}
              </>
            ) : (
              <button
                type="button"
                className="bb-admin-btn bb-admin-btn-light"
                onClick={show}
              >
                Refresh account details
              </button>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
