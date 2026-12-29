BEGIN;
SET LOCAL search_path=radmio,pg_catalog;
DO $$
DECLARE r text;
BEGIN
 FOREACH r IN ARRAY ARRAY['rm_migration','rm_app','rm_auth','rm_worker','rm_audit'] LOOP
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
   EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOBYPASSRLS',r);
  ELSIF EXISTS(SELECT FROM pg_roles WHERE rolname=r AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolcanlogin)) THEN
   RAISE EXCEPTION 'Unsafe group role %',r;
  END IF;
 END LOOP;
END $$;
GRANT USAGE ON SCHEMA radmio TO rm_app,rm_worker,rm_auth,rm_audit,rm_migration;
GRANT CREATE ON SCHEMA radmio TO rm_migration;
CREATE UNIQUE INDEX "User_tenant_id" ON "User"("tenantId",id);
CREATE UNIQUE INDEX "Record_tenant_id" ON "Record"("tenantId",id);
CREATE INDEX "Record_page" ON "Record"("tenantId",kind,"createdAt" DESC,id);
CREATE INDEX "Session_expiry" ON "Session"("expiresAt");
ALTER TABLE "Turn" ADD CONSTRAINT turn_owner FOREIGN KEY ("tenantId","userId") REFERENCES "User"("tenantId",id) NOT VALID;
ALTER TABLE "Turn" VALIDATE CONSTRAINT turn_owner;
CREATE TABLE "Customer"(
 "tenantId" text REFERENCES "Tenant"(id),id text,identity text NOT NULL,
 PRIMARY KEY("tenantId",id), UNIQUE("tenantId",identity));
CREATE TABLE "Lead"(
 "tenantId" text,id text,"customerId" text NOT NULL,stage text NOT NULL,
 PRIMARY KEY("tenantId",id),FOREIGN KEY("tenantId","customerId") REFERENCES "Customer"("tenantId",id));
CREATE TABLE "Task"(
 "tenantId" text REFERENCES "Tenant"(id),id text,title text NOT NULL,status text NOT NULL,
 PRIMARY KEY("tenantId",id));
CREATE TABLE "AuditLog"(
 "tenantId" text REFERENCES "Tenant"(id),id text,actor text NOT NULL,operation text NOT NULL,
 details jsonb NOT NULL DEFAULT '{}',"createdAt" timestamptz DEFAULT now() NOT NULL,
 PRIMARY KEY("tenantId",id));
CREATE INDEX audit_page ON "AuditLog"("tenantId","createdAt" DESC,id);
INSERT INTO "Customer" SELECT "tenantId",min(id),title FROM "Record" WHERE kind='lead' GROUP BY "tenantId",title;
INSERT INTO "Lead" SELECT r."tenantId",r.id,c.id,r.status FROM "Record" r JOIN "Customer" c ON c."tenantId"=r."tenantId" AND c.identity=r.title WHERE r.kind='lead';
INSERT INTO "Task" SELECT "tenantId",id,title,status FROM "Record" WHERE kind='task';
DO $$ BEGIN
 IF (SELECT count(*) FROM "Record" WHERE kind='lead')<>(SELECT count(*) FROM "Lead") OR
    (SELECT count(*) FROM "Record" WHERE kind='task')<>(SELECT count(*) FROM "Task") THEN
  RAISE EXCEPTION 'Reconciliation failed';
 END IF;
 IF to_regclass('radmio."KnowledgeVector"') IS NOT NULL THEN
  ALTER TABLE "KnowledgeVector" ADD CONSTRAINT vector_owner FOREIGN KEY("tenantId","recordId") REFERENCES "Record"("tenantId",id) ON DELETE CASCADE;
 END IF;
END $$;
CREATE FUNCTION radmio.scope() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('radmio.tenant',true),'') $$;
DO $$
DECLARE t text; predicate text;
BEGIN
 FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='radmio' AND tablename NOT IN ('RateBucket','_prisma_migrations') LOOP
  predicate:=CASE t WHEN 'Tenant' THEN 'id=radmio.scope()'
  WHEN 'Session' THEN 'EXISTS(SELECT FROM radmio."User" u WHERE u.id="userId" AND u."tenantId"=radmio.scope())'
  ELSE '"tenantId"=radmio.scope()' END;
  EXECUTE format('ALTER TABLE radmio.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE radmio.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY tenant_scope ON radmio.%I FOR ALL TO rm_app,rm_worker,rm_audit,rm_auth USING (%s) WITH CHECK (%s)',t,predicate,predicate);
  IF t NOT IN ('Session','User','Tenant','AuditLog') THEN
   EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON radmio.%I TO rm_app,rm_worker',t);
  END IF;
 END LOOP;
END $$;
GRANT SELECT ON "Tenant" TO rm_app,rm_worker,rm_auth;
GRANT SELECT(id,"tenantId",role) ON "User" TO rm_app,rm_worker;
GRANT SELECT,INSERT,UPDATE,DELETE ON "User","Session" TO rm_auth;
GRANT INSERT ON "AuditLog" TO rm_app,rm_worker,rm_auth;
GRANT SELECT ON "AuditLog" TO rm_audit;
GRANT SELECT,INSERT,UPDATE,DELETE ON "RateBucket" TO rm_auth,rm_app,rm_worker;
CREATE FUNCTION radmio.protect_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.kind='audit' THEN RAISE EXCEPTION 'Immutable audit record'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER immutable_audit BEFORE UPDATE OR DELETE ON "Record" FOR EACH ROW EXECUTE FUNCTION radmio.protect_audit();
COMMIT;
