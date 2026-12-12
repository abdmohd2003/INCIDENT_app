ALTER TABLE "Workspace" ADD COLUMN "issueCounter" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Incident" ADD COLUMN "number" INTEGER;
WITH numbered AS (
 SELECT id, ROW_NUMBER() OVER (PARTITION BY "workspaceId" ORDER BY "createdAt", id)::int AS n FROM "Incident"
) UPDATE "Incident" SET "number" = numbered.n FROM numbered WHERE "Incident".id = numbered.id;
UPDATE "Workspace" w SET "issueCounter" = COALESCE((SELECT MAX("number") FROM "Incident" WHERE "workspaceId" = w.id), 0);
CREATE UNIQUE INDEX "Incident_workspaceId_number_key" ON "Incident"("workspaceId", "number");
CREATE TABLE "SavedView" (
 "id" TEXT PRIMARY KEY, "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE,
 "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE, "name" TEXT NOT NULL,
 "shared" BOOLEAN NOT NULL DEFAULT false, "filters" JSONB NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "SavedView_workspaceId_userId_idx" ON "SavedView"("workspaceId", "userId");
CREATE TABLE "IssueTemplate" (
 "id" TEXT PRIMARY KEY, "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE,
 "name" TEXT NOT NULL, "title" TEXT NOT NULL DEFAULT '', "description" TEXT NOT NULL,
 "severity" "IncidentSeverity" NOT NULL DEFAULT 'SEV3', "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "IssueTemplate_workspaceId_idx" ON "IssueTemplate"("workspaceId");
