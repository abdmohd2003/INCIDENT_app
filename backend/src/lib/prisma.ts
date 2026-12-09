import "dotenv/config";

import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
  connectionTimeoutMillis: 3000,
  query_timeout: 5000,
  max: 10,
});

export const prisma = new PrismaClient({
  adapter,
});
