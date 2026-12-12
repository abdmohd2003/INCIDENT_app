CREATE TYPE "ExplanationStatus" AS ENUM ('QUEUED', 'PROCESSING', 'READY', 'FAILED');

CREATE TABLE "IncidentExplanation" (
    "id" TEXT NOT NULL,
    "incidentId" TEXT NOT NULL,
    "sourceHash" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "status" "ExplanationStatus" NOT NULL DEFAULT 'QUEUED',
    "result" JSONB,
    "errorCode" TEXT,
    "generatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "IncidentExplanation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "IncidentExplanation_source_key"
ON "IncidentExplanation"("incidentId", "sourceHash", "provider", "model", "promptVersion");
CREATE INDEX "IncidentExplanation_incidentId_createdAt_idx" ON "IncidentExplanation"("incidentId", "createdAt");
ALTER TABLE "IncidentExplanation" ADD CONSTRAINT "IncidentExplanation_incidentId_fkey"
FOREIGN KEY ("incidentId") REFERENCES "Incident"("id") ON DELETE CASCADE ON UPDATE CASCADE;
