import { describe, expect, it } from 'vitest';
import { evaluate, fmt, rangeError } from '../src/ui/expr';

describe('evaluate', () => {
  it('handles numbers and arithmetic', () => {
    expect(evaluate('12')).toBe(12);
    expect(evaluate('12,5')).toBe(12.5);
    expect(evaluate('.5')).toBe(0.5);
    expect(evaluate('20+5*2')).toBe(30);
    expect(evaluate('(20+5)*2')).toBe(50);
    expect(evaluate('-3 - -2')).toBe(-1);
    expect(evaluate('40/2')).toBe(20);
  });
  it('rejects junk', () => {
    expect(evaluate('')).toBeNull();
    expect(evaluate('2+')).toBeNull();
    expect(evaluate('abc')).toBeNull();
    expect(evaluate('1/0')).toBeNull();
    expect(evaluate('(1')).toBeNull();
  });
  it('formats', () => {
    expect(fmt(12.3456)).toBe('12.35');
    expect(fmt(-0.001)).toBe('0');
    expect(fmt(20)).toBe('20');
  });
});

describe('rangeError', () => {
  it('explains values the keypad cannot take', () => {
    const r = { min: 0.1, max: 10000, unit: 'mm' };
    expect(rangeError(r, 5)).toBeNull();
    expect(rangeError(r, 0)).toBe('From 0.1 to 10000 mm');
    expect(rangeError({ min: 3, max: 24, integer: true, unit: '' }, 4.5)).toBe('Whole numbers only');
    expect(rangeError({ min: 0, unit: 'mm' }, -1)).toBe('At least 0 mm');
    expect(rangeError({ unit: 'mm' }, -1e9)).toBeNull();
  });
});
