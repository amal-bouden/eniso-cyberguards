import { createClient } from '@libsql/client';
import { prisma } from './prisma';
import { hashPassword, generateSalt, hashFlag } from './crypto';
import { WORKSHOP_CHALLENGES } from '@/prisma/seed-workshop';

let initPromise: Promise<void> | null = null;
let isInitialized = false;

// Tables and indexes, matching prisma/schema.prisma. All statements are idempotent.
const DDL_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS "InviteCode" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "maxUses" INTEGER NOT NULL DEFAULT 1,
    "uses" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" DATETIME
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "InviteCode_code_key" ON "InviteCode"("code");`,

  `CREATE TABLE IF NOT EXISTS "Team" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "captainId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Team_name_key" ON "Team"("name");`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Team_code_key" ON "Team"("code");`,

  `CREATE TABLE IF NOT EXISTS "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "username" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'MEMBER',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "inviteCodeId" TEXT,
    "teamId" TEXT,
    "isCaptain" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "User_inviteCodeId_fkey" FOREIGN KEY ("inviteCodeId") REFERENCES "InviteCode" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "User_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team" ("id") ON DELETE SET NULL ON UPDATE CASCADE
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "User_username_key" ON "User"("username");`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key" ON "User"("email");`,

  `CREATE TABLE IF NOT EXISTS "Challenge" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "flagHash" TEXT NOT NULL,
    "flagSalt" TEXT NOT NULL,
    "hint" TEXT,
    "instanceUrl" TEXT,
    "isPerUserInstance" BOOLEAN NOT NULL DEFAULT true,
    "isDraft" BOOLEAN NOT NULL DEFAULT true,
    "competition" TEXT NOT NULL DEFAULT 'workshop',
    "hints" TEXT,
    "maxAttempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  );`,

  `CREATE TABLE IF NOT EXISTS "Solve" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "challengeId" TEXT NOT NULL,
    "solvedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "points" INTEGER,
    "basePoints" INTEGER,
    "speedBonus" INTEGER,
    "firstBloodBonus" INTEGER,
    "timeTakenSeconds" INTEGER,
    "isFirstBlood" BOOLEAN NOT NULL DEFAULT false,
    "teamId" TEXT,
    CONSTRAINT "Solve_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Solve_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Solve_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "Challenge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Solve_userId_challengeId_key" ON "Solve"("userId", "challengeId");`,

  `CREATE TABLE IF NOT EXISTS "ChallengeStart" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "challengeId" TEXT NOT NULL,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChallengeStart_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChallengeStart_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "Challenge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ChallengeStart_userId_challengeId_key" ON "ChallengeStart"("userId", "challengeId");`,

  `CREATE TABLE IF NOT EXISTS "HintUnlock" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "challengeId" TEXT NOT NULL,
    "hintIndex" INTEGER NOT NULL,
    "cost" INTEGER NOT NULL,
    "unlockedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HintUnlock_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HintUnlock_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "Challenge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "HintUnlock_userId_challengeId_hintIndex_key" ON "HintUnlock"("userId", "challengeId", "hintIndex");`,

  `CREATE TABLE IF NOT EXISTS "FlagAttempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "challengeId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FlagAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FlagAttempt_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "Challenge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  );`,
  `CREATE INDEX IF NOT EXISTS "FlagAttempt_userId_challengeId_idx" ON "FlagAttempt"("userId", "challengeId");`,

  `CREATE TABLE IF NOT EXISTS "Setting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  );`,
];

// Columns added after the first release. Older databases get them via ALTER TABLE;
// "duplicate column" errors on up-to-date databases are expected and ignored.
const COLUMN_UPGRADES = [
  `ALTER TABLE "User" ADD COLUMN "teamId" TEXT;`,
  `ALTER TABLE "User" ADD COLUMN "isCaptain" BOOLEAN NOT NULL DEFAULT false;`,
  `ALTER TABLE "Challenge" ADD COLUMN "competition" TEXT NOT NULL DEFAULT 'workshop';`,
  `ALTER TABLE "Challenge" ADD COLUMN "hints" TEXT;`,
  `ALTER TABLE "Challenge" ADD COLUMN "maxAttempts" INTEGER NOT NULL DEFAULT 0;`,
  `ALTER TABLE "Solve" ADD COLUMN "points" INTEGER;`,
  `ALTER TABLE "Solve" ADD COLUMN "basePoints" INTEGER;`,
  `ALTER TABLE "Solve" ADD COLUMN "speedBonus" INTEGER;`,
  `ALTER TABLE "Solve" ADD COLUMN "firstBloodBonus" INTEGER;`,
  `ALTER TABLE "Solve" ADD COLUMN "timeTakenSeconds" INTEGER;`,
  `ALTER TABLE "Solve" ADD COLUMN "isFirstBlood" BOOLEAN NOT NULL DEFAULT false;`,
  `ALTER TABLE "Solve" ADD COLUMN "teamId" TEXT;`,
];

