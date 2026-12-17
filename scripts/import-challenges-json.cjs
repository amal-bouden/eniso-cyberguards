// Import (create or update by title) challenges from a JSON file into the database
// named by TURSO_DATABASE_URL / TURSO_AUTH_TOKEN (read from the environment or .env).
// Same format and flag hashing as Admin > Import JSON (supports competition and altFlags).
//
//   node scripts/import-challenges-json.cjs path/to/challenges.json
//
// Keep the JSON file out of git: it contains the plain flags.
const { createClient } = require('@libsql/client');
const crypto = require('crypto');
const fs = require('fs');

if (fs.existsSync('.env')) {
  for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#') || !t.includes('=')) continue;
    const i = t.indexOf('=');
    const k = t.slice(0, i).trim();
    const v = t.slice(i + 1).trim().replace(/^["']|["']$/g, '');
    if (!process.env[k]) process.env[k] = v;
  }
}

const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/import-challenges-json.cjs <challenges.json>');
  process.exit(1);
}

const url = process.env.TURSO_DATABASE_URL || process.env.DATABASE_URL;
const authToken = process.env.TURSO_AUTH_TOKEN;
if (!url) {
  console.error('Set TURSO_DATABASE_URL (and TURSO_AUTH_TOKEN) in the environment or .env');
  process.exit(1);
}
const db = createClient({ url, authToken });

const COMPETITIONS = ['workshop', 'gh0st-medal'];
const hashFlag = (flag, salt) => crypto.createHash('sha256').update(String(flag).trim() + salt).digest('hex');
const hashAll = (c, salt) =>
  [...new Set([c.flag, ...(Array.isArray(c.altFlags) ? c.altFlags : [])].map((f) => String(f).trim()).filter(Boolean))]
    .map((f) => hashFlag(f, salt))
    .join(',');

async function main() {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const list = Array.isArray(raw) ? raw : raw.challenges;
  if (!Array.isArray(list) || list.length === 0) throw new Error('JSON must be an array of challenges');

  for (const c of list) {
    if (!c.title || !c.category || !c.description || !c.flag || typeof c.points !== 'number') {
      throw new Error(`Challenge "${c.title || '(unnamed)'}" is missing title, category, description, flag or points`);
    }
  }

  for (const c of list) {
    const salt = crypto.randomBytes(16).toString('hex');
    const flagHash = hashAll(c, salt);
    const competition = COMPETITIONS.includes(c.competition) ? c.competition : 'workshop';
    const fields = [
      c.category, c.description, c.points, flagHash, salt, c.hint || null, c.instanceUrl || null,
      c.isPerUserInstance === false ? 0 : 1, c.isDraft ? 1 : 0, competition,
    ];
    const existing = await db.execute({ sql: 'SELECT id FROM "Challenge" WHERE title = ?', args: [c.title] });
    if (existing.rows.length > 0) {
      await db.execute({
        sql: `UPDATE "Challenge" SET category=?, description=?, points=?, "flagHash"=?, "flagSalt"=?, hint=?, "instanceUrl"=?, "isPerUserInstance"=?, "isDraft"=?, competition=? WHERE id=?`,
        args: [...fields, existing.rows[0].id],
      });
      console.log(`updated  ${c.title} (${c.points} pts, ${competition})`);
    } else {
      const id = 'c' + crypto.randomBytes(11).toString('hex');
      await db.execute({
        sql: `INSERT INTO "Challenge" (id, title, category, description, points, "flagHash", "flagSalt", hint, "instanceUrl", "isPerUserInstance", "isDraft", competition) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [id, c.title, ...fields],
      });
      console.log(`created  ${c.title} (${c.points} pts, ${competition})`);
    }
  }
  const total = await db.execute('SELECT competition, COUNT(*) AS n FROM "Challenge" GROUP BY competition');
  for (const r of total.rows) console.log(`total ${r.competition}: ${r.n}`);
}

main()
  .catch((e) => {
    console.error('Import failed:', e.message);
    process.exitCode = 1;
  })
  .finally(() => db.close());
