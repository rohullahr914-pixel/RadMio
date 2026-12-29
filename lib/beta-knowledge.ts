import {suspicious,redact} from './gateway'
import { db } from './db';
import { RequestError, metadata, requireRole } from './beta-access';
import { rerank, type Candidate } from './knowledge-rank';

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

export async function extract(file: File,live=false) {
  if (!file.size || file.size > 4 * 1024 * 1024) throw new RequestError('Select a file of up to 4 MB.');
  const bytes = Buffer.from(await file.arrayBuffer());
  const extension = file.name.split('.').pop()?.toLowerCase();
  if(extension==='json')return JSON.stringify(JSON.parse(bytes.toString('utf8')),null,2)
 if(extension==='xlsx'){
 validateArchive(bytes)
 const {readSheet}=await import('read-excel-file/node')
 const rows=await readSheet(bytes)
 return rows.slice(0,1500).map(r=>r.join(' | ')).join('\n')
 }
 if(['jpg','jpeg','png'].includes(extension||'')||(extension==='pdf'&&live&&process.env.OCR_SPACE_KEY&&file.name.toLowerCase().endsWith('.scan.pdf'))){
 if(!live||!process.env.OCR_SPACE_KEY)throw new RequestError('Image OCR needs a live workspace and OCR_SPACE_KEY.')
 const data=new FormData();data.set('file',file)
 const r=await fetch('https://api.ocr.space/parse/image',{method:'POST',headers:{apikey:process.env.OCR_SPACE_KEY},body:data,signal:AbortSignal.timeout(30000),redirect:'error'})
 if(!r.ok)throw new RequestError('OCR request failed.')
 const result=await r.json()
 if(!result.ParsedResults?.length)throw new RequestError('No readable text returned.')
 return result.ParsedResults.map((p:{ParsedText:string})=>p.ParsedText).join('\n')
 }
  if (extension === 'txt') {
    try {
      const body = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (body.includes('\0')) throw new Error('Binary content');
      return body;
    } catch { throw new RequestError('Upload a UTF-8 text file.'); }
  }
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
  throw new RequestError('Upload a valid PDF, DOCX, TXT or CSV file.');
}

