import {
  getCurrentUser,
  getCurrentWorkspace,
  clearStoredSession,
} from '../../../services/apiClient';

import {
  identityApi,
  canChangePassword,
  errorText,
} from '../../../services/profileIdentity.api';

import { useAuth } from '../../../context/AuthContext';
import DeletionReauthNotice from '../../../components/shared/DeletionReauthNotice';

import {
  PageHeader,
  Modal,
  useNotice,
} from '../../../components/dashboard/common/DashboardUI';

import {
  ImagePlus,
  Laptop,
  Bell,
  ArrowRight,
} from 'lucide-react';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import { useNavigate } from 'react-router-dom';

import './ProfilePage.css';

const initialBusiness = {
  businessName: '',
  businessType: 'hybrid',
  address1: '',
  address2: '',
  city: '',
  state: '',
  postalCode: '',
  country: '',
  timezone: '',
  billingCurrency: '',
  storefrontCurrency: '',
};

function splitName(person) {
  const first =
    person?.first_name ||
    person?.given_name ||
    '';

  const last =
    person?.last_name ||
    person?.family_name ||
    '';

  if (first || last) {
    return {
      firstName: first,
      lastName: last,
    };
  }

  const words = String(
    person?.full_name ||
    person?.name ||
    ''
  ).trim().split(/\s+/).filter(Boolean);

  return {
    firstName: words.shift() || '',
    lastName: words.join(' '),
  };
}

function normaliseBusiness(value, workspace) {
  const source =
    value?.business_profile ||
    value?.business ||
    value?.profile ||
    value ||
    {};

  return {
    businessName:
      source.business_name ||
      source.name ||
      workspace?.name ||
      '',

    businessType:
      source.business_type || 'hybrid',

    address1:
      source.address_line_1 ||
      source.address1 ||
      '',

    address2:
      source.address_line_2 ||
      source.address2 ||
      '',

    city: source.city || '',
    state: source.state || '',

    postalCode:
      source.postal_code ||
      source.postalCode ||
      '',

    country:
      source.country ||
      workspace?.country ||
      '',

    timezone: source.timezone || '',

    billingCurrency:
      source.billing_currency || '',

    storefrontCurrency:
      source.storefront_currency || '',
  };
}

function optionList(value, type) {
  if (!Array.isArray(value)) return [];

  return value.map(item => {
    if (typeof item === 'string') {
      return {
        value: item,
        label: item,
      };
    }

    const code =
      type === 'countries'
        ? item?.code ??
          item?.iso2 ??
          item?.iso_code ??
          item?.country_code ??
          item?.value
        : item?.value ??
          item?.code ??
          item?.id ??
          item?.timezone ??
          item?.name;

    return {
      value: code,
      label: item?.label ?? item?.name ?? code,
      dial: item?.dial_code ?? item?.calling_code,
    };
  }).filter(
    item =>
      typeof item.value === 'string' &&
      item.value
  );
}

function Options({ items, current }) {
  return (
    <>
      <option value="">Select…</option>

      {current &&
        !items.some(item => item.value === current) && (
          <option value={current}>
            {current}
          </option>
        )}

      {items.map(item => (
        <option
          key={item.value}
          value={item.value}
        >
          {item.label}
        </option>
      ))}
    </>
  );
}

function Field({
  label,
  hint,
  error,
  children,
  full = false,
}) {
  return (
    <label
      className={`dp-profile-field ${
        full ? 'full' : ''
      }`}
    >
      <span className="dp-profile-field-label">
        {label}
      </span>

      {children}

      {hint && <small>{hint}</small>}

      {error && (
        <small
          className="dp-modal-error"
          role="alert"
        >
          {error}
        </small>
      )}
    </label>
  );
}

