import { NextResponse } from 'next/server';
import { withObservability } from '@/lib/observability';

export const dynamic = 'force-dynamic';

async function _GET() {
  return new NextResponse(JSON.stringify({ status: 'ok', timestamp: Date.now() }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
    },
  });
}

async function _HEAD() {
  return new NextResponse(null, {
    status: 200,
    headers: {
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
}

export const GET = withObservability('/api/health', _GET);
export const HEAD = withObservability('/api/health', _HEAD);
