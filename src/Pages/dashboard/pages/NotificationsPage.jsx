import {
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  Bell,
  CheckCheck,
  ChevronRight,
  RefreshCw,
  Settings2,
} from 'lucide-react';

import {
  useNavigate,
} from 'react-router-dom';

import {
  PageHeader,
  useNotice,
} from '../../../components/dashboard/common/DashboardUI';

import {
  notificationsApi,
} from '../../../services/dashboard/notifications.api';

import {
  useNotifications,
} from '../../../context/NotificationContext';

import {
  resolveNotificationGoto,
} from '../../../utils/notificationNavigation';

import './NotificationSystem.css';

const LIMIT = 20;

function invalidateGeneration(ref) {
  ref.current += 1;
}

function merge(previous, incoming) {
  return [
    ...new Map(
      [...previous, ...incoming]
        .map(row => [row.id, row])
    ).values(),
  ];
}

export default function NotificationsPage() {
  const [scope, setScope] = useState('workspace');
  return <NotificationList key={scope} scope={scope} setScope={setScope} />;
}
function NotificationList({ scope, setScope }) {
  const navigate = useNavigate();

  const { Notice, showNotice } = useNotice();

  const {
    owner,
    canMarkRead,
    roleLoading,
    unreadCount: workspaceUnreadCount,
    revision,
    status,
    markRead,
    markAllRead,
  } = useNotifications();

  const [rows, setRows] = useState([]);
  const [accountUnread, setAccountUnread] = useState(0);
  const unreadCount = scope === "workspace" ? workspaceUnreadCount : accountUnread;
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);

  const [unreadOnly, setUnreadOnly] =
    useState(false);

  const [loading, setLoading] =
    useState(true);

  const [loadingMore, setLoadingMore] =
    useState(false);

  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  const generation = useRef(0);

  useEffect(() => {
    if (!owner) return undefined;

    const id = ++generation.current;

    const controller =
      new AbortController();

    setLoading(true);
    setLoadingMore(false);
    setError('');

    notificationsApi.list({
      limit: LIMIT,
      offset: 0,
      unread_only: unreadOnly,
      scope,
      signal: controller.signal,
    })
      .then(data => {
        if (id !== generation.current) return;

        if (
          !Array.isArray(data.notifications)
        ) {
          throw new Error(
            'Unexpected notifications response.'
          );
        }

        setRows(data.notifications);
        if (scope === "account") setAccountUnread(Number(data.unread_notifications_count) || 0);
        setTotal(data.total);
        setOffset(data.notifications.length);
      })
      .catch(e => {
        if (
          id === generation.current &&
          !controller.signal.aborted
        ) {
          setError(e.message);
        }
      })
      .finally(() => {
        if (
          id === generation.current &&
          !controller.signal.aborted
        ) {
          setLoading(false);
        }
      });

    return () => {
      invalidateGeneration(generation);

      controller.abort();
    };
  }, [
    owner,
    scope,
    unreadOnly,
    revision,
    refresh,
  ]);

  useEffect(() => {
    if (scope !== 'account' || !owner) return;
    const timer = setInterval(() => setRefresh(n => n + 1), 30000);
    return () => clearInterval(timer);
  }, [scope, owner]);

  const loadMore = async () => {
    if (
      loading ||
      loadingMore ||
      offset >= total
    ) return;

    const id = generation.current;

    setLoadingMore(true);

    try {
      const data =
        await notificationsApi.list({
          limit: LIMIT,
          offset,
          unread_only: unreadOnly,
        scope,
        });

      if (id !== generation.current) return;

      setRows(old =>
        merge(old, data.notifications)
      );

      setTotal(data.total);

      setOffset(old =>
        old + data.notifications.length
      );
    } catch (e) {
      if (id === generation.current) {
        setError(e.message);
      }
    } finally {
      if (id === generation.current) {
        setLoadingMore(false);
      }
    }
  };

  const open = async row => {
    if (busy) return;

    setBusy(row.id);

    try {
      if ((scope === "account" || canMarkRead) && !row.is_read) await markRead(row.id, scope);

      navigate(
        resolveNotificationGoto(
          row.data?.goto
        )
      );
    } catch (e) {
      showNotice(e.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const readAll = async () => {
    if (busy || (scope === "workspace" && !canMarkRead)) return;

    setBusy('all');

    try {
      await markAllRead(scope);
      if (scope === "account") { setAccountUnread(0); setRefresh(old => old + 1); }

      setRows(old =>
        old.map(row => ({
          ...row,
          is_read: true,
        }))
      );

      showNotice(
        'All notifications marked as read.',
        'success'
      );
    } catch (e) {
      showNotice(e.message, 'error');
    } finally {
      setBusy('');
    }
  };

  return (
    <main className="bn-page">
      {Notice}

      <PageHeader
        title="Notifications"
        description="Stay on top of important activity across your business."
        actions={
          <button
            className="bn-secondary"
            onClick={() =>
              navigate(
                '/dashboard/settings/notifications'
              )
            }
          >
            <Settings2 size={16} />
            Notification settings
          </button>
        }
      />

      {roleLoading ? (
        <div className="bn-card">
          Checking permissions…
        </div>
      ) : !owner ? (
        <div className="bn-card">
          Notifications are available to
          members with notification access.
        </div>
      ) : (
        <>
          <section className="bn-banner">
            <span className="bn-banner-icon">
              <Bell size={26} />
            </span>

            <div>
              <h2>
                {unreadCount} unread notification
                {unreadCount === 1 ? '' : 's'}
              </h2>

              <p>
                {status === 'connected'
                  ? 'Live notifications connected'
                  : 'Live connection unavailable. Using REST fallback.'}
              </p>
            </div>
          </section>

          <section className="bn-card">
            <div className="bn-toolbar">
              <div className="bn-tabs">
                <button type="button" className={scope === 'workspace' ? 'active' : ''} onClick={() => setScope('workspace')}>Workspace</button>
                <button type="button" className={scope === 'account' ? 'active' : ''} onClick={() => setScope('account')}>Product updates</button>
                <button
                  className={
                    !unreadOnly ? 'active' : ''
                  }
                  onClick={() =>
                    setUnreadOnly(false)
                  }
                >
                  All notifications
                </button>

                <button
                  className={
                    unreadOnly ? 'active' : ''
                  }
                  onClick={() =>
                    setUnreadOnly(true)
                  }
                >
                  Unread
                </button>
              </div>

              <button
                className="bn-secondary"
                onClick={() =>
                  setRefresh(old => old + 1)
                }
                disabled={loading}
                aria-label="Refresh notifications"
              >
                <RefreshCw size={16} />
              </button>

              <button
                className="bn-secondary"
                disabled={
                  Boolean(busy) || (scope === "workspace" && !canMarkRead) ||
                  unreadCount === 0
                }
                onClick={readAll}
              >
                <CheckCheck size={16} />
                Mark all as read
              </button>
            </div>

            {error && (
              <div
                className="bn-error"
                role="alert"
              >
                {error}
              </div>
            )}

            {loading && !rows.length && (
              <div className="bn-empty">
                Loading notifications…
              </div>
            )}

            {!loading &&
              !error &&
              !rows.length && (
                <div className="bn-empty">
                  <Bell size={35} />

                  <h3>You're all caught up</h3>

                  <p>
                    New notifications will
                    appear here.
                  </p>
                </div>
              )}

            <div aria-live="polite">
              {rows.map(row => (
                <button
                  key={row.id}
                  type="button"
                  className={`bn-notification-row ${
                    row.is_read
                      ? ''
                      : 'is-unread'
                  }`}
                  disabled={Boolean(busy)}
                  onClick={() => open(row)}
                >
                  <span className="bn-row-icon">
                    <Bell size={19} />
                  </span>

                  <div className="bn-row-copy">
                    <strong>{row.title}</strong>

                    <p>{row.message}</p>

                    <time>
                      {new Date(
                        row.updated_at ||
                        row.created_at
                      ).toLocaleString()}
                    </time>
                  </div>

                  {!row.is_read && (
                    <i className="bn-unread-dot" />
                  )}

                  <ChevronRight size={17} />
                </button>
              ))}
            </div>

            {offset < total && (
              <button
                className="bn-secondary bn-load-more"
                disabled={loadingMore || loading}
                onClick={loadMore}
              >
                {loadingMore
                  ? 'Loading…'
                  : 'Load more notifications'}
              </button>
            )}
          </section>
        </>
      )}
    </main>
  );
}