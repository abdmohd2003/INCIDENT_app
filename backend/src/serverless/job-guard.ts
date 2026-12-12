import type { Prisma } from "@prisma/client";
export type JobGuard = <T>(
  action: (tx: Prisma.TransactionClient) => Promise<T>,
) => Promise<T>;
export class JobLeaseLost extends Error {
  constructor() {
    super("Job lease is no longer owned");
  }
}
