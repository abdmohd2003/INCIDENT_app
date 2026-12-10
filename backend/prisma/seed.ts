import "dotenv/config";
import { prisma } from "../src/lib/prisma.js";
import { seedDemo } from "../src/demo/seed.js";

if (process.env.DEMO_MODE !== "true") {
  throw new Error("Seeding is restricted to a dedicated fictional demo database. Set DEMO_MODE=true explicitly.");
}
try {
  console.log("Fictional demo fixtures prepared:", await seedDemo(prisma));
} finally {
  await prisma.$disconnect();
}
