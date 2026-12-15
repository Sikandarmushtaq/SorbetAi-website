import { useEffect, useState } from "react";
import "./ReferralSignupTable.css";

// The guide documents row fields but not the collection envelope.
// Accept common collection wrappers; fail visibly for an unknown contract.
export function parseReferralSignups(data) {
  const rows = Array.isArray(data)
    ? data
    : (data?.items ?? data?.rows ?? data?.signups ?? data?.results);
  if (!Array.isArray(rows))
    throw new Error("Referral signup list response format is not supported.");
  if (rows.some((row) => !row || typeof row !== "object" || !row.id))
    throw new Error("Referral signup list contains invalid records.");
  return {
    rows,
    total:
      Number.isFinite(Number(data?.total)) && data?.total != null
        ? Number(data.total)
        : null,
  };
}

const stateLabels = {
  pending_verification: "Pending verification",
  registered: "Registered",
  qualified: "Qualified",
  rewarded: "Rewarded",
  rejected: "Rejected",
  revoked: "Revoked",
};
const sourceLabels = {
  signup: "Email signup",
  google_onboard: "Google onboarding",
  dashboard_manual: "Manual apply",
};
const dateLabel = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
};
export function ReferralSignupTable({ rows, admin = false }) {
  return (
    <div className="rft-table-wrap">
      <table className="rft-table">
        <thead>
          <tr>
            {admin && (
              <>
                <th>Referral code</th>
                <th>Referrer business</th>
              </>
            )}
            <th>Referred business</th>
            <th>Email</th>
            <th>Source</th>
            <th>Status</th>
            <th>Signup date</th>
            <th>Registered at</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              {admin && (
                <>
                  <td>{row.referral_code || "—"}</td>
                  <td>{row.referrer_workspace_name || "—"}</td>
                </>
              )}
              <td>{row.referee_workspace_name || "—"}</td>
              <td>{row.referee_email || "—"}</td>
              <td>{sourceLabels[row.source] || row.source || "—"}</td>
              <td>
                <span
                  className={`rft-state ${row.state === "pending_verification" ? "pending" : ["registered", "qualified", "rewarded"].includes(row.state) ? "good" : ["rejected", "revoked"].includes(row.state) ? "bad" : ""}`}
                >
                  {stateLabels[row.state] || row.state || "—"}
                </span>
              </td>
              <td>{dateLabel(row.signup_at)}</td>
              <td>{dateLabel(row.registered_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function useReferralData(load, revision) {
  const [state, setState] = useState({ data: null, loading: true, error: "" });
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setState({ data: null, loading: true, error: "" });
    Promise.resolve()
      .then(() => load(controller.signal))
      .then((data) => {
        if (active) setState({ data, loading: false, error: "" });
      })
      .catch((error) => {
        if (active)
          setState({
            data: null,
            loading: false,
            error: error?.message || "Unable to load referral information.",
          });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [load, revision]);
  return state;
}
