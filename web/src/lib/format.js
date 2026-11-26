const FRACTIONS = ['', '⅛', '¼', '⅜', '½', '⅝', '¾', '⅞'];

export function formatINR(value) {
  if (value === null || value === undefined || value === '') {
    return 'Price pending';
  }
  const num = Number(value);
  if (Number.isNaN(num)) {
    return 'Price pending';
  }
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  const hasPaise = Math.round(abs * 100) % 100 !== 0;
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: hasPaise ? 2 : 0,
  });
  return `${sign}₹${formatted}`;
}

export function formatSubtotal(subtotal, hasPending) {
  if (subtotal == null) return 'Price pending';
  return hasPending ? `${formatINR(subtotal)}+` : formatINR(subtotal);
}

function toIstDateStr(isoDate) {
  const d = new Date(isoDate);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const y = parts.find((p) => p.type === 'year').value;
  const m = parts.find((p) => p.type === 'month').value;
  const day = parts.find((p) => p.type === 'day').value;
  return `${y}-${m}-${day}`;
}

export function getTodayIstIso() {
  return toIstDateStr(new Date().toISOString());
}

export function formatDueLabel(isoDate, todayIso = getTodayIstIso()) {
  if (!isoDate) return 'No due date';
  const targetStr = isoDate.length === 10 ? isoDate : toIstDateStr(isoDate);
  const [ty, tm, td] = todayIso.split('-').map(Number);
  const [dy, dm, dd] = targetStr.split('-').map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const targetUtc = Date.UTC(dy, dm - 1, dd);
  const diff = Math.round((targetUtc - todayUtc) / 86400000);

  if (diff < 0) return `Overdue ${Math.abs(diff)}d`;
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${dd} ${monthNames[dm - 1]}`;
}

export function formatDateShort(isoDate) {
  if (!isoDate) return '—';
  const d = new Date(isoDate);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatMeasurement(value, unit = 'in') {
  if (value === '' || value === null || value === undefined) return '—';
  const num = Number(value);
  if (Number.isNaN(num)) return '—';
  if (unit === 'cm') {
    return `${num.toFixed(1)} cm`;
  }
  const totalEighths = Math.round(num * 8);
  const sign = totalEighths < 0 ? '-' : '';
  const absEighths = Math.abs(totalEighths);
  const whole = Math.floor(absEighths / 8);
  const rem = absEighths % 8;
  return `${sign}${whole}${FRACTIONS[rem]}"`;
}

export function convertMeasurement(value, fromUnit, toUnit) {
  if (fromUnit === toUnit || value === '' || value === null || value === undefined) {
    return value;
  }
  const num = Number(value);
  if (Number.isNaN(num)) return value;
  if (fromUnit === 'in' && toUnit === 'cm') {
    return Number((num * 2.54).toFixed(1));
  }
  if (fromUnit === 'cm' && toUnit === 'in') {
    return Math.round((num / 2.54) * 8) / 8;
  }
  return num;
}

export function formatMeasurementDiff(value, unit, wasValue, wasUnit) {
  if (wasValue === null || wasValue === undefined || wasValue === '' || value === '' || value === null || value === undefined) {
    return null;
  }
  const convertedWas = Number(convertMeasurement(wasValue, wasUnit || unit, unit));
  const diff = Number(value) - convertedWas;
  if (unit === 'in' && Math.abs(diff) < 0.06) return null;
  if (unit === 'cm' && Math.abs(diff) < 0.15) return null;

  const prefix = diff > 0 ? '+' : '-';
  const formatted = formatMeasurement(Math.abs(diff), unit).replace('"', '');
  if (unit === 'in' && formatted.startsWith('0')) {
    return `${prefix}${formatted.slice(1)}`;
  }
  return `${prefix}${formatted}`;
}