export async function embed(input: string[]) {
  if (!process.env.EMBEDDING_API_KEY || !input.length) return null;
  const model = process.env.EMBEDDING_MODEL || 'text-embedding-3-small';
  const base = (process.env.EMBEDDING_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const url = new URL(base);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
    throw new RequestError('Set an HTTPS embedding API base without credentials or query strings.', 503);
  const response = await fetch(`${base}/embeddings`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
    headers: { Authorization: `Bearer ${process.env.EMBEDDING_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, input:input.map(redact) }),
  });
  if (!response.ok) throw new RequestError('Semantic index provider unavailable.', 503);
  const result = await response.json() as { data: { index: number; embedding: number[] }[] };
  const sorted = result.data.sort((a, b) => a.index - b.index);
  const vectors = sorted.map(row => row.embedding);
  if (vectors.length !== input.length || vectors.some((v, i) => sorted[i].index !== i ||
      !Array.isArray(v) || !v.length || v.length > 16000 || v.length !== vectors[0].length ||
      !v.every(x => Number.isFinite(x) && Math.abs(x) < 1e12) || !v.some(Boolean))) {
    throw new RequestError('Invalid response from the embedding service.', 502);
  }
  return { model: `${base}:${model}`, vectors };
}

type Options = { restricted?: boolean; sourceUrl?: string; userId?: string };
type Excerpt = { documentId?: string; section?: number; sourceUrl?: string; model?: string; vector?: number[] };

export async function addDocument(tenantId: string, title: string, text: string, semantic: boolean, options: Options = {}) {
  const cleaned = text.replaceAll('\0', '').trim().slice(0, 64000);
  if(suspicious(cleaned))throw new RequestError('Document blocked for security review.',422);
  if (!cleaned) throw new RequestError('No readable text was found.');
  const chunks: string[] = [];
  for (let start = 0; start < cleaned.length; start += 1500) {
    chunks.push(cleaned.slice(start, start + 1750).toWellFormed());
    if (start + 1750 >= cleaned.length) break;
  }
  const index = semantic ? await embed(chunks) : null;
  const { restricted, sourceUrl, userId } = options;
  return db.$transaction(async tx => {
    const document = await tx.record.create({ data: {
      tenantId, kind: restricted ? 'restrictedDocument' : 'document', title, body: cleaned.slice(0, 350).toWellFormed(),
      meta: JSON.stringify({ chunks: chunks.length, semantic: !!index, sourceUrl }),
    } });
    await tx.record.createMany({ data: chunks.map((body, i) => ({
      tenantId, kind: restricted ? 'restrictedChunk' : 'chunk', title, body,
      meta: JSON.stringify({ documentId: document.id, section: i + 1, sourceUrl, model: index?.model, vector: index?.vectors[i] }),
    })) });
    await tx.record.create({ data: {
      tenantId, kind: 'audit', title: 'Document indexed', body: userId || 'Workspace',
      meta: JSON.stringify({ documentId: document.id, restricted: !!restricted, chunks: chunks.length }),
    } });
    return document;
  });
}

export function cosine(a: number[], b: number[]) {
  if (a.length !== b.length) return 0;
  const norm = Math.sqrt(a.reduce((sum, x) => sum + x * x, 0) * b.reduce((sum, x) => sum + x * x, 0));
  return norm ? a.reduce((sum, x, i) => sum + x * b[i], 0) / norm : 0;
}

export function pgvectorEnabled() {
  return process.env.PGVECTOR_ENABLED === 'true' && /^postgres(?:ql)?:/.test(process.env.DATABASE_URL || '');
}

function source({ id, title, body, meta }: Candidate) {
  const { documentId, section, sourceUrl } = metadata<Excerpt>(meta);
  return { id, title, body: body.slice(0, 1800).toWellFormed(), documentId, section, sourceUrl };
}

async function search(tenantId: string, text: string, semantic: boolean, restricted: boolean) {
  const query = text.trim().slice(0, 1500).toWellFormed();
  if (!query) return [];
  const chunk = restricted ? 'restrictedChunk' : 'chunk';
  const kinds = restricted ? [chunk] : [chunk, 'knowledge'];
  const hasEmbeddings = semantic && process.env.EMBEDDING_API_KEY && await db.record.findFirst({
    where: { tenantId, kind: chunk, status: 'active', meta: { contains: '"vector":' } }, select: { id: true },
  });
  const index = hasEmbeddings ? await embed([query]) : null;
  let rows: Candidate[];
  if (index && pgvectorEnabled()) {
    const [vector] = index.vectors;
    // Keep the nearest semantic results even if they predate the lexical pool.
    rows = await db.$queryRaw<Candidate[]>`
      WITH nearest AS (
        SELECT * FROM radmio.match_knowledge(${tenantId}, ${index.model}, ${JSON.stringify(vector)}, ${restricted})
      ), recent AS (
        SELECT id FROM radmio."Record"
        WHERE "tenantId"=${tenantId} AND status='active' AND kind IN (${chunk}, ${restricted ? chunk : 'knowledge'})
        ORDER BY "createdAt" DESC, id LIMIT 2000
      )
      SELECT r.id, r.title, r.body, (r.meta::jsonb - 'vector')::text AS meta, n.similarity
      FROM radmio."Record" r LEFT JOIN nearest n ON n.id = r.id
      WHERE r."tenantId"=${tenantId} AND r.status='active' AND r.kind IN (${chunk}, ${restricted ? chunk : 'knowledge'})
        AND (n.id IS NOT NULL OR r.id IN (SELECT id FROM recent))`;
  } else {
    rows = await db.record.findMany({
      where: { tenantId, kind: { in: kinds }, status: 'active' }, take: 2000,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], select: { id: true, title: true, body: true, meta: true },
    });
    if (index) for (const row of rows) {
      const m = metadata<Excerpt>(row.meta);
      if (m.model === index.model && m.vector) row.similarity = cosine(m.vector, index.vectors[0]);
    }
  }
  return rerank(query, rows).map(source);
}

// Agent workflows always use this entrypoint, including runs initiated by an owner.
export function retrieve(tenantId: string, query: string, semantic: boolean) {
  return search(tenantId, query, semantic, false);
}

export function restrictedSearch(user: { tenantId: string; role: string }, query: string, semantic: boolean) {
  requireRole(user.role, 'admin', 'owner');
  return search(user.tenantId, query, semantic, true);
}

export async function readCitation(tenantId: string, id: string) {
  const row = await db.record.findFirst({ where: { tenantId, id, kind: { in: ['chunk', 'knowledge'] }, status: 'active' } });
  if (!row) throw new RequestError('This source is no longer available.', 404);
  return source(row);
}

export async function manageDocument(tenantId: string, id: string, action: 'delete' | 'workspace' | 'restricted', userId: string) {
  return db.$transaction(async tx => {
    const record = await tx.record.findFirst({ where: { tenantId, id, kind: { in: ['document', 'restrictedDocument'] } } });
    if (!record) throw new RequestError('Document not found.', 404);
    const restricted = record.kind === 'restrictedDocument';
    const document = { tenantId, id, kind: record.kind };
    const chunks = {
      tenantId, kind: restricted ? 'restrictedChunk' : 'chunk',
      meta: { contains: `"documentId":${JSON.stringify(id)}` },
    };
    const remove = action === 'delete', lock = action === 'restricted';
    const parent = remove ? await tx.record.deleteMany({ where: document })
      : await tx.record.updateMany({ where: document, data: { kind: lock ? 'restrictedDocument' : 'document' } });
    const children = remove ? await tx.record.deleteMany({ where: chunks })
      : await tx.record.updateMany({ where: chunks, data: { kind: lock ? 'restrictedChunk' : 'chunk' } });
    if (parent.count !== 1 || children.count !== metadata<{ chunks: number }>(record.meta).chunks)
      throw new RequestError('The document changed. Refresh before trying again.', 409);
    await tx.record.create({ data: {
      tenantId, kind: 'audit', title: remove ? 'Document removed' : 'Document access changed',
      body: userId, meta: JSON.stringify({ documentId: id, action }),
    } });
  });
}
