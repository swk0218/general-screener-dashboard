// Public engine branding only. Keep producer IDs, authenticated data, and lookups unchanged.
export function strategyDisplayName(strategy) {
  const id = String(strategy ?? "").toUpperCase();
  return id === "MLG" ? "APEX" : id;
}

// Apply only at the presentation boundary to screener-authored narrative, not
// to tickers, source quotes, URLs, run IDs, or authenticated payloads.
export function screenerDisplayCopy(text) {
  return typeof text === "string" ? text.replace(/\bMLG\b/g, "APEX") : text;
}
