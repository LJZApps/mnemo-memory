export const EMBEDDING_DIMS = 128;

/** Deterministischer N-Gram-Vektor. Läuft lokal, ohne Modell und ohne Netzwerk. */
export function embed(text: string, dims = EMBEDDING_DIMS): number[] {
  const vec = new Array<number>(dims).fill(0);
  const normalized = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return vec;

  const tokens = normalized.split(' ').filter((t) => t.length > 1);
  const features: Array<[string, number]> = [];

  for (const tok of tokens) {
    features.push([`w:${tok}`, 2.0]);
    // Simple German/English prefix stem
    if (tok.length > 4) {
      features.push([`p:${tok.slice(0, 4)}`, 1.1]);
    }
    // Character trigrams for fuzzy & compound German word matching
    if (tok.length >= 3) {
      for (let i = 0; i <= tok.length - 3; i++) {
        features.push([`g:${tok.slice(i, i + 3)}`, 0.45]);
      }
    }
  }

  for (let i = 0; i < tokens.length - 1; i++) {
    features.push([`b:${tokens[i]}_${tokens[i + 1]}`, 1.4]);
  }

  for (const [feat, weight] of features) {
    let h = 2166136261;
    for (let i = 0; i < feat.length; i++) {
      h ^= feat.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const idx = Math.abs(h) % dims;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  }

  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
  if (norm > 0) {
    for (let i = 0; i < dims; i++) vec[i] = Number((vec[i] / norm).toFixed(6));
  }
  return vec;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a || !b || a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(na) * Math.sqrt(nb))));
}
