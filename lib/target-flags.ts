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
  // Round 2 targets. No fallback: set these env vars in Vercel (values are in the
  // private round-2 import file), otherwise the target reports it is not configured.
  'broken-access': { env: 'FLAG_BROKEN_ACCESS', fallback: '' },
  'render-farm': { env: 'FLAG_RENDER_FARM', fallback: '' },
  'cookie-monster': { env: 'FLAG_COOKIE_MONSTER', fallback: '' },
} as const;

export type TargetName = keyof typeof TARGET_FLAGS;

export function getTargetFlag(name: TargetName): string {
  const cfg = TARGET_FLAGS[name];
  return process.env[cfg.env] || cfg.fallback;
}

/** The flag base64-encoded, as the round-2 targets hand it out (participants decode it). */
export function getTargetFlagB64(name: TargetName): string | null {
  const flag = getTargetFlag(name);
  return flag ? Buffer.from(flag, 'utf-8').toString('base64') : null;
}
