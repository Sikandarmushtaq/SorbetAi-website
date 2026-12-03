import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  useNavigate,
  useSearchParams,
} from 'react-router-dom';

import {
  ArrowLeft,
  Copy,
  MessageCircle,
  RefreshCw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';

import {
  websiteChatApi as api,
} from '../../../services/dashboard/website-chat.api';

import {
  getCurrentWorkspace,
} from '../../../services/apiClient';

import {
  Modal,
  useNotice,
} from '../../../components/dashboard/common/DashboardUI';

import {
  CONTACT_FIELDS,
  REQUIRED_PRECHAT,
  normalizePrechat,
  validHex,
} from '../../../utils/widgetPrechat';

import {
  websiteWidgetGuides as guides,
} from '../../../utils/websiteWidgetGuides';

import WebsiteWidgetPreview from './WebsiteWidgetPreview';

import './WebsiteChatPage.css';
import './WebsiteChatEnhancements.css';

const defaults = () => ({
  name: '',
  domains: '',
  enabled: false,
  ai_enabled: true,
  greeting: 'Hi! How can we help you today?',
  expected_reply_time: '',
  brand_color: '#173F32',
  quick_replies: [],
  prechat_fields: { ...REQUIRED_PRECHAT },
});

const fromWidget = widget => ({
  ...defaults(),
  ...widget.settings,
  name: widget.name || '',
  domains:
    widget.domains?.[0]?.hostname || '',
  enabled: widget.enabled,
  ai_enabled: widget.ai_enabled,
  expected_reply_time:
    widget.settings?.expected_reply_time || '',
  quick_replies:
    widget.settings?.quick_replies || [],
  prechat_fields: normalizePrechat(
    widget.settings?.prechat_fields
  ),
});

const installText = {
  not_installed:
    'Not detected yet. Paste the code on your website.',
  detected:
    'Widget detected on your website.',
  verified:
    'Working: messages received.',
  disabled:
    'Widget is switched off.',
  error:
    'A website outside your allowed domain tried to load this widget.',
};

function getDomain(value) {
  const raw = String(value || '').trim();

  if (!raw) return '';

  if (/[,;*\s]/.test(raw)) {
    throw new Error(
      'Enter only one website domain.'
    );
  }

  const url = new URL(
    /^https?:\/\//i.test(raw)
      ? raw
      : `https://${raw}`
  );

  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !url.hostname ||
    url.username ||
    url.password
  ) {
    throw new Error(
      'Enter a valid website domain.'
    );
  }

  return url.hostname.toLowerCase();
}

const same = (a, b) =>
  JSON.stringify(a) === JSON.stringify(b);

