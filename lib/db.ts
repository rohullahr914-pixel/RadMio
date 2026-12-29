import { PrismaClient } from '@prisma/client';
import { resolve } from 'node:path';
const globalDb = globalThis as unknown as { db: PrismaClient };
let datasourceUrl=process.env.DATABASE_URL;
if(datasourceUrl&&/^postgres(?:ql)?:/.test(datasourceUrl)){
 const url=new URL(datasourceUrl);
 if(!url.searchParams.has('connection_limit'))url.searchParams.set('connection_limit','4');
 if(!url.searchParams.has('pool_timeout'))url.searchParams.set('pool_timeout','10');
 datasourceUrl=url.toString();
 if(url.hostname.endsWith('.pooler.supabase.com')||url.hostname.endsWith('.supabase.co')){
 url.searchParams.set('sslmode','require');
 url.searchParams.set('sslcert',resolve(process.cwd(),'prisma/supabase-ca.crt'));
 url.searchParams.set('sslaccept','strict');
 datasourceUrl=url.toString();
 }
}
export const db = globalDb.db || new PrismaClient(datasourceUrl?{datasources:{db:{url:datasourceUrl}}}:undefined);
if (process.env.NODE_ENV !== 'production') globalDb.db = db;
