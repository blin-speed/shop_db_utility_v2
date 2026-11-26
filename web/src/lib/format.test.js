import { describe, expect, it } from 'vitest';
import {
  convertMeasurement,
  formatDueLabel,
  formatINR,
  formatMeasurement,
  formatMeasurementDiff,
} from './format.js';

describe('formatINR', () => {
  it('formats Indian grouping and pending states', () => {
    expect(formatINR(null)).toBe('Price pending');
    expect(formatINR('')).toBe('Price pending');
    expect(formatINR(125000)).toBe('₹1,25,000');
    expect(formatINR(-500)).toBe('-₹500');
    expect(formatINR(1050.5)).toBe('₹1,050.50');
  });
});

describe('formatDueLabel', () => {
  it('computes calendar-day differences', () => {
    expect(formatDueLabel(null, '2026-11-26')).toBe('No due date');
    expect(formatDueLabel('2026-11-24', '2026-11-26')).toBe('Overdue 2d');
    expect(formatDueLabel('2026-11-26', '2026-11-26')).toBe('Today');
    expect(formatDueLabel('2026-11-27', '2026-11-26')).toBe('Tomorrow');
    expect(formatDueLabel('2026-12-12', '2026-11-26')).toBe('12 Dec');
  });
});

describe('measurements & conversions', () => {
  it('formats 1/8 inch fractions and cm', () => {
    expect(formatMeasurement('', 'in')).toBe('—');
    expect(formatMeasurement(34.5, 'in')).toBe('34½"');
    expect(formatMeasurement(34.25, 'in')).toBe('34¼"');
    expect(formatMeasurement(34.125, 'in')).toBe('34⅛"');
    expect(formatMeasurement(34.99, 'in')).toBe('35"');
    expect(formatMeasurement(87.6, 'cm')).toBe('87.6 cm');
  });

  it('converts in <-> cm cleanly', () => {
    expect(convertMeasurement(34.5, 'in', 'cm')).toBe(87.6);
    expect(convertMeasurement(87.6, 'cm', 'in')).toBe(34.5);
  });

  it('computes was diff chips ignoring tiny conversion noise', () => {
    expect(formatMeasurementDiff(34.5, 'in', 34.0, 'in')).toBe('+½');
    expect(formatMeasurementDiff(33.75, 'in', 34.0, 'in')).toBe('-¼');
    expect(formatMeasurementDiff(87.6, 'cm', 34.5, 'in')).toBeNull();
    expect(formatMeasurementDiff(88.8, 'cm', 87.6, 'cm')).toBe('+1.2 cm');
  });
});
