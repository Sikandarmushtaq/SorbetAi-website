import {useAuth} from '../../../context/AuthContext';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  Bell,
  Mail,
  RefreshCw,
  Settings2,
  CheckCircle2,
} from 'lucide-react';

import {
  PageHeader,
  useNotice,
} from '../../../components/dashboard/common/DashboardUI';

import {
  profileNotificationsApi as api,
} from '../../../services/dashboard/profile-notifications.api';

import {
  useNotifications,
} from '../../../context/NotificationContext';

import './NotificationSystem.css';

export default function NotificationSettingsPage() {
  const {isAuthenticated: owner}=useAuth();
  const { Notice, showNotice } = useNotice();

  const {
    roleLoading,
  } = useNotifications();

  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  const requestLock = useRef(false);
  const mounted = useRef(false);

  const saving = Boolean(savingKey);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (!owner || requestLock.current) return;

    requestLock.current = true;

    setLoading(true);
    setError('');
    setFieldErrors({});

    try {
      const data = await api.getSettings();

      if (!Array.isArray(data?.groups)) {
        throw new Error(
          'Unexpected notification settings response.'
        );
      }

      if (mounted.current) {
        setGroups(data.groups);
      }
    } catch (e) {
      if (mounted.current) {
        setError(
          e.message ||
          'Unable to load notification settings.'
        );
      }
    } finally {
      requestLock.current = false;

      if (mounted.current) {
        setLoading(false);
      }
    }
  }, [owner]);

  useEffect(() => {
    if (owner) {
      load();
    }
  }, [owner, load]);

  const change = async (
    groupKey,
    item,
    field
  ) => {
    if (
      !owner ||
      loading ||
      requestLock.current ||
      item.locked
    ) {
      return;
    }

    if (
      !['in_app', 'email'].includes(field)
    ) {
      return;
    }

    requestLock.current = true;

    const previousGroups = groups;

    const key = `${item.type}:${field}`;

    const updatedItem = {
      ...item,
      [field]: !item[field],
    };

    setSavingKey(key);
    setError('');
    setFieldErrors({});

    // Update the toggle immediately.
    setGroups(old =>
      old.map(group =>
        group.key !== groupKey
          ? group
          : {
              ...group,
              items: group.items.map(row =>
                row.type === item.type
                  ? updatedItem
                  : row
              ),
            }
      )
    );

    try {
      // Send only the changed notification type.
      const response = await api.saveSettings([
        {
          type: updatedItem.type,
          in_app: updatedItem.in_app,
          email: updatedItem.email,
        },
      ]);

      if (!Array.isArray(response?.groups)) {
        throw new Error(
          'Unexpected notification settings response.'
        );
      }

      if (!mounted.current) return;

      // Always use the latest backend values.
      setGroups(response.groups);

      const channel =
        field === 'in_app'
          ? 'In-app notifications'
          : 'Email notifications';

      showNotice(
        `${channel} ${
          updatedItem[field]
            ? 'enabled'
            : 'disabled'
        } for ${item.label}.`,
        'success'
      );
    } catch (e) {
      if (!mounted.current) return;

      // Restore previous settings if the API fails.
      setGroups(previousGroups);

      const message =
        e.message ||
        'Unable to update notification settings.';

      setError(message);

      const validationErrors = Array.isArray(e.errors)
        ? e.errors.map(row => row.message)
        : [];

      setFieldErrors({
        [item.type]: validationErrors.length
          ? validationErrors.join(' ')
          : message,
      });

      showNotice(message, 'error');

      // Synchronize with the backend in case
      // the request succeeded but its response was lost.
      try {
        const latest = await api.getSettings();

        if (
          mounted.current &&
          Array.isArray(latest?.groups)
        ) {
          setGroups(latest.groups);
        }
      } catch {
        // Keep the previous settings if synchronization fails.
      }
    } finally {
      requestLock.current = false;

      if (mounted.current) {
        setSavingKey('');
      }
    }
  };

  return (
    <main className="bn-page">
      {Notice}

      <PageHeader
        eyebrow="ACCOUNT SETTINGS"
        title="Notification Settings"
        description="Choose which business updates you receive and how you receive them."
        actions={
          <button
            type="button"
            className="bn-secondary"
            disabled={saving || loading || !owner}
            onClick={load}
          >
            <RefreshCw size={16} />

            Refresh
          </button>
        }
      />

      {roleLoading ? (
        <div className="bn-card">
          Checking permissions…
        </div>
      ) : !owner ? (
        <div className="bn-card">
          Notification preferences are available
          to signed-in accounts.
        </div>
      ) : (
        <>
          <section className="bn-banner">
            <span className="bn-banner-icon">
              <Settings2 size={26} />
            </span>

            <div>
              <h2>Stay informed, your way.</h2>

              <p>
                Enable in-app alerts, email updates,
                or both for each notification type.
                Security and verification emails
                are not affected.
              </p>
            </div>
          </section>

          <div
            className="bn-card"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              padding: '14px 18px',
            }}
            role="status"
            aria-live="polite"
          >
            {saving ? (
              <>
                <RefreshCw
                  size={18}
                  color="#10372a"
                />

                <span>
                  Saving notification preference…
                </span>
              </>
            ) : (
              <>
                <CheckCircle2
                  size={18}
                  color="#10372a"
                />

                <span>
                  Your preferences are saved
                  automatically whenever you
                  change a setting.
                </span>
              </>
            )}
          </div>

          {error && (
            <div
              className="bn-error"
              role="alert"
            >
              {error}
            </div>
          )}

          {loading ? (
            <div className="bn-card">
              Loading notification settings…
            </div>
          ) : (
            groups.map(group => (
              <section
                className="bn-card"
                key={group.key}
              >
                <div className="bn-settings-heading">
                  <h2>{group.label}</h2>

                  <span>
                    <Bell size={15} />
                    In-app
                  </span>

                  <span>
                    <Mail size={15} />
                    Email
                  </span>
                </div>

                {group.items.map(item => (
                  <div
                    className="bn-settings-row"
                    key={item.type}
                  >
                    <div className="bn-settings-copy">
                      <strong>
                        {item.label}
                      </strong>

                      <p>
                        {item.description}
                      </p>

                      {item.locked && (
                        <small>
                          Always enabled
                        </small>
                      )}

                      {savingKey.startsWith(
                        `${item.type}:`
                      ) && (
                        <small
                          style={{
                            color: '#10372a',
                            fontWeight: 600,
                          }}
                        >
                          Saving…
                        </small>
                      )}

                      {fieldErrors[item.type] && (
                        <small
                          className="bn-field-error"
                          role="alert"
                        >
                          {fieldErrors[item.type]}
                        </small>
                      )}
                    </div>

                    {['in_app', 'email'].map(field => (
                      <button
                        key={field}
                        type="button"
                        role="switch"
                        className={`bn-switch ${
                          item.locked || item[field]
                            ? 'is-on'
                            : ''
                        }`}
                        aria-checked={
                          Boolean(
                            item.locked || item[field]
                          )
                        }
                        aria-label={`${item.label}: ${
                          field === 'in_app'
                            ? 'In-app'
                            : 'Email'
                        }`}
                        aria-busy={
                          savingKey ===
                          `${item.type}:${field}`
                        }
                        disabled={
                          saving ||
                          loading ||
                          item.locked
                        }
                        title={
                          item.locked
                            ? 'This notification is always enabled.'
                            : saving
                              ? 'Saving notification settings…'
                              : `${
                                  item[field]
                                    ? 'Disable'
                                    : 'Enable'
                                } ${
                                  field === 'in_app'
                                    ? 'in-app'
                                    : 'email'
                                } notifications`
                        }
                        onClick={() =>
                          change(
                            group.key,
                            item,
                            field
                          )
                        }
                      >
                        <span />
                      </button>
                    ))}
                  </div>
                ))}
              </section>
            ))
          )}

          {!loading &&
            !error &&
            groups.length === 0 && (
              <section className="bn-card bn-empty">
                <Bell size={32} />

                <h3>
                  No notification settings available
                </h3>

                <p>
                  Refresh the page to try again.
                </p>

                <button
                  type="button"
                  className="bn-secondary"
                  onClick={load}
                >
                  Refresh settings
                </button>
              </section>
            )}
        </>
      )}
    </main>
  );
}