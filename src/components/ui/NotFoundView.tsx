'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import { ArrowLeft, Home, UtensilsCrossed } from 'lucide-react';

interface NotFoundViewProps {
  slug?: string;
}

export function NotFoundView({ slug }: NotFoundViewProps) {
  const router = useRouter();
  const pathname = usePathname() || '';

  const isAdminPath = Boolean(slug && pathname.startsWith(`/${slug}/admin`));
  const isStaffPath = Boolean(slug && pathname.startsWith(`/${slug}/staff`));

  const homeHref = slug
    ? isAdminPath
      ? `/${slug}/admin`
      : isStaffPath
        ? `/${slug}/staff`
        : `/${slug}/menu`
    : '/';

  const homeLabel = slug
    ? isAdminPath
      ? 'Back to Admin'
      : isStaffPath
        ? 'Back to Staff'
        : 'Back to Menu'
    : 'Return Home';

  return (
    <main
      style={{
        minHeight: '100dvh',
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px 16px',
        backgroundColor: 'var(--bg, #FDF9FA)',
        backgroundImage:
          'radial-gradient(circle at 18% 18%, color-mix(in srgb, var(--primary, #971345) 10%, transparent) 0%, transparent 45%), radial-gradient(circle at 82% 82%, color-mix(in srgb, var(--primary, #971345) 8%, transparent) 0%, transparent 45%)',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '460px',
          backgroundColor: 'var(--card, #FFFFFF)',
          border: '1px solid var(--border, #EFE9EB)',
          borderRadius: '18px',
          padding: '36px 28px',
          textAlign: 'center',
          boxShadow: '0 16px 40px rgba(15, 23, 42, 0.08)',
          boxSizing: 'border-box',
        }}
      >
        {/* Brand Icon */}
        <div
          style={{
            width: '64px',
            height: '64px',
            borderRadius: '16px',
            margin: '0 auto 18px',
            backgroundColor: 'color-mix(in srgb, var(--primary, #971345) 12%, #FFFFFF)',
            border: '1px solid color-mix(in srgb, var(--primary, #971345) 22%, transparent)',
            color: 'var(--primary, #971345)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <UtensilsCrossed size={28} />
        </div>

        {/* 404 Display */}
        <div
          style={{
            display: 'inline-block',
            fontSize: '12px',
            fontWeight: 800,
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
            color: 'var(--primary, #971345)',
            backgroundColor: 'color-mix(in srgb, var(--primary, #971345) 10%, #FFFFFF)',
            padding: '4px 12px',
            borderRadius: '999px',
            marginBottom: '12px',
          }}
        >
          Error 404
        </div>

        <h1
          style={{
            margin: '0 0 10px 0',
            fontSize: '26px',
            fontWeight: 800,
            color: 'var(--text-primary, #1E293B)',
            letterSpacing: '-0.02em',
            lineHeight: 1.2,
          }}
        >
          Page Not Found
        </h1>

        <p
          style={{
            margin: '0 auto 26px',
            maxWidth: '340px',
            fontSize: '14px',
            color: 'var(--text-secondary, #64748B)',
            lineHeight: 1.6,
          }}
        >
          We couldn&apos;t find the page you&apos;re looking for. It may have been moved, deleted, or the URL might be incorrect.
        </p>

        {/* Actions */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '10px',
            flexWrap: 'wrap',
          }}
        >
          <button
            type="button"
            onClick={() => router.back()}
            style={{
              flex: '1 1 130px',
              height: '42px',
              padding: '0 16px',
              borderRadius: '10px',
              border: '1px solid #CBD5E1',
              backgroundColor: '#FFFFFF',
              color: '#334155',
              fontSize: '13.5px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '7px',
              whiteSpace: 'nowrap',
            }}
          >
            <ArrowLeft size={16} />
            Go Back
          </button>

          <Link
            href={homeHref}
            style={{
              flex: '1 1 150px',
              height: '42px',
              padding: '0 18px',
              borderRadius: '10px',
              border: 'none',
              backgroundColor: 'var(--primary, #971345)',
              color: '#FFFFFF',
              fontSize: '13.5px',
              fontWeight: 700,
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '7px',
              whiteSpace: 'nowrap',
              boxShadow: '0 6px 16px color-mix(in srgb, var(--primary, #971345) 28%, transparent)',
            }}
          >
            <Home size={16} />
            {homeLabel}
          </Link>
        </div>
      </div>
    </main>
  );
}
