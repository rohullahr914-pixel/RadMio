import { db } from './db';
import { rank } from './security';
import { RequestError, metadata } from './beta-access';

function validateArchive(bytes: Buffer) {
  const end = bytes.lastIndexOf(Buffer.from([0x50,0x4b,0x05,0x06]));
  const invalid = () => new RequestError('DOCX archive exceeds beta limits or is malformed.');
  if (end < 0 || end + 22 > bytes.length) throw invalid();
  const entries = bytes.readUInt16LE(end + 10);
  let offset = bytes.readUInt32LE(end + 16), expanded = 0;
  if (entries > 256 || !entries) throw invalid();
  for (let i = 0; i < entries; i++) {
    if (offset + 46 > end || bytes.readUInt32LE(offset) !== 0x02014b50) throw invalid();
    expanded += bytes.readUInt32LE(offset + 24);
    if (expanded > 16 * 1024 * 1024) throw invalid();
    offset += 46 + bytes.readUInt16LE(offset + 28) + bytes.readUInt16LE(offset + 30) + bytes.readUInt16LE(offset + 32);
  }
  if (offset !== end) throw invalid();
}

export async function extract(file: File) {
  if (!file.size || file.size > 4 * 1024 * 1024) throw new RequestError('Select a file of up to 4 MB.');
  const bytes = Buffer.from(await file.arrayBuffer());
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension === 'pdf' && bytes.subarray(0, 5).toString() === '%PDF-') {
    const { PDFParse } = await import('pdf-parse');
    const parser = new PDFParse({ data: bytes });
    try { return (await parser.getText({ first: 40 })).text; }
    finally { await parser.destroy(); }
  }
  if (extension === 'docx' && bytes.subarray(0, 2).toString() === 'PK') {
    validateArchive(bytes);
    const mammoth = await import('mammoth');
    return (await mammoth.extractRawText({ buffer: bytes })).value;
  }
  if (extension === 'csv') {
    const { parse } = await import('csv-parse/sync');
    const rows = parse(bytes.toString('utf8'), { bom: true, to_line: 1000, max_record_size: 16000, relax_column_count: true }) as string[][];
    const [header = [], ...data] = rows;
    return data.map(row => row.map((value, i) => `${header[i] || i + 1}: ${value}`).join(' | ')).join('\n');
  }
  throw new RequestError('Upload a valid PDF, DOCX or CSV file.');
}

export async function embed(input: string[]) {
  if (!process.env.EMBEDDING_API_KEY || !input.length) return null;
  const model = process.env.EMBEDDING_MODEL || 'text-embedding-3-small';
  const base = (process.env.EMBEDDING_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const response = await fetch(`${base}/embeddings`, {
    method: 'POST', signal: AbortSignal.timeout(12000),
    headers: { Authorization: `Bearer ${process.env.EMBEDDING_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, input }),
  });
  if (!response.ok) throw new RequestError('Semantic index provider unavailable.', 503);
  const result = await response.json() as { data: { index: number; embedding: number[] }[] };
  const vectors = result.data.sort((a, b) => a.index - b.index).map(row => row.embedding);
  if (vectors.length !== input.length || vectors.some(v => !v?.length || !v.every(Number.isFinite))) throw new Error('Invalid embeddings');
  return { model: `${base}:${model}`, vectors };
}

export async function addDocument(tenantId: string, title: string, text: string, semantic: boolean) {
  const cleaned = text.trim().slice(0, 64000);
  if (!cleaned) throw new RequestError('No readable text was found.');
  const chunks: string[] = [];
  for (let start = 0; start < cleaned.length; start += 1500) chunks.push(cleaned.slice(start, start + 1750));
  const index = semantic ? await embed(chunks) : null;
  return db.$transaction(async tx => {
    const document = await tx.record.create({ data: { tenantId, kind: 'document', title, body: cleaned.slice(0, 350), meta: JSON.stringify({ chunks: chunks.length, semantic: !!index }) } });
    await tx.record.createMany({ data: chunks.map((body, i) => ({
      tenantId, kind: 'chunk', title, body,
      meta: JSON.stringify({ documentId: document.id, section: i + 1, model: index?.model, vector: index?.vectors[i] }),
    })) });
    return document;
  });
}

export function cosine(a: number[], b: number[]) {
  if (a.length !== b.length) return 0;
  const norm = Math.sqrt(a.reduce((sum, x) => sum + x * x, 0) * b.reduce((sum, x) => sum + x * x, 0));
  return norm ? a.reduce((sum, x, i) => sum + x * b[i], 0) / norm : 0;
}

export async function retrieve(tenantId: string, query: string, semantic: boolean) {
  const records = await db.record.findMany({ where: { tenantId, kind: { in: ['knowledge', 'chunk'] } }, take: 2000, orderBy: { createdAt: 'desc' } });
  const keyword = rank(query, records).map(match => ({...match,meta:records.find(r=>r.id===match.id)!.meta}));
  const index = semantic && records.some(r => r.kind === 'chunk' && metadata<{vector?: number[]}>(r.meta).vector) ? await embed([query]) : null;
  const vector = index?.vectors[0];
  const matches = vector ? records.flatMap(r => {
    const meta = metadata<{ model?: string; vector?: number[] }>(r.meta);
    if (!meta.vector || meta.model !== index.model) return [];
    const score = cosine(meta.vector, vector);
    return score >= 0.35 ? [{ ...r, score }] : [];
  }).sort((a,b) => b.score - a.score).slice(0, 4) : [];
  const sources = [...new Map([...matches, ...keyword].map(r => [r.id, r])).values()].slice(0, 4);
  return sources.map(({id, title, body, meta}) => ({ id, title, body: body.slice(0, 1800), ...(({ documentId, section }) => ({ documentId, section }))(metadata<{documentId?: string; section?: number}>(meta)) }));
}
