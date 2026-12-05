import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

const ID_COOKIE = 'pt_id_token';
const REFRESH_COOKIE = 'pt_refresh_token';
const IS_PROD = process.env.NODE_ENV === 'production';

function assertCsrfHeader(req: Request): boolean {
  return req.headers.get('x-requested-with') === 'PlaceTrack';
}

export async function GET() {
  const store = await cookies();
  const idToken = store.get(ID_COOKIE)?.value ?? null;
  return NextResponse.json({ authenticated: Boolean(idToken), idToken });
}

export async function POST(req: Request) {
  if (!assertCsrfHeader(req)) {
    return NextResponse.json({ error: 'Invalid CSRF header' }, { status: 403 });
  }
  const body = (await req.json().catch(() => null)) as {
    idToken?: string;
    refreshToken?: string;
    expiresIn?: number;
  } | null;

  if (!body?.idToken) {
    return NextResponse.json({ error: 'idToken is required' }, { status: 400 });
  }

  const res = NextResponse.json({ ok: true });
  const maxAge = typeof body.expiresIn === 'number' ? body.expiresIn : 3600;
  res.cookies.set(ID_COOKIE, body.idToken, {
    httpOnly: true,
    secure: IS_PROD,
    sameSite: 'lax',
    path: '/',
    maxAge
  });
  if (body.refreshToken) {
    res.cookies.set(REFRESH_COOKIE, body.refreshToken, {
      httpOnly: true,
      secure: IS_PROD,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 14
    });
  }
  return res;
}

export async function DELETE(req: Request) {
  if (!assertCsrfHeader(req)) {
    return NextResponse.json({ error: 'Invalid CSRF header' }, { status: 403 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(ID_COOKIE);
  res.cookies.delete(REFRESH_COOKIE);
  return res;
}
