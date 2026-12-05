export const normalizeIndianMobile = (value) => {
  const digits = String(value ?? '').replace(/\D/g, '');
  const nationalNumber = digits.length === 12 && digits.startsWith('91')
    ? digits.slice(2)
    : digits;

  if (!/^[6-9]\d{9}$/.test(nationalNumber)) return '';
  return `+91${nationalNumber}`;
};

export const indianMobileLookupValues = (value) => {
  const normalized = normalizeIndianMobile(value);
  if (!normalized) return [];

  const nationalNumber = normalized.slice(3);
  return [normalized, nationalNumber, `91${nationalNumber}`];
};
