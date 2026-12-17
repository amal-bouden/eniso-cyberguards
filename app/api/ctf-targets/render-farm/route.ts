import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { getTargetFlagB64 } from '@/lib/target-flags';

/**
 * "Render Farm" (public/workshop/17-web-ssti) — an intentionally vulnerable
 * template engine. {{config.X}} reads any field of a server-side config object,
 * including the (base64) flag. Plain string replacement only: nothing is executed.
 */

function parseContext(ctxStr: string): Record<string, string> {
  const ctx: Record<string, string> = {};
  for (const line of ctxStr.split('\n')) {
    const eq = line.indexOf('=');
    if (eq > 0) ctx[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return ctx;
}

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`ctf-render-farm:${getClientIp(req.headers)}`, 60, 60000);
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Too many requests. Slow down a little.' }, { status: 429 });
  }

  try {
    const body = await req.json();
    const template = String(body?.template ?? '').slice(0, 5000);
    const ctx = parseContext(String(body?.context ?? '').slice(0, 5000));

    const config: Record<string, string> = {
      version: '0.3.1-beta',
      env: 'production',
      secret_key: 'd3v3l0pm3nt-s3cr3t-k3y-d0-n0t-sh4r3',
      admin_token: 'eyJhbGciOiJub25lIn0.eyJyb2xlIjoiYWRtaW4ifQ.',
      flag: getTargetFlagB64('render-farm') ?? '[config.flag: not configured on this server]',
    };

    const output = template.replace(/\{\{([^}]+)\}\}/g, (_match, raw: string) => {
      const expr = raw.trim();
      if (expr === 'debug') return JSON.stringify(ctx, null, 2);
      if (expr.startsWith('config.')) {
        const field = expr.slice(7);
        return Object.prototype.hasOwnProperty.call(config, field) ? config[field] : `[config.${field}: undefined]`;
      }
      if (Object.prototype.hasOwnProperty.call(ctx, expr)) return ctx[expr];
      return `[undefined: ${expr}]`;
    });

    return NextResponse.json({ output });
  } catch {
    return NextResponse.json({ error: 'Bad request' }, { status: 400 });
  }
}