async function runAutoInit() {
  if (isInitialized) return;

  let url = process.env.TURSO_DATABASE_URL || process.env.DATABASE_URL || '';
  const authToken = process.env.TURSO_AUTH_TOKEN;

  if ((!url || url.includes('dummy-build')) && authToken) {
    url = process.env.TURSO_DATABASE_URL || 'libsql://cyberguards-amal-bouden.aws-ap-northeast-1.turso.io';
  }

  console.log('🔄 Checking / initializing database tables...');

  // 1. Create tables via LibSQL client if connecting to Turso or SQLite
  if (url.startsWith('libsql://') || authToken) {
    const libsql = createClient({ url, authToken });
    for (const sql of DDL_STATEMENTS) {
      try {
        await libsql.execute(sql);
      } catch (e: any) {
        console.warn(`DDL warning: ${e.message}`);
      }
    }
    for (const sql of COLUMN_UPGRADES) {
      try {
        await libsql.execute(sql);
      } catch (e: any) {
        if (!/duplicate column/i.test(e?.message || '')) console.warn(`Column upgrade warning: ${e.message}`);
      }
    }
  }

  // 2. Check if challenges exist; if not, seed them
  try {
    const existingCount = await prisma.challenge.count();
    if (existingCount === 0) {
      console.log('🌱 Database is empty. Seeding challenges, invite codes, and admins...');

      // A: Invite codes (generous quota for competition)
      const inv1 = await prisma.inviteCode.upsert({
        where: { code: 'CYBERGUARDS-2026-CTF' },
        update: { maxUses: 1000 },
        create: { code: 'CYBERGUARDS-2026-CTF', maxUses: 1000, uses: 0 }
      });
      await prisma.inviteCode.upsert({
        where: { code: 'SPARTAN-2026-CTF' },
        update: { maxUses: 1000 },
        create: { code: 'SPARTAN-2026-CTF', maxUses: 1000, uses: 0 }
      });
      await prisma.inviteCode.upsert({
        where: { code: 'ENISO-JOIN-2026' },
        update: { maxUses: 1000 },
        create: { code: 'ENISO-JOIN-2026', maxUses: 1000, uses: 0 }
      });

      // B: Admin users
      await prisma.user.upsert({
        where: { username: 'FLUTTERSHY' },
        update: {},
        create: {
          username: 'FLUTTERSHY',
          email: 'boudenammal02@gmail.com',
          passwordHash: hashPassword('SpartanAdmin2026!'),
          role: 'ADMIN',
          inviteCodeId: inv1.id
        }
      });
      await prisma.user.upsert({
        where: { username: 'admin' },
        update: {},
        create: {
          username: 'admin',
          email: 'admin@cyberguards.tn',
          passwordHash: hashPassword('CyberGuards2026!'),
          role: 'ADMIN',
          inviteCodeId: inv1.id
        }
      });

      // C: Seed all 9 challenges
      for (const ch of WORKSHOP_CHALLENGES) {
        const salt = generateSalt();
        const flagHash = hashFlag(ch.flag, salt);
        await prisma.challenge.create({
          data: {
            title: ch.title,
            category: ch.category,
            description: ch.description,
            points: ch.points,
            flagSalt: salt,
            flagHash,
            hint: ch.hint,
            instanceUrl: ch.instanceUrl,
            isPerUserInstance: ch.isPerUserInstance,
            isDraft: ch.isDraft
          }
        });
      }
      console.log('✅ Auto-seed completed successfully!');
    }
    isInitialized = true;
  } catch (err) {
    console.error('Error during auto-seed verification:', err);
  }
}

export async function ensureDatabaseInitialized(): Promise<void> {
  if (isInitialized) return;
  if (!initPromise) {
    initPromise = runAutoInit().finally(() => {
      initPromise = null;
    });
  }
  return initPromise;
}
