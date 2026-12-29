import AdminWorkspaceManager from '../../components/admin/AdminWorkspaceManager';
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Modal } from "../../components/dashboard/common/DashboardUI";
import { organizationsApi as api } from "../../services/dashboard/organizations.api";
import {
  Button,
  ErrorText,
  Field,
  Header,
  Panel,
  Pill,
  PageEnd,
  useMutation,
  usePage,
} from "../../components/dashboard/campaigns/ReleaseUI";
function OrganizationSection({ id, section }) {
  const mut = useMutation(),
    load = useCallback(
      (q, s) => api.adminSection(id, section, q, s),
      [id, section],
    ),
    page = usePage(load, { limit: 50 });
  const [workspace, setWorkspace] = useState(null);
  const [memberAction, setMemberAction] = useState(null);
  const [reason, setReason] = useState("");
  function changeMember(m) {
    mut.setError(""); setReason(""); setMemberAction(m);
  }
  function confirmMember() {
    const m = memberAction;
    if (!m || mut.busy || !reason.trim() || reason.trim().length > 500) return;
    mut.run(
      () =>
        api.adminMemberStatus(id, m.id, {
          status: m.status === "disabled" ? "active" : "disabled",
          expected_version: m.version,
          reason: reason.trim(),
        }),
      () => { setMemberAction(null); page.reload(); },
      { success: m.status === "disabled" ? "Team member enabled" : "Team member disabled" },
    );
  }
  return (
    <Panel>
      <h2>{section}</h2>
      <ErrorText value={mut.error} />
      {page.items.map((r) => (
        <div className={section === "workspaces" ? "bb-wm-list-row" : "cr-row"} key={r.id}>
          {section === "workspaces" ? (
            <>
              <div>
                <strong>{r.name}</strong>
                <p>{r.id}</p>
              </div>
              <Pill value={r.status} />
              <div className="cr-actions">
                <button type="button" className="bb-wm-primary" disabled={mut.busy} onClick={() => setWorkspace(r.id)}>Manage workspace</button>
                <Link className="cr-button" to={"/admin/businesses/" + r.id}>
                  Business details
                </Link>
              </div>
            </>
          ) : section === "members" ? (
            <>
              <div>
                <strong>{r.name || r.full_name}</strong>
                <p>{r.email}</p>
              </div>
              <Pill value={r.role} />
              <Pill value={r.status} />
              {r.role !== "owner" &&
                ["active", "disabled"].includes(r.status) && (
                  <Button disabled={mut.busy} onClick={() => changeMember(r)}>
                    {r.status === "disabled" ? "Enable" : "Disable"}
                  </Button>
                )}
            </>
          ) : (
            <>
              <div>
                <strong>{r.action}</strong>
                <p>{r.reason || "—"}</p>
                <small>
                  {new Date(r.created_at).toLocaleString()} · {r.actor_type}
                </small>
              </div>
              <small>{r.workspace_id || r.target_user_id || ""}</small>
            </>
          )}
        </div>
      ))}
      <PageEnd page={page} />
      {memberAction && <Modal className="bb-admin-phone-modal" title={memberAction.status === "disabled" ? "Enable team member" : "Disable team member"} description={memberAction.full_name || memberAction.name || memberAction.email} onClose={() => !mut.busy && setMemberAction(null)} error={mut.error} footer={<><button type="button" className="dp-secondary-button" disabled={mut.busy} onClick={()=>setMemberAction(null)}>Cancel</button><button type="button" className="bb-wm-primary" disabled={mut.busy || !reason.trim() || reason.trim().length > 500} onClick={confirmMember}>{mut.busy?"Saving…":"Confirm change"}</button></>}><div className="bb-phone-form"><label>Reason<textarea maxLength={500} rows={3} value={reason} disabled={mut.busy} onChange={e=>setReason(e.target.value)} placeholder="Explain why this member’s access is changing."/><small>{reason.trim().length}/500</small></label></div></Modal>}
      {workspace && <AdminWorkspaceManager key={workspace} workspaceId={workspace} onClose={() => setWorkspace(null)} onChanged={page.reload} />}
    </Panel>
  );
}
export default function AdminOrganizationsPage() {
  const [search, setSearch] = useState(""),
    [status, setStatus] = useState(""),
    [id, setId] = useState(""),
    [detail, setDetail] = useState(null),
    [error, setError] = useState("");
  const page = usePage(api.adminList, { search, status });
  useEffect(() => {
    if (!id) {
      setDetail(null);
      return;
    }
    const c = new AbortController();
    setDetail(null);
    api
      .adminDetail(id, c.signal)
      .then((d) => {
        if (!c.signal.aborted) setDetail(d);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [id]);
  return (
    <div className="cr-page">
      <Header
        title="Organizations"
        description="Manage customer organizations, workspaces, members and audit history."
      />
      <ErrorText value={error} />
      <Panel>
        <div className="cr-grid">
          <Field label="Search">
            <input value={search} onChange={(e) => setSearch(e.target.value)} />
          </Field>
          <Field label="Status">
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All</option>
              <option value="active">Active</option>
              <option value="ownerless">Ownerless</option>
            </select>
          </Field>
        </div>
        {page.items.map((r) => (
          <div className="cr-row" key={r.id}>
            <div>
              <strong>{r.name}</strong>
              <p>{r.owner?.email || r.owner?.name || "Ownerless"}</p>
            </div>
            <Button onClick={() => setId(r.id)}>Manage</Button>
          </div>
        ))}
        <PageEnd page={page} />
      </Panel>
      {id && (
        <>
          <Panel>
            <h2>{detail?.name || "Organization detail"}</h2>
            <p>
              {detail?.owner?.email || "—"} · {detail?.country || "—"}
            </p>
            <Pill value={detail?.setup_status} />
          </Panel>
          {["workspaces", "members", "audit"].map((s) => (
            <OrganizationSection key={id + s} id={id} section={s} />
          ))}
        </>
      )}
    </div>
  );
}
