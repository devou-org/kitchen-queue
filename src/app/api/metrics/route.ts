import { NextRequest } from 'next/server';
import { register } from '@/lib/metrics';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const token = process.env.METRICS_TOKEN;
  if (token) {
    const authHeader = request.headers.get('authorization');
    if (authHeader !== `Bearer ${token}`) {
      return new Response('Unauthorized', { status: 401 });
    }
  }

  const metrics = await register.metrics();
  return new Response(metrics, {
    status: 200,
    headers: {
      'Content-Type': register.contentType,
    },
  });
}

