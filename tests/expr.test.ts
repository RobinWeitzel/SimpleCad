import { describe, expect, it } from 'vitest';
import { evaluate, fmt } from '../src/ui/expr';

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
