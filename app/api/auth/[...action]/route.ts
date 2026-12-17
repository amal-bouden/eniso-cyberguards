import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { hashPassword, verifyPassword, signSession, safeEqual } from '@/lib/crypto';
import { COOKIE_NAME, checkSameOrigin, getSessionUser } from '@/lib/auth';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { ensureDatabaseInitialized } from '@/lib/db-auto-init';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ action: string[] }> }
) {
  await ensureDatabaseInitialized();
  const resolvedParams = await params;
  const action = resolvedParams.action?.[0];

  if (action === 'me') {
    const user = await getSessionUser();
    return NextResponse.json({ user });
  }

  return NextResponse.json({ error: 'Endpoint not found' }, { status: 404 });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ action: string[] }> }
) {
  await ensureDatabaseInitialized();
  if (!checkSameOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin request header' }, { status: 403 });
  }

  const resolvedParams = await params;
  const action = resolvedParams.action?.[0];
  const ip = getClientIp(req.headers);

  // 1. LOGIN
  if (action === 'login') {
    const rl = checkRateLimit(`login:${ip}`, 10, 60000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many login attempts. Please wait ${Math.ceil(rl.resetMs / 1000)} seconds.` },
        { status: 429 }
      );
    }

    try {
      const body = await req.json();
      const { identifier, password } = body; // identifier can be username or email

      if (!identifier || !password) {
        return NextResponse.json({ error: 'Username/Email and password are required.' }, { status: 400 });
      }

      const user = await prisma.user.findFirst({
        where: {
          OR: [
            { username: identifier.trim() },
            { email: identifier.trim().toLowerCase() },
          ],
        },
      });

      if (!user || !verifyPassword(password, user.passwordHash)) {
        return NextResponse.json({ error: 'Invalid credentials.' }, { status: 401 });
      }

      const token = signSession({
        userId: user.id,
        username: user.username,
        email: user.email,
        role: user.role as 'MEMBER' | 'ADMIN',
      });

      const response = NextResponse.json({
        success: true,
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: user.role,
        },
      });

      response.cookies.set(COOKIE_NAME, token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 14 * 24 * 60 * 60,
      });

      return response;
    } catch (e: any) {
      return NextResponse.json({ error: e.message || 'Internal server error' }, { status: 500 });
    }
  }

  // 2. REGISTER
  if (action === 'register') {
    const rl = checkRateLimit(`register:${ip}`, 10, 60000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many registration attempts. Please wait ${Math.ceil(rl.resetMs / 1000)} seconds.` },
        { status: 429 }
      );
    }

    try {
      const body = await req.json();
      const { username, email, password, inviteCode } = body;

      if (!username || !email || !password || !inviteCode) {
        return NextResponse.json({ error: 'All fields including Invite Code are required.' }, { status: 400 });
      }

      if (username.length < 3 || username.length > 25) {
        return NextResponse.json({ error: 'Username must be between 3 and 25 characters.' }, { status: 400 });
      }

      if (typeof password !== 'string' || password.length < 8) {
        return NextResponse.json({ error: 'Password must be at least 8 characters.' }, { status: 400 });
      }

      if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 });
      }

      // Check Invite Code validity
      const codeRecord = await prisma.inviteCode.findUnique({
        where: { code: inviteCode.trim().toUpperCase() },
      });

      if (!codeRecord) {
        return NextResponse.json({ error: 'Invalid Invite Code.' }, { status: 400 });
      }

      if (codeRecord.maxUses > 0 && codeRecord.uses >= codeRecord.maxUses) {
        return NextResponse.json({ error: 'Invite Code usage limit reached.' }, { status: 400 });
      }

      if (codeRecord.expiresAt && new Date(codeRecord.expiresAt) < new Date()) {
        return NextResponse.json({ error: 'Invite Code has expired.' }, { status: 400 });
      }

      // Check unique username & email
      const existingUser = await prisma.user.findFirst({
        where: {
          OR: [
            { username: username.trim() },
            { email: email.trim().toLowerCase() },
          ],
        },
      });

      if (existingUser) {
        return NextResponse.json({ error: 'Username or Email is already registered.' }, { status: 400 });
      }

      // Create user & increment invite code usage
      const passwordHash = hashPassword(password);
      const newUser = await prisma.user.create({
        data: {
          username: username.trim(),
          email: email.trim().toLowerCase(),
          passwordHash,
          role: 'MEMBER',
          inviteCodeId: codeRecord.id,
        },
      });

      await prisma.inviteCode.update({
        where: { id: codeRecord.id },
        data: { uses: { increment: 1 } },
      });

      const token = signSession({
        userId: newUser.id,
        username: newUser.username,
        email: newUser.email,
        role: newUser.role as 'MEMBER' | 'ADMIN',
      });

      const response = NextResponse.json({
        success: true,
        user: {
          id: newUser.id,
          username: newUser.username,
          email: newUser.email,
          role: newUser.role,
        },
      });

      response.cookies.set(COOKIE_NAME, token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 14 * 24 * 60 * 60,
      });

      return response;
    } catch (e: any) {
      return NextResponse.json({ error: e.message || 'Internal server error' }, { status: 500 });
    }
  }

  // 3. LOGOUT
  if (action === 'logout') {
    const response = NextResponse.json({ success: true });
    response.cookies.delete(COOKIE_NAME);
    return response;
  }

  // 4. VERIFY INVITE CODE (used by the landing page before redirecting to /register)
  if (action === 'verify-invite') {
    const rl = checkRateLimit(`verify-invite:${ip}`, 10, 60000);
    if (!rl.allowed) {
      return NextResponse.json({ valid: false, message: 'Too many attempts. Please wait a minute.' }, { status: 429 });
    }
    try {
      const { code } = await req.json();
      const record = code
        ? await prisma.inviteCode.findUnique({ where: { code: String(code).trim().toUpperCase() } })
        : null;
      const valid =
        !!record &&
        !(record.maxUses > 0 && record.uses >= record.maxUses) &&
        !(record.expiresAt && new Date(record.expiresAt) < new Date());
      return NextResponse.json({ valid, message: valid ? undefined : 'Invalid or exhausted invite code.' });
    } catch {
      return NextResponse.json({ valid: false, message: 'Invalid request.' }, { status: 400 });
    }
  }

  // 5. SETUP ADMIN (bootstrap a NEW admin account with the server setup code)
  // Disabled unless SETUP_CODE is set to a strong value. It only creates new accounts:
  // it can never reset the password of, or promote, an existing user.
  if (action === 'setup-admin') {
    const rl = checkRateLimit(`setup-admin:${ip}`, 5, 15 * 60000);
    if (!rl.allowed) {
      return NextResponse.json({ error: 'Too many setup attempts. Try again later.' }, { status: 429 });
    }

    const expectedCode = process.env.SETUP_CODE;
    if (!expectedCode || expectedCode.length < 16 || expectedCode === 'CYBERGUARDS-ADMIN-SETUP-2026') {
      return NextResponse.json(
        { error: 'Admin setup is disabled. Set SETUP_CODE to a long random value on the server to enable it.' },
        { status: 403 }
      );
    }

    try {
      const body = await req.json();
      const { setupCode, username, email, password } = body;

      if (typeof setupCode !== 'string' || !safeEqual(setupCode, expectedCode)) {
        return NextResponse.json({ error: 'Invalid Setup Code.' }, { status: 403 });
      }

      if (!username || !email || !password) {
        return NextResponse.json({ error: 'Username, email, and password required.' }, { status: 400 });
      }

      if (typeof password !== 'string' || password.length < 12) {
        return NextResponse.json({ error: 'Admin password must be at least 12 characters.' }, { status: 400 });
      }

      const cleanUsername = String(username).trim();
      const cleanEmail = String(email).trim().toLowerCase();

      const existing = await prisma.user.findFirst({
        where: { OR: [{ username: cleanUsername }, { email: cleanEmail }] },
      });
      if (existing) {
        return NextResponse.json(
          { error: 'That username or email already exists. Promote existing users from the admin Users tab.' },
          { status: 409 }
        );
      }

      const admin = await prisma.user.create({
        data: {
          username: cleanUsername,
          email: cleanEmail,
          passwordHash: hashPassword(password),
          role: 'ADMIN',
        },
      });

      return NextResponse.json({ success: true, message: `Admin account '${admin.username}' created.` });
    } catch {
      return NextResponse.json({ error: 'Setup failed' }, { status: 500 });
    }
  }

  return NextResponse.json({ error: 'Action not supported' }, { status: 404 });
}
