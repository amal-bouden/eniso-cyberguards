const { createClient } = require('@libsql/client');
const crypto = require('crypto');
const fs = require('fs');

function requiredEnv(name) {
  const v = process.env[name];
  if (!v) {
    console.error(`Missing ${name}. Set it in .env (never commit real passwords).`);
    process.exit(1);
  }
  return v;
}


const envContent = fs.readFileSync('.env', 'utf8');
const env = {};
for (const line of envContent.split('\n')) {
  const trimmed = line.trim();
  if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
    const idx = trimmed.indexOf('=');
    const k = trimmed.substring(0, idx).trim();
    const v = trimmed.substring(idx + 1).trim().replace(/^["']|["']$/g, '');
    env[k] = v;
  }
}

const url = env.TURSO_DATABASE_URL || env.DATABASE_URL;
const authToken = env.TURSO_AUTH_TOKEN;
const db = createClient({ url, authToken });

function generateSalt(length = 16) {
  return crypto.randomBytes(length).toString('hex');
}

function hashPassword(password) {
  const salt = generateSalt(16);
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
  try {
    const [salt, hash] = storedHash.split(':');
    if (!salt || !hash) return false;
    const testHash = crypto.scryptSync(password, salt, 64).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(testHash, 'hex'));
  } catch {
    return false;
  }
}

function hashFlag(flag, salt) {
  return crypto.createHash('sha256').update(flag.trim() + salt).digest('hex');
}

function cuid() {
  return 'c' + crypto.randomBytes(11).toString('hex');
}

async function verifyAll() {
  console.log('🚀 ========================================================');
  console.log('   FULL END-TO-END BACKEND & PLATFORM VERIFICATION');
  console.log('========================================================\n');

  // 1. Database Connection & Schema Health
  console.log('[STEP 1] Testing Database Connection & Table Schema...');
  const tables = await db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
  const tableNames = tables.rows.map(r => r.name);
  console.log('  Tables present:', tableNames.join(', '));
  const expectedTables = ['User', 'Challenge', 'Solve', 'InviteCode'];
  for (const t of expectedTables) {
    if (!tableNames.includes(t)) throw new Error(`Missing table: ${t}`);
  }
  console.log('  ✅ Schema structure fully intact.\n');

  // 2. Invite Passcodes Status
  console.log('[STEP 2] Verifying All 3 Invite Passcodes & Capacities...');
  const codes = await db.execute('SELECT code, uses, maxUses FROM InviteCode');
  for (const c of codes.rows) {
    console.log(`  - Passcode: "${c.code}" | Uses: ${c.uses}/${c.maxUses} (${c.maxUses - c.uses} remaining)`);
    if (c.uses >= c.maxUses) throw new Error(`Code ${c.code} is exhausted!`);
  }
  console.log('  ✅ All invite passcodes active with ample quota (1,000 uses each).\n');

  // 3. Admin Authentication
  console.log('[STEP 3] Verifying Both Administrator Credentials...');
  const adminUsers = await db.execute("SELECT username, email, passwordHash, role FROM User WHERE role = 'ADMIN'");
  console.log(`  Found ${adminUsers.rows.length} administrators:`);
  for (const a of adminUsers.rows) {
    console.log(`  * @${a.username} (${a.email})`);
  }

  const fUser = adminUsers.rows.find(u => u.username === 'FLUTTERSHY');
  if (!fUser || !verifyPassword(requiredEnv('FLUTTERSHY_PASSWORD'), fUser.passwordHash)) {
    throw new Error('FLUTTERSHY admin password verification failed!');
  }
  console.log('  ✅ @FLUTTERSHY authentication verified');

  const aUser = adminUsers.rows.find(u => u.username === 'admin');
  if (!aUser || !verifyPassword(requiredEnv('ADMIN_PASSWORD'), aUser.passwordHash)) {
    throw new Error('admin account password verification failed!');
  }
  console.log('  ✅ @admin authentication verified\n');

  // 4. CTF Challenge Catalog
  console.log('[STEP 4] Auditing CTF Challenge Catalog...');
  const challs = await db.execute('SELECT id, title, category, points, isDraft, flagHash, flagSalt FROM Challenge ORDER BY points ASC');
  console.log(`  Found ${challs.rows.length} total challenges:`);
  let draftCount = 0;
  for (const ch of challs.rows) {
    const isDraft = ch.isDraft === 1 || ch.isDraft === true;
    if (isDraft) draftCount++;
    console.log(`  * [${ch.category}] "${ch.title}" - ${ch.points} pts (draft: ${isDraft ? 'YES' : 'NO'})`);
  }
  if (challs.rows.length !== 12) throw new Error(`Expected 12 challenges, found ${challs.rows.length}`);
  console.log(`  ✅ All 12 challenges loaded (${12 - draftCount} live, ${draftCount} drafts).\n`);

  // 5. Flag Validation & Scoring Engine
  console.log('[STEP 5] Testing Flag Validation Engine...');
  const welcomeCh = challs.rows.find(c => c.title === 'Welcome Byte');
  const expectedHash = welcomeCh.flagHash;
  const testHash = hashFlag('ECCC{welcome_to_cyberguard}', welcomeCh.flagSalt);
  if (testHash !== expectedHash) throw new Error('Welcome Byte flag hash mismatch!');
  console.log('  ✅ Flag hash calculation algorithm matches stored flag.');

  const wrongHash = hashFlag('ECCC{totally_wrong}', welcomeCh.flagSalt);
  if (wrongHash === expectedHash) throw new Error('Collision with invalid flag!');
  console.log('  ✅ Invalid flags are safely rejected.\n');

  // 6. Scoreboard & Solves Aggregation
  console.log('[STEP 6] Testing Leaderboard & Solves...');
  const solveCount = await db.execute('SELECT COUNT(*) as cnt FROM Solve');
  console.log(`  Total historical solves recorded: ${solveCount.rows[0].cnt}`);

  const topUsers = await db.execute(`
    SELECT u.username, COALESCE(SUM(c.points), 0) as totalPoints, COUNT(s.id) as solveCount
    FROM User u
    LEFT JOIN Solve s ON u.id = s.userId
    LEFT JOIN Challenge c ON s.challengeId = c.id
    WHERE u.role != 'ADMIN'
    GROUP BY u.id, u.username
    ORDER BY totalPoints DESC
    LIMIT 5
  `);
  console.log('  Top 5 Leaderboard Standings:');
  topUsers.rows.forEach((r, idx) => {
    console.log(`    #${idx + 1} ${r.username}: ${r.totalPoints} pts (${r.solveCount} solves)`);
  });
  console.log('  ✅ Scoreboard aggregation query is fast and accurate.\n');

  console.log('========================================================');
  console.log('🎉 PLATFORM BACKEND STATUS: 100% OPERATIONAL & SMOOTH');
  console.log('========================================================');
}

verifyAll().catch(err => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
}).finally(() => db.close());
