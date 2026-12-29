import "dotenv/config";
import { PrismaClient } from "@prisma/client";

if (!process.env.DATABASE_URL) {
  console.error(
    "DATABASE_URL must be set in the environment or backend .env file.",
  );
  process.exitCode = 1;
} else {
  const prisma = new PrismaClient();

  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
    console.log("Database connection check succeeded.");
  } catch (error) {
    const errorCode = error?.code || error?.name || "UnknownError";
    console.error(`Database connection check failed (${errorCode}).`);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}
