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

/* ==========================================
   DEFAULT WIDGET FORM
   ========================================== */

const defaults = () => ({
  name: '',
  domains: '',
  enabled: false,
  ai_enabled: true,
  commerce_enabled: false,
  greeting: 'Hi! How can we help you today?',
  expected_reply_time: '',
  brand_color: '#173F32',
  quick_replies: [],
  prechat_fields: {
    ...REQUIRED_PRECHAT,
  },
});

/* ==========================================
   AUTHORITATIVE BACKEND SETTINGS
   ========================================== */

const fromWidget = widget => ({
  ...defaults(),

  ...widget.settings,

  name:
    widget.name || '',

  domains:
    widget.domains?.[0]?.hostname || '',

  enabled:
    widget.enabled === true,

  ai_enabled:
    widget.ai_enabled === true,

  commerce_enabled:
    typeof widget.settings?.commerce_enabled === 'boolean'
      ? widget.settings.commerce_enabled
      : null,

  expected_reply_time:
    widget.settings?.expected_reply_time || '',

  quick_replies:
    widget.settings?.quick_replies || [],

  prechat_fields:
    normalizePrechat(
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

/* ==========================================
   WEBSITE DOMAIN VALIDATION

   This validates the customer's domain.
   It is not a hardcoded API URL.
   ========================================== */

function getDomain(value) {
  const raw =
    String(value || '').trim();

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
    !['http:', 'https:'].includes(
      url.protocol
    ) ||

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

/* ==========================================
   SETTINGS VERSION VALIDATION
   ========================================== */

function getVersion(widget) {
  const version =
    widget?.settings_version;

  if (
    !Number.isInteger(version) ||
    version < 0
  ) {
    throw new Error(
      'The widget settings version is unavailable. Refresh before making changes.'
    );
  }

  return version;
}

/* ==========================================
   WEBSITE CHAT SETTINGS PAGE
   ========================================== */

export default function WebsiteChatPage() {
  const navigate = useNavigate();

  const [searchParams] =
    useSearchParams();

  const requestedId =
    searchParams.get('widget_id') || '';

  const {
    Notice,
    showNotice,
  } = useNotice();

  /* ==========================================
     WIDGET STATE
     ========================================== */

  const [list, setList] = useState({
    items: [],
    widgets_used: 0,
    widget_limit: 0,
  });

  const [widget, setWidget] =
    useState(null);

  const [form, setForm] =
    useState(defaults);

  const [role, setRole] =
    useState('');

  const [embed, setEmbed] =
    useState(null);

  const [error, setError] =
    useState('');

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

  const loadGeneration = useRef(0);

  /* ==========================================
     PERMISSIONS
     ========================================== */

  const canManage =
    ['owner', 'admin'].includes(role);

  const active = Boolean(
    widget && !creating
  );

  const disabled =
    loading ||
    busy ||
    !canManage;

  /* ==========================================
     FORM CHANGE HANDLER
     ========================================== */

  const change = (key, value) => {
    if (lock.current) return;

    setForm(old => ({
      ...old,

      [key]: value,

      ...(
        key === 'domains' &&
        !value.trim()

          ? {
              enabled: false,
            }

          : {}
      ),
    }));

    setFieldErrors(old => ({
      ...old,

      [key]: '',
    }));
  };

  /* ==========================================
     APPLY BACKEND RESPONSE

     Preserve unsaved fields when updating
     icons or immediate widget lifecycle.
     ========================================== */

  const apply = useCallback(
    (value, preserveDraft = false) => {

      setWidget(value);

      if (!preserveDraft || !value) {
        setForm(
          value
            ? fromWidget(value)
            : defaults()
        );

        return;
      }

      setForm(previous => ({
        ...previous,

        enabled:
          previous.domains.trim()
            ? value.enabled === true
            : false,
      }));
    },

    []
  );

  /* ==========================================
     FETCH WIDGET LIST, DETAILS AND EMBED
     ========================================== */

  const read = useCallback(
    async (
      selectedId,
      preserveDraft = false
    ) => {

      const generation =
        ++loadGeneration.current;

      const isCurrent = () =>
        generation ===
        loadGeneration.current;

      const data =
        await api.list();

      if (!isCurrent()) return;

      if (!Array.isArray(data?.items)) {
        throw new Error(
          'Unexpected website widget response.'
        );
      }

      setList(data);

      const item =
        data.items.find(
          row => row.id === selectedId
        ) ||

        data.items[0];

      if (!item) {
        apply(null);

        setEmbed(null);

        return;
      }

      const fresh =
        await api.get(item.id);

      if (!isCurrent()) return;

      if (
        fresh?.id !== item.id
      ) {
        throw new Error(
          'The backend returned an unexpected widget.'
        );
      }

      apply(
        fresh,

        preserveDraft &&
        item.id === selectedId
      );

      setEmbed(null);

      const embedData =
        await api.embed(fresh.id);

      if (isCurrent()) {
        setEmbed(embedData);
      }
    },

    [apply]
  );

  /* ==========================================
     INITIAL WORKSPACE AND WIDGET LOADING
     ========================================== */

  const load = useCallback(
    async selectedId => {

      setLoading(true);

      setError('');

      setFieldErrors({});

      setEmbed(null);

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

      } catch (failure) {

        setRole('');

        setError(
          failure.message ||
          'Unable to load website widget.'
        );

      } finally {

        setLoading(false);
      }
    },

    [read]
  );

  useEffect(() => {
    load(requestedId);

    return () => {
      loadGeneration.current += 1;
    };

  }, [
    load,
    requestedId,
  ]);

  /* ==========================================
     LOCAL ICON PREVIEW CLEANUP
     ========================================== */

  useEffect(() => {

    return () => {

      if (localIcon) {
        URL.revokeObjectURL(
          localIcon
        );
      }
    };

  }, [localIcon]);

  /* ==========================================
     BACKEND FIELD VALIDATION ERRORS
     ========================================== */

  const assignErrors = failure => {
    const mapped = {};

    if (
      Array.isArray(failure.errors)
    ) {
      failure.errors.forEach(
        item => {
          const field = String(
            item.field || ''
          ).replace(
            /^settings\./,
            ''
          );

          mapped[field] =
            item.message;
        }
      );
    }

    setFieldErrors(mapped);
  };

  /* ==========================================
     CENTRAL WIDGET MUTATION HANDLER
     ========================================== */

  const run = async (
    action,
    success,
    preserveDraft = false
  ) => {

    if (
      lock.current ||
      !canManage
    ) {
      return false;
    }

    lock.current = true;

    setBusy(true);

    setError('');

    setFieldErrors({});

    setConfirmError('');

    try {

      const result =
        await action();

      const disconnected =
        result?.status ===
        'disconnected';

      if (
        result?.id &&
        !disconnected
      ) {
        apply(
          result,
          preserveDraft
        );
      }

      setCreating(false);

      setConfirm(null);

      showNotice(
        success,
        'success'
      );

      try {

        await read(
          disconnected

            ? undefined

            : result?.id ||
              widget?.id,

          preserveDraft &&
          !disconnected
        );

      } catch (failure) {

        setError(
          'Changes saved, but refreshing failed: ' +
          failure.message
        );
      }

      return true;

    } catch (failure) {

      assignErrors(failure);

      const message =
        failure.message ||
        'Unable to update widget.';

      setError(message);

      setConfirmError(message);

      showNotice(
        message,
        'error'
      );

      if (
        [
          'CHANNEL_409_VERSION',
          'CHANNEL_404',
        ].includes(failure.code)
      ) {

        setConfirm(null);

        try {

          await read(
            widget?.id
          );

          setError(
            'Widget settings changed on the server. Review the latest values before saving again.'
          );

        } catch (refreshError) {

          setError(
            refreshError.message
          );
        }
      }

      return false;

    } finally {

      lock.current = false;

      setBusy(false);
    }
  };

  /* ==========================================
     GLOBAL CONFIRMATION MODAL
     ========================================== */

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

  /* ==========================================
     REAL-TIME WIDGET ENABLE / DISABLE

     Existing widget:
       Send only enabled + expected_version.

     New widget:
       Save as part of the creation form.

     Backend loader broadcasts the status.
     No duplicate frontend status socket.
     ========================================== */

  const toggleWidget = next => {

    if (disabled || lock.current) {
      return;
    }

    if (!active) {

      change(
        'enabled',
        next
      );

      return;
    }

    if (
      next === widget.enabled
    ) {
      return;
    }

    if (
      next &&
      !widget.domains?.length
    ) {

      showNotice(
        'Save a website domain before enabling this widget.',
        'warning'
      );

      return;
    }

    const action = async () => {

      const result =
        await api.update(
          widget.id,

          {
            expected_version:
              getVersion(widget),

            enabled:
              next,
          }
        );

      if (
        result?.id !== widget.id ||

        result.enabled !== next
      ) {

        throw new Error(
          'The backend did not confirm the requested widget status. Refresh to verify its current state.'
        );
      }

      return result;
    };

    if (!next) {

      ask(
        'Disable website widget?',

        'The widget will stop accepting new visitor activity. Connected website tabs will hide it when the backend status update arrives. Existing chat history will remain available.',

        action,

        'Website widget disabled.',

        true
      );

      return;
    }

    run(
      action,

      'Website widget enabled.',

      true
    );
  };

  /* ==========================================
     SAVE WIDGET CONFIGURATION
     ========================================== */

  const save = event => {

    event.preventDefault();

    if (
      disabled ||
      lock.current
    ) {
      return;
    }

    const errors = {};

    let domain = '';

    /* DOMAIN VALIDATION */

    try {

      domain =
        getDomain(form.domains);

    } catch {

      errors.domains =
        'Enter one valid website domain.';
    }

    /* REQUIRED NAME */

    if (!form.name.trim()) {

      errors.name =
        'Widget name is required.';
    }

    /* GREETING VALIDATION */

    if (
      !form.greeting.trim() ||

      form.greeting.length > 300
    ) {

      errors.greeting =
        'Enter a greeting between 1 and 300 characters.';
    }

    /* EXPECTED REPLY TIME */

    if (
      form.expected_reply_time.length > 80
    ) {

      errors.expected_reply_time =
        'Use a maximum of 80 characters.';
    }

    /* BRAND COLOR */

    if (
      !validHex(form.brand_color)
    ) {

      errors.brand_color =
        'Enter a valid HEX color, e.g. #173F32.';
    }

    /* WEBSITE ENABLE VALIDATION */

    if (
      form.enabled &&
      !domain
    ) {

      errors.domains =
        'A website domain is required before enabling the widget.';
    }

    /* SETTINGS VERSION */

    let expectedVersion;

    if (active) {

      try {

        expectedVersion =
          getVersion(widget);

      } catch (failure) {

        showNotice(
          failure.message,
          'error'
        );

        setError(
          failure.message
        );

        return;
      }
    }

    setFieldErrors(errors);

    if (
      Object.keys(errors).length
    ) {

      showNotice(
        'Review the highlighted widget settings.',
        'error'
      );

      return;
    }

    const domains =
      domain
        ? [domain]
        : [];

    /* ==========================================
       SETTINGS PAYLOAD
       ========================================== */

    const settings = {

      greeting:
        form.greeting.trim(),

      expected_reply_time:
        form.expected_reply_time.trim() ||
        null,

      brand_color:
        form.brand_color.toUpperCase(),

      quick_replies:
        form.quick_replies,

      prechat_fields:
        normalizePrechat(
          form.prechat_fields
        ),

      /*
       * Commerce is documented on GET/PATCH.
       * New widgets start with the backend default.
       * Do not send an unsupported value.
       */

      ...(
        active &&

        typeof widget.settings?.commerce_enabled === 'boolean' &&

        typeof form.commerce_enabled === 'boolean'

          ? {
              commerce_enabled:
                form.commerce_enabled,
            }

          : {}
      ),
    };

    const body = {

      name:
        form.name.trim(),

      domains,

      enabled:
        Boolean(
          form.enabled &&
          domain
        ),

      ai_enabled:
        form.ai_enabled,

      settings,
    };

    /* ==========================================
       CREATE NEW WIDGET
       ========================================== */

    if (!active) {

      run(
        () =>
          api.create(body),

        'Website widget created.'
      );

      return;
    }

    /* ==========================================
       PARTIAL PATCH — ONLY CHANGED FIELDS
       ========================================== */

    const patch = {

      expected_version:
        expectedVersion,
    };

    const old =
      fromWidget(widget);

    [
      'name',
      'enabled',
      'ai_enabled',
    ].forEach(key => {

      if (
        body[key] !== old[key]
      ) {

        patch[key] =
          body[key];
      }
    });

    if (
      !same(
        domains,

        old.domains
          ? [old.domains]
          : []
      )
    ) {

      patch.domains =
        domains;
    }

    const changed = {};

    Object.entries(settings)
      .forEach(
        ([key, value]) => {

          if (
            !same(
              value,
              widget.settings?.[key]
            )
          ) {

            changed[key] =
              value;
          }
        }
      );

    if (
      Object.keys(changed).length
    ) {

      patch.settings =
        changed;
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

    /* ==========================================
       CONFIRM IMPACTFUL SETTINGS CHANGES
       ========================================== */

    const removesDomain =
      old.domains &&
      old.domains !== domain;

    const removesReply =
      old.quick_replies.some(
        value =>
          !settings.quick_replies.includes(
            value
          )
      );

    const disablesWidget =
      widget.enabled &&
      !body.enabled;

    const disablesAI =
      widget.ai_enabled &&
      !body.ai_enabled;

    const changesCommerce =

      typeof changed.commerce_enabled === 'boolean' &&

      changed.commerce_enabled !==
        widget.settings?.commerce_enabled;

    const action = async () => {

      const result =
        await api.update(
          widget.id,
          patch
        );

      if (
        result?.id !== widget.id
      ) {

        throw new Error(
          'The server did not return the updated widget. Refresh to verify the saved settings.'
        );
      }

      if (
        changesCommerce &&

        result.settings?.commerce_enabled !==
          changed.commerce_enabled
      ) {

        throw new Error(
          'The server did not confirm the requested commerce setting. Refresh before retrying.'
        );
      }

      return result;
    };

    if (
      removesDomain ||

      removesReply ||

      disablesWidget ||

      disablesAI ||

      changesCommerce
    ) {

      const description = [];

      if (removesDomain) {

        description.push(
          'Website access will change.'
        );
      }

      if (removesReply) {

        description.push(
          'Selected quick replies will be removed.'
        );
      }

      if (disablesWidget) {

        description.push(
          'The widget will be disabled on your website.'
        );
      }

      if (disablesAI) {

        description.push(
          'AI replies will be disabled.'
        );
      }

      if (changesCommerce) {

        description.push(

          changed.commerce_enabled

            ? 'The AI will be allowed to take real orders and book appointments on your website, subject to backend business rules.'

            : 'The AI will return to information-only mode on your website.'
        );
      }

      ask(
        'Confirm widget changes?',

        description.join(' '),

        action,

        'Widget settings saved.'
      );

      return;
    }

    run(
      action,

      'Widget settings saved.'
    );
  };

  /* ==========================================
     CHAT BUBBLE ICON UPLOAD
     ========================================== */

  const upload = async event => {

    const file =
      event.target.files?.[0];

    event.target.value = '';

    if (
      !file ||
      !widget ||
      disabled
    ) {
      return;
    }

    if (
      ![
        'image/png',
        'image/jpeg',
        'image/webp',
      ].includes(file.type) ||

      !file.size ||

      file.size >
        4 * 1024 * 1024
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
      () =>
        api.uploadIcon(
          widget.id,
          file
        ),

      'Chat bubble icon uploaded.',

      true
    );

    setLocalIcon('');
  };

  /* ==========================================
     COPY BACKEND EMBED CODE
     ========================================== */

  const copy = async () => {

    if (!embed?.snippet) {
      return;
    }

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

  /* ==========================================
     QUICK REPLIES
     ========================================== */

  const addReply = () => {

    const value =
      reply.trim();

    if (
      !value ||

      value.length > 40 ||

      form.quick_replies.length >= 5 ||

      form.quick_replies.includes(
        value
      )
    ) {
      return;
    }

    change(
      'quick_replies',

      [
        ...form.quick_replies,

        value,
      ]
    );

    setReply('');
  };

  /* ==========================================
     USE LAST REFUSED WEBSITE DOMAIN
     ========================================== */

  const useRefusedDomain = () => {

    try {

      const domain =
        getDomain(
          widget.install.last_refused_origin
        );

      if (
        !widget.domains.length
      ) {

        run(
          () =>
            api.addDomain(
              widget.id,
              domain
            ),

          'Website domain added.'
        );

        return;
      }

      ask(
        'Replace website domain?',

        'The widget will stop working on the previous website. The new website will be allowed instead.',

        () =>
          api.update(
            widget.id,

            {
              expected_version:
                getVersion(widget),

              domains:
                [domain],
            }
          ),

        'Website domain replaced.'
      );

    } catch (failure) {

      showNotice(
        failure.message,
        'error'
      );
    }
  };

  /* ==========================================
     FIELD-LEVEL ERRORS
     ========================================== */

  const fieldError = key => {

    const entry =
      fieldErrors[key] ||

      Object.entries(fieldErrors)
        .find(
          ([name]) =>
            name.startsWith(
              `${key}.`
            )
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

  /* ==========================================
     DERIVED WIDGET STATE
     ========================================== */

  const hasForm =
    widget ||

    (
      canManage &&

      list.widgets_used <
        list.widget_limit
    );

  const color =
    validHex(form.brand_color)

      ? form.brand_color

      : '#173F32';

  const iconUrl =
    localIcon ||

    (
      active
        ? widget.icon_url
        : ''
    );

  /*
   * For existing widgets, the switch displays
   * the backend-confirmed live status.
   */

  const widgetEnabled =
    active

      ? widget.enabled === true

      : form.enabled === true;

  const commerceSupported =
    active &&

    typeof widget.settings?.commerce_enabled === 'boolean';

  const savedCommerce =
    commerceSupported

      ? widget.settings.commerce_enabled

      : null;

  const commerceChanged =
    commerceSupported &&

    form.commerce_enabled !==
      savedCommerce;

  const enableDisabled =

    disabled ||

    (
      !widgetEnabled &&

      (
        active

          ? !widget.domains?.length

          : !form.domains.trim()
      )
    );

  /* ==========================================
     WEBSITE CHAT PAGE UI
     ========================================== */

  return (
    <main className="wc-page">

      {Notice}

      {/* BACK TO CHANNELS */}

      <button
        type="button"
        className="wc-back"

        onClick={() =>
          navigate(
            '/dashboard/channels'
          )
        }
      >
        <ArrowLeft size={16} />

        Back to channels
      </button>

      {/* PAGE HEADER */}

      <header className="wc-page-header">

        <div>

          <h1>
            Website Chat
          </h1>

          <p>
            Create, personalize and install your
            AI assistant on your business website.
          </p>

        </div>

        <button
          type="button"

          className="wc-outline-button"

          disabled={
            loading || busy
          }

          onClick={() => {

            setCreating(false);

            load(widget?.id);
          }}
        >
          <RefreshCw size={15} />

          Refresh
        </button>

      </header>

      {/* BACKEND ERROR */}

      {error && (

        <div
          className="wc-error"
          role="alert"
        >
          {error}
        </div>

      )}

      {loading ? (

        <div
          className="wc-loading"
          role="status"
        >
          Loading website widgets…
        </div>

      ) : (

        <>

          {/* ====================================
              WIDGET SELECTOR
              ==================================== */}

          <section className="wc-panel wc-widget-selector">

            <div>

              <h2>
                Website widgets
              </h2>

              <p className="wc-help-text">

                {list.widgets_used}

                {' '}of{' '}

                {list.widget_limit}

                {' '}available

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

                  onChange={event => {

                    if (
                      event.target.value
                    ) {

                      setCreating(false);

                      load(
                        event.target.value
                      );
                    }
                  }}
                >

                  <option
                    value=""
                    disabled
                  >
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
                    type="button"

                    className="wc-outline-button"

                    disabled={busy}

                    onClick={() => {

                      setCreating(true);

                      setForm(
                        defaults()
                      );

                      setEmbed(null);

                      setFieldErrors({});

                      setError('');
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

              {/* ==================================
                  LEFT COLUMN
                  ================================== */}

              <div className="wc-left-column">

                {/* REAL-TIME ENABLE / DISABLE */}

                <section className="wc-panel wc-enable-panel">

                  <div className="wc-enable-copy">

                    <h2>
                      Enable website widget
                    </h2>

                    <p>

                      {active

                        ? 'Enable or disable your published widget without requiring visitors to refresh their website.'

                        : 'Create the widget to apply its initial website status.'}

                    </p>

                    {active && (

                      <p>

                        Current saved status:

                        {' '}

                        <strong>
                          {widgetEnabled
                            ? 'Enabled'
                            : 'Disabled'}
                        </strong>

                      </p>

                    )}

                    {active &&

                      widgetEnabled &&

                      !form.domains.trim() && (

                        <p>
                          Saving the empty domain will
                          also disable the widget.
                        </p>

                      )}

                    {fieldError('enabled')}

                  </div>

                  <label className="wc-enable-control">

                    <input
                      type="checkbox"

                      aria-label="Enable website widget"

                      disabled={
                        enableDisabled
                      }

                      checked={
                        widgetEnabled
                      }

                      onChange={event =>
                        toggleWidget(
                          event.target.checked
                        )
                      }
                    />

                    <span

                      className={`wc-state ${
                        widgetEnabled
                          ? 'on'
                          : ''
                      }`}
                    >

                      {widgetEnabled
                        ? 'On'
                        : 'Off'}

                    </span>

                  </label>

                </section>

                {active && (

                  <>

                    {/* ==============================
                        CHAT BUBBLE ICON
                        ============================== */}

                    <section className="wc-panel">

                      <h2>
                        Chat bubble icon
                      </h2>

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

                          disabled={disabled}

                          onChange={upload}
                        />

                        <button
                          type="button"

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
                            type="button"

                            className="wc-danger-button"

                            disabled={disabled}

                            onClick={() =>
                              ask(

                                'Remove chat bubble icon?',

                                'The default Bellbee icon will be restored.',

                                () =>
                                  api.removeIcon(
                                    widget.id
                                  ),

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

                    {/* ==============================
                        INSTALLATION STATUS
                        ============================== */}

                    <section className="wc-panel">

                      <h2>
                        Installation status
                      </h2>

                      <p className="wc-help-text">

                        {
                          installText[
                            widget.install?.state
                          ] ||

                          'Status unavailable.'
                        }

                      </p>

                      {widget.install?.last_seen_at && (

                        <p className="wc-help-text">

                          Last seen:

                          {' '}

                          {
                            new Date(
                              widget.install.last_seen_at
                            ).toLocaleString()
                          }

                        </p>

                      )}

                      {widget.install?.state === 'error' &&

                        widget.install.last_refused_origin && (

                          <div className="wc-warning">

                            <p>

                              Refused website:

                              {' '}

                              {
                                widget.install.last_refused_origin
                              }

                            </p>

                            <button
                              type="button"

                              className="wc-outline-button"

                              disabled={disabled}

                              onClick={
                                useRefusedDomain
                              }
                            >
                              Use this domain
                            </button>

                          </div>

                        )}

                      {/* BACKEND EMBED CODE */}

                      <h3>
                        Your embed code
                      </h3>

                      <p className="wc-help-text">
                        Copy this snippet to install
                        the widget on your allowed website.
                      </p>

                      <div className="wc-snippet-row">

                        <code className="wc-snippet-code">

                          {
                            embed?.snippet ||

                            'Embed code unavailable'
                          }

                        </code>

                        <button
                          type="button"

                          className="wc-outline-button"

                          disabled={
                            busy ||
                            !embed?.snippet
                          }

                          onClick={copy}
                        >
                          <Copy size={15} />

                          Copy
                        </button>

                      </div>

                      {/* CSP GUIDANCE FROM BACKEND */}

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

                          <p>
                            For real-time widget status,
                            your website's connect-src
                            policy must also permit the
                            backend status WebSocket.
                            Follow the current backend
                            installation instructions.
                          </p>

                        </details>

                      )}

                      {/* KEY ROTATION */}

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
                          type="button"

                          className="wc-danger-button"

                          disabled={disabled}

                          onClick={() =>
                            ask(

                              'Rotate widget key?',

                              'The existing embed code will stop working immediately. You must install the new code on your website.',

                              () =>
                                api.rotate(
                                  widget.id
                                ),

                              'Widget key rotated. Copy the new embed code.',

                              true
                            )
                          }
                        >
                          Rotate key
                        </button>

                      </div>

                    </section>

                    {/* ==============================
                        INSTALLATION GUIDE
                        ============================== */}

                    <section className="wc-panel wc-install-panel">

                      <h2>
                        Installation guide
                      </h2>

                      <p className="wc-help-text">

                        Select your website platform
                        and follow the steps below.

                      </p>

                      <div className="wc-platform-tabs">

                        {Object.keys(guides)
                          .map(value => (

                            <button
                              type="button"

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

                        <h3>
                          Install on {platform}
                        </h3>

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

                          (
                            embed.public_key ||
                            widget.public_key
                          ) && (

                            <pre>

                              {`import Script from 'next/script';

<Script
  src="${embed.loader_url}"
  data-bellbee-widget="${embed.public_key || widget.public_key}"
  strategy="afterInteractive"
/>`}

                            </pre>

                          )}

                      </div>

                      <div className="wc-guide-actions">

                        <button
                          type="button"

                          className="wc-primary-button"

                          disabled={
                            !embed?.snippet
                          }

                          onClick={copy}
                        >
                          <Copy size={15} />

                          Copy embed code
                        </button>

                        <button
                          type="button"

                          className="wc-outline-button"

                          onClick={() =>
                            navigate(
                              '/dashboard/support'
                            )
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
                        </p>

                        <p>
                          Normal enable and disable
                          actions do not require replacing
                          the installed snippet.
                          Key rotation requires installing
                          the newly generated snippet.
                        </p>

                      </details>

                    </section>

                    {/* ==============================
                        CONNECTED WEBSITE
                        ============================== */}

                    <section className="wc-panel">

                      <h2>
                        Connected website
                      </h2>

                      {widget.domains?.length ? (

                        widget.domains.map(domain => (

                          <div

                            className="wc-quick-reply-row"

                            key={domain.id}
                          >

                            <span>
                              {domain.hostname}
                            </span>

                            {canManage && (

                              <button
                                type="button"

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
                                                getVersion(widget),

                                              enabled:
                                                false,

                                              domains:
                                                [],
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

                    {/* ==============================
                        SHARED WEBSITE INBOX
                        ============================== */}

                    <section className="wc-panel">

                      <h2>
                        Conversations
                      </h2>

                      <p className="wc-help-text">
                        Open this widget’s conversations
                        in your shared inbox.
                      </p>

                      <button
                        type="button"

                        className="wc-outline-button"

                        disabled={
                          !widget.endpoint_id
                        }

                        onClick={() =>
                          navigate(

                            `/dashboard/chats?endpoint_id=${encodeURIComponent(
                              widget.endpoint_id
                            )}`
                          )
                        }
                      >
                        <MessageCircle size={16} />

                        Open website inbox
                      </button>

                    </section>

                    {/* ==============================
                        DISCONNECT WIDGET
                        ============================== */}

                    {canManage && (

                      <section className="wc-panel">

                        <h2>
                          Danger zone
                        </h2>

                        <button
                          type="button"

                          className="wc-danger-button"

                          disabled={busy}

                          onClick={() =>
                            ask(

                              'Disconnect website widget?',

                              'The current widget will permanently stop working. Existing conversations will remain available in your inbox.',

                              () =>
                                api.disconnect(
                                  widget.id,

                                  getVersion(widget)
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

              {/* ==================================
                  RIGHT COLUMN
                  ================================== */}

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

                    {/* WIDGET NAME */}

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

                        aria-invalid={
                          Boolean(
                            fieldErrors.name
                          )
                        }

                        onChange={event =>
                          change(
                            'name',

                            event.target.value
                          )
                        }
                      />

                      <small>
                        Internal name for your dashboard.
                      </small>

                      {fieldError('name')}

                    </div>

                    {/* WEBSITE DOMAIN */}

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

                        aria-invalid={
                          Boolean(
                            fieldErrors.domains
                          )
                        }

                        onChange={event =>
                          change(
                            'domains',

                            event.target.value
                          )
                        }
                      />

                      <small>
                        One domain only. Required before
                        the widget can go live.
                      </small>

                      {fieldError('domains')}

                    </div>

                    {/* GREETING MESSAGE */}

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

                        aria-invalid={
                          Boolean(
                            fieldErrors.greeting
                          )
                        }

                        onChange={event =>
                          change(
                            'greeting',

                            event.target.value
                          )
                        }
                      />

                      <small>

                        {form.greeting.length}/300

                      </small>

                      {fieldError('greeting')}

                    </div>

                    {/* EXPECTED REPLY TIME */}

                    <div className="wc-form-field">

                      <label htmlFor="wc-time">

                        Expected reply time

                      </label>

                      <input

                        id="wc-time"

                        maxLength={80}

                        value={
                          form.expected_reply_time
                        }

                        placeholder="Usually replies in minutes"

                        onChange={event =>
                          change(
                            'expected_reply_time',

                            event.target.value
                          )
                        }
                      />

                      <small>
                        Leave blank to hide.
                      </small>

                      {fieldError('expected_reply_time')}

                    </div>

                    {/* BRAND COLOR */}

                    <div className="wc-form-field">

                      <label htmlFor="wc-color">

                        Brand color

                      </label>

                      <div className="wc-color-controls">

                        <input

                          id="wc-color"

                          type="color"

                          value={color}

                          onChange={event =>
                            change(
                              'brand_color',

                              event.target.value.toUpperCase()
                            )
                          }
                        />

                        <input

                          type="text"

                          aria-label="HEX brand color"

                          maxLength={7}

                          value={form.brand_color}

                          placeholder="#173F32"

                          onChange={event =>
                            change(
                              'brand_color',

                              event.target.value.toUpperCase()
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

                    {/* ==============================
                        PRE-CHAT FORM CONFIGURATION
                        ============================== */}

                    <div className="wc-prechat-settings">

                      <h3>
                        Pre-chat form
                      </h3>

                      <p>
                        Choose the information visitors
                        provide before starting a chat.
                      </p>

                      {CONTACT_FIELDS.map(field => (

                        <label

                          className="wc-prechat-setting"

                          key={field.key}
                        >

                          <span>
                            {field.label}
                          </span>

                          <select

                            value={
                              form.prechat_fields[
                                field.key
                              ]
                            }

                            onChange={event =>
                              change(
                                'prechat_fields',

                                {
                                  ...form.prechat_fields,

                                  [field.key]:
                                    event.target.value,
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

                    {/* ==============================
                        EXISTING AI ENABLE SETTING
                        ============================== */}

                    <label className="wc-ai-toggle">

                      <input

                        type="checkbox"

                        checked={
                          form.ai_enabled
                        }

                        onChange={event =>
                          change(
                            'ai_enabled',

                            event.target.checked
                          )
                        }
                      />

                      <span>

                        Let the AI answer

                        <small>
                          When disabled, the AI will
                          stop automatically replying
                          to website visitors.
                        </small>

                      </span>

                    </label>

                    {fieldError('ai_enabled')}

                    {/* ==============================
                        NEW AI COMMERCE CONFIGURATION
                        ============================== */}

                    <div className="wc-prechat-settings">

                      <h3>
                        AI commerce
                      </h3>

                      <p>
                        Control whether your website AI
                        provides information only or
                        also handles customer transactions.
                      </p>

                      <label className="wc-ai-toggle">

                        <input

                          type="checkbox"

                          checked={
                            form.commerce_enabled === true
                          }

                          disabled={
                            disabled ||

                            !commerceSupported ||

                            !form.ai_enabled
                          }

                          onChange={event =>
                            change(
                              'commerce_enabled',

                              event.target.checked
                            )
                          }
                        />

                        <span>

                          Enable AI Commerce

                          <small>
                            Allow the AI to take orders,
                            book appointments, look up
                            existing orders and bookings,
                            and record customer change
                            requests for your team.
                          </small>

                        </span>

                      </label>

                      {/* SAVED BACKEND STATE */}

                      {commerceSupported && (

                        <p className="wc-help-text">

                          Saved commerce mode:

                          {' '}

                          <strong>

                            {savedCommerce

                              ? 'Enabled'

                              : 'Information only'}

                          </strong>

                        </p>

                      )}

                      {/* UNSAVED DRAFT INDICATOR */}

                      {commerceChanged && (

                        <div className="wc-warning">

                          <strong>
                            Unsaved commerce changes
                          </strong>

                          <p>
                            Click Save settings to apply
                            the selected commerce mode.
                          </p>

                        </div>

                      )}

                      {/* CREATE FIRST */}

                      {!active && (

                        <p className="wc-help-text">

                          Create the website widget first
                          to configure its commerce mode.

                        </p>

                      )}

                      {/* BACKEND FIELD NOT AVAILABLE */}

                      {active && !commerceSupported && (

                        <div className="wc-warning">

                          <p>
                            The backend has not returned
                            a supported commerce setting.
                            Refresh after the backend
                            update is available.
                          </p>

                        </div>

                      )}

                      {/* CURRENT DRAFT MODE */}

                      {commerceSupported && (

                        <div className="wc-warning">

                          <strong>

                            {!form.ai_enabled

                              ? 'AI replies disabled'

                              : form.commerce_enabled

                                ? 'Information and commerce'

                                : 'Information-only mode'}

                          </strong>

                          {!form.ai_enabled ? (

                            <p>
                              Commerce tools cannot be
                              used by the AI while AI
                              replies are disabled.
                              The saved commerce preference
                              is preserved.
                            </p>

                          ) : form.commerce_enabled ? (

                            <>

                              <p>
                                The AI can provide business
                                information and help
                                customers place real orders
                                or book appointments.
                              </p>

                              <p>
                                Product pricing, stock,
                                booking availability and
                                customer verification are
                                enforced by the backend.
                              </p>

                              <p>
                                Cancellation and reschedule
                                requests require review
                                through Change Requests.
                              </p>

                            </>

                          ) : (

                            <p>
                              The AI answers questions
                              about products, services,
                              prices, business hours,
                              locations and knowledge,
                              without taking orders or
                              booking appointments.
                            </p>

                          )}

                        </div>

                      )}

                      {fieldError('commerce_enabled')}

                    </div>

                    {/* ==============================
                        QUICK REPLIES
                        ============================== */}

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

                            <span>
                              {value}
                            </span>

                            <button
                              type="button"

                              aria-label={`Remove ${value}`}

                              onClick={() =>
                                change(

                                  'quick_replies',

                                  form.quick_replies.filter(
                                    (_, i) =>
                                      i !== index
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

                          onChange={event =>
                            setReply(
                              event.target.value
                            )
                          }

                          onKeyDown={event => {

                            if (
                              event.key === 'Enter'
                            ) {

                              event.preventDefault();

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

                    {/* ==============================
                        SAVE SETTINGS
                        ============================== */}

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

                {/* ================================
                    EXISTING WIDGET LIVE PREVIEW
                    ================================ */}

                <WebsiteWidgetPreview

                  settings={form}

                  iconUrl={iconUrl}
                />

                {/* COMMERCE PREVIEW EXPLANATION */}

                {commerceSupported && (

                  <section className="wc-panel">

                    <h3>
                      Website AI mode
                    </h3>

                    <p className="wc-help-text">

                      {!form.ai_enabled

                        ? 'AI replies are disabled in the current configuration.'

                        : form.commerce_enabled

                          ? 'Information and commerce mode selected.'

                          : 'Information-only mode selected.'}

                    </p>

                    <p className="wc-help-text">
                      To test actual AI responses,
                      product cards and simulated
                      transactions, open Test AI
                      and select Website Chat.
                    </p>

                    <button
                      type="button"

                      className="wc-outline-button"

                      onClick={() =>
                        navigate(
                          '/dashboard/brain?tab=test-ai'
                        )
                      }
                    >
                      <MessageCircle size={15} />

                      Open Test AI
                    </button>

                  </section>

                )}

              </aside>

            </div>

          )}

        </>

      )}

      {/* ==========================================
          GLOBAL CONFIRMATION MODAL
          ========================================== */}

      {confirm && (

        <Modal

          title={confirm.title}

          description={
            confirm.description
          }

          error={confirmError}

          onClose={() => {

            if (!busy) {

              setConfirm(null);
            }
          }}

          footer={

            <>

              <button
                type="button"

                className="wc-outline-button"

                disabled={busy}

                onClick={() =>
                  setConfirm(null)
                }
              >
                Cancel
              </button>

              <button
                type="button"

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