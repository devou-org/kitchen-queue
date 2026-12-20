import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { normalizePem } from '@/lib/qz-security';
import { withObservability } from '@/lib/observability';

function getPrivateKey(): string | null {
  if (process.env.QZ_PRIVATE_KEY) {
    const key = normalizePem(process.env.QZ_PRIVATE_KEY);
    if (key) return key;
  }

  const keyCandidates = [
    path.join(process.cwd(), 'certs', 'private-key.pem'),
    path.join(process.cwd(), 'certs', 'private-key.key'),
    path.join(process.cwd(), 'certs', 'private-key.txt'),
  ];

  for (const file of keyCandidates) {
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, 'utf8');
      const key = normalizePem(raw);
      if (key) return key;
    }
  }

  return null;
}

function signRequest(toSign: string): string {
  const privateKey = getPrivateKey();
  if (!privateKey) {
    throw new Error('Private key not found in certs directory or QZ_PRIVATE_KEY env variable');
  }

  const signer = crypto.createSign('SHA512');
  signer.update(toSign);
  return signer.sign(privateKey, 'base64');
}

async function _GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const toSign = searchParams.get('request');
    if (!toSign) {
      return new NextResponse('Missing request parameter', { status: 400 });
    }

    const signature = signRequest(toSign);
    return new NextResponse(signature, {
      headers: { 'Content-Type': 'text/plain' },
    });
  } catch (err: any) {
    console.error('QZ Tray signing error:', err);
    return new NextResponse(err.message || 'Signing failed', { status: 500 });
  }
}

async function _POST(request: NextRequest) {
  try {
    const toSign = await request.text();
    if (!toSign) {
      return new NextResponse('Empty request body', { status: 400 });
    }

    const signature = signRequest(toSign);
    return new NextResponse(signature, {
      headers: { 'Content-Type': 'text/plain' },
    });
  } catch (err: any) {
    console.error('QZ Tray signing error:', err);
    return new NextResponse(err.message || 'Signing failed', { status: 500 });
  }
}

export const GET = withObservability('/api/print/qz-sign', _GET);
export const POST = withObservability('/api/print/qz-sign', _POST);
