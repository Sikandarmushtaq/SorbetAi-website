export const CONTACT_FIELDS = [
  {
    key: 'name',
    label: 'Full name',
    type: 'text',
    placeholder: 'Your full name',
    autoComplete: 'name',
  },
  {
    key: 'email',
    label: 'Email address',
    type: 'email',
    placeholder: 'you@example.com',
    autoComplete: 'email',
  },
  {
    key: 'phone',
    label: 'Phone number',
    type: 'tel',
    placeholder: '+923001234567',
    autoComplete: 'tel',
  },
];

export const REQUIRED_PRECHAT = {
  name: 'required',
  email: 'required',
  phone: 'required',
};

export const EMPTY_CONTACT = {
  name: '',
  email: '',
  phone: '',
};

export function normalizePrechat(
  value,
  fallback = 'off'
) {
  return Object.fromEntries(
    CONTACT_FIELDS.map(({ key }) => {
      const mode = value?.[key];

      return [
        key,
        [
          'required',
          'optional',
          'off',
        ].includes(mode)
          ? mode
          : fallback,
      ];
    })
  );
}

export function hasPrechatFields(modes) {
  return CONTACT_FIELDS.some(
    ({ key }) => modes?.[key] !== 'off'
  );
}

export function validateContact(
  values,
  modes
) {
  const contact = {};
  const errors = {};

  CONTACT_FIELDS.forEach(({ key, label }) => {
    const mode = modes?.[key] || 'off';

    if (mode === 'off') return;

    let value = String(
      values?.[key] || ''
    ).trim();

    if (!value) {
      if (mode === 'required') {
        errors[key] = `${label} is required.`;
      }

      return;
    }

    if (
      key === 'name' &&
      (
        value.length > 80 ||
        /\p{N}/u.test(value)
      )
    ) {
      errors[key] =
        'Enter a name up to 80 characters without digits.';
    }

    if (
      key === 'email' &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
    ) {
      errors[key] =
        'Enter a valid email address.';
    }

    if (key === 'phone') {
      value = value
        .replace(/[\s()-]/g, '')
        .replace(/^00/, '+');

      if (
        !/^\+[1-9]\d{7,14}$/.test(value)
      ) {
        errors[key] =
          'Include the country code, e.g. +923001234567.';
      }
    }

    if (!errors[key]) {
      contact[key] = value;
    }
  });

  return {
    contact,
    errors,
    valid: Object.keys(errors).length === 0,
  };
}

export function contactErrorsFromApi(error) {
  const errors = {};

  if (Array.isArray(error?.errors)) {
    error.errors.forEach(item => {
      const key = String(
        item.field || ''
      ).replace(/^contact\./, '');

      if (
        ['name', 'email', 'phone'].includes(key)
      ) {
        errors[key] = item.message;
      }
    });
  }

  return errors;
}

export function validHex(value) {
  return /^#[0-9a-f]{6}$/i.test(value);
}

export function contrastColor(hex) {
  const color = validHex(hex)
    ? hex
    : '#173F32';

  const rgb = color
    .slice(1)
    .match(/../g)
    .map(x => parseInt(x, 16) / 255);

  const luminance = rgb
    .map(c =>
      c <= 0.04045
        ? c / 12.92
        : ((c + 0.055) / 1.055) ** 2.4
    )
    .reduce(
      (sum, c, i) =>
        sum + c * [0.2126, 0.7152, 0.0722][i],
      0
    );

  return luminance > 0.179
    ? '#111111'
    : '#ffffff';
}