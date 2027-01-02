import { NextRequest, NextResponse } from 'next/server';

const DEFAULT_ALLOWED_ORIGINS = [
  'https://getqdine.com',
  'https://www.getqdine.com',
  'http://localhost:3000',
  'http://localhost:3001',
];

function getAllowedAuthOrigins(): string[] {
  const configured = process.env.ALLOWED_AUTH_ORIGINS?.trim();
  if (!configured) return DEFAULT_ALLOWED_ORIGINS;
  return configured
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

/**
 * Strict CORS headers for cross-subdomain auth/onboarding endpoints that set cookies.
 * Never returns Access-Control-Allow-Origin: * because credentials: true requires an exact origin.
 */
export function getAuthCorsHeaders(request: NextRequest): Record<string, string> {
  const origin = request.headers.get('origin')?.trim().replace(/\/+$/, '');
  const allowed = getAllowedAuthOrigins();

  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
    Vary: 'Origin',
  };

  if (origin && allowed.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }

  return headers;
}

/**
 * Returns COOKIE_DOMAIN (e.g. ".getqdine.com") when explicitly configured.
 * Leaves undefined on localhost / staging when unset so cookies remain host-only.
 */
export function getAuthCookieDomain(): string | undefined {
  const domain = process.env.COOKIE_DOMAIN?.trim();
  return domain || undefined;
}

export function getAuthCookieOptions(
  maxAge: number,
  options?: { httpOnly?: boolean; hostOnly?: boolean }
) {
  const httpOnly = options?.httpOnly ?? true;
  const domain = options?.hostOnly ? undefined : getAuthCookieDomain();

  return {
    httpOnly,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    maxAge,
    path: '/',
    ...(domain ? { domain } : {}),
  };
}

export function clearAuthCookie(
  response: NextResponse,
  name: string,
  options?: { httpOnly?: boolean; hostOnly?: boolean }
) {
  const domain = options?.hostOnly ? undefined : getAuthCookieDomain();
  response.cookies.set(name, '', {
    httpOnly: options?.httpOnly ?? true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 0,
    expires: new Date(0),
    path: '/',
    ...(domain ? { domain } : {}),
  });
}

export function setAdminAuthCookies(
  response: NextResponse,
  accessToken: string,
  refreshToken: string
) {
  response.cookies.set('admin_token', accessToken, getAuthCookieOptions(24 * 60 * 60));
  response.cookies.set(
    'admin_logged_in',
    '1',
    getAuthCookieOptions(90 * 24 * 60 * 60, { httpOnly: false })
  );
  response.cookies.set('admin_refresh_token', refreshToken, getAuthCookieOptions(90 * 24 * 60 * 60));
}

export function setStaffAuthCookies(
  response: NextResponse,
  accessToken: string,
  refreshToken?: string
) {
  if (refreshToken) {
    response.cookies.set('admin_token', accessToken, getAuthCookieOptions(24 * 60 * 60));
    response.cookies.set('staff_token', accessToken, getAuthCookieOptions(24 * 60 * 60));
    response.cookies.set(
      'admin_logged_in',
      '1',
      getAuthCookieOptions(90 * 24 * 60 * 60, { httpOnly: false })
    );
    response.cookies.set(
      'admin_refresh_token',
      refreshToken,
      getAuthCookieOptions(90 * 24 * 60 * 60)
    );
  } else {
    response.cookies.set('staff_token', accessToken, getAuthCookieOptions(8 * 60 * 60));
  }
}

