import { PrismaClient } from '@prisma/client';
import { PrismaLibSQL } from '@prisma/adapter-libsql';
import { createClient } from '@libsql/client';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createPrismaClient(): PrismaClient {
  let url = process.env.TURSO_DATABASE_URL || process.env.DATABASE_URL || '';
  const authToken = process.env.TURSO_AUTH_TOKEN;

  // Protect against dummy-build fallback remaining at runtime when connecting to cloud DB
  if ((!url || url.includes('dummy-build')) && authToken) {
    url = process.env.TURSO_DATABASE_URL || 'libsql://cyberguards-amal-bouden.aws-ap-northeast-1.turso.io';
  }

  if (url.startsWith('libsql://') || authToken) {
    const libsql = createClient({
      url,
      authToken,
    });
    const adapter = new PrismaLibSQL(libsql);
    return new PrismaClient({
      adapter,
      log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
    });
  }

  return new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
  });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
