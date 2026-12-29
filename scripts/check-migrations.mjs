import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
const pg = new PGlite({extensions:{vector}});
const sql = name=>fs.readFileSync('prisma/'+name+'.postgres.sql','utf8');
await pg.exec(sql('bootstrap'));
await pg.exec(`INSERT INTO radmio."Tenant" VALUES ('old','Legacy');
INSERT INTO radmio."User" VALUES ('legacy','old@example.test','hash','old');
INSERT INTO radmio."Record"(id,"tenantId",kind,title,body) VALUES ('legacy','old','knowledge','Original','Preserved');`);
await pg.exec(sql('upgrade-v02'));
await pg.exec(`CREATE ROLE radmio_app;
GRANT USAGE ON SCHEMA radmio TO radmio_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA radmio TO radmio_app;
INSERT INTO radmio."Tenant"(id,name) VALUES ('alpha','A'),('beta','B');
INSERT INTO radmio."Record"(id,"tenantId",kind,title,body,meta) VALUES
('a','alpha','chunk','plans','plans','{"vector":[1,0],"model":"foo"}'),('other','alpha','chunk','plans','plans','{"vector":[1,0,0],"model":"foo"}');`);
await pg.exec(sql('upgrade-v03'));
await pg.exec(sql('phase2'));
await pg.exec(sql('phase2'));
await pg.exec(sql('pgvector'));
await pg.exec(sql('pgvector'));
await pg.exec(`SET ROLE radmio_app;
INSERT INTO radmio."Record"(id,"tenantId",kind,title,body,meta) VALUES
('b','beta','chunk','plans','plans','{"vector":[1,0],"model":"foo"}'),
('c','alpha','restrictedChunk','plans','plans','{"vector":[1,0],"model":"foo"}'),
('d','alpha','chunk','plans','plans','{"vector":[1,0],"model":"bar"}'),
('e','alpha','chunk','plans','plans','{"vector":[0,1],"model":"foo"}');`);
assert.equal((await pg.query("SELECT body FROM radmio.\"Record\" WHERE id='legacy'")).rows[0].body,'Preserved');
assert.equal((await pg.query("SELECT role FROM radmio.\"User\" WHERE id='legacy'")).rows[0].role,'owner');
await pg.exec(`INSERT INTO radmio."AgentProfile" ("tenantId",agent,"voiceId",avatar) VALUES ('old','support','fixture','')`);
const matches=async(restricted=false)=>(await pg.query(`SELECT * FROM radmio.match_knowledge($1,$2,$3,$4)`,['alpha','foo','[1,0]',restricted])).rows;
assert.deepEqual(await matches(),[{id:'a',similarity:1},{id:'e',similarity:0}]);
assert.deepEqual(await matches(true),[{id:'c',similarity:1}]);
await pg.exec(`UPDATE radmio."Record" SET kind='restrictedChunk' WHERE id='e'; DELETE FROM radmio."Record" WHERE id='c';`);
assert.deepEqual(await matches(),[{id:'a',similarity:1}]);
assert.deepEqual(await matches(true),[{id:'e',similarity:0}]);
assert.equal((await pg.query('SELECT count(*)::int AS n FROM radmio."KnowledgeVector"')).rows[0].n,5);
await pg.close();
console.log('Passed pgvector migration, legacy backfill, runtime role, trigger, exact similarity, model, dimension, ACL and tenant checks.');