export default function ProfilePage() {
  const navigate = useNavigate();

  const { user, syncUser } = useAuth();

  const { showNotice, Notice } =
    useNotice();

  const photoInputRef = useRef(null);

  const [account, setAccount] = useState({
    firstName: '',
    lastName: '',
    email: '',
    mobile: '',
  });

  const [business, setBusiness] =
    useState(initialBusiness);

  const [avatar, setAvatar] =
    useState('');

  const [options, setOptions] =
    useState({});

  const [workspaceRole, setWorkspaceRole] =
    useState(null);

  const [ready, setReady] = useState({
    account: false,
    business: false,
    devices: false,
  });

  const [profileFields, setProfileFields] =
    useState({});

  const [passwordFields, setPasswordFields] =
    useState({});

  const actionLocks = useRef(new Set());

  const [deletion, setDeletion] =
    useState(null);

  const [deletionLoaded, setDeletionLoaded] =
    useState(false);

  const [deletionReauth, setDeletionReauth] =
    useState(false);

  const [phoneOpen, setPhoneOpen] =
    useState(false);

  const [dial, setDial] = useState('');
  const [newPhone, setNewPhone] = useState('');

  const [challenge, setChallenge] =
    useState(null);

  const [otp, setOtp] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [actionError, setActionError] = useState({});

  const [confirmation, setConfirmation] =
    useState(null);

  const eligiblePassword =
    canChangePassword(user);

  const countries =
    optionList(options.countries, 'countries');

  const activeDeletion =
    deletion &&
    !['rejected', 'failed'].includes(
      deletion.status
    );

  const isBusinessEditor =
    ['owner', 'admin'].includes(
      workspaceRole || user?.role
    );

  const isOwner =
    (workspaceRole || user?.role) === 'owner';

  const accountId = user?.id;

  const [isLoading, setIsLoading] =
    useState(true);

  const [loadError, setLoadError] =
    useState('');

  const [saving, setSaving] = useState({
    profile: false,
    password: false,
    devices: false,
    deletion: false,
    avatar: false,
    phone: false,
  });

  const [passwordOpen, setPasswordOpen] =
    useState(false);

  const [password, setPassword] = useState({
    current: '',
    next: '',
    confirm: '',
  });

  const [devices, setDevices] =
    useState([]);

  const [deleteOpen, setDeleteOpen] =
    useState(false);

  const [deleteEmail, setDeleteEmail] =
    useState('');

  const [deleteReason, setDeleteReason] =
    useState('');

  const [deleteConfirmOpen, setDeleteConfirmOpen] =
    useState(false);

  const [deleteError, setDeleteError] =
    useState('');

  const deletionLock = useRef(false);

  useEffect(() => {
    const url = new URL(window.location.href);

    if (url.searchParams.has('verification_token')) {
      url.searchParams.delete('verification_token');
      url.searchParams.delete('request_id');

      window.history.replaceState(
        window.history.state,
        '',
        url.pathname + url.search + url.hash
      );
    }
  }, []);

  const loadProfile = useCallback(async () => {
    setIsLoading(true);
    setLoadError('');

    const results = await Promise.allSettled([
      getCurrentUser(),
      getCurrentWorkspace(),
      identityApi.getBusiness(),
      identityApi.getSessions(),
      identityApi.getOptions(),
      identityApi.getDeletion(),
    ]);

    const [u, w, b, d, o, del] = results;

    const labels = [
      'Account',
      'Workspace',
      'Business',
      'Devices',
      'Options',
      'Deletion status',
    ];

    const failures = results
      .map((result, index) =>
        result.status === 'rejected'
          ? `${labels[index]}: ${errorText(result.reason)}`
          : ''
      )
      .filter(Boolean);

    if (u.status === 'fulfilled' && u.value) {
      const person = u.value;

      setAccount({
        ...splitName(person),
        email: person.email || '',
        mobile: person.phone || '',
      });

      setAvatar(person.avatar_url || '');
    }

    if (w.status === 'fulfilled') {
      setWorkspaceRole(
        w.value?.my_role ||
        w.value?.workspace?.my_role ||
        null
      );
    }

    if (b.status === 'fulfilled' && b.value) {
      setBusiness(
        normaliseBusiness(
          b.value,
          w.status === 'fulfilled'
            ? w.value
            : null
        )
      );
    }

    if (d.status === 'fulfilled') {
      const value = d.value;

      const rows = Array.isArray(value)
        ? value
        : value?.sessions ??
          value?.devices ??
          value?.items;

      if (Array.isArray(rows)) {
        setDevices(rows);
      } else {
        failures.push('Unexpected sessions response.');
      }
    }

    if (o.status === 'fulfilled') {
      setOptions(
        o.value?.options ??
        o.value ??
        {}
      );
    }

    setReady({
      account:
        u.status === 'fulfilled' &&
        Boolean(u.value?.id),

      business:
        b.status === 'fulfilled' &&
        Boolean(b.value),

      devices:
        d.status === 'fulfilled' &&
        Array.isArray(
          Array.isArray(d.value)
            ? d.value
            : d.value?.sessions ??
              d.value?.devices ??
              d.value?.items
        ),
    });

    if (del.status === 'fulfilled') {
      setDeletion(
        del.value?.request ??
        del.value
      );

      setDeletionLoaded(true);
    }

    setLoadError(failures.join(' '));
    setIsLoading(false);
  }, []);

  useEffect(() => {
    if (accountId) {
      loadProfile();
    }
  }, [accountId, loadProfile]);

  useEffect(() => {
    setAvatar(user?.avatar_url || '');
  }, [user?.avatar_url]);

  useEffect(() => {
    if (!phoneOpen || cooldown <= 0) {
      return undefined;
    }

    const timer = setTimeout(
      () =>
        setCooldown(value =>
          Math.max(0, value - 1)
        ),
      1000
    );

    return () => clearTimeout(timer);
  }, [phoneOpen, cooldown]);

  useEffect(() => {
    if (
      !activeDeletion ||
      ![
        'pending_verification',
        'pending_review',
        'approved',
        'processing',
      ].includes(deletion?.status)
    ) {
      return undefined;
    }

    const timer = setInterval(async () => {
      if (
        document.visibilityState !== 'visible'
      ) return;

      try {
        const value =
          await identityApi.getDeletion();

        setDeletion(
          value?.request ?? value
        );
      } catch (error) {
        setActionError(old => ({
          ...old,
          deletion: errorText(error),
        }));
      }
    }, 30000);

    return () => clearInterval(timer);
  }, [activeDeletion, deletion?.status]);

  const updateAccount = (key, value) =>
    setAccount(old => ({
      ...old,
      [key]: value,
    }));

  const updateBusiness = (key, value) =>
    setBusiness(old => ({
      ...old,
      [key]: value,
    }));

  const updatePassword = (key, value) =>
    setPassword(old => ({
      ...old,
      [key]: value,
    }));

  const run = async (key, work) => {
    if (actionLocks.current.has(key)) {
      return;
    }

    actionLocks.current.add(key);

    setSaving(old => ({
      ...old,
      [key]: true,
    }));

    setActionError(old => ({
      ...old,
      [key]: '',
    }));

    try {
      await work();
    } catch (error) {
      const message = errorText(error);

      const fields = Object.fromEntries(
        (
          Array.isArray(error.errors)
            ? error.errors
            : []
        ).map(item => [
          item.field,
          item.message,
        ])
      );

      if (key === 'profile') {
        setProfileFields(fields);
      }

      if (key === 'password') {
        setPasswordFields(fields);
      }

      setActionError(old => ({
        ...old,
        [key]: message,
      }));

      showNotice(message, 'error');
    } finally {
      actionLocks.current.delete(key);

      setSaving(old => ({
        ...old,
        [key]: false,
      }));
    }
  };

  const ask = (
    key,
    title,
    description,
    work
  ) => {
    setConfirmation({
      key,
      title,
      description,
      work,
    });
  };

  const uploadPhoto = event => {
    const file = event.target.files?.[0];

    event.target.value = '';

    if (!file) return;

    run('avatar', async () => {
      await identityApi.uploadAvatar(file);

      const fresh = await syncUser();

      setAvatar(fresh.avatar_url || '');

      showNotice(
        'Profile picture saved.',
        'success'
      );
    });
  };

  const removePhoto = () =>
    ask(
      'avatar',
      'Remove profile picture?',
      'Your custom photo will be removed. Your default or Google profile picture will be used instead.',
      async () => {
        await identityApi.removeAvatar();

        const fresh = await syncUser();

        setAvatar(fresh.avatar_url || '');

        showNotice(
          'Custom profile picture removed.',
          'success'
        );
      }
    );

  const saveProfile = event => {
    event.preventDefault();

    setProfileFields({});

    if (!ready.account) return;

    run('profile', async () => {
      await identityApi.saveName(
        account.firstName.trim(),
        account.lastName.trim()
      );

      await syncUser();

      if (isBusinessEditor && ready.business) {
        try {
          await identityApi.saveBusiness({
            business_name:
              business.businessName.trim(),

            business_type:
              business.businessType,

            address_line_1:
              business.address1.trim(),

            address_line_2:
              business.address2.trim(),

            city: business.city.trim(),

            state: business.state.trim(),

            postal_code:
              business.postalCode.trim(),

            country: business.country,

            timezone: business.timezone,

            storefront_currency:
              business.storefrontCurrency,
          });
        } catch (error) {
          const wrapped = new Error(
            `Account name saved; business update failed: ${errorText(error)}`
          );

          wrapped.errors = error.errors;

          throw wrapped;
        }
      }

      showNotice(
        isBusinessEditor && ready.business
          ? 'Account and business changes saved.'
          : 'Account name saved.',
        'success'
      );

      await loadProfile();
    });
  };

  const changePassword = event => {
    event.preventDefault();

    if (!eligiblePassword) return;

    setPasswordFields({});

    if (
      password.next.length < 8 ||
      password.next !== password.confirm
    ) {
      setActionError(old => ({
        ...old,
        password:
          'Use at least 8 characters and match the confirmation.',
      }));

      return;
    }

    ask(
      'password',
      'Change your password?',
      'Updating your password will sign out all active devices, including this one.',
      async () => {
        await identityApi.changePassword(
          password.current,
          password.next
        );

        showNotice(
          'Password changed. Sign in again.',
          'success'
        );

        clearStoredSession();
      }
    );
  };

  const signOutDevices = () =>
    ask(
      'devices',
      'Sign out everywhere?',
      'All active sessions will be revoked, including this device.',
      async () => {
        await identityApi.revokeAll();

        showNotice(
          'All sessions revoked.',
          'success'
        );

        clearStoredSession();
      }
    );

  const sendPhoneOtp = () => {
    const local = newPhone
      .trim()
      .replace(/[\s()-]/g, '');

    const phone = countries.some(c => c.dial)
      ? `${dial}${local}`
      : local;

    if (!/^\+[1-9]\d{6,14}$/.test(phone)) {
      setPhoneError(
        'Enter a valid international phone number, including the country code.'
      );

      return;
    }

    setPhoneError('');

    run('phone', async () => {
      const value =
        await identityApi.requestPhone(phone);

      const id =
        value?.challenge_id ??
        value?.challenge?.id;

      if (!id) {
        throw new Error(
          'The server did not return a challenge ID.'
        );
      }

      setChallenge({ id, phone });
      setOtp('');
      setCooldown(60);

      showNotice(
        'Verification code requested.',
        'success'
      );
    });
  };

  const verifyPhoneOtp = () => {
    if (
      !challenge ||
      !/^\d{6}$/.test(otp)
    ) {
      setPhoneError(
        'Enter the six-digit verification code.'
      );

      return;
    }

    setPhoneError('');

    run('phone', async () => {
      await identityApi.verifyPhone(
        challenge.id,
        otp
      );

      const fresh = await syncUser();

      setAccount(old => ({
        ...old,
        mobile: fresh.phone || '',
      }));

      setPhoneOpen(false);
      setChallenge(null);
      setOtp('');

      showNotice(
        'Phone number verified.',
        'success'
      );
    });
  };

  const validateDeletion = () => {
    const email =
      deleteEmail.trim().toLowerCase();

    const reason =
      deleteReason.trim();

    if (
      !email ||
      !account.email ||
      email !== account.email.trim().toLowerCase()
    ) {
      setDeleteError(
        'Enter the email address of your signed-in account.'
      );

      return false;
    }

    if (!reason || reason.length > 1500) {
      setDeleteError(
        'Enter a deletion reason (1–1500 characters).'
      );

      return false;
    }

    if (!deletionLoaded || activeDeletion) {
      setDeleteError(
        'Check the current deletion request before submitting another.'
      );

      return false;
    }

    setDeleteError('');

    return true;
  };

  const requestDeletion = event => {
    event.preventDefault();

    if (
      !deletionLock.current &&
      validateDeletion()
    ) {
      setDeletionReauth(false);
      setDeleteConfirmOpen(true);
    }
  };

  const confirmDeletion = async () => {
    if (
      !deleteConfirmOpen ||
      deletionLock.current ||
      !validateDeletion()
    ) return;

    deletionLock.current = true;

    setSaving(old => ({
      ...old,
      deletion: true,
    }));

    try {
      const result =
        await identityApi.requestDeletion({
          confirmation: 'DELETE',

          email:
            deleteEmail.trim().toLowerCase(),

          reason:
            deleteReason.trim(),
        });

      const accepted =
        result?.request ?? result;

      if (
        !accepted?.id ||
        accepted.status !== 'pending_review'
      ) {
        setDeletionLoaded(false);

        const current =
          await identityApi
            .getDeletion()
            .catch(() => undefined);

        if (current !== undefined) {
          setDeletion(
            current?.request ?? current
          );

          setDeletionLoaded(true);
        } else if (accepted?.id) {
          setDeletion(accepted);
          setDeletionLoaded(true);
        }

        throw new Error(
          'The server did not return the new pending-review response. Check the request status before trying again.'
        );
      }

      setDeletion(accepted);
      setDeletionLoaded(true);

      setDeleteConfirmOpen(false);
      setDeleteOpen(false);

      setDeleteEmail('');
      setDeleteReason('');
      setDeletionReauth(false);

      showNotice(
        'Deletion request submitted for admin review.',
        'success'
      );
    } catch (error) {
      setDeletionReauth(
        error.code === 'AUTH_401_REAUTH_REQUIRED'
      );

      setDeleteError(errorText(error));

      if (
        error.code === 'DELETION_409_DUPLICATE'
      ) {
        setDeletionLoaded(false);

        try {
          const current =
            await identityApi.getDeletion();

          setDeletion(
            current?.request ?? current
          );

          setDeletionLoaded(true);

          setDeleteConfirmOpen(false);
          setDeleteOpen(false);
        } catch {
          // Keep submission blocked until refreshed.
        }
      }

      showNotice(
        errorText(error),
        'error'
      );
    } finally {
      deletionLock.current = false;

      setSaving(old => ({
        ...old,
        deletion: false,
      }));
    }
  };

  const sortedDevices = [...devices].sort(
    (a, b) =>
      Number(Boolean(b.is_current)) -
      Number(Boolean(a.is_current))
  );

  const currentSession =
    sortedDevices.find(
      device => device.is_current
    );

  const otherDevices =
    sortedDevices.filter(
      device => device !== currentSession
    );

  const errorFor = key =>
    actionError[key] && (
      <p
        className="dp-modal-error"
        role="alert"
      >
        {actionError[key]}
      </p>
    );

  const initials = (
    account.firstName ||
    user?.first_name ||
    user?.name ||
    'U'
  ).charAt(0).toUpperCase();

  const businessInputs = [
    {
      key: 'businessName',
      field: 'business_name',
      label: 'Business Name',
      full: true,
      required: true,
    },
    {
      key: 'address1',
      field: 'address_line_1',
      label: 'Address Line 1',
      full: true,
      autoComplete: 'address-line1',
    },
    {
      key: 'address2',
      field: 'address_line_2',
      label: 'Address Line 2',
      full: true,
      autoComplete: 'address-line2',
    },
    {
      key: 'city',
      field: 'city',
      label: 'City',
      autoComplete: 'address-level2',
    },
    {
      key: 'state',
      field: 'state',
      label: 'State',
      autoComplete: 'address-level1',
    },
    {
      key: 'postalCode',
      field: 'postal_code',
      label: 'Postal Code',
      autoComplete: 'postal-code',
    },
  ];

  const businessInput = item => (
    <Field
      key={item.key}
      label={item.label}
      full={item.full}
      error={profileFields[item.field]}
    >
      <input
        value={business[item.key]}
        autoComplete={item.autoComplete}
        required={item.required}
        onChange={event =>
          updateBusiness(
            item.key,
            event.target.value
          )
        }
      />
    </Field>
  );

  return (
    <div className="dp-profile-page">
      <PageHeader
        title="Profile"
        description="Manage your account and business details."
      />

      {Notice}

      {loadError && (
        <div
          className="dp-inline-notice dp-api-error"
          role="status"
        >
          {loadError}

          {' '}

          <button
            type="button"
            className="dp-profile-text-action"
            onClick={loadProfile}
          >
            Retry loading
          </button>
        </div>
      )}

      {isLoading && (
        <p className="dp-profile-loading">
          Loading your profile…
        </p>
      )}

      <div className="dp-profile-column">
        {/* ACCOUNT + BUSINESS */}

        <form
          className="dp-profile-card"
          onSubmit={saveProfile}
        >
          <h2 className="dp-profile-section-title">
            Account
          </h2>

          <div className="dp-profile-fields">
            <Field
              label="First Name"
              error={profileFields.first_name}
            >
              <input
                value={account.firstName}
                autoComplete="given-name"
                required
                onChange={event =>
                  updateAccount(
                    'firstName',
                    event.target.value
                  )
                }
              />
            </Field>

            <Field
              label="Last Name"
              error={profileFields.last_name}
            >
              <input
                value={account.lastName}
                autoComplete="family-name"
                required
                onChange={event =>
                  updateAccount(
                    'lastName',
                    event.target.value
                  )
                }
              />
            </Field>

            <Field
              full
              label="Email"
              hint="Email cannot be changed."
            >
              <input
                type="email"
                value={account.email}
                readOnly
                disabled
                autoComplete="email"
              />
            </Field>

            <Field
              full
              label="Your mobile number"
              hint="Your own number, so Bellbee can reach you. It is not shown to your customers."
            >
              <input
                type="tel"
                value={account.mobile}
                readOnly
                autoComplete="tel"
                placeholder="+923001234567"
              />
            </Field>

            <div className="dp-profile-photo-field">
              <button
                type="button"
                className="dp-secondary-button"
                onClick={() => {
                  setPhoneOpen(true);
                  setChallenge(null);
                  setOtp('');
                  setNewPhone('');
                  setPhoneError('');
                }}
              >
                Change phone number
              </button>

              {user?.phone_verified === true && (
                <small> Verified phone</small>
              )}
            </div>

            <div className="dp-profile-photo-field">
              <span className="dp-profile-field-label">
                Profile picture
              </span>

              <div className="dp-profile-photo-row">
                <span className="dp-profile-photo-preview">
                  {avatar ? (
                    <img
                      src={avatar}
                      alt="Your profile"
                      onError={() =>
                        setAvatar('')
                      }
                    />
                  ) : initials}
                </span>

                <div className="dp-profile-photo-actions">
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={uploadPhoto}
                    className="dp-profile-hidden-input"
                    aria-label="Choose profile picture"
                  />

                  <div className="dp-profile-photo-buttons">
                    <button
                      type="button"
                      className="dp-secondary-button"
                      disabled={saving.avatar}
                      onClick={() =>
                        photoInputRef.current?.click()
                      }
                    >
                      <ImagePlus size={15} />

                      {avatar
                        ? 'Change photo'
                        : 'Add profile picture'}
                    </button>

                    {user?.avatar_source === 'custom' && (
                      <button
                        type="button"
                        className="dp-profile-text-action"
                        disabled={saving.avatar}
                        onClick={removePhoto}
                      >
                        Remove
                      </button>
                    )}
                  </div>

                  <small>
                    JPG, PNG or WEBP · Max 3 MB.
                    Saved securely to your account.
                  </small>
                </div>
              </div>
            </div>
          </div>

          {errorFor('avatar')}

          <h2 className="dp-profile-section-title dp-profile-business-title">
            Business
          </h2>

          <fieldset
            disabled={
              !isBusinessEditor ||
              !ready.business
            }
            className="bb-profile-business-fields"
          >
            <div className="dp-profile-fields">
              {businessInput(businessInputs[0])}

              <Field
                full
                label="Business Type"
                error={profileFields.business_type}
              >
                <select
                  value={business.businessType}
                  onChange={event =>
                    updateBusiness(
                      'businessType',
                      event.target.value
                    )
                  }
                >
                  <Options
                    items={optionList(
                      options.business_types,
                      'business_types'
                    )}
                    current={business.businessType}
                  />
                </select>
              </Field>

              {businessInputs
                .slice(1)
                .map(businessInput)}

              <Field
                label="Country"
                error={profileFields.country}
              >
                <select
                  value={business.country}
                  onChange={event =>
                    updateBusiness(
                      'country',
                      event.target.value
                    )
                  }
                >
                  <Options
                    items={countries}
                    current={business.country}
                  />
                </select>
              </Field>

              <Field
                label="Timezone"
                error={profileFields.timezone}
              >
                <select
                  value={business.timezone}
                  onChange={event =>
                    updateBusiness(
                      'timezone',
                      event.target.value
                    )
                  }
                >
                  <Options
                    items={optionList(
                      options.timezones,
                      'timezones'
                    )}
                    current={business.timezone}
                  />
                </select>
              </Field>

              <Field label="Billing Currency">
                <input
                  value={business.billingCurrency}
                  disabled
                  readOnly
                />
              </Field>

              <Field
                full
                label="Storefront Currency"
                error={profileFields.storefront_currency}
                hint="What your AI shows your own customers for prices and orders. It's separate from your billing currency above."
              >
                <select
                  value={business.storefrontCurrency}
                  onChange={event =>
                    updateBusiness(
                      'storefrontCurrency',
                      event.target.value
                    )
                  }
                >
                  <Options
                    items={optionList(
                      options.currencies,
                      'currencies'
                    )}
                    current={business.storefrontCurrency}
                  />
                </select>
              </Field>
            </div>
          </fieldset>

          {errorFor('profile')}

          <button
            type="submit"
            className="dp-primary-button dp-profile-save-button"
            disabled={
              saving.profile ||
              isLoading ||
              !ready.account
            }
          >
            {saving.profile
              ? 'Saving…'
              : 'Save Changes'}
          </button>
        </form>

        {/* PASSWORD */}

        {eligiblePassword && (
          <section className="dp-profile-card dp-profile-compact-card">
            <div className="dp-profile-heading-row">
              <h2>Password</h2>

              <button
                type="button"
                className="dp-profile-text-action"
                onClick={() =>
                  setPasswordOpen(value => !value)
                }
              >
                {passwordOpen
                  ? 'Cancel'
                  : 'Change password'}
              </button>
            </div>

            <p className="dp-profile-muted">
              Use a strong password you don't
              use anywhere else.
            </p>

            {passwordOpen && (
              <form
                className="dp-profile-password-form"
                onSubmit={changePassword}
              >
                {[
                  {
                    key: 'current',
                    field: 'current_password',
                    label: 'Current password',
                  },
                  {
                    key: 'next',
                    field: 'new_password',
                    label: 'New password',
                  },
                  {
                    key: 'confirm',
                    field: 'confirm_password',
                    label: 'Confirm new password',
                  },
                ].map(item => (
                  <Field
                    key={item.key}
                    full
                    label={item.label}
                    error={passwordFields[item.field]}
                  >
                    <input
                      type="password"
                      autoComplete={
                        item.key === 'current'
                          ? 'current-password'
                          : 'new-password'
                      }
                      minLength={
                        item.key === 'current'
                          ? undefined
                          : 8
                      }
                      value={password[item.key]}
                      required
                      onChange={event =>
                        updatePassword(
                          item.key,
                          event.target.value
                        )
                      }
                    />
                  </Field>
                ))}

                {errorFor('password')}

                <button
                  type="submit"
                  className="dp-primary-button"
                  disabled={saving.password}
                >
                  {saving.password
                    ? 'Saving…'
                    : 'Update password'}
                </button>
              </form>
            )}
          </section>
        )}

        {/* DEVICES */}

        <section className="dp-profile-card dp-profile-compact-card">
          <div className="dp-profile-heading-row">
            <h2>Your devices</h2>
          </div>

          {currentSession && (
            <div className="dp-profile-device-row">
              <Laptop size={18} />

              <div>
                <strong>
                  {currentSession.device_name || '—'}
                </strong>

                <span className="dp-profile-current-device">
                  This device
                </span>

                <small>
                  {[
                    currentSession.browser,
                    currentSession.os,
                    currentSession.ip_address,
                  ].filter(Boolean).join(' · ')}
                </small>
              </div>
            </div>
          )}

          {!devices.length && (
            <p className="dp-profile-muted">
              No active sessions returned.
            </p>
          )}

          {otherDevices.map((device, index) => (
            <div
              className="dp-profile-device-row"
              key={device.id || index}
            >
              <Laptop size={18} />

              <div>
                <strong>
                  {device.device_name ||
                    device.browser ||
                    'Signed-in device'}
                </strong>

                <small>
                  {[
                    device.browser,
                    device.os,
                    device.ip_address,
                    device.last_active_at ||
                    device.last_active ||
                    device.status,
                  ].filter(Boolean).join(' · ')}
                </small>
              </div>
            </div>
          ))}

          {errorFor('devices')}

          <div className="dp-profile-device-footer">
            <button
              type="button"
              className="dp-profile-text-action"
              disabled={
                saving.devices ||
                !ready.devices
              }
              onClick={signOutDevices}
            >
              {saving.devices
                ? 'Signing out…'
                : 'Sign out everywhere'}
            </button>

            <p className="dp-profile-muted">
              Signs out every device, this one too.
              Use it if you think someone else
              has your password, then change it.
            </p>
          </div>
        </section>

        {/* NEW NOTIFICATION SETTINGS LINK */}

        {isOwner && (
          <section className="dp-profile-card dp-profile-compact-card">
            <div className="dp-profile-heading-row">
              <h2>Notification Settings</h2>

              <Bell size={20} />
            </div>

            <p className="dp-profile-muted">
              Manage your in-app notifications,
              email updates, conversation alerts,
              orders, appointments and product updates.
            </p>

            <button
              type="button"
              className="dp-secondary-button"
              onClick={() =>
                navigate(
                  '/dashboard/settings/notifications'
                )
              }
            >
              Manage notification settings

              <ArrowRight size={16} />
            </button>
          </section>
        )}

        {/* DELETE ACCOUNT */}

        <section className="dp-profile-card dp-profile-compact-card">
          <div className="dp-profile-heading-row">
            <h2>Delete account</h2>

            {!deleteOpen &&
              deletionLoaded &&
              !activeDeletion && (
                <button
                  type="button"
                  className="dp-profile-text-action dp-profile-delete-link"
                  onClick={() =>
                    setDeleteOpen(true)
                  }
                >
                  Request account deletion
                </button>
              )}
          </div>

          <p className="dp-profile-muted">
            Request account deletion for admin review.
            Your account remains active until deletion
            is completed. Shared workspace ownership
            may need to be transferred first.
          </p>

          {deletion && (
            <div className="bb-profile-deletion-status">
              {deletion.status === 'pending_verification' ? (
                <>
                  <strong>
                    Deletion request unavailable
                  </strong>

                  <p>
                    An older request is blocking a new
                    submission. Contact Bellbee Support
                    to resolve it before submitting again.
                  </p>
                </>
              ) : (
                <>
                  <strong>
                    Status:{' '}

                    {String(
                      deletion.status || 'Unknown'
                    ).replaceAll('_', ' ')}
                  </strong>

                  {deletion.status === 'rejected' &&
                    deletion.rejection_reason && (
                      <p>
                        {deletion.rejection_reason}
                      </p>
                    )}
                </>
              )}
            </div>
          )}

          {errorFor('deletion')}

          {deleteOpen && (
            <form
              onSubmit={requestDeletion}
              className="dp-profile-delete-form"
            >
              <p className="dp-profile-muted">
                Your request will be sent directly
                for admin review. Approval is not
                immediate deletion.
              </p>

              <Field
                full
                label="Your account email (required)"
              >
                <input
                  type="email"
                  value={deleteEmail}
                  disabled={saving.deletion}
                  required
                  onChange={event => {
                    setDeleteEmail(event.target.value);
                    setDeleteError('');
                  }}
                />
              </Field>

              <Field
                full
                label="Reason for account deletion (required)"
              >
                <textarea
                  rows={3}
                  value={deleteReason}
                  maxLength={1500}
                  required
                  disabled={saving.deletion}
                  placeholder="Please tell us why you want to delete your account."
                  onChange={event => {
                    setDeleteReason(event.target.value);
                    setDeleteError('');
                  }}
                />
              </Field>

              {deleteError &&
                !deleteConfirmOpen && (
                  <p
                    className="dp-modal-error"
                    role="alert"
                  >
                    {deleteError}
                  </p>
                )}

              <div className="dp-profile-delete-actions">
                <button
                  type="submit"
                  className="dp-danger-button"
                  disabled={saving.deletion}
                >
                  {saving.deletion
                    ? 'Sending…'
                    : 'Send deletion request'}
                </button>

                <button
                  type="button"
                  className="dp-profile-text-action"
                  disabled={saving.deletion}
                  onClick={() => {
                    setDeleteOpen(false);
                    setDeleteEmail('');
                    setDeleteReason('');
                    setDeleteError('');
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </section>
      </div>

      {/* PHONE VERIFICATION */}

      {phoneOpen && (
        <Modal
          title="Change phone number"
          onClose={() => {
            if (!saving.phone) {
              setPhoneOpen(false);
            }
          }}
          error={phoneError || actionError.phone}
          footer={
            <>
              <button
                type="button"
                className="dp-secondary-button"
                disabled={saving.phone}
                onClick={() =>
                  setPhoneOpen(false)
                }
              >
                Cancel
              </button>

              <button
                type="button"
                className="dp-primary-button"
                disabled={
                  saving.phone ||
                  (!challenge && cooldown > 0)
                }
                onClick={
                  challenge
                    ? verifyPhoneOtp
                    : sendPhoneOtp
                }
              >
                {saving.phone
                  ? 'Please wait…'
                  : challenge
                    ? 'Verify number'
                    : 'Send OTP'}
              </button>
            </>
          }
        >
          <Field full label="Country code">
            <select
              value={dial}
              disabled={
                Boolean(challenge) ||
                saving.phone
              }
              onChange={e =>
                setDial(e.target.value)
              }
            >
              <option value="">
                Select country code
              </option>

              {countries
                .filter(c => c.dial)
                .map(c => (
                  <option
                    key={c.value}
                    value={
                      String(c.dial).startsWith('+')
                        ? c.dial
                        : `+${c.dial}`
                    }
                  >
                    {c.label} ({c.dial})
                  </option>
                ))}
            </select>
          </Field>

          <Field
            full
            label="Mobile number"
            hint="Enter local number without the country code or domestic trunk prefix. If country options are unavailable, enter your full international number."
          >
            <input
              type="tel"
              value={newPhone}
              disabled={
                Boolean(challenge) ||
                saving.phone
              }
              onChange={e =>
                setNewPhone(e.target.value)
              }
            />
          </Field>

          {challenge && (
            <>
              <Field
                full
                label="Verification code"
              >
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otp}
                  onChange={e =>
                    setOtp(
                      e.target.value.replace(/\D/g, '')
                    )
                  }
                />
              </Field>

              <button
                type="button"
                className="dp-profile-text-action"
                disabled={
                  saving.phone ||
                  cooldown > 0
                }
                onClick={sendPhoneOtp}
              >
                {cooldown > 0
                  ? `Resend in ${cooldown}s`
                  : 'Resend OTP'}
              </button>

              <button
                type="button"
                className="dp-profile-text-action"
                disabled={saving.phone}
                onClick={() => {
                  setChallenge(null);
                  setOtp('');
                }}
              >
                Change number
              </button>
            </>
          )}
        </Modal>
      )}

      {/* ACCOUNT DELETION CONFIRMATION */}

      {deleteConfirmOpen && (
        <Modal
          title="Confirm deletion request"
          description="Are you sure you want to send the account deletion request?"
          onClose={() => {
            if (!deletionLock.current) {
              setDeleteConfirmOpen(false);
            }
          }}
          error={deleteError}
          footer={
            <>
              <button
                type="button"
                className="dp-profile-text-action"
                disabled={saving.deletion}
                onClick={() =>
                  setDeleteConfirmOpen(false)
                }
              >
                Cancel
              </button>

              <button
                type="button"
                className="dp-danger-button"
                disabled={
                  saving.deletion ||
                  deletionReauth ||
                  !deletionLoaded ||
                  Boolean(activeDeletion)
                }
                onClick={confirmDeletion}
              >
                {saving.deletion
                  ? 'Sending…'
                  : 'Confirm'}
              </button>
            </>
          }
        >
          <p>
            Your account will not be deleted immediately.
            Your request will be reviewed by Bellbee.
          </p>

          {deletionReauth && (
            <DeletionReauthNotice />
          )}

          <p>
            <strong>Email:</strong>
            {' '}
            {deleteEmail.trim()}
          </p>

          <p
            style={{
              overflowWrap: 'anywhere',
              whiteSpace: 'pre-wrap',
            }}
          >
            <strong>Reason:</strong>
            {' '}
            {deleteReason.trim()}
          </p>
        </Modal>
      )}

      {/* SHARED CONFIRMATION POPUP */}

      {confirmation && (
        <Modal
          title={confirmation.title}
          description={confirmation.description}
          onClose={() => {
            if (!saving[confirmation.key]) {
              setConfirmation(null);
            }
          }}
          error={actionError[confirmation.key]}
          footer={
            <>
              <button
                type="button"
                className="dp-secondary-button"
                disabled={saving[confirmation.key]}
                onClick={() =>
                  setConfirmation(null)
                }
              >
                Cancel
              </button>

              <button
                type="button"
                className="dp-danger-button"
                disabled={saving[confirmation.key]}
                onClick={() => {
                  const current = confirmation;

                  run(current.key, async () => {
                    await current.work();

                    setConfirmation(null);
                  });
                }}
              >
                {saving[confirmation.key]
                  ? 'Working…'
                  : 'Confirm'}
              </button>
            </>
          }
        />
      )}
    </div>
  );
}