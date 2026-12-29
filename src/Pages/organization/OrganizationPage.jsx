import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { organizationsApi as api } from "../../services/dashboard/organizations.api";
import { workspacesApi } from "../../services/dashboard/workspaces.api";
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

const defaultGrant = (workspace_id, role, catalog) => ({
  workspace_id,
  role,
  permissions: (catalog.roles.find((r) => r.role === role)?.permissions || [])
    .filter((p) => p.default_enabled)
    .map((p) => p.key),
});
function GrantEditor({ workspaces, catalog, value, onChange }) {
  function switchRole(id, role) {
    const existing = value.find((g) => g.workspace_id === id);
    const next = role
      ? {
          ...defaultGrant(id, role, catalog),
          ...(existing?.status ? { status: existing.status } : {}),
        }
      : null;
    onChange([
      ...value.filter((g) => g.workspace_id !== id),
      ...(next ? [next] : []),
    ]);
  }
  function toggle(grant, key, checked) {
    const rules =
      catalog.roles.find((r) => r.role === grant.role)?.permissions || [];
    const keys = new Set(grant.permissions);
    function add(k) {
      if (keys.has(k)) return;
      keys.add(k);
      const rule = rules.find((p) => p.key === k);
      (rule?.requires || []).forEach(add);
    }
    if (checked) add(key);
    else {
      keys.delete(key);
      let changed = true;
      while (changed) {
        changed = false;
        for (const r of rules)
          if (keys.has(r.key) && (r.requires || []).some((k) => !keys.has(k))) {
            keys.delete(r.key);
            changed = true;
          }
      }
    }
    onChange(
      value.map((g) =>
        g.workspace_id === grant.workspace_id
          ? { ...g, permissions: [...keys] }
          : g,
      ),
    );
  }
  if (!catalog) return <p>Loading permission catalog…</p>;
  return (
    <div className="cr-page">
      {workspaces.map((w) => {
        const grant = value.find((g) => g.workspace_id === w.id);
        return (
          <fieldset className="cr-fieldset" key={w.id}>
            <legend>
              {w.name} · {w.status}
              {grant?.status && (
                <>
                  {" "}
                  · Member access: <Pill value={grant.status} />
                </>
              )}
            </legend>
            <Field label="Workspace access">
              <select
                value={grant?.role || ""}
                onChange={(e) => switchRole(w.id, e.target.value)}
              >
                <option value="">No access</option>
                <option value="viewer">Viewer</option>
                <option value="support_agent">Support Agent</option>
              </select>
            </Field>
            {grant && (
              <div className="cr-grid">
                {(
                  catalog.roles.find((r) => r.role === grant.role)
                    ?.permissions || []
                ).map((p) => (
                  <label key={p.key} className="cr-check">
                    <input
                      type="checkbox"
                      checked={grant.permissions.includes(p.key)}
                      onChange={(e) => toggle(grant, p.key, e.target.checked)}
                    />
                    {p.label}
                  </label>
                ))}
              </div>
            )}
          </fieldset>
        );
      })}
      {value.some((g) => !workspaces.some((w) => w.id === g.workspace_id)) && (
        <p role="alert">
          Some existing grants reference workspaces outside this list. They are
          preserved unless the member is promoted to Admin.
        </p>
      )}
    </div>
  );
}
function MemberEditor({
  org,
  member,
  reinvite,
  workspaces,
  catalog,
  close,
  changed,
  onConflict,
}) {
  const [name, setName] = useState(reinvite?.full_name || ""),
    [email, setEmail] = useState(reinvite?.email || ""),
    [password, setPassword] = useState(""),
    [role, setRole] = useState(member?.role || "member"),
    [grants, setGrants] = useState(member?.workspace_grants || []);
  const mut = useMutation(),
    createKey = useRef(crypto.randomUUID());
  const canPromote = org.can_manage_admins === true;
  const needsPassword =
    !member && (!reinvite || reinvite.temporary_password_required !== false);
  const requiresWorkspace =
    role === "member" &&
    (!member ||
      member.temporary_password_required === true ||
      (member.temporary_password_required === undefined &&
        member.status === "pending"));
  const missingWorkspace = requiresWorkspace && !grants.length;
  function change(set) {
    return (e) => {
      set(e.target.value);
      createKey.current = crypto.randomUUID();
    };
  }
  async function changeAccess(request) {
    try {
      return await request();
    } catch (e) {
      if (e.code === "ORGANIZATION_VERSION_CONFLICT") onConflict(e.message);
      throw e;
    }
  }
  function save(e) {
    e.preventDefault();
    const workspace_grants = role === "admin" ? [] : grants.map(({ workspace_id, role, permissions }) => ({ workspace_id, role, permissions }));
    if (missingWorkspace) {
      mut.setError("Select at least one workspace");
      return;
    }
    if (!member) {
      const body = {
        full_name: name.trim(),
        email: email.trim(),
        ...(needsPassword ? { temporary_password: password } : {}),
        role,
        workspace_grants,
      };
      mut.run(
        () => api.create(org.id, body, createKey.current),
        (r) => {
          setPassword("");
          changed(r.member);
        },
        { success: "Team member invitation processed" },
      );
    } else if (role !== member.role) {
      mut.run(
        () =>
          changeAccess(() =>
            api.role(org.id, member.id, {
              role,
              expected_version: member.version,
              workspace_grants,
            }),
          ),
        (r) => changed(r.member),
        { success: "Team member access updated" },
      );
    } else if (role === "member") {
      mut.run(
        () =>
          changeAccess(() =>
            api.grants(org.id, member.id, {
              expected_version: member.version,
              workspace_grants,
            }),
          ),
        (r) => changed(r.member),
        { success: "Team member access updated" },
      );
    }
  }
  return (
    <Panel>
      <h2>
        {member
          ? "Edit " + member.full_name
          : reinvite
            ? "Re-invite " + reinvite.full_name
            : "Invite team member"}
      </h2>
      <ErrorText value={mut.error} />
      <form className="cr-page" onSubmit={save}>
        {!member && (
          <div className="cr-grid">
            <Field label="Full name">
              <input
                required
                maxLength={100}
                value={name}
                onChange={change(setName)}
              />
            </Field>
            <Field label="Email">
              <input
                required
                type="email"
                readOnly={Boolean(reinvite)}
                value={email}
                onChange={change(setEmail)}
              />
            </Field>
            {needsPassword && (
              <Field label="Temporary password">
                <input
                  required
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={change(setPassword)}
                />
              </Field>
            )}
          </div>
        )}
        <Field label="Organization role">
          <select
            value={role}
            disabled={!canPromote}
            onChange={change(setRole)}
          >
            <option value="member">Team member (workspace grants)</option>
            {canPromote || role === "admin" ? (
              <option value="admin">Organization Admin</option>
            ) : null}
          </select>
        </Field>
        {role === "admin" ? (
          <p>
            Admins have access to all organization workspaces. They cannot
            manage owners or other admins.
          </p>
        ) : (
          <GrantEditor
            value={grants}
            onChange={(g) => {
              setGrants(g);
              createKey.current = crypto.randomUUID();
            }}
            workspaces={workspaces}
            catalog={catalog}
          />
        )}
        {missingWorkspace && (
          <ErrorText value="Select at least one workspace" />
        )}
        <div className="cr-actions">
          <button
            className="cr-button cr-primary"
            disabled={
              mut.busy ||
              !catalog ||
              missingWorkspace ||
              (member?.role === "admin" && role === "admin")
            }
            type="submit"
          >
            {member
              ? "Save access"
              : reinvite
                ? "Re-invite member"
                : "Invite member"}
          </button>
          <Button disabled={mut.busy} onClick={close}>
            Cancel
          </Button>
        </div>
      </form>
    </Panel>
  );
}
// The grant status is independent of organization membership status.
function grantAction(member, grant, manageable) {
  if (
    !manageable ||
    member.role !== "member" ||
    member.status !== "active" ||
    member.temporary_password_required !== false
  )
    return null;
  if (grant.status === "active") return "disable";
  if (grant.status === "disabled") return "enable";
  return null;
}
function requiresGrantBeforeAction(member, action) {
  return (
    member.role === "member" &&
    !member.workspace_grants?.length &&
    ((action === "resend-invitation" && member.status === "pending") ||
      (action === "enable" && member.temporary_password_required === true))
  );
}
function memberActionBody(member, action, workspaceId, reason) {
  if (action === "password-reset") return undefined;
  return {
    expected_version: member.version,
    ...(["disable", "remove"].includes(action)
      ? { reason: reason.trim() }
      : {}),
    ...(workspaceId ? { workspace_id: workspaceId } : {}),
  };
}
function Team({ org, workspaces }) {
  const [status, setStatus] = useState("");
  const [catalog, setCatalog] = useState(null),
    [error, setError] = useState("");
  const [editor, setEditor] = useState(null),
    [creating, setCreating] = useState(false),
    [reinvite, setReinvite] = useState(null);
  const [editorRevision, bumpEditor] = useState(0),
    [reason, setReason] = useState(""),
    [target, setTarget] = useState(null);
  const mut = useMutation();
  const load = useCallback(
    (query, signal) => api.members(org.id, query, signal),
    [org.id],
  );
  const page = usePage(load, { status });
  useEffect(() => {
    const c = new AbortController();
    api
      .catalog(org.id, c.signal)
      .then((v) => {
        if (!c.signal.aborted) setCatalog(v);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [org.id]);

  const closeEditor = () => {
    setEditor(null);
    setCreating(false);
    setReinvite(null);
  };
  const update = () => {
    closeEditor();
    setTarget(null);
    setError("");
    page.reload();
  };
  const conflict = (message) => {
    closeEditor();
    setTarget(null);
    setError(
      message ||
        "Member access changed. Review the updated member and try again.",
    );
    page.reload();
  };
  const openReinvite = (m) => {
    bumpEditor((n) => n + 1);
    setEditor(null);
    setCreating(true);
    setReinvite(m);
  };
  const manageable = (m) =>
    m.role !== "owner" &&
    m.status !== "removed" &&
    (m.role !== "admin" || org.can_manage_admins === true);
  const workspaceName = (id) => workspaces.find((w) => w.id === id)?.name || id;
  const openEditor = (m) =>
    mut.run(
      () => api.member(org.id, m.id),
      (r) => {
        bumpEditor((n) => n + 1);
        setEditor(r.member);
        setCreating(false);
        setReinvite(null);
      },
    );
  const editing = creating || Boolean(editor);
  const locked = mut.busy || editing || Boolean(target) || page.loading;

  const execute = (m, a, workspaceId, why = "") =>
    mut.run(
      async () => {
        try {
          return await api.action(
            org.id,
            m.id,
            a,
            memberActionBody(m, a, workspaceId, why),
          );
        } catch (e) {
          if (e.code === "ORGANIZATION_VERSION_CONFLICT") {
            conflict(e.message);
          } else if (a === "resend-invitation" && e.code === "INVITATION_400") {
            openReinvite(m);
            throw e;
          }
          throw e;
        }
      },
      (r) => {
        if (r !== null) update();
      },
      { success: workspaceId ? "Workspace access updated" : ({ enable: "Team member enabled", disable: "Team member disabled", remove: "Team member removed", "resend-invitation": "Invitation resend requested", "password-reset": "Password reset requested" }[a] || "Team member updated") },
    );

  function action(m, a, workspaceId) {
    setError("");
    mut.setError("");
    if (!workspaceId && requiresGrantBeforeAction(m, a)) {
      setError(
        "Select at least one workspace. Save the workspace grants before trying again.",
      );
      openEditor(m);
      return;
    }
    if (a === "disable" || a === "remove") {
      setTarget({ m, a, workspaceId });
      setReason("");
      return;
    }
    const scope = workspaceId ? " in " + workspaceName(workspaceId) : "";
    if (
      window.confirm(
        a.replaceAll("-", " ") + " for " + m.full_name + scope + "?",
      )
    )
      execute(m, a, workspaceId);
  }

  return (
    <>
      <Panel>
        <div className="cr-row">
          <h2>Team members</h2>
          <Button
            primary
            disabled={!catalog || locked}
            onClick={() => {
              setError("");
              mut.setError("");
              bumpEditor((n) => n + 1);
              setCreating(true);
              setEditor(null);
              setReinvite(null);
            }}
          >
            Invite team member
          </Button>
        </div>
        <ErrorText value={error || mut.error} />
        <Field label="Member status">
          <select
            value={status}
            disabled={mut.busy || editing || Boolean(target)}
            onChange={(e) => {
              setStatus(e.target.value);
              setError("");
              mut.setError("");
            }}
          >
            <option value="">Current members</option>
            {["active", "pending", "disabled", "removed"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
        <div className="cr-table-wrap">
          <table className="cr-table">
            <thead>
              <tr>
                <th scope="col">Member</th>
                <th scope="col">Organization role</th>
                <th scope="col">Member status</th>
                <th scope="col">Workspace &amp; role</th>
                <th scope="col">Workspace access</th>
                <th scope="col">Member actions</th>
              </tr>
            </thead>
            {page.items.map((m) => {
              const grants =
                m.role === "member" && m.workspace_grants?.length
                  ? m.workspace_grants
                  : [null];
              return (
                <tbody key={m.id}>
                  {grants.map((g, index) => {
                    const a = g ? grantAction(m, g, manageable(m)) : null;
                    return (
                      <tr key={g?.workspace_id || m.id}>
                        <td>
                          <strong>{m.full_name}</strong>
                          {index === 0 && <div>{m.email}</div>}
                        </td>
                        <td>{m.role}</td>
                        <td>
                          <Pill value={m.status} />
                        </td>
                        <td>
                          {g ? (
                            <>
                              <strong>{workspaceName(g.workspace_id)}</strong>
                              <div>
                                {g.role === "support_agent"
                                  ? "Support Agent"
                                  : g.role === "viewer"
                                    ? "Viewer"
                                    : g.role}
                              </div>
                            </>
                          ) : m.role === "member" ? (
                            "No workspace grants"
                          ) : (
                            "All workspaces"
                          )}
                        </td>
                        <td>
                          <div className="cr-actions">
                            {g?.status && <Pill value={g.status} />}
                            {a && (
                              <Button
                                disabled={locked}
                                aria-label={
                                  (a === "disable" ? "Disable" : "Enable") +
                                  " " +
                                  workspaceName(g.workspace_id) +
                                  " for " +
                                  m.full_name
                                }
                                onClick={() => action(m, a, g.workspace_id)}
                              >
                                {a === "disable" ? "Disable" : "Enable"}{" "}
                                workspace
                              </Button>
                            )}
                          </div>
                        </td>
                        {index === 0 && (
                          <td rowSpan={grants.length}>
                            <div className="cr-actions">
                              {m.status === "removed" &&
                                m.role !== "owner" &&
                                (m.role !== "admin" ||
                                  org.can_manage_admins === true) && (
                                  <Button
                                    disabled={!catalog || locked}
                                    onClick={() => openReinvite(m)}
                                  >
                                    Re-invite
                                  </Button>
                                )}
                              {manageable(m) && (
                                <>
                                  <Button
                                    disabled={locked}
                                    onClick={() => {
                                      setError("");
                                      openEditor(m);
                                    }}
                                  >
                                    Manage access
                                  </Button>
                                  {m.status === "pending" && (
                                    <Button
                                      disabled={locked}
                                      onClick={() =>
                                        action(m, "resend-invitation")
                                      }
                                    >
                                      Resend invite
                                    </Button>
                                  )}
                                  {m.status === "active" && (
                                    <>
                                      <Button
                                        disabled={locked}
                                        onClick={() =>
                                          action(m, "password-reset")
                                        }
                                      >
                                        Password reset
                                      </Button>
                                      <Button
                                        disabled={locked}
                                        onClick={() => action(m, "disable")}
                                      >
                                        Disable member
                                      </Button>
                                    </>
                                  )}
                                  {m.status === "disabled" && (
                                    <Button
                                      disabled={locked}
                                      onClick={() => action(m, "enable")}
                                    >
                                      Enable member
                                    </Button>
                                  )}
                                  <Button
                                    disabled={locked}
                                    onClick={() => action(m, "remove")}
                                  >
                                    Remove
                                  </Button>
                                </>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              );
            })}
          </table>
        </div>
        <PageEnd page={page} />
      </Panel>
      {target && (
        <Panel>
          <h3>
            {target.a === "disable" ? "Disable" : "Remove"} {target.m.full_name}
            {target.workspaceId
              ? " — " + workspaceName(target.workspaceId)
              : ""}
          </h3>
          {target.workspaceId && (
            <p>Only this workspace access will be disabled.</p>
          )}
          <ErrorText value={mut.error} />
          <Field label="Reason">
            <textarea
              required
              maxLength={500}
              disabled={mut.busy}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <div className="cr-actions">
            <Button
              primary
              disabled={!reason.trim() || mut.busy}
              onClick={() =>
                execute(target.m, target.a, target.workspaceId, reason)
              }
            >
              Confirm
            </Button>
            <Button disabled={mut.busy} onClick={() => setTarget(null)}>
              Cancel
            </Button>
          </div>
        </Panel>
      )}
      {editing && (
        <MemberEditor
          key={(editor?.id || reinvite?.id || "create") + ":" + editorRevision}
          org={org}
          member={editor}
          reinvite={reinvite}
          catalog={catalog}
          workspaces={workspaces}
          close={closeEditor}
          changed={() => {
            if (creating) setStatus("pending");
            update();
          }}
          onConflict={conflict}
        />
      )}
    </>
  );
}
function OrganizationDetail({ id, workspaces }) {
  const [org, setOrg] = useState(null),
    [error, setError] = useState(""),
    [name, setName] = useState(""),
    [country, setCountry] = useState("");
  const mut = useMutation();
  useEffect(() => {
    const c = new AbortController();
    api
      .current(id, c.signal)
      .then((o) => {
        if (!c.signal.aborted) {
          setOrg(o);
          setName(o.name);
          setCountry(o.country || "");
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [id]);
  if (!org)
    return (
      <Panel>
        <ErrorText value={error} />
        {!error && "Loading organization…"}
      </Panel>
    );
  return (
    <>
      <Panel>
        <div className="cr-row">
          <h2>{org.name}</h2>
          <Pill value={org.setup_status} />
          <Pill value={org.role} />
        </div>
        {org.role === "owner" && (
          <form
            className="cr-page"
            onSubmit={(e) => {
              e.preventDefault();
              mut.run(
                () =>
                  api.update(id, {
                    name: name.trim(),
                    country: country.trim().toUpperCase() || null,
                    expected_version: org.version,
                  }),
                setOrg,
                { success: "Organization details updated" },
              );
            }}
          >
            <div className="cr-grid">
              <Field label="Organization name">
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <Field label="Country (two-letter code)">
                <input
                  maxLength={2}
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                />
              </Field>
            </div>
            <ErrorText value={mut.error} />
            <button
              className="cr-button cr-primary"
              type="submit"
              disabled={mut.busy}
            >
              Save organization
            </button>
          </form>
        )}
      </Panel>
      <Panel>
        <h2>Workspaces</h2>
        {workspaces.map((w) => (
          <div className="cr-row" key={w.id}>
            <strong>{w.name}</strong>
            <Pill value={w.status} />
            <small>{w.role}</small>
          </div>
        ))}
        {!workspaces.length && <p>No granted workspaces.</p>}
      </Panel>
      {org.can_manage_members && <Team org={org} workspaces={workspaces} />}
    </>
  );
}
export default function OrganizationPage() {
  const { signOut } = useAuth();
  const [items, setItems] = useState([]),
    [id, setId] = useState(""),
    [workspaces, setWorkspaces] = useState([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  useEffect(() => {
    const c = new AbortController();
    Promise.all([api.list(c.signal), workspacesApi.list(c.signal)])
      .then(([a, w]) => {
        if (!c.signal.aborted) {
          setItems(a.items);
          setId(a.items[0]?.id || "");
          setWorkspaces(w.items);
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, []);
  return (
    <main className="cr-shell">
      <div className="cr-page">
        <Header
          title="Organization & Team"
          description="Manage your organization and per-workspace team permissions."
        >
          <Link className="cr-button" to="/dashboard">
            Dashboard
          </Link>
          <Link className="cr-button" to="/team-invitations">
            Invitations
          </Link>
          <Button onClick={signOut}>Sign out</Button>
        </Header>
        <ErrorText value={error} />
        {loading ? (
          <Panel>Loading organizations…</Panel>
        ) : (
          <Panel>
            <Field label="Organization">
              <select value={id} onChange={(e) => setId(e.target.value)}>
                <option value="">Select organization</option>
                {items.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} ({o.role})
                  </option>
                ))}
              </select>
            </Field>
          </Panel>
        )}
        {id && (
          <OrganizationDetail
            key={id}
            id={id}
            workspaces={workspaces.filter((w) => w.organization_id === id)}
          />
        )}
      </div>
    </main>
  );
}
