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

function cuid() {
  return 'c' + crypto.randomBytes(11).toString('hex');
}

async function runTests() {
  console.log('🧪 ========================================================');
  console.log('   TESTING COMPREHENSIVE AUTH & INVITE CODE FLOW');
  console.log('========================================================\n');

  const testCodes = ['CYBERGUARDS-2026-CTF', 'SPARTAN-2026-CTF', 'ENISO-JOIN-2026'];
  const createdTestUserIds = [];

  // Test 1: Validate all 3 active codes exist and have available uses
  console.log('[TEST 1] Verifying all 3 Invite Codes in DB...');
  for (const code of testCodes) {
    const res = await db.execute({
      sql: 'SELECT id, code, uses, maxUses FROM InviteCode WHERE code = ?',
      args: [code]
    });
    if (res.rows.length === 0) throw new Error(`Code ${code} is missing from DB!`);
    const row = res.rows[0];
    console.log(`  ✅ Code: "${row.code}" | Uses: ${row.uses}/${row.maxUses}`);
    if (row.uses >= row.maxUses) throw new Error(`Code ${code} is exhausted!`);
  }

  // Test 2: Simulate registration with CYBERGUARDS-2026-CTF (default on register page)
  console.log('\n[TEST 2] Testing Registration with default code "CYBERGUARDS-2026-CTF"...');
  const codeRec = (await db.execute({
    sql: "SELECT id FROM InviteCode WHERE code = 'CYBERGUARDS-2026-CTF'",
    args: []
  })).rows[0];

  const testUser = `test_cadet_${Date.now().toString().slice(-4)}`;
  const testEmail = `${testUser}@test.eniso.tn`;
  const testPass = 'CadetSecurePass2026!';
  const uId = cuid();

  await db.execute({
    sql: "INSERT INTO User (id, username, email, passwordHash, role, inviteCodeId) VALUES (?, ?, ?, ?, 'MEMBER', ?)",
    args: [uId, testUser, testEmail, hashPassword(testPass), codeRec.id]
  });
  await db.execute({
    sql: 'UPDATE InviteCode SET uses = uses + 1 WHERE id = ?',
    args: [codeRec.id]
  });
  createdTestUserIds.push(uId);
  console.log(`  ✅ User @${testUser} registered successfully with CYBERGUARDS-2026-CTF!`);

  // Test 3: Authenticate login with newly registered user
  console.log('\n[TEST 3] Testing Login for new user...');
  const userCheck = (await db.execute({
    sql: 'SELECT passwordHash, role FROM User WHERE username = ?',
    args: [testUser]
  })).rows[0];
  const loginSuccess = verifyPassword(testPass, userCheck.passwordHash);
  if (!loginSuccess) throw new Error('Password verification failed for registered user!');
  console.log('  ✅ Login verification passed for newly registered recruit!');

  // Test 4: Verify Admin Accounts
  console.log('\n[TEST 4] Testing Admin Accounts Authentication...');
  const fluttershy = (await db.execute({
    sql: "SELECT username, passwordHash, role FROM User WHERE username = 'FLUTTERSHY'",
    args: []
  })).rows[0];
  if (!fluttershy || fluttershy.role !== 'ADMIN') throw new Error('FLUTTERSHY admin missing or wrong role!');
  const fLogin = verifyPassword(requiredEnv('FLUTTERSHY_PASSWORD'), fluttershy.passwordHash);
  if (!fLogin) throw new Error('FLUTTERSHY password verification failed!');
  console.log('  ✅ Admin @FLUTTERSHY authenticated');

  const admin = (await db.execute({
    sql: "SELECT username, passwordHash, role FROM User WHERE username = 'admin'",
    args: []
  })).rows[0];
  if (!admin || admin.role !== 'ADMIN') throw new Error('admin account missing or wrong role!');
  const aLogin = verifyPassword(requiredEnv('ADMIN_PASSWORD'), admin.passwordHash);
  if (!aLogin) throw new Error('admin password verification failed!');
  console.log('  ✅ Admin @admin authenticated');

  // Clean up
  console.log('\n[CLEANUP] Removing test cadet and decrementing code usage...');
  for (const id of createdTestUserIds) {
    await db.execute({ sql: 'DELETE FROM User WHERE id = ?', args: [id] });
  }
  await db.execute({
    sql: 'UPDATE InviteCode SET uses = uses - 1 WHERE id = ?',
    args: [codeRec.id]
  });
  console.log('  ✅ Test cadet cleaned up cleanly.');

  console.log('\n========================================================');
  console.log('🎉 ALL AUTH & PASSCODE VERIFICATIONS PASSED SUCCESSFULLY!');
  console.log('========================================================');
}

runTests().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
}).finally(() => db.close());