export default function WebsiteChatPage() {
  const navigate = useNavigate();

  const [searchParams] = useSearchParams();

  const requestedId =
    searchParams.get('widget_id') || '';

  const { Notice, showNotice } = useNotice();

  const [list, setList] = useState({
    items: [],
    widgets_used: 0,
    widget_limit: 0,
  });

  const [widget, setWidget] =
    useState(null);

  const [form, setForm] =
    useState(defaults);

  const [role, setRole] = useState('');
  const [embed, setEmbed] = useState(null);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] =
    useState({});

  const [loading, setLoading] =
    useState(true);

  const [busy, setBusy] =
    useState(false);

  const [creating, setCreating] =
    useState(false);

  const [confirm, setConfirm] =
    useState(null);

  const [confirmError, setConfirmError] =
    useState('');

  const [reply, setReply] =
    useState('');

  const [platform, setPlatform] =
    useState('WordPress');

  const [localIcon, setLocalIcon] =
    useState('');

  const lock = useRef(false);
  const fileRef = useRef(null);

  const canManage =
    ['owner', 'admin'].includes(role);

  const active = Boolean(
    widget && !creating
  );

  const disabled =
    loading || busy || !canManage;

  const change = (key, value) => {
    setForm(old => ({
      ...old,
      [key]: value,
      ...(key === 'domains' && !value.trim()
        ? { enabled: false }
        : {}),
    }));

    setFieldErrors(old => ({
      ...old,
      [key]: '',
    }));
  };

  const apply = useCallback(
    (value, preserveDraft = false) => {
      setWidget(value);

      if (!preserveDraft) {
        setForm(
          value
            ? fromWidget(value)
            : defaults()
        );
      }
    },
    []
  );

  const read = useCallback(
    async (
      selectedId,
      preserveDraft = false
    ) => {
      const data = await api.list();

      if (!Array.isArray(data.items)) {
        throw new Error(
          'Unexpected website widget response.'
        );
      }

      setList(data);

      const item =
        data.items.find(
          row => row.id === selectedId
        ) || data.items[0];

      if (!item) {
        apply(null);
        setEmbed(null);
        return;
      }

      const fresh = await api.get(item.id);

      apply(fresh, preserveDraft);

      setEmbed(
        await api.embed(fresh.id)
      );
    },
    [apply]
  );

  const load = useCallback(
    async selectedId => {
      setLoading(true);
      setError('');
      setFieldErrors({});

      try {
        const workspace =
          await getCurrentWorkspace();

        setRole(
          String(
            workspace.my_role ||
            workspace.workspace?.my_role ||
            workspace.role ||
            workspace.workspace?.role ||
            ''
          ).toLowerCase()
        );

        await read(selectedId);
      } catch (e) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    },
    [read]
  );

  useEffect(() => {
    load(requestedId);
  }, [load, requestedId]);

  useEffect(() => {
    return () => {
      if (localIcon) {
        URL.revokeObjectURL(localIcon);
      }
    };
  }, [localIcon]);

  const assignErrors = e => {
    const mapped = {};

    if (Array.isArray(e.errors)) {
      e.errors.forEach(item => {
        const field = String(
          item.field || ''
        ).replace(/^settings\./, '');

        mapped[field] = item.message;
      });
    }

    setFieldErrors(mapped);
  };

  const run = async (
    action,
    success,
    preserveDraft = false
  ) => {
    if (
      lock.current ||
      !canManage
    ) return false;

    lock.current = true;
    setBusy(true);
    setError('');
    setFieldErrors({});
    setConfirmError('');

    try {
      const result = await action();

      const disconnected =
        result?.status === 'disconnected';

      if (result?.id && !disconnected) {
        apply(result, preserveDraft);
      }

      setCreating(false);
      setConfirm(null);

      showNotice(success, 'success');

      try {
        await read(
          disconnected
            ? undefined
            : result?.id || widget?.id,
          preserveDraft && !disconnected
        );
      } catch (e) {
        setError(
          `Changes saved, but refreshing failed: ${e.message}`
        );
      }

      return true;
    } catch (e) {
      assignErrors(e);
      setError(e.message);
      setConfirmError(e.message);
      showNotice(e.message, 'error');

      if (
        [
          'CHANNEL_409_VERSION',
          'CHANNEL_404',
        ].includes(e.code)
      ) {
        setConfirm(null);

        try {
          await read(widget?.id);

          setError(
            'Widget settings changed on the server. Review the latest values before saving again.'
          );
        } catch (refreshError) {
          setError(refreshError.message);
        }
      }

      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const ask = (
    title,
    description,
    action,
    success,
    preserveDraft = false
  ) => {
    setConfirmError('');

    setConfirm({
      title,
      description,
      action: () =>
        run(
          action,
          success,
          preserveDraft
        ),
    });
  };

  const save = event => {
    event.preventDefault();

    const errors = {};
    let domain = '';

    try {
      domain = getDomain(form.domains);
    } catch {
      errors.domains =
        'Enter one valid website domain.';
    }

    if (!form.name.trim()) {
      errors.name =
        'Widget name is required.';
    }

    if (
      !form.greeting.trim() ||
      form.greeting.length > 300
    ) {
      errors.greeting =
        'Enter a greeting between 1 and 300 characters.';
    }

    if (
      form.expected_reply_time.length > 80
    ) {
      errors.expected_reply_time =
        'Use a maximum of 80 characters.';
    }

    if (!validHex(form.brand_color)) {
      errors.brand_color =
        'Enter a valid HEX color, e.g. #173F32.';
    }

    if (form.enabled && !domain) {
      errors.domains =
        'A website domain is required before enabling the widget.';
    }

    setFieldErrors(errors);

    if (Object.keys(errors).length) {
      showNotice(
        'Review the highlighted widget settings.',
        'error'
      );
      return;
    }

    const domains = domain
      ? [domain]
      : [];

    const settings = {
      greeting: form.greeting.trim(),
      expected_reply_time:
        form.expected_reply_time.trim() || null,
      brand_color:
        form.brand_color.toUpperCase(),
      quick_replies:
        form.quick_replies,
      prechat_fields:
        normalizePrechat(
          form.prechat_fields
        ),
    };

    const body = {
      name: form.name.trim(),
      domains,
      enabled: Boolean(
        form.enabled && domain
      ),
      ai_enabled: form.ai_enabled,
      settings,
    };

    if (!active) {
      run(
        () => api.create(body),
        'Website widget created.'
      );
      return;
    }

    const patch = {
      expected_version:
        widget.settings_version,
    };

    const old = fromWidget(widget);

    [
      'name',
      'enabled',
      'ai_enabled',
    ].forEach(key => {
      if (body[key] !== old[key]) {
        patch[key] = body[key];
      }
    });

    if (
      !same(
        domains,
        old.domains ? [old.domains] : []
      )
    ) {
      patch.domains = domains;
    }

    const changed = {};

    Object.entries(settings)
      .forEach(([key, value]) => {
        if (
          !same(
            value,
            widget.settings?.[key]
          )
        ) {
          changed[key] = value;
        }
      });

    if (Object.keys(changed).length) {
      patch.settings = {
        ...changed,
        prechat_fields:
          settings.prechat_fields,
      };
    }

    if (
      Object.keys(patch).length === 1
    ) {
      showNotice(
        'No settings have changed.',
        'info'
      );
      return;
    }

    const removesDomain =
      old.domains &&
      old.domains !== domain;

    const removesReply =
      old.quick_replies.some(
        value =>
          !settings.quick_replies.includes(value)
      );

    const disablesWidget =
      widget.enabled && !body.enabled;

    const disablesAI =
      widget.ai_enabled && !body.ai_enabled;

    if (
      removesDomain ||
      removesReply ||
      disablesWidget ||
      disablesAI
    ) {
      ask(
        'Confirm widget changes?',
        'These changes may remove existing quick replies, change website access, disable the widget, or pause AI responses in open conversations.',
        () =>
          api.update(widget.id, patch),
        'Widget settings saved.'
      );

      return;
    }

    run(
      () =>
        api.update(widget.id, patch),
      'Widget settings saved.'
    );
  };

  const upload = async e => {
    const file = e.target.files?.[0];

    e.target.value = '';

    if (!file || !widget) return;

    if (
      ![
        'image/png',
        'image/jpeg',
        'image/webp',
      ].includes(file.type) ||
      !file.size ||
      file.size > 4 * 1024 * 1024
    ) {
      showNotice(
        'Choose a PNG, JPEG or WebP image up to 4 MB.',
        'error'
      );
      return;
    }

    setLocalIcon(
      URL.createObjectURL(file)
    );

    await run(
      () => api.uploadIcon(widget.id, file),
      'Chat bubble icon uploaded.',
      true
    );

    setLocalIcon('');
  };

  const copy = async () => {
    if (!embed?.snippet) return;

    try {
      await navigator.clipboard.writeText(
        embed.snippet
      );

      showNotice(
        'Embed code copied.',
        'success'
      );
    } catch {
      showNotice(
        'Select and copy the embed code manually.',
        'error'
      );
    }
  };

  const addReply = () => {
    const value = reply.trim();

    if (
      !value ||
      value.length > 40 ||
      form.quick_replies.length >= 5 ||
      form.quick_replies.includes(value)
    ) return;

    change(
      'quick_replies',
      [...form.quick_replies, value]
    );

    setReply('');
  };

  const useRefusedDomain = () => {
    try {
      const domain = getDomain(
        widget.install.last_refused_origin
      );

      if (!widget.domains.length) {
        run(
          () =>
            api.addDomain(widget.id, domain),
          'Website domain added.'
        );

        return;
      }

      ask(
        'Replace website domain?',
        'The widget will stop working on the previous website. The new website will be allowed instead.',
        () =>
          api.update(widget.id, {
            expected_version:
              widget.settings_version,
            domains: [domain],
          }),
        'Website domain replaced.'
      );
    } catch (e) {
      showNotice(e.message, 'error');
    }
  };

  const fieldError = key => {
    const entry =
      fieldErrors[key] ||
      Object.entries(fieldErrors)
        .find(([name]) =>
          name.startsWith(`${key}.`)
        )?.[1];

    return entry ? (
      <small
        className="wc-field-error"
        role="alert"
      >
        {entry}
      </small>
    ) : null;
  };

  const hasForm =
    widget ||
    (
      canManage &&
      list.widgets_used < list.widget_limit
    );

  const color = validHex(form.brand_color)
    ? form.brand_color
    : '#173F32';

  const iconUrl =
    localIcon ||
    (active ? widget.icon_url : '');

  return (
    <main className="wc-page">
      {Notice}

      <button
        className="wc-back"
        onClick={() =>
          navigate('/dashboard/channels')
        }
      >
        <ArrowLeft size={16} />
        Back to channels
      </button>

      <header className="wc-page-header">
        <div>
          <h1>Website Chat</h1>
          <p>
            Create, personalize and install your
            AI assistant on your business website.
          </p>
        </div>

        <button
          className="wc-outline-button"
          disabled={loading || busy}
          onClick={() => {
            setCreating(false);
            load(widget?.id);
          }}
        >
          <RefreshCw size={15} />
          Refresh
        </button>
      </header>

      {error && (
        <div className="wc-error" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="wc-loading">
          Loading website widgets…
        </div>
      ) : (
        <>
          <section className="wc-panel wc-widget-selector">
            <div>
              <h2>Website widgets</h2>

              <p className="wc-help-text">
                {list.widgets_used} of
                {' '}
                {list.widget_limit} available
              </p>
            </div>

            <div className="wc-selector-actions">
              {!!list.items.length && (
                <select
                  aria-label="Select website widget"
                  disabled={busy}
                  value={
                    creating
                      ? ''
                      : widget?.id || ''
                  }
                  onChange={e => {
                    if (e.target.value) {
                      setCreating(false);
                      load(e.target.value);
                    }
                  }}
                >
                  <option value="" disabled>
                    Select widget
                  </option>

                  {list.items.map(row => (
                    <option
                      key={row.id}
                      value={row.id}
                    >
                      {row.name}
                    </option>
                  ))}
                </select>
              )}

              {canManage &&
                active &&
                list.widgets_used <
                  list.widget_limit && (
                  <button
                    className="wc-outline-button"
                    disabled={busy}
                    onClick={() => {
                      setCreating(true);
                      setForm(defaults());
                      setEmbed(null);
                    }}
                  >
                    Create another widget
                  </button>
                )}
            </div>

            {!canManage && (
              <p className="wc-help-text">
                Read-only access. Only workspace
                owners and admins can manage widgets.
              </p>
            )}
          </section>

          {!hasForm ? (
            <section className="wc-panel">
              No available website widget slots.
            </section>
          ) : (
            <div className="wc-layout">
              <div className="wc-left-column">
                <section className="wc-panel wc-enable-panel">
                  <div className="wc-enable-copy">
                    <h2>Enable website widget</h2>
                    <p>
                      Save your settings to apply
                      the new widget status.
                    </p>
                  </div>

                  <label className="wc-enable-control">
                    <input
                      type="checkbox"
                      disabled={
                        disabled ||
                        !form.domains.trim()
                      }
                      checked={form.enabled}
                      onChange={e =>
                        change(
                          'enabled',
                          e.target.checked
                        )
                      }
                    />

                    <span
                      className={`wc-state ${
                        form.enabled
                          ? 'on'
                          : ''
                      }`}
                    >
                      {form.enabled ? 'On' : 'Off'}
                    </span>
                  </label>
                </section>

                {active && (
                  <>
                    <section className="wc-panel">
                      <h2>Chat bubble icon</h2>

                      <div className="wc-icon-upload-row">
                        <div className="wc-icon-preview">
                          {iconUrl ? (
                            <img
                              src={iconUrl}
                              alt="Widget icon"
                            />
                          ) : (
                            <MessageCircle />
                          )}
                        </div>

                        <input
                          className="wc-hidden-file"
                          ref={fileRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={upload}
                        />

                        <button
                          className="wc-outline-button"
                          disabled={disabled}
                          onClick={() =>
                            fileRef.current?.click()
                          }
                        >
                          <Upload size={15} />
                          Upload icon
                        </button>

                        {widget.icon_url && (
                          <button
                            className="wc-danger-button"
                            disabled={disabled}
                            onClick={() =>
                              ask(
                                'Remove chat bubble icon?',
                                'The default Bellbee icon will be restored.',
                                () =>
                                  api.removeIcon(widget.id),
                                'Chat bubble icon removed.',
                                true
                              )
                            }
                          >
                            <Trash2 size={15} />
                            Remove
                          </button>
                        )}
                      </div>

                      <p className="wc-file-hint">
                        PNG, JPEG or WebP · Maximum 4 MB
                      </p>

                      {fieldError('file')}
                    </section>

                    <section className="wc-panel">
                      <h2>Installation status</h2>

                      <p className="wc-help-text">
                        {
                          installText[
                            widget.install?.state
                          ] || 'Status unavailable.'
                        }
                      </p>

                      {widget.install?.last_seen_at && (
                        <p className="wc-help-text">
                          Last seen:
                          {' '}
                          {new Date(
                            widget.install.last_seen_at
                          ).toLocaleString()}
                        </p>
                      )}

                      {widget.install?.state === 'error' &&
                        widget.install.last_refused_origin && (
                          <div className="wc-warning">
                            <p>
                              Refused website:
                              {' '}
                              {widget.install.last_refused_origin}
                            </p>

                            <button
                              className="wc-outline-button"
                              disabled={disabled}
                              onClick={useRefusedDomain}
                            >
                              Use this domain
                            </button>
                          </div>
                        )}

                      <h3>Your embed code</h3>

                      <p className="wc-help-text">
                        Copy this snippet to install
                        the widget on your allowed website.
                      </p>

                      <div className="wc-snippet-row">
                        <code className="wc-snippet-code">
                          {embed?.snippet ||
                            'Embed code unavailable'}
                        </code>

                        <button
                          className="wc-outline-button"
                          disabled={
                            busy || !embed?.snippet
                          }
                          onClick={copy}
                        >
                          <Copy size={15} />
                          Copy
                        </button>
                      </div>

                      {embed?.csp_hint && (
                        <details className="wc-csp">
                          <summary>
                            Content Security Policy
                          </summary>

                          <code>
                            {embed.csp_hint}
                          </code>

                          <p>
                            Merge these origins into
                            your existing policy.
                            Do not replace unrelated
                            security directives.
                          </p>
                        </details>
                      )}

                      <div className="wc-warning">
                        <strong>
                          Replace your embed code
                          when rotating the key
                        </strong>

                        <p>
                          Rotating the key immediately
                          invalidates the previous embed
                          code and existing visitor tokens.
                          Copy the new snippet, replace
                          the old snippet on your website,
                          and publish your changes.
                        </p>

                        <button
                          className="wc-danger-button"
                          disabled={disabled}
                          onClick={() =>
                            ask(
                              'Rotate widget key?',
                              'The existing embed code will stop working immediately. You must install the new code on your website.',
                              () => api.rotate(widget.id),
                              'Widget key rotated. Copy the new embed code.',
                              true
                            )
                          }
                        >
                          Rotate key
                        </button>
                      </div>
                    </section>

                    <section className="wc-panel wc-install-panel">
                      <h2>Installation guide</h2>

                      <p className="wc-help-text">
                        Select your website platform
                        and follow the steps below.
                      </p>

                      <div className="wc-platform-tabs">
                        {Object.keys(guides).map(value => (
                          <button
                            key={value}
                            className={
                              value === platform
                                ? 'active'
                                : ''
                            }
                            onClick={() =>
                              setPlatform(value)
                            }
                          >
                            {value}
                          </button>
                        ))}
                      </div>

                      <div className="wc-guide-content">
                        <h3>Install on {platform}</h3>

                        <p>
                          Add your website domain in
                          Configuration before publishing
                          the widget.
                        </p>

                        <ol>
                          {guides[platform].map(
                            (step, index) => (
                              <li key={index}>
                                {step}
                              </li>
                            )
                          )}
                        </ol>

                        {platform === 'Next.js' &&
                          embed?.loader_url &&
                          widget.public_key && (
                            <pre>
                              {`import Script from 'next/script';

<Script
  src="${embed.loader_url}"
  data-bellbee-widget="${widget.public_key}"
  strategy="afterInteractive"
/>`}
                            </pre>
                          )}
                      </div>

                      <div className="wc-guide-actions">
                        <button
                          className="wc-primary-button"
                          disabled={!embed?.snippet}
                          onClick={copy}
                        >
                          <Copy size={15} />
                          Copy embed code
                        </button>

                        <button
                          className="wc-outline-button"
                          onClick={() =>
                            navigate('/dashboard/support')
                          }
                        >
                          Contact support
                        </button>
                      </div>

                      <details className="wc-csp">
                        <summary>
                          Widget not appearing?
                        </summary>

                        <p>
                          Confirm your widget is enabled,
                          the domain matches the published
                          website, the current snippet is
                          installed, and your CSP allows
                          the loader and widget frame.
                          Clear cached pages and test again.
                        </p>
                      </details>
                    </section>

                    <section className="wc-panel">
                      <h2>Connected website</h2>

                      {widget.domains.length ? (
                        widget.domains.map(domain => (
                          <div
                            className="wc-quick-reply-row"
                            key={domain.id}
                          >
                            <span>{domain.hostname}</span>

                            {canManage && (
                              <button
                                disabled={busy}
                                aria-label="Remove website domain"
                                onClick={() =>
                                  ask(
                                    'Remove website domain?',
                                    'The widget will be disabled and the existing website will no longer be allowed.',
                                    () =>
                                      widget.enabled
                                        ? api.update(
                                            widget.id,
                                            {
                                              expected_version:
                                                widget.settings_version,
                                              enabled: false,
                                              domains: [],
                                            }
                                          )
                                        : api.removeDomain(
                                            widget.id,
                                            domain.id
                                          ),
                                    'Website domain removed.'
                                  )
                                }
                              >
                                <Trash2 size={16} />
                              </button>
                            )}
                          </div>
                        ))
                      ) : (
                        <p>
                          No website domain has been
                          connected yet.
                        </p>
                      )}

                      <p className="wc-help-text">
                        One website per widget.
                        The www and non-www variants
                        of the same hostname are
                        automatically allowed.
                      </p>
                    </section>

                    <section className="wc-panel">
                      <h2>Conversations</h2>

                      <p className="wc-help-text">
                        Open this widget’s conversations
                        in your shared inbox.
                      </p>

                      <button
                        className="wc-outline-button"
                        disabled={!widget.endpoint_id}
                        onClick={() =>
                          navigate(
                            `/dashboard/chats?endpoint_id=${encodeURIComponent(widget.endpoint_id)}`
                          )
                        }
                      >
                        <MessageCircle size={16} />
                        Open website inbox
                      </button>
                    </section>

                    {canManage && (
                      <section className="wc-panel">
                        <h2>Danger zone</h2>

                        <button
                          className="wc-danger-button"
                          disabled={busy}
                          onClick={() =>
                            ask(
                              'Disconnect website widget?',
                              'The current widget will permanently stop working. Existing conversations will remain available in your inbox.',
                              () =>
                                api.disconnect(
                                  widget.id,
                                  widget.settings_version
                                ),
                              'Website widget disconnected.'
                            )
                          }
                        >
                          Disconnect widget
                        </button>
                      </section>
                    )}
                  </>
                )}
              </div>

              <aside className="wc-right-column">
                <form
                  className="wc-panel wc-configuration"
                  onSubmit={save}
                  noValidate
                >
                  <h2>
                    {active
                      ? 'Widget configuration'
                      : 'Create website widget'}
                  </h2>

                  <fieldset
                    disabled={disabled}
                    className="wc-settings-fields"
                  >
                    <div className="wc-form-field">
                      <label htmlFor="wc-name">
                        Widget name
                        <b className="wc-required">
                          {' '}*
                        </b>
                      </label>

                      <input
                        id="wc-name"
                        required
                        value={form.name}
                        onChange={e =>
                          change('name', e.target.value)
                        }
                      />

                      <small>
                        Internal name for your dashboard.
                      </small>

                      {fieldError('name')}
                    </div>

                    <div className="wc-form-field">
                      <label htmlFor="wc-domains">
                        Website domain
                        <b className="wc-required">
                          {' '}*
                        </b>
                      </label>

                      <input
                        id="wc-domains"
                        value={form.domains}
                        placeholder="example.com"
                        onChange={e =>
                          change(
                            'domains',
                            e.target.value
                          )
                        }
                      />

                      <small>
                        One domain only. Required before
                        the widget can go live.
                      </small>

                      {fieldError('domains')}
                    </div>

                    <div className="wc-form-field">
                      <label htmlFor="wc-greeting">
                        Greeting message
                        <b className="wc-required">
                          {' '}*
                        </b>
                      </label>

                      <textarea
                        id="wc-greeting"
                        required
                        maxLength={300}
                        value={form.greeting}
                        onChange={e =>
                          change(
                            'greeting',
                            e.target.value
                          )
                        }
                      />

                      <small>
                        {form.greeting.length}/300
                      </small>

                      {fieldError('greeting')}
                    </div>

                    <div className="wc-form-field">
                      <label htmlFor="wc-time">
                        Expected reply time
                      </label>

                      <input
                        id="wc-time"
                        maxLength={80}
                        value={form.expected_reply_time}
                        placeholder="Usually replies in minutes"
                        onChange={e =>
                          change(
                            'expected_reply_time',
                            e.target.value
                          )
                        }
                      />

                      <small>
                        Leave blank to hide.
                      </small>

                      {fieldError('expected_reply_time')}
                    </div>

                    <div className="wc-form-field">
                      <label htmlFor="wc-color">
                        Brand color
                      </label>

                      <div className="wc-color-controls">
                        <input
                          id="wc-color"
                          type="color"
                          value={color}
                          onChange={e =>
                            change(
                              'brand_color',
                              e.target.value.toUpperCase()
                            )
                          }
                        />

                        <input
                          type="text"
                          aria-label="HEX brand color"
                          maxLength={7}
                          value={form.brand_color}
                          placeholder="#173F32"
                          onChange={e =>
                            change(
                              'brand_color',
                              e.target.value.toUpperCase()
                            )
                          }
                        />
                      </div>

                      <small>
                        Used on the chat bubble and
                        window header.
                      </small>

                      {fieldError('brand_color')}
                    </div>

                    <div className="wc-prechat-settings">
                      <h3>Pre-chat form</h3>

                      <p>
                        Choose the information visitors
                        provide before starting a chat.
                      </p>

                      {CONTACT_FIELDS.map(field => (
                        <label
                          className="wc-prechat-setting"
                          key={field.key}
                        >
                          <span>{field.label}</span>

                          <select
                            value={
                              form.prechat_fields[field.key]
                            }
                            onChange={e =>
                              change(
                                'prechat_fields',
                                {
                                  ...form.prechat_fields,
                                  [field.key]:
                                    e.target.value,
                                }
                              )
                            }
                          >
                            <option value="required">
                              Required
                            </option>

                            <option value="optional">
                              Optional
                            </option>

                            <option value="off">
                              Off
                            </option>
                          </select>
                        </label>
                      ))}

                      {fieldError('prechat_fields')}
                    </div>

                    <label className="wc-ai-toggle">
                      <input
                        type="checkbox"
                        checked={form.ai_enabled}
                        onChange={e =>
                          change(
                            'ai_enabled',
                            e.target.checked
                          )
                        }
                      />

                      <span>
                        Let the AI answer
                        <small>
                          When disabled, conversations
                          wait for your team.
                        </small>
                      </span>
                    </label>

                    <div className="wc-form-field">
                      <label>
                        Quick replies
                        {' '}
                        ({form.quick_replies.length}/5)
                      </label>

                      {form.quick_replies.map(
                        (value, index) => (
                          <div
                            className="wc-quick-reply-row"
                            key={value}
                          >
                            <span>{value}</span>

                            <button
                              type="button"
                              aria-label={`Remove ${value}`}
                              onClick={() =>
                                change(
                                  'quick_replies',
                                  form.quick_replies
                                    .filter(
                                      (_, i) => i !== index
                                    )
                                )
                              }
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        )
                      )}

                      <div className="wc-add-reply">
                        <input
                          aria-label="New quick reply"
                          maxLength={40}
                          value={reply}
                          placeholder="Delivery information"
                          onChange={e =>
                            setReply(e.target.value)
                          }
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              addReply();
                            }
                          }}
                        />

                        <button
                          type="button"
                          disabled={
                            !reply.trim() ||
                            form.quick_replies.length >= 5
                          }
                          onClick={addReply}
                        >
                          +
                        </button>
                      </div>

                      {fieldError('quick_replies')}
                    </div>

                    {canManage && (
                      <button
                        className="wc-primary-button"
                        type="submit"
                        disabled={busy}
                      >
                        <Save size={16} />

                        {busy
                          ? 'Saving…'
                          : active
                            ? 'Save settings'
                            : 'Create widget'}
                      </button>
                    )}
                  </fieldset>
                </form>

                <WebsiteWidgetPreview
                  settings={form}
                  iconUrl={iconUrl}
                />
              </aside>
            </div>
          )}
        </>
      )}

      {confirm && (
        <Modal
          title={confirm.title}
          description={confirm.description}
          error={confirmError}
          onClose={() => {
            if (!busy) setConfirm(null);
          }}
          footer={
            <>
              <button
                className="wc-outline-button"
                disabled={busy}
                onClick={() =>
                  setConfirm(null)
                }
              >
                Cancel
              </button>

              <button
                className="wc-danger-button"
                disabled={busy}
                onClick={confirm.action}
              >
                {busy
                  ? 'Working…'
                  : 'Confirm'}
              </button>
            </>
          }
        />
      )}
    </main>
  );
}