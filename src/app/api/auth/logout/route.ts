import { NextRequest, NextResponse } from 'next/server';
import { withObservability } from '@/lib/observability';
import { clearAuthCookie, getAuthCorsHeaders } from '@/lib/auth-cookies';

async function _OPTIONS(request: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: getAuthCorsHeaders(request),
  });
}

async function _POST(request: NextRequest) {
  const response = NextResponse.json(
    { success: true, message: 'Logged out successfully' },
    { headers: getAuthCorsHeaders(request) }
  );
  
  let type = 'all';
  try {
    const body = await request.json();
    if (body.type) type = body.type;
  } catch (e) {
    // Ignore JSON parse errors if body is empty
  }
  
  if (type === 'staff' || type === 'all') {
    clearAuthCookie(response, 'staff_token');
  }
  
  if (type === 'admin' || type === 'all') {
    clearAuthCookie(response, 'admin_token');
    clearAuthCookie(response, 'admin_refresh_token');
    clearAuthCookie(response, 'admin_logged_in', { httpOnly: false });
  }
  
  if (type === 'customer' || type === 'all') {
    clearAuthCookie(response, 'auth_token');
    clearAuthCookie(response, 'refresh_token');
  }

  if (type === 'super_admin' || type === 'all') {
    clearAuthCookie(response, 'super_admin_token', { hostOnly: true });
  }
  
  return response;
}

export const OPTIONS = withObservability('/api/auth/logout', _OPTIONS);
export const POST = withObservability('/api/auth/logout', _POST);
