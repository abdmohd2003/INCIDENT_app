ALTER TABLE "Workspace" ADD COLUMN "revision" TEXT NOT NULL DEFAULT '0';
CREATE TABLE "BackgroundJob" (
 "id" TEXT PRIMARY KEY, "workspaceId" TEXT NOT NULL, "kind" TEXT NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'PENDING', "payload" JSONB NOT NULL,
 "attempts" INTEGER NOT NULL DEFAULT 0, "maxAttempts" INTEGER NOT NULL DEFAULT 2,
 "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "leasedUntil" TIMESTAMP(3), "leaseToken" TEXT, "errorCode" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "BackgroundJob_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "BackgroundJob_status_check" CHECK (status IN ('PENDING','RUNNING','COMPLETED','FAILED')),
 CONSTRAINT "BackgroundJob_kind_check" CHECK (kind IN ('EXPLANATION','DRAFT','EMAIL')),
 CONSTRAINT "BackgroundJob_attempts_check" CHECK (attempts >= 0 AND "maxAttempts" BETWEEN 1 AND 3)
);
CREATE INDEX "BackgroundJob_status_availableAt_idx" ON "BackgroundJob"("status","availableAt");
CREATE INDEX "BackgroundJob_leasedUntil_idx" ON "BackgroundJob"("leasedUntil");
CREATE INDEX "BackgroundJob_updatedAt_idx" ON "BackgroundJob"("updatedAt");
CREATE TABLE "RuntimeLease" ("key" TEXT PRIMARY KEY,"token" TEXT NOT NULL,"expiresAt" TIMESTAMP(3) NOT NULL);
CREATE TABLE "BudgetWindow" ("key" TEXT PRIMARY KEY,"count" INTEGER NOT NULL,"expiresAt" TIMESTAMP(3) NOT NULL);
CREATE INDEX "BudgetWindow_expiresAt_idx" ON "BudgetWindow"("expiresAt");

-- A single-row polling lookup avoids scanning every issue on each browser refresh.
-- These updates run in the same transaction as the original mutation.
CREATE FUNCTION tracelorn_bump_revision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE row_data jsonb; workspace_id text; issue_id text;
BEGIN
 row_data := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
 workspace_id := row_data->>'workspaceId';
 IF workspace_id IS NULL THEN
   issue_id := COALESCE(row_data->>'incidentId', row_data->>'sourceId');
   SELECT "workspaceId" INTO workspace_id FROM "Incident" WHERE id = issue_id;
 END IF;
 IF workspace_id IS NOT NULL THEN
   UPDATE "Workspace" SET revision = gen_random_uuid()::text WHERE id = workspace_id;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER "revision_Incident" AFTER INSERT OR UPDATE OR DELETE ON "Incident" FOR EACH ROW EXECUTE FUNCTION tracelorn_bump_revision();
CREATE TRIGGER "revision_IncidentComment" AFTER INSERT OR UPDATE OR DELETE ON "IncidentComment" FOR EACH ROW EXECUTE FUNCTION tracelorn_bump_revision();
CREATE TRIGGER "revision_IncidentEvent" AFTER INSERT OR UPDATE OR DELETE ON "IncidentEvent" FOR EACH ROW EXECUTE FUNCTION tracelorn_bump_revision();
CREATE TRIGGER "revision_Notification" AFTER INSERT OR UPDATE OR DELETE ON "Notification" FOR EACH ROW EXECUTE FUNCTION tracelorn_bump_revision();
CREATE TRIGGER "revision_WorkspaceMember" AFTER INSERT OR UPDATE OR DELETE ON "WorkspaceMember" FOR EACH ROW EXECUTE FUNCTION tracelorn_bump_revision();
CREATE TRIGGER "revision_SavedView" AFTER INSERT OR UPDATE OR DELETE ON "SavedView" FOR EACH ROW EXECUTE FUNCTION tracelorn_bump_revision();
CREATE TRIGGER "revision_IssueTemplate" AFTER INSERT OR UPDATE OR DELETE ON "IssueTemplate" FOR EACH ROW EXECUTE FUNCTION tracelorn_bump_revision();
CREATE TRIGGER "revision_IssueAttachment" AFTER INSERT OR UPDATE OR DELETE ON "IssueAttachment" FOR EACH ROW EXECUTE FUNCTION tracelorn_bump_revision();
CREATE TRIGGER "revision_IssueTask" AFTER INSERT OR UPDATE OR DELETE ON "IssueTask" FOR EACH ROW EXECUTE FUNCTION tracelorn_bump_revision();
CREATE TRIGGER "revision_IssueWatcher" AFTER INSERT OR UPDATE OR DELETE ON "IssueWatcher" FOR EACH ROW EXECUTE FUNCTION tracelorn_bump_revision();
CREATE TRIGGER "revision_IssueLink" AFTER INSERT OR UPDATE OR DELETE ON "IssueLink" FOR EACH ROW EXECUTE FUNCTION tracelorn_bump_revision();
CREATE TRIGGER "revision_AutomationRule" AFTER INSERT OR UPDATE OR DELETE ON "AutomationRule" FOR EACH ROW EXECUTE FUNCTION tracelorn_bump_revision();
CREATE TRIGGER "revision_Integration" AFTER INSERT OR UPDATE OR DELETE ON "Integration" FOR EACH ROW EXECUTE FUNCTION tracelorn_bump_revision();
CREATE TRIGGER "revision_IncidentExplanation" AFTER INSERT OR UPDATE OR DELETE ON "IncidentExplanation" FOR EACH ROW EXECUTE FUNCTION tracelorn_bump_revision();
