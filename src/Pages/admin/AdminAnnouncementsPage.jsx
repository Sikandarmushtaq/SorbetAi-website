import {
  useRef,
  useState,
} from 'react';

import {
  CheckCircle2,
  Megaphone,
  Send,
} from 'lucide-react';

import {
  useAuth,
} from '../../context/AuthContext';

import {
  useAdminToast,
} from '../../components/admin/AdminToastProvider';

import {
  Modal,
} from '../../components/dashboard/common/DashboardUI';

import {
  announcementsApi,
} from '../../services/admin/announcements.api';

import {
  safeAnnouncementUrl,
} from '../../utils/notificationNavigation';

import '../dashboard/pages/NotificationSystem.css';

const initial = {
  title: '',
  message: '',
  url: '',
};

export default function AdminAnnouncementsPage() {
  const { user } = useAuth();

  const toast = useAdminToast();

  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [confirm, setConfirm] =
    useState(false);

  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const lock = useRef(false);

  const change = (field, value) => {
    setForm(old => ({
      ...old,
      [field]: value,
    }));

    setErrors(old => ({
      ...old,
      [field]: '',
    }));
  };

  const validate = () => {
    const next = {};

    if (
      !form.title.trim() ||
      form.title.trim().length > 120
    ) {
      next.title =
        'Enter a title between 1 and 120 characters.';
    }

    if (
      !form.message.trim() ||
      form.message.trim().length > 300
    ) {
      next.message =
        'Enter a message between 1 and 300 characters.';
    }

    if (
      form.url.trim() &&
      !safeAnnouncementUrl(form.url.trim())
    ) {
      next.url =
        'Enter a valid HTTP or HTTPS URL.';
    }

    setErrors(next);

    return Object.keys(next).length === 0;
  };

  const publish = async () => {
    if (
      lock.current ||
      user?.is_superadmin !== true ||
      !validate()
    ) return;

    lock.current = true;
    setBusy(true);
    setError('');

    try {
      const data =
        await announcementsApi.publish(form);

      setResult(data);
      setConfirm(false);
      setForm(initial);

      toast.success(
        'Announcement published',
        `${data.notified_count} of ${data.owner_count} eligible owners notified.`
      );
    } catch (e) {
      setError(e.message);

      setErrors(
        Object.fromEntries(
          (Array.isArray(e.errors)
            ? e.errors
            : []
          ).map(row => [
            row.field,
            row.message,
          ])
        )
      );

      toast.error(
        'Announcement could not be published',
        e.message
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  if (user?.is_superadmin !== true) {
    return (
      <main className="bn-page">
        <section className="bn-card">
          Only platform superadmins
          can publish announcements.
        </section>
      </main>
    );
  }

  return (
    <main className="bn-page">
      <section className="bn-banner">
        <span className="bn-banner-icon">
          <Megaphone size={27} />
        </span>

        <div>
          <h2>Product Announcements</h2>

          <p>
            Share product releases, improvements
            and important platform updates.
          </p>
        </div>
      </section>

      <section className="bn-card">
        <form
          className="bn-form"
          noValidate
          onSubmit={e => {
            e.preventDefault();

            if (validate()) {
              setError('');
              setConfirm(true);
            }
          }}
        >
          <h2>Compose an announcement</h2>

          <label className="bn-field">
            <span>
              Announcement title
              {' '}
              <span className="bn-required">*</span>
            </span>

            <input
              required
              maxLength={120}
              disabled={busy}
              value={form.title}
              placeholder="Introducing a new feature"
              onChange={e =>
                change('title', e.target.value)
              }
            />

            <small>{form.title.length}/120</small>

            {errors.title && (
              <small className="bn-field-error">
                {errors.title}
              </small>
            )}
          </label>

          <label className="bn-field">
            <span>
              Message
              {' '}
              <span className="bn-required">*</span>
            </span>

            <textarea
              required
              maxLength={300}
              disabled={busy}
              value={form.message}
              placeholder="Explain what is new for your users."
              onChange={e =>
                change('message', e.target.value)
              }
            />

            <small>
              {form.message.length}/300
            </small>

            {errors.message && (
              <small className="bn-field-error">
                {errors.message}
              </small>
            )}
          </label>

          <label className="bn-field">
            Read more URL (optional)

            <input
              type="url"
              value={form.url}
              disabled={busy}
              placeholder="https://example.com/product-update"
              onChange={e =>
                change('url', e.target.value)
              }
            />

            {errors.url && (
              <small className="bn-field-error">
                {errors.url}
              </small>
            )}
          </label>

          <p>
            Announcements are delivered only to
            active, verified, eligible workspace
            owners who have enabled Product
            Updates in their notification settings.
          </p>

          {error && (
            <div
              className="bn-error"
              role="alert"
            >
              {error}
            </div>
          )}

          <div className="bn-save-bar">
            <button
              type="button"
              className="bn-secondary"
              disabled={busy}
              onClick={() => {
                setForm(initial);
                setErrors({});
                setError('');
              }}
            >
              Clear
            </button>

            <button
              type="submit"
              className="bn-primary"
              disabled={busy}
            >
              <Send size={16} />
              Publish announcement
            </button>
          </div>
        </form>
      </section>

      {result && (
        <section className="bn-card bn-form">
          <h2>
            <CheckCircle2 size={20} />
            {' '}
            Announcement published
          </h2>

          <div className="bn-metrics">
            <div className="bn-metric">
              Eligible owners
              <strong>{result.owner_count}</strong>
            </div>

            <div className="bn-metric">
              Notified owners
              <strong>{result.notified_count}</strong>
            </div>

            <div className="bn-metric">
              Not notified
              <strong>
                {Math.max(
                  0,
                  result.owner_count -
                  result.notified_count
                )}
              </strong>
            </div>
          </div>

          <p>
            Announcement ID:
            {' '}
            {result.announcement_id}
          </p>
        </section>
      )}

      {confirm && (
        <Modal
          title="Publish product announcement?"
          description="This will send the update to all eligible owners who opted in. Published announcements cannot currently be edited or deleted."
          error={error}
          onClose={() => {
            if (!busy) setConfirm(false);
          }}
          footer={
            <>
              <button
                className="bn-secondary"
                disabled={busy}
                onClick={() => setConfirm(false)}
              >
                Cancel
              </button>

              <button
                className="bn-primary"
                disabled={busy}
                onClick={publish}
              >
                {busy
                  ? 'Publishing…'
                  : 'Confirm publication'}
              </button>
            </>
          }
        >
          <strong>{form.title}</strong>
          <p>{form.message}</p>
        </Modal>
      )}
    </main>
  );
}