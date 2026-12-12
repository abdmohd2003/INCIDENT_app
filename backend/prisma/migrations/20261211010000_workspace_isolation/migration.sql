CREATE TABLE "Workspace" (
  "id" TEXT NOT NULL, "name" TEXT NOT NULL, "isDemo" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Workspace_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "WorkspaceMember" (
  "workspaceId" TEXT NOT NULL, "userId" TEXT NOT NULL, "role" "Role" NOT NULL DEFAULT 'VIEWER',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkspaceMember_pkey" PRIMARY KEY ("workspaceId", "userId")
);
CREATE TABLE "WorkspaceInvite" (
  "id" TEXT NOT NULL, "workspaceId" TEXT NOT NULL, "email" TEXT NOT NULL,
  "role" "Role" NOT NULL DEFAULT 'VIEWER', "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL, "acceptedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkspaceInvite_pkey" PRIMARY KEY ("id")
);
-- Preserve all existing data in one workspace. New organizations are created separately.
INSERT INTO "Workspace" ("id", "name", "isDemo", "updatedAt")
SELECT 'c000000000000000000000900', 'Existing workspace',
  EXISTS(SELECT 1 FROM "User" WHERE "id" = 'c000000000000000000000001')
  AND NOT EXISTS(SELECT 1 FROM "User" WHERE "id" NOT IN (
    'c000000000000000000000001', 'c000000000000000000000002',
    'c000000000000000000000003', 'c000000000000000000000004')), CURRENT_TIMESTAMP;
INSERT INTO "WorkspaceMember" ("workspaceId", "userId", "role")
SELECT 'c000000000000000000000900', "id", "role" FROM "User";
ALTER TABLE "AuthSession" ADD COLUMN "workspaceId" TEXT;
ALTER TABLE "Incident" ADD COLUMN "workspaceId" TEXT;
ALTER TABLE "Notification" ADD COLUMN "workspaceId" TEXT;
UPDATE "AuthSession" SET "workspaceId" = 'c000000000000000000000900';
UPDATE "Incident" SET "workspaceId" = 'c000000000000000000000900';
UPDATE "Notification" SET "workspaceId" = 'c000000000000000000000900';
ALTER TABLE "AuthSession" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "Incident" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "Notification" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "WorkspaceMember" ADD CONSTRAINT "WorkspaceMember_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkspaceMember" ADD CONSTRAINT "WorkspaceMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkspaceInvite" ADD CONSTRAINT "WorkspaceInvite_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_workspaceId_userId_fkey" FOREIGN KEY ("workspaceId", "userId") REFERENCES "WorkspaceMember"("workspaceId", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Incident" ADD CONSTRAINT "Incident_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "WorkspaceMember_userId_idx" ON "WorkspaceMember"("userId");
CREATE UNIQUE INDEX "WorkspaceInvite_tokenHash_key" ON "WorkspaceInvite"("tokenHash");
CREATE INDEX "WorkspaceInvite_workspaceId_expiresAt_idx" ON "WorkspaceInvite"("workspaceId", "expiresAt");
CREATE INDEX "Incident_workspaceId_createdAt_idx" ON "Incident"("workspaceId", "createdAt");
CREATE INDEX "Incident_workspaceId_status_severity_idx" ON "Incident"("workspaceId", "status", "severity");
CREATE INDEX "Incident_workspaceId_resolvedAt_idx" ON "Incident"("workspaceId", "resolvedAt");
CREATE INDEX "Notification_workspaceId_userId_createdAt_idx" ON "Notification"("workspaceId", "userId", "createdAt");
