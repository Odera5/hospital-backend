import "dotenv/config";
import { prisma } from "../src/lib/prisma.js";
import { runUnverifiedClinicCleanup } from "../src/services/unverifiedClinicCleanupService.js";

const apply = process.argv.includes("--apply");

try {
  const summary = await runUnverifiedClinicCleanup({
    dryRun: !apply,
  });
  if (summary.errors > 0) process.exitCode = 1;
} catch (error) {
  console.error("Unverified clinic cleanup failed:", error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
