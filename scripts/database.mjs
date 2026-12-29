import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
if(existsSync('.env'))process.loadEnvFile('.env');
const url=process.env.DATABASE_URL||'';
if(!url){console.error('DATABASE_URL is required. Use .env.example for local SQLite, or configure a persistent PostgreSQL URL for hosting.');process.exit(1);}
if(process.env.VERCEL&&url.startsWith('file:')){console.error('Vercel requires a persistent PostgreSQL DATABASE_URL. Local SQLite is only supported outside serverless deployment.');process.exit(1);}
const schema=/^postgres(?:ql)?:/.test(url)?'prisma/schema.postgres.prisma':'prisma/schema.prisma';
const command=process.argv[2]||'generate';
if(!['generate','push'].includes(command))throw Error('Unsupported database command');
if(command==='push' && schema!=='prisma/schema.prisma')throw Error('Use the reviewed additive migrations for PostgreSQL.');
if(command==='push' && /^file:\.\/[a-zA-Z0-9_.-]+\.db$/.test(url)){
 const name='prisma/'+url.slice(7);
 if(!existsSync(name)){const {DatabaseSync}=await import('node:sqlite');new DatabaseSync(name).close();}
}
const result=spawnSync(process.execPath,['node_modules/prisma/build/index.js',...(command==='push'?['db','push']:['generate']),'--schema',schema],{stdio:'inherit',env:process.env});
process.exit(result.status??1);
