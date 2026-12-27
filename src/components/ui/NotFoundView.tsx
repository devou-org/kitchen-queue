'use client';

import React, { useMemo, useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import {
  ArrowLeft,
  Home,
  Search,
  ChevronRight,
  UtensilsCrossed,
  ShoppingCart,
  ClipboardList,
  Users,
  LayoutGrid,
  Boxes,
  Gift,
  BarChart3,
  Settings,
  Receipt,
  LogIn,
  ShieldCheck,
} from 'lucide-react';

interface NotFoundViewProps {
  slug?: string;
}

interface SuggestedPage {
  title: string;
  href: string;
  displayPath: string;
  category: string;
  description: string;
  keywords: string[];
  icon: React.ReactNode;
  popular?: boolean;
}

function scoreMatch(query: string, page: SuggestedPage): number {
  const q = query.toLowerCase().replace(/^\/+/, '').trim();
  if (!q) return 0;

  const tokens = q.split(/[\s/\-_]+/).filter(Boolean);
  const haystack = [
    page.title,
    page.displayPath,
    page.category,
    page.description,
    ...page.keywords,
  ]
    .join(' ')
    .toLowerCase();

  let score = 0;
  for (const token of tokens) {
    if (page.displayPath.toLowerCase().includes(token)) score += 6;
    if (page.title.toLowerCase().includes(token)) score += 5;
    if (haystack.includes(token)) score += 3;
    // Partial prefix match for typos (e.g. "ord" -> "orders", "mnu" -> "menu")
    if (token.length >= 2) {
      const prefix = token.slice(0, 2);
      if (page.title.toLowerCase().startsWith(prefix)) score += 2;
      if (page.keywords.some((k) => k.toLowerCase().startsWith(prefix))) score += 1;
    }
  }
  return score;
}

export function NotFoundView({ slug }: NotFoundViewProps) {
  const router = useRouter();
  const pathname = usePathname() || '/';
  const [searchQuery, setSearchQuery] = useState('');
  const [hostLabel, setHostLabel] = useState('');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setHostLabel(window.location.host);
    }
  }, []);

  const isAdminPath = Boolean(slug && pathname.startsWith(`/${slug}/admin`));
  const isStaffPath = Boolean(slug && pathname.startsWith(`/${slug}/staff`));

  const homeHref = slug
    ? isAdminPath
      ? `/${slug}/admin/orders`
      : isStaffPath
        ? `/${slug}/staff/orders`
        : `/${slug}/menu`
    : '/';

  const homeLabel = slug
    ? isAdminPath
      ? 'Go to Admin'
      : isStaffPath
        ? 'Go to Staff'
        : 'Go to the menu'
    : 'Go to the homepage';

  const allPages = useMemo<SuggestedPage[]>(() => {
    if (slug && isAdminPath) {
      return [
        {
          title: 'POS Billing',
          href: `/${slug}/admin/pos`,
          displayPath: `/${slug}/admin/pos`,
          category: 'Admin',
          description: 'Create walk-in, dine-in, and takeaway orders quickly.',
          keywords: ['pos', 'billing', 'checkout', 'counter', 'cashier'],
          icon: <Receipt size={16} />,
          popular: true,
        },
        {
          title: 'Live Orders',
          href: `/${slug}/admin/orders`,
          displayPath: `/${slug}/admin/orders`,
          category: 'Admin',
          description: 'Track active orders, kitchen status, and payments.',
          keywords: ['orders', 'kot', 'kds', 'tickets', 'kitchen'],
          icon: <ClipboardList size={16} />,
          popular: true,
        },
        {
          title: 'Tables',
          href: `/${slug}/admin/tables`,
          displayPath: `/${slug}/admin/tables`,
          category: 'Admin',
          description: 'Manage dining tables, seating occupancy, and merges.',
          keywords: ['tables', 'seating', 'floor', 'merge', 'qr'],
          icon: <LayoutGrid size={16} />,
          popular: true,
        },
        {
          title: 'Menu & Products',
          href: `/${slug}/admin/products`,
          displayPath: `/${slug}/admin/products`,
          category: 'Catalog',
          description: 'Add, edit, and reorder menu items and categories.',
          keywords: ['products', 'menu', 'items', 'dishes', 'categories'],
          icon: <UtensilsCrossed size={16} />,
        },
        {
          title: 'Inventory',
          href: `/${slug}/admin/inventory`,
          displayPath: `/${slug}/admin/inventory`,
          category: 'Operations',
          description: 'Monitor ingredients, purchases, recipes, and wastage.',
          keywords: ['inventory', 'stock', 'ingredients', 'purchases', 'wastage'],
          icon: <Boxes size={16} />,
        },
        {
          title: 'Loyalty Program',
          href: `/${slug}/admin/loyalty`,
          displayPath: `/${slug}/admin/loyalty`,
          category: 'Growth',
          description: 'Configure customer points, punch cards, and rewards.',
          keywords: ['loyalty', 'rewards', 'points', 'customers'],
          icon: <Gift size={16} />,
        },
        {
          title: 'Analytics & Reports',
          href: `/${slug}/admin/analytics`,
          displayPath: `/${slug}/admin/analytics`,
          category: 'Insights',
          description: 'Review revenue trends, top dishes, and statements.',
          keywords: ['analytics', 'sales', 'reports', 'statements', 'revenue'],
          icon: <BarChart3 size={16} />,
        },
        {
          title: 'Settings',
          href: `/${slug}/admin/settings`,
          displayPath: `/${slug}/admin/settings`,
          category: 'Configuration',
          description: 'Update store profile, theme color, hours, and printers.',
          keywords: ['settings', 'theme', 'logo', 'hours', 'printer', 'config'],
          icon: <Settings size={16} />,
        },
      ];
    }

    if (slug && isStaffPath) {
      return [
        {
          title: 'Staff Orders',
          href: `/${slug}/staff/orders`,
          displayPath: `/${slug}/staff/orders`,
          category: 'Staff',
          description: 'View and update active kitchen and dining orders.',
          keywords: ['staff', 'orders', 'tickets', 'kitchen'],
          icon: <ClipboardList size={16} />,
          popular: true,
        },
        {
          title: 'Staff Menu',
          href: `/${slug}/staff/menu`,
          displayPath: `/${slug}/staff/menu`,
          category: 'Staff',
          description: 'Browse dishes and place table orders for guests.',
          keywords: ['staff', 'menu', 'items', 'dishes'],
          icon: <UtensilsCrossed size={16} />,
          popular: true,
        },
        {
          title: 'Customer Digital Menu',
          href: `/${slug}/menu`,
          displayPath: `/${slug}/menu`,
          category: 'Customer',
          description: 'Open the public QR digital menu.',
          keywords: ['menu', 'public', 'customer', 'qr'],
          icon: <ShoppingCart size={16} />,
          popular: true,
        },
      ];
    }

    if (slug) {
      return [
        {
          title: 'Digital Menu',
          href: `/${slug}/menu`,
          displayPath: `/${slug}/menu`,
          category: 'Menu',
          description: 'Explore dishes, categories, and today’s specials.',
          keywords: ['menu', 'food', 'dishes', 'items', 'order'],
          icon: <UtensilsCrossed size={16} />,
          popular: true,
        },
        {
          title: 'Order Status',
          href: `/${slug}/order-status`,
          displayPath: `/${slug}/order-status`,
          category: 'Tracking',
          description: 'Check live preparation status of your order.',
          keywords: ['order', 'status', 'track', 'live'],
          icon: <ClipboardList size={16} />,
          popular: true,
        },
        {
          title: 'Join Queue',
          href: `/${slug}/queue`,
          displayPath: `/${slug}/queue`,
          category: 'Queue',
          description: 'Join the waitlist and receive a live digital token.',
          keywords: ['queue', 'waitlist', 'token', 'waiting'],
          icon: <Users size={16} />,
          popular: true,
        },
        {
          title: 'Your Cart',
          href: `/${slug}/cart`,
          displayPath: `/${slug}/cart`,
          category: 'Ordering',
          description: 'Review selected items before checkout.',
          keywords: ['cart', 'bag', 'checkout'],
          icon: <ShoppingCart size={16} />,
        },
        {
          title: 'Queue Display Board',
          href: `/${slug}/queue-board`,
          displayPath: `/${slug}/queue-board`,
          category: 'Queue',
          description: 'See currently serving queue tokens.',
          keywords: ['board', 'queue', 'display', 'screen'],
          icon: <LayoutGrid size={16} />,
        },
        {
          title: 'Admin Login',
          href: `/${slug}/admin/login`,
          displayPath: `/${slug}/admin/login`,
          category: 'Portal',
          description: 'Sign in to the restaurant administration dashboard.',
          keywords: ['admin', 'login', 'dashboard', 'owner'],
          icon: <LogIn size={16} />,
        },
      ];
    }

    return [
      {
        title: 'Homepage',
        href: '/',
        displayPath: '/',
        category: 'Qdine',
        description: 'Return to the main Qdine platform homepage.',
        keywords: ['home', 'main', 'qdine', 'start'],
        icon: <Home size={16} />,
        popular: true,
      },
      {
        title: 'Super Admin Portal',
        href: '/super-admin',
        displayPath: '/super-admin',
        category: 'Platform',
        description: 'Manage restaurants, subscription plans, and billing.',
        keywords: ['super', 'admin', 'restaurants', 'billing', 'plans'],
        icon: <ShieldCheck size={16} />,
        popular: true,
      },
    ];
  }, [slug, isAdminPath, isStaffPath]);

  const { closestPages, popularPages, isSearching } = useMemo(() => {
    const trimmed = searchQuery.trim();
    if (trimmed) {
      const ranked = allPages
        .map((p) => ({ page: p, score: scoreMatch(trimmed, p) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((x) => x.page);
      return {
        closestPages: ranked,
        popularPages: [],
        isSearching: true,
      };
    }

    const byPathSimilarity = allPages
      .map((p) => ({ page: p, score: scoreMatch(pathname, p) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((x) => x.page);

    const closestSet = new Set(byPathSimilarity.map((p) => p.href));
    const remainingPopular = allPages
      .filter((p) => p.popular && !closestSet.has(p.href))
      .slice(0, 3);

    const fallbackPopular =
      remainingPopular.length > 0
        ? remainingPopular
        : allPages.filter((p) => !closestSet.has(p.href)).slice(0, 3);

    return {
      closestPages: byPathSimilarity,
      popularPages: fallbackPopular,
      isSearching: false,
    };
  }, [allPages, pathname, searchQuery]);

  const fullAttemptedUrl = hostLabel ? `${hostLabel}${pathname}` : pathname;

  return (
    <main className="qdine-404-root">
      <style>{`
        .qdine-404-root {
          min-height: 100dvh;
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 36px 24px;
          box-sizing: border-box;
          background-color: var(--bg, #FDF9FA);
          background-image:
            radial-gradient(circle at 14% 20%, color-mix(in srgb, var(--primary, #971345) 9%, transparent) 0%, transparent 45%),
            radial-gradient(circle at 86% 80%, color-mix(in srgb, var(--primary, #971345) 7%, transparent) 0%, transparent 45%);
        }
        .qdine-404-grid {
          width: 100%;
          max-width: 1020px;
          display: grid;
          grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
          gap: 48px;
          align-items: center;
        }
        .qdine-404-left {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
        }
        .qdine-404-card {
          width: 100%;
          background: var(--card, #FFFFFF);
          border: 1px solid var(--border, #E2E8F0);
          border-radius: 18px;
          padding: 18px;
          box-shadow: 0 18px 45px rgba(15, 23, 42, 0.08);
          box-sizing: border-box;
        }
        .qdine-404-search {
          width: 100%;
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 10px 14px;
          border-radius: 12px;
          background: #F8FAFC;
          border: 1.5px solid color-mix(in srgb, var(--primary, #971345) 28%, #CBD5E1);
          box-sizing: border-box;
          transition: border-color 0.15s ease, box-shadow 0.15s ease;
        }
        .qdine-404-search:focus-within {
          background: #FFFFFF;
          border-color: var(--primary, #971345);
          box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary, #971345) 14%, transparent);
        }
        .qdine-404-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 10px 10px;
          border-radius: 10px;
          text-decoration: none;
          transition: background-color 0.15s ease;
        }
        .qdine-404-row:hover {
          background-color: color-mix(in srgb, var(--primary, #971345) 6%, #F8FAFC);
        }
        .qdine-404-btn-primary {
          height: 42px;
          padding: 0 18px;
          border-radius: 10px;
          border: none;
          background: var(--primary, #971345);
          color: #FFFFFF;
          font-size: 13.5px;
          font-weight: 700;
          text-decoration: none;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          cursor: pointer;
          white-space: nowrap;
          box-shadow: 0 6px 16px color-mix(in srgb, var(--primary, #971345) 26%, transparent);
          transition: opacity 0.15s ease, transform 0.15s ease;
        }
        .qdine-404-btn-primary:hover {
          opacity: 0.94;
          transform: translateY(-1px);
        }
        .qdine-404-btn-secondary {
          height: 42px;
          padding: 0 16px;
          border-radius: 10px;
          border: 1px solid #CBD5E1;
          background: #FFFFFF;
          color: #334155;
          font-size: 13.5px;
          font-weight: 600;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          cursor: pointer;
          white-space: nowrap;
          transition: background-color 0.15s ease, border-color 0.15s ease;
        }
        .qdine-404-btn-secondary:hover {
          background: #F8FAFC;
          border-color: #94A3B8;
        }
        @media (max-width: 820px) {
          .qdine-404-root {
            padding: 24px 16px;
            align-items: flex-start;
          }
          .qdine-404-grid {
            grid-template-columns: 1fr;
            gap: 28px;
          }
        }
      `}</style>

      <div className="qdine-404-grid">
        {/* Left Column: Minimalist Illustration + 404 Copy + Actions */}
        <section className="qdine-404-left">
          {/* Playful minimalist tightrope line-art SVG */}
          <svg
            width="230"
            height="136"
            viewBox="0 0 230 136"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            style={{ marginBottom: '22px' }}
          >
            {/* Tightrope */}
            <path
              d="M12 122 Q115 129 218 122"
              stroke="#1E293B"
              strokeWidth="2"
              strokeLinecap="round"
            />
            {/* Balance pole */}
            <path
              d="M28 70 Q115 66 202 70"
              stroke="#1E293B"
              strokeWidth="2"
              strokeLinecap="round"
            />
            {/* Left & Right legs */}
            <path
              d="M111 94 L98 123 M122 94 L135 122"
              stroke="#1E293B"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path
              d="M93 123 L103 123 M131 122 L142 122"
              stroke="#1E293B"
              strokeWidth="2"
              strokeLinecap="round"
            />
            {/* Torso with theme-colored stripe */}
            <rect
              x="105"
              y="56"
              width="24"
              height="38"
              rx="6"
              fill="#FFFFFF"
              stroke="#1E293B"
              strokeWidth="2"
            />
            <path
              d="M106 68 H128 M106 78 H128"
              stroke="var(--primary, #971345)"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            {/* Scarf flowing */}
            <path
              d="M127 57 C138 56 146 54 152 57 C147 61 139 63 129 63"
              fill="color-mix(in srgb, var(--primary, #971345) 20%, #FFFFFF)"
              stroke="#1E293B"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            {/* Arms holding balance pole */}
            <path
              d="M105 63 L88 70 M129 63 L145 69"
              stroke="#1E293B"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <circle cx="88" cy="70" r="3.5" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.8" />
            <circle cx="145" cy="69" r="3.5" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.8" />
            {/* Head */}
            <circle cx="117" cy="40" r="14" fill="#FFFFFF" stroke="#1E293B" strokeWidth="2" />
            {/* Smile & eye */}
            <circle cx="112" cy="39" r="1.5" fill="#1E293B" />
            <path d="M109 45 Q113 48 118 45" stroke="#1E293B" strokeWidth="1.8" strokeLinecap="round" />
            {/* Chef / beanie cap with theme band */}
            <path
              d="M103 34 C104 20 128 19 131 33 Z"
              fill="#FFFFFF"
              stroke="#1E293B"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path
              d="M103 33 Q117 29 131 33"
              stroke="var(--primary, #971345)"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <path
              d="M131 32 C136 30 140 27 143 24"
              stroke="#1E293B"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>

          <span
            style={{
              fontSize: '13px',
              fontWeight: 700,
              color: 'var(--primary, #971345)',
              marginBottom: '10px',
              letterSpacing: '0.01em',
            }}
          >
            Error 404
          </span>

          <h1
            style={{
              margin: '0 0 14px 0',
              fontSize: 'clamp(34px, 5vw, 48px)',
              fontWeight: 800,
              lineHeight: 1.08,
              letterSpacing: '-0.03em',
              color: '#0F172A',
            }}
          >
            We couldn&apos;t
            <br />
            find{' '}
            <span style={{ color: 'var(--primary, #971345)' }}>that page.</span>
          </h1>

          <p
            style={{
              margin: '0 0 26px 0',
              maxWidth: '410px',
              fontSize: '14.5px',
              lineHeight: 1.65,
              color: '#64748B',
            }}
          >
            Nothing is published at{' '}
            <code
              style={{
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                fontSize: '13px',
                color: '#334155',
                backgroundColor: 'color-mix(in srgb, var(--primary, #971345) 8%, #F1F5F9)',
                padding: '2px 6px',
                borderRadius: '6px',
                wordBreak: 'break-all',
              }}
            >
              {fullAttemptedUrl}
            </code>
            . The link may be out of date, or the address may have a typo.
          </p>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <Link href={homeHref} className="qdine-404-btn-primary">
              <Home size={16} />
              {homeLabel}
            </Link>
            <button type="button" onClick={() => router.back()} className="qdine-404-btn-secondary">
              <ArrowLeft size={15} />
              Go back
            </button>
          </div>
        </section>

        {/* Right Column: Searchable Suggested Pages Card */}
        <aside className="qdine-404-card" aria-label="Suggested pages">
          {/* Search Bar */}
          <div className="qdine-404-search" style={{ marginBottom: '16px' }}>
            <Search size={16} style={{ color: '#64748B', flexShrink: 0 }} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isAdminPath
                  ? 'Search pages, like orders, tables, or settings'
                  : 'Search pages, like menu, orders, or queue'
              }
              style={{
                width: '100%',
                border: 'none',
                outline: 'none',
                background: 'transparent',
                fontSize: '13.5px',
                color: '#0F172A',
              }}
            />
          </div>

          {/* Closest / Matching Links */}
          <div style={{ marginBottom: popularPages.length > 0 ? '14px' : '8px' }}>
            <div
              style={{
                fontSize: '11.5px',
                fontWeight: 600,
                color: '#64748B',
                padding: '0 8px 6px',
              }}
            >
              {isSearching ? 'Matching pages' : 'Closest to your link'}
            </div>

            {closestPages.length === 0 ? (
              <div style={{ padding: '14px 10px', fontSize: '13px', color: '#94A3B8' }}>
                No matching pages found for &ldquo;{searchQuery}&rdquo;.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                {closestPages.map((page) => (
                  <Link key={page.href} href={page.href} className="qdine-404-row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                      <div
                        style={{
                          width: '34px',
                          height: '34px',
                          borderRadius: '9px',
                          backgroundColor: 'color-mix(in srgb, var(--primary, #971345) 10%, #F8FAFC)',
                          color: 'var(--primary, #971345)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {page.icon}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0F172A', lineHeight: 1.3 }}>
                          {page.title}
                        </div>
                        <div
                          style={{
                            fontSize: '11.5px',
                            color: '#64748B',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {page.displayPath} · {page.category}
                        </div>
                      </div>
                    </div>
                    <ChevronRight size={15} style={{ color: '#94A3B8', flexShrink: 0 }} />
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Popular Pages */}
          {popularPages.length > 0 && (
            <div style={{ borderTop: '1px solid #F1F5F9', paddingTop: '12px', marginBottom: '8px' }}>
              <div
                style={{
                  fontSize: '11.5px',
                  fontWeight: 600,
                  color: '#64748B',
                  padding: '0 8px 6px',
                }}
              >
                Popular pages
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                {popularPages.map((page) => (
                  <Link key={page.href} href={page.href} className="qdine-404-row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                      <div
                        style={{
                          width: '34px',
                          height: '34px',
                          borderRadius: '9px',
                          backgroundColor: '#F1F5F9',
                          color: '#334155',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {page.icon}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0F172A', lineHeight: 1.3 }}>
                          {page.title}
                        </div>
                        <div
                          style={{
                            fontSize: '11.5px',
                            color: '#64748B',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {page.description}
                        </div>
                      </div>
                    </div>
                    <ChevronRight size={15} style={{ color: '#94A3B8', flexShrink: 0 }} />
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Footer helper */}
          <div
            style={{
              borderTop: '1px solid #F1F5F9',
              paddingTop: '12px',
              paddingLeft: '8px',
              paddingRight: '8px',
              fontSize: '12px',
              color: '#64748B',
            }}
          >
            Still lost?{' '}
            <Link
              href={homeHref}
              style={{ color: 'var(--primary, #971345)', fontWeight: 700, textDecoration: 'none' }}
            >
              {homeLabel}
            </Link>{' '}
            or{' '}
            <button
              type="button"
              onClick={() => router.back()}
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                color: '#0F172A',
                fontWeight: 700,
                fontSize: '12px',
                cursor: 'pointer',
              }}
            >
              go back
            </button>
            .
          </div>
        </aside>
      </div>
    </main>
  );
}
