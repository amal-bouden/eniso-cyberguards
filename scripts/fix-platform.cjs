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

function cuid() {
  return 'c' + crypto.randomBytes(11).toString('hex');
}

async function main() {
  console.log('🔧 Running Platform & Auth Diagnostics / Repairs against Turso...');

  // 1. Ensure/Update Invite Codes
  console.log('\n--- 1. MANAGING INVITE CODES ---');
  const targetCodes = [
    { code: 'CYBERGUARDS-2026-CTF', maxUses: 1000 },
    { code: 'SPARTAN-2026-CTF', maxUses: 1000 },
    { code: 'ENISO-JOIN-2026', maxUses: 1000 }
  ];

  for (const item of targetCodes) {
    const existing = await db.execute({
      sql: 'SELECT id, code, uses, maxUses FROM InviteCode WHERE code = ?',
      args: [item.code]
    });

    if (existing.rows.length === 0) {
      const newId = cuid();
      await db.execute({
        sql: 'INSERT INTO InviteCode (id, code, maxUses, uses) VALUES (?, ?, ?, 0)',
        args: [newId, item.code, item.maxUses]
      });
      console.log(`✅ Created missing Invite Code: "${item.code}" with maxUses = ${item.maxUses}`);
    } else {
      await db.execute({
        sql: 'UPDATE InviteCode SET maxUses = ? WHERE code = ?',
        args: [item.maxUses, item.code]
      });
      console.log(`ℹ️ Updated Invite Code: "${item.code}" (Current uses: ${existing.rows[0].uses}, new maxUses: ${item.maxUses})`);
    }
  }

  // 2. Ensure Admin accounts
  console.log('\n--- 2. VERIFYING ADMIN ACCOUNTS ---');
  const primaryInvite = await db.execute({
    sql: "SELECT id FROM InviteCode WHERE code = 'SPARTAN-2026-CTF'",
    args: []
  });
  const inviteId = primaryInvite.rows[0]?.id || null;

  // Check/ensure 'admin'
  const adminCheck = await db.execute({
    sql: "SELECT id, username, email, role FROM User WHERE username = 'admin' OR email = 'admin@cyberguards.tn'",
    args: []
  });

  if (adminCheck.rows.length === 0) {
    const adminId = cuid();
    const adminHash = hashPassword(requiredEnv('ADMIN_PASSWORD'));
    await db.execute({
      sql: "INSERT INTO User (id, username, email, passwordHash, role, inviteCodeId) VALUES (?, 'admin', 'admin@cyberguards.tn', ?, 'ADMIN', ?)",
      args: [adminId, adminHash, inviteId]
    });
    console.log("✅ Created 'admin' account (password from ADMIN_PASSWORD)");
  } else {
    console.log(`ℹ️ 'admin' user already exists: @${adminCheck.rows[0].username} [role: ${adminCheck.rows[0].role}]`);
  }

  // Check/ensure 'FLUTTERSHY'
  const fluttershyCheck = await db.execute({
    sql: "SELECT id, username, email, role FROM User WHERE username = 'FLUTTERSHY'",
    args: []
  });
  if (fluttershyCheck.rows.length === 0) {
    const fId = cuid();
    const fHash = hashPassword(requiredEnv('FLUTTERSHY_PASSWORD'));
    await db.execute({
      sql: "INSERT INTO User (id, username, email, passwordHash, role, inviteCodeId) VALUES (?, 'FLUTTERSHY', 'boudenammal02@gmail.com', ?, 'ADMIN', ?)",
      args: [fId, fHash, inviteId]
    });
    console.log("✅ Created 'FLUTTERSHY' account (password from FLUTTERSHY_PASSWORD)");
  } else {
    console.log(`ℹ️ 'FLUTTERSHY' admin verified: @${fluttershyCheck.rows[0].username} [role: ${fluttershyCheck.rows[0].role}]`);
  }

  // 3. Status summary
  console.log('\n--- 3. FINAL DATABASE AUTH STATUS ---');
  const invites = await db.execute('SELECT code, uses, maxUses FROM InviteCode');
  for (const inv of invites.rows) {
    console.log(`- Invite Code: "${inv.code}" | Uses: ${inv.uses} / ${inv.maxUses}`);
  }

  const admins = await db.execute("SELECT id, username, email, role FROM User WHERE role = 'ADMIN'");
  console.log('\n- Administrators:');
  for (const a of admins.rows) {
    console.log(`  * @${a.username} (${a.email})`);
  }

  console.log('\n✨ Platform auth configuration is synchronized and healthy!');
}

main().catch(err => {
  console.error('❌ Error:', err);
  process.exit(1);
}).finally(() => db.close());
