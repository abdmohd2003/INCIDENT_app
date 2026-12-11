import "dotenv/config";

import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { databasePoolOptions } from "../config/database.js";

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
  ...databasePoolOptions,
});

export const prisma = new PrismaClient({
  adapter,
});
