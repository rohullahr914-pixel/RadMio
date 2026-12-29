export type Candidate = {
  id: string;
  title: string;
  body: string;
  meta: string;
  similarity?: number | null;
};

const stop = new Set('the and for but with you your are can from was that this what which when how where who our have there does about would will please tell could may ask any all'.split(' '));
const normalize = (value: string) => value.normalize('NFKC').toLowerCase();
const terms = (value: string) => (normalize(value).match(/[\p{L}\p{M}\p{N}]+/gu) || [])
  .filter(w => (w.length > 1 || /\d/u.test(w)) && !stop.has(w));

// Candidate retrieval uses two independent rankings. Reciprocal rank fusion
// combines them without equating raw lexical scores with cosine similarity.
export function rerank(query: string, rows: Candidate[]) {
  const words = new Set(terms(query).slice(0, 64));
  const phrase = normalize(query.trim());
  const df = new Map<string, number>();
  let tokenCount = 0;
  const hits = rows.map(row => {
    const tokens = terms(row.body);
    tokenCount += tokens.length;
    const tf = new Map<string, number>();
    for (const word of [...terms(row.title), ...tokens]) {
      if (words.has(word)) tf.set(word, (tf.get(word) || 0) + 1);
    }
    for (const word of tf.keys()) df.set(word, (df.get(word) || 0) + 1);
    const exact = phrase.length >= 3 && normalize(row.body).includes(phrase) && !stop.has(phrase);
    return { row, tf, length: tokens.length, exact, lexical: 0, fusion: 0 };
  });
  const average = tokenCount / rows.length || 1;
  for (const hit of hits) {
    for (const [word, count] of hit.tf) {
      const idf = Math.log((rows.length + 1) / ((df.get(word) || 0) + 0.5));
      hit.lexical += idf * count * 2.2 / (count + 1.2 * (0.25 + 0.75 * hit.length / average));
    }
    if (hit.exact) hit.lexical += 2;
  }
  const lexical = hits.filter(h => h.lexical > 0).sort((a, b) => b.lexical - a.lexical);
  const semantic = hits.filter(h => (h.row.similarity ?? 0) >= 0.35)
    .sort((a, b) => (b.row.similarity || 0) - (a.row.similarity || 0));
  for (const ranking of [lexical, semantic]) {
    ranking.slice(0, 50).forEach((h, i) => { h.fusion += 1 / (10 + i); });
  }
  // Rerank for phrase match, query-term coverage and high semantic confidence.
  const finalists = hits.filter(h => h.fusion > 0);
  for (const h of finalists) {
    h.fusion += (h.exact ? 0.05 : 0) + 0.04 * h.tf.size / (words.size || 1)
      + 0.06 * Math.max(0, h.row.similarity ?? 0);
  }
  const seen = new Set<string>();
  return finalists.sort((a, b) => b.fusion - a.fusion || a.row.id.localeCompare(b.row.id))
    .filter(({ row }) => {
      if (seen.has(row.body)) return false;
      seen.add(row.body);
      return true;
    }).slice(0, 4).map(({ row }) => row);
}
