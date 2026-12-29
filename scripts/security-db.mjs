import {PGlite} from '@electric-sql/pglite'
import {vector} from '@electric-sql/pglite-pgvector'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const db=new PGlite({extensions:{vector}})
const sql=file=>fs.readFileSync('prisma/'+file,'utf8')
for(const step of ['bootstrap','upgrade-v02','upgrade-v03','phase2','pgvector'])await db.exec(sql(step+'.postgres.sql'))
await db.exec(`INSERT INTO radmio."Tenant"(id,name) VALUES ('a','A'),('b','B');
INSERT INTO radmio."Record"(id,"tenantId",kind,title,body) VALUES ('l','b','lead','client',''),('t','b','task','Task','');`)
await db.exec(sql('migrations/202612290001_security_expand/migration.sql'))
const run=q=>db.exec(q)
const count=async t=>(await db.query('SELECT count(*)::int n FROM radmio."'+t+'"')).rows[0].n
for(const role of ['rm_app','rm_worker']){
 await run('SET ROLE '+role)
 assert.equal(await count('Tenant'),0)
 await run("BEGIN; SET LOCAL radmio.tenant='a'")
 assert.equal(await count('Tenant'),1)
 for(const table of ['Record','Lead','Customer','Task'])assert.equal(await count(table),0)
 await run(`UPDATE radmio."Task" SET title='bad';DELETE FROM radmio."Task";COMMIT`)
 assert.equal(await count('Tenant'),0)
 for(const query of [
  `INSERT INTO radmio."Task" VALUES ('b','foreign','bad','new')`,
  `INSERT INTO radmio."Lead" VALUES ('a','fake','l','new')`,
  `DELETE FROM radmio."AuditLog"`,
  `SELECT password FROM radmio."User"`]){
  await run("BEGIN; SET LOCAL radmio.tenant='a'")
  await assert.rejects(run(query),e=>['42501','23503'].includes(e.code))
  await run('ROLLBACK')
  assert.equal(await count('Tenant'),0)
 }
 await run("BEGIN; SET LOCAL radmio.tenant='b'")
 assert.equal(await count('Lead'),1)
 assert.equal((await db.query('SELECT title FROM radmio."Task"')).rows[0].title,'Task')
 await run('COMMIT; RESET ROLE')
}
await db.close()
console.log('PGlite PostgreSQL engine passed app/worker RLS, rollback, commit, foreign key, backfill and privilege checks')
