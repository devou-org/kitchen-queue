'use client';

import React, { useState } from 'react';
import { ExternalLink, Menu, X } from 'lucide-react';

const MAIN_SITE = 'https://www.getqdine.com';

export default function NotFoundPage() {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF' }}>
      {/* Navbar */}
      <nav
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          zIndex: 50,
          backgroundColor: '#0a714e',
          borderBottom: '1px solid rgba(255,255,255,0.1)',
          boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
        }}
      >
        <div
          style={{
            maxWidth: '1280px',
            margin: '0 auto',
            padding: '0 20px',
            height: '68px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <a href={MAIN_SITE} style={{ display: 'flex', alignItems: 'center', textDecoration: 'none' }}>
            <img
              src="https://ik.imagekit.io/j2q8x5lu0/qdine/nav-logo.png"
              alt="Qdine"
              style={{ width: '98px', height: 'auto', objectFit: 'contain' }}
            />
          </a>

          <div className="hidden md:flex" style={{ alignItems: 'center', gap: '32px' }}>
            {[
              { label: 'Platform', href: `${MAIN_SITE}/` },
              { label: 'Pricing', href: `${MAIN_SITE}/pricing` },
              { label: 'Mission', href: `${MAIN_SITE}/mission` },
              { label: 'Blog', href: `${MAIN_SITE}/blog` },
            ].map((item) => (
              <a
                key={item.label}
                href={item.href}
                style={{ color: 'rgba(255,255,255,0.85)', fontSize: '15px', fontWeight: 500, textDecoration: 'none' }}
              >
                {item.label}
              </a>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <a
              href={`${MAIN_SITE}/login`}
              className="hidden md:block"
              style={{ color: '#FFFFFF', fontSize: '15px', fontWeight: 600, textDecoration: 'none' }}
            >
              Log in
            </a>
            <a
              href={`${MAIN_SITE}/onboarding`}
              className="hidden sm:inline-flex"
              style={{
                backgroundColor: '#FFFFFF',
                color: '#0a714e',
                padding: '9px 20px',
                borderRadius: '9999px',
                fontWeight: 600,
                fontSize: '14px',
                textDecoration: 'none',
                boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
              }}
            >
              Start Free Trial
            </a>
            <button
              type="button"
              className="md:hidden"
              onClick={() => setMobileOpen(!mobileOpen)}
              aria-label="Toggle mobile menu"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '40px',
                height: '40px',
                color: '#FFFFFF',
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
              }}
            >
              {mobileOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div style={{ backgroundColor: '#0a714e', borderTop: '1px solid rgba(255,255,255,0.1)', padding: '12px 16px 20px' }}>
            {[
              { label: 'Platform', href: `${MAIN_SITE}/` },
              { label: 'Pricing', href: `${MAIN_SITE}/pricing` },
              { label: 'Mission', href: `${MAIN_SITE}/mission` },
              { label: 'Blog', href: `${MAIN_SITE}/blog` },
              { label: 'Log in', href: `${MAIN_SITE}/login` },
            ].map((item) => (
              <a
                key={item.label}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                style={{
                  display: 'block',
                  padding: '10px 12px',
                  color: 'rgba(255,255,255,0.9)',
                  fontSize: '15px',
                  fontWeight: 500,
                  textDecoration: 'none',
                }}
              >
                {item.label}
              </a>
            ))}
            <a
              href={`${MAIN_SITE}/onboarding`}
              style={{
                display: 'block',
                textAlign: 'center',
                marginTop: '10px',
                backgroundColor: '#FFFFFF',
                color: '#0a714e',
                padding: '11px 20px',
                borderRadius: '9999px',
                fontWeight: 600,
                fontSize: '14px',
                textDecoration: 'none',
              }}
            >
              Start Free Trial
            </a>
          </div>
        )}
      </nav>

      {/* Main 404 Content */}
      <main
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '108px 20px 56px',
          backgroundColor: '#FFFFFF',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '460px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            gap: '18px',
          }}
        >
          <img
            src="https://ik.imagekit.io/j2q8x5lu0/qdine/404"
            alt="404 Page Not Found"
            style={{ width: '320px', maxWidth: '100%', height: 'auto', objectFit: 'contain' }}
          />

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <h1 style={{ margin: 0, fontSize: '28px', fontWeight: 800, color: '#1E293B', lineHeight: 1.2, letterSpacing: '-0.02em' }}>
              We couldn&apos;t find <span style={{ color: '#0a714e' }}>that page.</span>
            </h1>
            <p style={{ margin: 0, fontSize: '13.5px', color: '#64748B', lineHeight: 1.5 }}>
              Nothing is published at this URL. The link may be out of date or mistyped.
            </p>
          </div>

          <a
            href={MAIN_SITE}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 14px',
              borderRadius: '999px',
              backgroundColor: '#F0FDF4',
              border: '1px solid #BBF7D0',
              color: '#0a714e',
              fontSize: '12.5px',
              fontWeight: 600,
              textDecoration: 'none',
              marginTop: '2px',
            }}
          >
            <span>www.getqdine.com</span>
            <ExternalLink size={12} />
          </a>
        </div>
      </main>

      {/* Footer */}
      <footer style={{ backgroundColor: '#fdfaf6', borderTop: '1px solid rgba(229,231,235,0.6)' }}>
        <div style={{ maxWidth: '1280px', margin: '0 auto', padding: '48px 20px 28px' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: '32px',
              marginBottom: '36px',
            }}
          >
            <div style={{ gridColumn: 'span 2 / span 2' }}>
              <img
                src="https://ik.imagekit.io/j2q8x5lu0/qdine/qdine-logo-rotated.png"
                alt="Qdine"
                style={{ width: '36px', height: '36px', borderRadius: '8px', objectFit: 'cover', marginBottom: '14px' }}
              />
              <p style={{ margin: 0, color: '#4B5563', fontSize: '14px', lineHeight: 1.6, maxWidth: '280px', fontWeight: 500 }}>
                The world&apos;s most intelligent restaurant management platform. Built with precision, designed for hospitality.
              </p>
            </div>

            <div>
              <h4 style={{ margin: '0 0 14px', fontWeight: 700, color: '#1a1a1a', fontSize: '13px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Product
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <a href={MAIN_SITE} style={{ color: '#4B5563', fontSize: '14px', fontWeight: 500, textDecoration: 'none' }}>Features</a>
                <a href={`${MAIN_SITE}/pricing`} style={{ color: '#4B5563', fontSize: '14px', fontWeight: 500, textDecoration: 'none' }}>Pricing</a>
                <a href={MAIN_SITE} style={{ color: '#4B5563', fontSize: '14px', fontWeight: 500, textDecoration: 'none' }}>Security</a>
              </div>
            </div>

            <div>
              <h4 style={{ margin: '0 0 14px', fontWeight: 700, color: '#1a1a1a', fontSize: '13px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Resources
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <a href={`${MAIN_SITE}/blog`} style={{ color: '#4B5563', fontSize: '14px', fontWeight: 500, textDecoration: 'none' }}>Blog</a>
                <a href={MAIN_SITE} style={{ color: '#4B5563', fontSize: '14px', fontWeight: 500, textDecoration: 'none' }}>Guides</a>
                <a href={MAIN_SITE} style={{ color: '#4B5563', fontSize: '14px', fontWeight: 500, textDecoration: 'none' }}>Help Center</a>
              </div>
            </div>

            <div>
              <h4 style={{ margin: '0 0 14px', fontWeight: 700, color: '#1a1a1a', fontSize: '13px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Company
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <a href={`${MAIN_SITE}/mission`} style={{ color: '#4B5563', fontSize: '14px', fontWeight: 500, textDecoration: 'none' }}>About Us</a>
                <a href={MAIN_SITE} style={{ color: '#4B5563', fontSize: '14px', fontWeight: 500, textDecoration: 'none' }}>Careers</a>
                <a href="mailto:support@getqdine.com" style={{ color: '#4B5563', fontSize: '14px', fontWeight: 500, textDecoration: 'none' }}>support@getqdine.com</a>
              </div>
            </div>
          </div>

          <div
            style={{
              borderTop: '1px solid rgba(229,231,235,0.6)',
              paddingTop: '24px',
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            <p style={{ margin: 0, color: '#6B7280', fontSize: '13px', fontWeight: 500 }}>
              © 2026{' '}
              <a href="https://devou.in" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>
                Devou Solutions LLP
              </a>
              . All rights reserved.
            </p>
            <div style={{ display: 'flex', gap: '20px' }}>
              <a href={`${MAIN_SITE}/privacy`} style={{ color: '#6B7280', fontSize: '13px', fontWeight: 500, textDecoration: 'none' }}>Privacy</a>
              <a href={`${MAIN_SITE}/terms`} style={{ color: '#6B7280', fontSize: '13px', fontWeight: 500, textDecoration: 'none' }}>Terms</a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
