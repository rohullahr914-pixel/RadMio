-- Optional PostgreSQL add-on after the core migrations. Run as a migrations
-- administrator. Keeps v0.2 JSON embeddings intact for portable rollback.
BEGIN;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;
-- Respect an existing vector installation (including Supabase's extensions).
DO $$
DECLARE ext_schema text;
BEGIN
  SELECT n.nspname INTO STRICT ext_schema
    FROM pg_catalog.pg_extension e JOIN pg_catalog.pg_namespace n ON e.extnamespace = n.oid
    WHERE e.extname = 'vector';
  PERFORM set_config('search_path', format('pg_catalog, %I', ext_schema), true);
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='radmio_app') THEN
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO radmio_app', ext_schema);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS radmio."KnowledgeVector" (
  "recordId" text PRIMARY KEY REFERENCES radmio."Record"(id) ON DELETE CASCADE,
  "tenantId" text NOT NULL REFERENCES radmio."Tenant"(id),
  model text NOT NULL,
  embedding vector NOT NULL
);
CREATE INDEX IF NOT EXISTS "KnowledgeVector_tenant_model_idx"
  ON radmio."KnowledgeVector"("tenantId", model);

CREATE OR REPLACE FUNCTION radmio.sync_knowledge_vector() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $$
BEGIN
  IF NEW.kind IN ('chunk','restrictedChunk') AND NEW.meta::jsonb->>'vector' IS NOT NULL THEN
    INSERT INTO radmio."KnowledgeVector" ("recordId", "tenantId", model, embedding)
    VALUES (NEW.id, NEW."tenantId", NEW.meta::jsonb->>'model', (NEW.meta::jsonb->>'vector')::vector)
    ON CONFLICT ("recordId") DO UPDATE SET "tenantId"=excluded."tenantId",
      model=excluded.model, embedding=excluded.embedding;
  ELSE
    DELETE FROM radmio."KnowledgeVector" WHERE "recordId"=NEW.id;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE TRIGGER sync_knowledge_vector
  AFTER INSERT OR UPDATE OF kind, meta, "tenantId" ON radmio."Record"
  FOR EACH ROW WHEN (NEW.kind IN ('chunk','restrictedChunk'))
  EXECUTE FUNCTION radmio.sync_knowledge_vector();

INSERT INTO radmio."KnowledgeVector" ("recordId","tenantId",model,embedding)
SELECT id, "tenantId", meta::jsonb->>'model', (meta::jsonb->>'vector')::vector
FROM radmio."Record"
WHERE kind IN ('chunk','restrictedChunk') AND meta::jsonb->>'vector' IS NOT NULL
ON CONFLICT ("recordId") DO NOTHING;

-- Exact, tenant-filtered cosine search with model and dimensionality isolation.
-- Only candidate IDs and scores return to the application, never vector values.
CREATE OR REPLACE FUNCTION radmio.match_knowledge(
  workspace text, requested_model text, query_text text, restricted boolean
) RETURNS TABLE(id text, similarity double precision)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $$
  SELECT v."recordId", 1 - (v.embedding <=> query_text::vector)
  FROM radmio."KnowledgeVector" v
  JOIN radmio."Record" r ON r.id = v."recordId" AND r."tenantId" = v."tenantId"
  WHERE v."tenantId" = workspace AND v.model = requested_model
    AND r.kind = CASE WHEN restricted THEN 'restrictedChunk' ELSE 'chunk' END
    AND r.status='active'
    AND vector_dims(v.embedding) = vector_dims(query_text::vector)
  ORDER BY v.embedding <=> query_text::vector
  LIMIT 50;
$$;

REVOKE ALL ON radmio."KnowledgeVector" FROM PUBLIC;
REVOKE ALL ON FUNCTION radmio.match_knowledge(text,text,text,boolean), radmio.sync_knowledge_vector() FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='radmio_app') THEN
    GRANT SELECT,INSERT,UPDATE,DELETE ON radmio."KnowledgeVector" TO radmio_app;
    GRANT EXECUTE ON FUNCTION radmio.match_knowledge(text,text,text,boolean) TO radmio_app;
  END IF;
END $$;
COMMIT;
