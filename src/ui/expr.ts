/**
 * Evaluate a small arithmetic expression: numbers, + - * /, parentheses,
 * unary minus, and "," as decimal point. Returns null if it isn't valid.
 */
export function evaluate(src: string): number | null {
  const s = src.replace(/,/g, '.').replace(/\s+/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
  let i = 0;
  const peek = () => s[i];
  function expr(): number {
    let v = term();
    while (peek() === '+' || peek() === '-') v = s[i++] === '+' ? v + term() : v - term();
    return v;
  }
  function term(): number {
    let v = factor();
    while (peek() === '*' || peek() === '/') v = s[i++] === '*' ? v * factor() : v / factor();
    return v;
  }
  function factor(): number {
    if (peek() === '-') { i++; return -factor(); }
    if (peek() === '+') { i++; return factor(); }
    if (peek() === '(') {
      i++;
      const v = expr();
      if (s[i++] !== ')') throw new Error('expected )');
      return v;
    }
    const m = /^\d*\.?\d+(?:e[-+]?\d+)?|^\d+\./i.exec(s.slice(i));
    if (!m) throw new Error('expected number');
    i += m[0].length;
    return parseFloat(m[0]);
  }
  try {
    if (!s) return null;
    const v = expr();
    return i === s.length && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

/** Format a number for display: up to 2 decimals, no trailing zeros. */
export function fmt(v: number, digits = 2): string {
  const r = Number(v.toFixed(digits));
  return String(Object.is(r, -0) ? 0 : r);
}
