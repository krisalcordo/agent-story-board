// Estimated API cost from token usage. These are Anthropic first-party API list prices
// (USD per million tokens), as of 2026-11-03. Prices change: check the pricing page and
// edit this table. On a subscription plan the figure is what the same usage would cost
// on the API, not what you are billed.
export const PRICES_AS_OF = '2026-11-03';

// input, output, cache write (5 min), cache write (1 h), cache read
export const PRICES = {
  'claude-fable-5-2':  { input: 8,    output: 40,   write5m: 10,    write1h: 16,   read: 0.20 },
  'claude-mythos-5-2': { input: 8,    output: 40,   write5m: 10,    write1h: 16,   read: 0.20 },
  'claude-opus-5-5':   { input: 4,    output: 20,   write5m: 5,     write1h: 8,    read: 0.20 },
  'claude-sonnet-5-5': { input: 2,    output: 10,   write5m: 2.5,   write1h: 4,    read: 0.10 },
  // Haiku 5.5: prompts over 100K tokens are billed at the long-context rate below.
  'claude-haiku-5-5':  { input: 0.10, output: 0.50, write5m: 0.125, write1h: 0.20, read: 0.01,
    long: { over: 100000, input: 0.50, output: 2.50, write5m: 0.625, write1h: 1.00, read: 0.05 } },
};

// Strip suffixes like "[1m]" or a date, so "claude-opus-5-5[1m]" prices as claude-opus-5-5.
export function priceFor(model) {
  if (!model) return null;
  const base = String(model).replace(/\[.*\]$/, '').replace(/-\d{8}$/, '');
  return PRICES[base] || null;
}

// tokens = { input, output, write5m, write1h, read } for ONE response. Returns USD, or null if the model is unknown.
export function costOf(model, tokens) {
  let p = priceFor(model);
  if (!p) return null;
  const prompt = (tokens.input || 0) + (tokens.write5m || 0) + (tokens.write1h || 0) + (tokens.read || 0);
  if (p.long && prompt > p.long.over) p = p.long;
  return ((tokens.input || 0) * p.input + (tokens.output || 0) * p.output + (tokens.write5m || 0) * p.write5m
    + (tokens.write1h || 0) * p.write1h + (tokens.read || 0) * p.read) / 1e6;
}

// From a Messages API `usage` object (as written in Claude Code transcripts) to our token shape.
export function tokensFromUsage(u = {}) {
  const cc = u.cache_creation || {};
  const w1h = cc.ephemeral_1h_input_tokens || 0;
  const w5m = cc.ephemeral_5m_input_tokens ?? Math.max(0, (u.cache_creation_input_tokens || 0) - w1h);
  return { input: u.input_tokens || 0, output: u.output_tokens || 0, write5m: w5m, write1h: w1h, read: u.cache_read_input_tokens || 0 };
}

export const totalTokens = (t) => (t.input || 0) + (t.output || 0) + (t.write5m || 0) + (t.write1h || 0) + (t.read || 0);

export function formatUsd(x) {
  if (x == null) return '—';
  if (x < 0.01) return x === 0 ? '$0' : '<$0.01';
  return x < 100 ? `$${x.toFixed(2)}` : `$${Math.round(x).toLocaleString()}`;
}

export function formatTokens(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M';
  if (n >= 1e3) return Math.round(n / 1e3) + 'k';
  return String(n);
}
