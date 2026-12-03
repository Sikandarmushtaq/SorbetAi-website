import {
  useEffect,
  useState,
} from 'react';

import {
  useNavigate,
  useParams,
} from 'react-router-dom';

import {
  ArrowLeft,
  ExternalLink,
  Megaphone,
} from 'lucide-react';

import {
  notificationsApi,
} from '../../../services/dashboard/notifications.api';

import {
  useNotifications,
} from '../../../context/NotificationContext';

import {
  resolveNotificationGoto,
  safeAnnouncementUrl,
} from '../../../utils/notificationNavigation';

import './NotificationSystem.css';

async function findNotification(
  predicate,
  signal
) {
  let offset = 0;

  for (;;) {
    const data =
      await notificationsApi.list({
        limit: 100,
        offset,
        signal,
      });

    const rows = data.notifications;

    if (!Array.isArray(rows)) {
      throw new Error(
        'Unexpected notification response.'
      );
    }

    const item = rows.find(predicate);

    if (item) return item;

    offset += rows.length;

    if (
      !rows.length ||
      offset >= data.total
    ) return null;
  }
}

export default function NotificationDetailsPage() {
  const {
    notificationId,
    announcementId,
  } = useParams();

  const navigate = useNavigate();

  const {
    owner,
    roleLoading,
    markRead,
  } = useNotifications();

  const [item, setItem] = useState(null);
  const [loading, setLoading] =
    useState(true);

  const [error, setError] = useState('');

  useEffect(() => {
    if (!owner) return undefined;

    let active = true;

    const controller =
      new AbortController();

    setLoading(true);
    setError('');

    async function load() {
      try {
        if (notificationId) {
          await markRead(notificationId);
        }

        const found =
          await findNotification(
            row => announcementId
              ? row.type === 'PLATFORM_UPDATE' &&
                row.data?.announcement_id ===
                  announcementId
              : row.id === notificationId,
            controller.signal
          );

        if (!active) return;

        if (!found) {
          setError(
            'This notification is no longer available.'
          );
          return;
        }

        if (notificationId) {
          navigate(
            resolveNotificationGoto(
              found.data?.goto
            ),
            { replace: true }
          );
          return;
        }

        if (!found.is_read) {
          await markRead(found.id);
        }

        if (active) setItem(found);
      } catch (e) {
        if (active) {
          setError(
            e.status === 404
              ? 'This notification is no longer available.'
              : e.message
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    load();

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    owner,
    notificationId,
    announcementId,
    markRead,
    navigate,
  ]);

  const url = safeAnnouncementUrl(
    item?.data?.url
  );

  return (
    <main className="bn-page">
      <button
        className="bn-secondary"
        onClick={() =>
          navigate('/dashboard/notifications')
        }
      >
        <ArrowLeft size={16} />
        Back to notifications
      </button>

      <section className="bn-card bn-announcement">
        {roleLoading ? (
          <p>Checking permissions…</p>
        ) : !owner ? (
          <p>
            This page is available to
            workspace owners only.
          </p>
        ) : loading ? (
          <p>Opening notification…</p>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : item ? (
          <>
            <span className="bn-banner-icon">
              <Megaphone size={28} />
            </span>

            <small>PRODUCT UPDATE</small>

            <h1>{item.title}</h1>

            <time>
              {new Date(
                item.created_at
              ).toLocaleString()}
            </time>

            <p>{item.message}</p>

            {url && (
              <a
                className="bn-primary"
                href={url}
                target="_blank"
                rel="noopener noreferrer"
              >
                Read more
                <ExternalLink size={16} />
              </a>
            )}
          </>
        ) : null}
      </section>
    </main>
  );
}