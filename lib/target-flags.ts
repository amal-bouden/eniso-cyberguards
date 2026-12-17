/**
 * Flags for the interactive CTF targets that are served by this app.
 * They are only ever read on the server, so they never reach the browser bundle.
 *
 * Set the environment variables to rotate a flag without a code change
 * (remember to update the challenge's flag in the admin panel too).
 */
const TARGET_FLAGS = {
  'broken-auth': { env: 'FLAG_BROKEN_AUTH', fallback: 'ECCC{sql_injection_master}' },
  'secure-portal': { env: 'FLAG_SECURE_PORTAL', fallback: 'ECCC{alg_n0ne_byp4ss}' },
} as const;

export type TargetName = keyof typeof TARGET_FLAGS;

export function getTargetFlag(name: TargetName): string {
  const cfg = TARGET_FLAGS[name];
  return process.env[cfg.env] || cfg.fallback;
}
