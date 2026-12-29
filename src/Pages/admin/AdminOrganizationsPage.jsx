import AdminAdvertisingSettings from '../../components/admin/AdminAdvertisingSettings';
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { organizationsApi as api } from "../../services/dashboard/organizations.api";
import { adminWorkspacesApi } from "../../services/admin/adminWorkspaces.api";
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
  async function workspaceStatus(w) {
    mut.run(
      () => adminWorkspacesApi.get(w.id),
      (d) => setWorkspace(d.workspace || d),
    );
  }
  function changeMember(m) {
    const reason = window.prompt(
      "Reason for " +
        (m.status === "disabled" ? "enabling" : "disabling") +
        " this organization member",
    );
    if (!reason?.trim() || reason.length > 500) return;
    mut.run(
      () =>
        api.adminMemberStatus(id, m.id, {
          status: m.status === "disabled" ? "active" : "disabled",
          expected_version: m.version,
          reason: reason.trim(),
        }),
      page.reload,
    );
  }
  return (
    <Panel>
      <h2>{section}</h2>
      <ErrorText value={mut.error} />
      {page.items.map((r) => (
        <div className="cr-row" key={r.id}>
          {section === "workspaces" ? (
            <>
              <div>
                <strong>{r.name}</strong>
                <p>{r.id}</p>
              </div>
              <Pill value={r.status} />
              <div className="cr-actions">
                <Button disabled={mut.busy} onClick={() => workspaceStatus(r)}>
                  Manage workspace
                </Button>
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
      {workspace && (
        <Panel>
          <h3>{workspace.name}</h3>
          <Pill value={workspace.status} />
          {workspace.advertising && <AdminAdvertisingSettings key={workspace.advertising.revision} workspaceId={workspace.id} value={workspace.advertising} disabled={mut.busy} onReload={async () => { const data = await adminWorkspacesApi.get(workspace.id); setWorkspace(data.workspace || data); }} />}
          <div className="cr-actions">
            {["active", "inactive", "suspended"]
              .filter((s) => s !== workspace.status)
              .map((status) => (
                <Button
                  key={status}
                  disabled={mut.busy}
                  onClick={() => {
                    const reason = window.prompt(
                      "Reason for changing this workspace status",
                    );
                    if (!reason?.trim() || reason.length > 500) return;
                    mut.run(
                      () =>
                        adminWorkspacesApi.status(workspace.id, {
                          status,
                          expected_status_version: workspace.status_version,
                          reason: reason.trim(),
                        }),
                      () => {
                        setWorkspace(null);
                        page.reload();
                      },
                    );
                  }}
                >
                  {status}
                </Button>
              ))}
            {typeof workspace.campaigns_enabled === "boolean" && (
              <Button
                disabled={mut.busy}
                onClick={() => {
                  const reason = window.prompt(
                    "Reason for changing campaigns feature",
                  );
                  if (!reason?.trim() || reason.length > 500) return;
                  mut.run(
                    () =>
                      adminWorkspacesApi.campaignsFeature(workspace.id, {
                        enabled: !workspace.campaigns_enabled,
                        reason: reason.trim(),
                      }),
                    () => setWorkspace(null),
                  );
                }}
              >
                {workspace.campaigns_enabled ? "Disable" : "Enable"} campaigns
              </Button>
            )}
            <Button onClick={() => setWorkspace(null)}>Close</Button>
          </div>
        </Panel>
      )}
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
