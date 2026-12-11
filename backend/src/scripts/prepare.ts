import { spawnSync } from "node:child_process";
import { prisma } from "../lib/prisma.js";
import { assertDemoDataset } from "../demo/dataset.js";
import { seedDemo } from "../demo/seed.js";
import { DEMO_INCIDENT_IDS, DEMO_USER_IDS } from "../demo/constants.js";

const migration = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { stdio: "inherit" });
if (migration.error || migration.status !== 0) {
  console.error("Database migrations failed; application startup has been stopped.");
  process.exit(1);
}

try {
  if (process.env.DEMO_MODE === "true") {
    await assertDemoDataset(prisma);
    const [users, incidents] = await Promise.all([prisma.user.count(), prisma.incident.count()]);
    if (users === 0 && incidents === 0) {
      await seedDemo(prisma);
      console.info("Initial fictional demo dataset prepared.");
    } else if (users !== DEMO_USER_IDS.length || incidents !== DEMO_INCIDENT_IDS.length) {
      throw new Error("The demo dataset is incomplete. Repair it explicitly with seed:demo before starting.");
    } else {
      console.info("Existing fictional dataset preserved; cached AI results remain valid.");
    }
  } else if (await prisma.workspace.count({ where: { isDemo: true } })) {
    throw new Error("Product mode requires a separate database from the fictional demo. Existing data was preserved; use a new database and volumes.");
  }
} finally { await prisma.$disconnect(); }
