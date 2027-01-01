'use client';
import { useEffect, useState, useRef, useCallback } from 'react';
import { useRouter, usePathname, useParams } from 'next/navigation';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { authService } from '@/app/services/auth.api';
import { ClipboardList, Wallet, UtensilsCrossed, Box, Settings, Receipt, Users, AlertTriangle, Sparkles, WandSparkles, Bot, LayoutGrid, Boxes, Store, BarChart3, LogOut, PanelLeftClose, PanelLeftOpen, Gift, Landmark } from 'lucide-react';

import { useRestaurant } from '@/hooks/useRestaurant';
import { ServiceToggle } from '@/components/ServiceToggle';
import { AIAnalystWidget } from '@/components/ai/AIAnalystWidget';
import { AICoachMark, getAICoachMarkStorageKey, persistCoachMarkSeen } from '@/components/ai/AICoachMark';
import { AdminLayoutProvider, useAdminLayout } from '@/context/AdminLayoutContext';
import { LogoutConfirmModal } from '@/components/ui/LogoutConfirmModal';
import { PrintStationListener } from '@/components/PrintStationListener';

function AdminLayoutInner({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { slug } = useParams();
  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isAiWidgetOpen, setIsAiWidgetOpen] = useState(false);
  const [queuedAiPrompt, setQueuedAiPrompt] = useState<string | null>(null);
  const askAiButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('admin_sidebar_collapsed');
      if (saved === 'true') {
        setIsCollapsed(true);
      }
    } catch {}
  }, []);

  const toggleSidebarCollapse = () => {
    setIsCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem('admin_sidebar_collapsed', String(next));
      } catch {}
      return next;
    });
  };

  const { isMaximized } = useAdminLayout();
  const { restaurant, loading: resLoading, refresh } = useRestaurant();
  const showOrdering = restaurant?.modules?.ONLINE_ORDERING !== false;
  const showQueue = restaurant?.modules?.QUEUE_MANAGEMENT !== false;
  const showDigitalMenu = restaurant?.modules?.DIGITAL_MENU !== false;
  // Controlled via Super Admin Subscription Modules
  const showInventory = restaurant?.modules?.INVENTORY === true;
  const showFinance = restaurant?.modules?.FINANCE_MANAGEMENT === true;
  const showLoyalty = restaurant?.modules?.LOYALTY_PROGRAM === true;
  const showTables = showOrdering && restaurant?.modules?.TABLE_MANAGEMENT !== false;

  // Lock background page scroll whenever any modal/popup/drawer overlay is open
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    let locked = false;
    let prevHtmlOverflow = '';
    let prevBodyOverflow = '';

    const isVisibleOverlay = (el: Element): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none' || style.opacity === '0') {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const hasOpenModal = (): boolean => {
      const explicitOverlays = document.querySelectorAll(
        '.modal-backdrop, [aria-modal="true"], [role="dialog"]:not([aria-modal="false"]), .ai-panel-backdrop.visible'
      );
      for (const el of explicitOverlays) {
        if (isVisibleOverlay(el)) return true;
      }

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const candidates = document.querySelectorAll('body > div, main div, .admin-main div');
      for (const el of candidates) {
        if (!(el instanceof HTMLElement)) continue;
        const style = window.getComputedStyle(el);
        if (style.position !== 'fixed') continue;
        if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') {
          continue;
        }
        const z = parseInt(style.zIndex || '0', 10);
        if (Number.isNaN(z) || z < 30) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width >= vw * 0.85 && rect.height >= vh * 0.85) {
          return true;
        }
      }
      return false;
    };

    const syncScrollLock = () => {
      const shouldLock = hasOpenModal();
      if (shouldLock && !locked) {
        prevHtmlOverflow = document.documentElement.style.overflow;
        prevBodyOverflow = document.body.style.overflow;
        document.documentElement.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';
        locked = true;
      } else if (!shouldLock && locked) {
        document.documentElement.style.overflow = prevHtmlOverflow;
        document.body.style.overflow = prevBodyOverflow;
        locked = false;
      }
    };

    syncScrollLock();
    const observer = new MutationObserver(() => {
      syncScrollLock();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'aria-modal', 'role'],
    });

    return () => {
      observer.disconnect();
      if (locked) {
        document.documentElement.style.overflow = prevHtmlOverflow;
        document.body.style.overflow = prevBodyOverflow;
      }
    };
  }, [pathname]);

  useEffect(() => {
    // Check if token exists in cookie or localStorage
    const hasCookie = document.cookie.includes('admin_logged_in=1');
    
    // Allow access to login page
    if (pathname === `/${slug}/admin/login`) {
      setLoading(false);
      return;
    }

    if (!hasCookie) {
      router.push(`/${slug}/admin/login`);
      return;
    }

    // Try loading saved user from localStorage
    const localUser = authService.getAdminUser();
    if (localUser) {
      setCurrentUser(localUser);
      setLoading(false);
    }

    // Refresh user info in background to ensure latest permissions
    authService.refresh().then(res => {
      if (res.success && res.user) {
        setCurrentUser(res.user);
        if (typeof window !== 'undefined') {
          localStorage.setItem('admin_user', JSON.stringify(res.user));
        }
      } else if (res.code === 'OUTSIDE_OPERATING_HOURS') {
        toast.error(res.error || 'Staff login is unavailable outside operating hours', { id: 'staff-hours-logout' });
        router.replace(`/${slug}/admin/login`);
      }
      setLoading(false);
    }).catch(() => {
      setLoading(false);
    });
  }, [pathname, router, slug]);

  // Auto-logout staff members immediately if operating hours end while logged in
  useEffect(() => {
    if (pathname === `/${slug}/admin/login` || !currentUser?.is_staff) return;

    let cancelled = false;
    const checkOperatingHours = async () => {
      try {
        const res = await fetch(`/api/admin/settings?slug=${encodeURIComponent(String(slug || ''))}`, {
          cache: 'no-store',
          headers: slug ? { 'x-restaurant-slug': String(slug) } : undefined,
        });
        const data = await res.json();
        if (!cancelled && data.success && data.isOperatingHours === false) {
          authService.logout('admin');
          toast.error('Staff login is unavailable outside operating hours', { id: 'staff-hours-logout' });
          router.replace(`/${slug}/admin/login`);
        }
      } catch {
        // ignore transient network errors
      }
    };

    checkOperatingHours();
    const intervalId = setInterval(checkOperatingHours, 60000);
    const onFocus = () => checkOperatingHours();
    window.addEventListener('focus', onFocus);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
    };
  }, [pathname, slug, currentUser?.is_staff, router]);

  const isSuperAdminOrOwner = currentUser?.is_admin === true || (currentUser?.permissions && currentUser.permissions.includes('*'));
  const hasAIPermission = Boolean(
    isSuperAdminOrOwner ||
    (Array.isArray(currentUser?.permissions) && currentUser.permissions.includes('ai'))
  );
  const hasAIAccess = Boolean(
    !loading &&
    !resLoading &&
    currentUser &&
    hasAIPermission &&
    !isMaximized &&
    !pathname.includes('/admin/ai-analyst')
  );
  const coachMarkUserKey = currentUser?.id || currentUser?.userId || currentUser?.email;

  const handleAiOpenChange = useCallback(
    (nextOpen: boolean) => {
      setIsAiWidgetOpen(nextOpen);
      if (nextOpen) {
        persistCoachMarkSeen(getAICoachMarkStorageKey(coachMarkUserKey));
      }
    },
    [coachMarkUserKey]
  );

  const handleTryAiFromCoachMark = useCallback(
    (examplePrompt?: string) => {
      if (examplePrompt) {
        setQueuedAiPrompt(examplePrompt);
      }
      handleAiOpenChange(true);
    },
    [handleAiOpenChange]
  );

  useEffect(() => {
    if (!hasAIAccess) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        handleAiOpenChange(!isAiWidgetOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hasAIAccess, isAiWidgetOpen, handleAiOpenChange]);

  const allNavLinks = [
    ...(showOrdering ? [{ key: 'pos', name: 'POS', href: `/${slug}/admin/pos`, icon: <Store size={20} strokeWidth={2.5} /> }] : []),
    ...(showOrdering ? [{ key: 'orders', name: 'Orders', href: `/${slug}/admin/orders`, icon: <ClipboardList size={20} strokeWidth={2.5} /> }] : []),
    ...(!showOrdering && showQueue ? [{ key: 'queue', name: 'Queue', href: `/${slug}/admin/queue`, icon: <ClipboardList size={20} strokeWidth={2.5} /> }] : []),
    ...(showTables ? [{ key: 'tables', name: 'Tables', href: `/${slug}/admin/tables`, icon: <LayoutGrid size={20} strokeWidth={2.5} /> }] : []),
    { key: 'products', name: 'Menu', href: `/${slug}/admin/products`, icon: <UtensilsCrossed size={20} strokeWidth={2.5} /> },
    ...(showInventory ? [{ key: 'inventory', name: 'Inventory', href: `/${slug}/admin/inventory`, icon: <Boxes size={20} strokeWidth={2.5} /> }] : []),
    ...(showFinance ? [{ key: 'finance', name: 'Finance', href: `/${slug}/admin/finance/till`, icon: <Landmark size={20} strokeWidth={2.5} /> }] : []),
    ...(showLoyalty ? [{ key: 'loyalty', name: 'Loyalty', href: `/${slug}/admin/loyalty`, icon: <Gift size={20} strokeWidth={2.5} /> }] : []),
    ...(showOrdering ? [{ key: 'analytics', name: 'Analytics', href: `/${slug}/admin/analytics/sales`, icon: <BarChart3 size={20} strokeWidth={2.5} /> }] : []),
    ...(showOrdering ? [{ key: 'staff', name: 'Staff', href: `/${slug}/admin/staff`, icon: <Users size={20} strokeWidth={2.5} /> }] : []),
    { key: 'billing', name: 'Billing', href: `/${slug}/admin/billing`, icon: <Receipt size={20} strokeWidth={2.5} /> },
    { key: 'settings', name: 'Settings', href: `/${slug}/admin/settings`, icon: <Settings size={20} strokeWidth={2.5} /> },
  ];

  // Filter links dynamically based on user role permissions
  const navLinks = allNavLinks.filter(link => {
    if (isSuperAdminOrOwner) return true;
    if (!currentUser) return true; // default before user is loaded
    const perms = currentUser.permissions || [];
    return perms.includes(link.key);
  });

  // Route protection for unauthorized direct navigation
  useEffect(() => {
    if (loading || !currentUser || pathname === `/${slug}/admin/login`) return;
    if (isSuperAdminOrOwner) return;

    if (pathname.startsWith(`/${slug}/admin/ai-analyst`)) {
      const perms = currentUser.permissions || [];
      const firstAllowed = allNavLinks.find(link => perms.includes(link.key));
      if (firstAllowed) {
        router.replace(firstAllowed.href);
      } else {
        router.replace(`/${slug}/admin/orders`);
      }
      return;
    }

    const currentModule = allNavLinks.find(link => pathname.startsWith(link.href) || 
      (link.key === 'analytics' && (pathname.startsWith(`/${slug}/admin/analytics`) || pathname.startsWith(`/${slug}/admin/sales`) || pathname.startsWith(`/${slug}/admin/statements`)))
    );

    if (currentModule) {
      const perms = currentUser.permissions || [];
      if (!perms.includes(currentModule.key)) {
        // Find first permitted route
        const firstAllowed = allNavLinks.find(link => perms.includes(link.key));
        if (firstAllowed) {
          router.replace(firstAllowed.href);
        }
      }
    }
  }, [pathname, currentUser, loading, isSuperAdminOrOwner, router, slug]);

  useEffect(() => {
    if (!resLoading && restaurant && restaurant.modules?.ONLINE_ORDERING === false) {
      const isUnauthorizedPath = 
        pathname.startsWith(`/${slug}/admin/pos`) || 
        pathname.startsWith(`/${slug}/admin/orders`) || 
        pathname.startsWith(`/${slug}/admin/tables`) || 
        pathname.startsWith(`/${slug}/admin/statements`) || 
        pathname.startsWith(`/${slug}/admin/sales`) ||
        pathname.startsWith(`/${slug}/admin/analytics`);
      if (isUnauthorizedPath) {
        const target = showQueue ? 'queue' : 'products';
        router.replace(`/${slug}/admin/${target}`);
      }
    } else if (!resLoading && restaurant && !showTables && pathname.startsWith(`/${slug}/admin/tables`)) {
      router.replace(`/${slug}/admin/products`);
    }

    if (!resLoading && restaurant && restaurant.modules?.INVENTORY !== true) {
      if (pathname.startsWith(`/${slug}/admin/inventory`)) {
        // Double-check with a fresh fetch in case the module was just enabled in another tab/window
        refresh().then((latest) => {
          if (latest && latest.modules?.INVENTORY !== true) {
            const target = showOrdering ? 'orders' : showQueue ? 'queue' : 'products';
            router.replace(`/${slug}/admin/${target}`);
          }
        });
      }
    }

    if (!resLoading && restaurant && restaurant.modules?.FINANCE_MANAGEMENT !== true) {
      if (pathname.startsWith(`/${slug}/admin/finance`)) {
        refresh().then((latest) => {
          if (latest && latest.modules?.FINANCE_MANAGEMENT !== true) {
            const target = showOrdering ? 'orders' : showQueue ? 'queue' : 'products';
            router.replace(`/${slug}/admin/${target}`);
          }
        });
      }
    }

    if (!resLoading && restaurant && restaurant.modules?.LOYALTY_PROGRAM === false) {
      if (pathname.startsWith(`/${slug}/admin/loyalty`)) {
        refresh().then((latest) => {
          if (latest && latest.modules?.LOYALTY_PROGRAM === false) {
            const target = showOrdering ? 'orders' : showQueue ? 'queue' : 'products';
            router.replace(`/${slug}/admin/${target}`);
          }
        });
      }
    }
  }, [restaurant, resLoading, pathname, router, slug, showOrdering, showQueue, refresh]);

  // If on login page, render children without sidebar
  if (pathname === `/${slug}/admin/login`) {
    return <div style={{ minHeight: '100vh', background: 'var(--bg)' }}>{children}</div>;
  }

  // If loading auth or restaurant data, show centered loader
  if (loading || resLoading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)' }}>
        <div className="loader" />
      </div>
    );
  }

  const handleLogout = () => {
    setShowLogoutModal(true);
  };

  const handleConfirmLogout = async () => {
    setIsLoggingOut(true);
    try {
      authService.logout('admin');
      const slugStr = Array.isArray(slug) ? slug[0] : slug;
      localStorage.removeItem(`kitchenQueue_liveAdditions_${slugStr}`);
      document.cookie = 'admin_token=; path=/; expires=Thu, 01 Jan 1970 00:00:01 GMT;';
      document.cookie = 'admin_logged_in=; path=/; expires=Thu, 01 Jan 1970 00:00:01 GMT;';
      try {
        await fetch('/api/auth/logout', { 
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'admin' })
        });
      } catch (err) {
        console.error('Logout API failed:', err);
      }
      setShowLogoutModal(false);
      router.push(`/${slug}/admin/login`);
    } finally {
      setIsLoggingOut(false);
    }
  };


  if (restaurant?.billing_status === 'SUSPENDED') {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)', padding: '20px' }}>
        <div style={{ background: 'white', padding: '40px', borderRadius: '8px', textAlign: 'center', maxWidth: '400px', boxShadow: '0 10px 25px rgba(0,0,0,0.1)' }}>
          <div style={{ width: '64px', height: '64px', background: '#FEF2F2', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
            <AlertTriangle size={32} color="#EF4444" />
          </div>
          <h2 style={{ fontSize: '24px', fontWeight: 800, marginBottom: '16px', color: '#111827' }}>Account Suspended</h2>
          <p style={{ color: '#4B5563', marginBottom: '24px', lineHeight: 1.6 }}>
            Your account has been suspended due to pending payments. Please make the payment to restore access to your admin panel.
          </p>
          <button 
            onClick={handleLogout}
            style={{ width: '100%', padding: '12px', background: '#F3F4F6', color: '#374151', borderRadius: '8px', fontWeight: 600, border: 'none', cursor: 'pointer' }}
          >
            Log Out
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <link rel="manifest" href={`/api/manifest?slug=${slug}&type=admin`} />
      <div className="admin-layout">
        <style dangerouslySetInnerHTML={{ __html: `
          :root {
            ${restaurant?.primary_color ? `
            --primary: ${restaurant.primary_color};
            --primary-dark: ${restaurant.primary_color};
            ` : ''}
            --secondary: ${restaurant?.secondary_color || '#FFFFFF'};
            --bg: ${restaurant?.secondary_color || '#FFFFFF'};
          }
          .sidebar {
            width: 200px;
            transition: width 0.25s cubic-bezier(0.4, 0, 0.2, 1), transform 0.35s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.3s ease !important;
          }
          .sidebar.collapsed {
            width: 68px !important;
          }
          .admin-main {
            margin-left: 200px;
            transition: margin-left 0.25s cubic-bezier(0.4, 0, 0.2, 1) !important;
          }
          .admin-main.sidebar-collapsed {
            margin-left: 68px !important;
          }
          @media (min-width: 769px) {
            .sidebar.maximized-hidden {
              transform: translateX(-100%) !important;
              opacity: 0 !important;
              pointer-events: none !important;
            }
            .admin-main.maximized-full {
              margin-left: 0 !important;
            }
          }
          @media (max-width: 768px) {
            .sidebar {
              width: 240px !important;
            }
            .sidebar.collapsed {
              width: 240px !important;
            }
            .admin-main,
            .admin-main.sidebar-collapsed {
              margin-left: 0 !important;
            }
            .sidebar-diminish-toggle {
              display: none !important;
            }
          }
        `}} />

      {/* Backdrop for mobile */}
      {isSidebarOpen && (
        <div 
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 50 }}
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside className={`sidebar ${isSidebarOpen ? 'open' : ''} ${isMaximized ? 'maximized-hidden' : ''} ${isCollapsed ? 'collapsed' : ''}`}>
        <div 
          className="sidebar-header" 
          style={{ 
            height: '68px',
            boxSizing: 'border-box',
            display: 'flex', 
            alignItems: 'center', 
            justifyContent: isCollapsed ? 'center' : 'space-between',
            padding: isCollapsed ? '0 12px' : '0 14px',
            borderBottom: '1px solid var(--border)',
            overflow: 'hidden'
          }}
        >
          {isCollapsed ? (
            <button
              type="button"
              onClick={toggleSidebarCollapse}
              title="Click to expand sidebar"
              aria-label="Expand sidebar"
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '38px',
                height: '38px',
                borderRadius: '8px',
                transition: 'transform 0.15s ease',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.transform = 'scale(1.05)')}
              onMouseLeave={(e) => (e.currentTarget.style.transform = 'scale(1)')}
            >
              {restaurant?.logo_url ? (
                <img 
                  src={restaurant.logo_url} 
                  alt={restaurant.name} 
                  style={{ width: '36px', height: '36px', borderRadius: '8px', objectFit: 'cover', display: 'block' }} 
                />
              ) : (
                <div style={{
                  width: '36px', height: '36px', borderRadius: '8px',
                  backgroundColor: restaurant?.primary_color || 'var(--primary)',
                  color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontWeight: 800, fontSize: '15px'
                }}>
                  {restaurant?.name ? restaurant.name.charAt(0).toUpperCase() : '🌿'}
                </div>
              )}
            </button>
          ) : (
            <>
              <div 
                style={{ 
                  display: 'flex', 
                  alignItems: 'center', 
                  gap: '10px', 
                  minWidth: 0, 
                  overflow: 'hidden',
                  flex: 1
                }}
              >
                {restaurant?.logo_url ? (
                  <img 
                    src={restaurant.logo_url} 
                    alt={restaurant.name} 
                    style={{ width: '32px', height: '32px', borderRadius: '8px', objectFit: 'cover', flexShrink: 0 }} 
                  />
                ) : (
                  <div style={{
                    width: '32px', height: '32px', borderRadius: '8px',
                    backgroundColor: restaurant?.primary_color || 'var(--primary)',
                    color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontWeight: 800, fontSize: '14px', flexShrink: 0
                  }}>
                    {restaurant?.name ? restaurant.name.charAt(0).toUpperCase() : '🌿'}
                  </div>
                )}
                <div className="sidebar-brand-text">
                  <h2 style={{ fontSize: '15px', fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', margin: 0, color: 'var(--text-primary)' }}>
                    {restaurant?.name || 'Renjz'} Admin
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={toggleSidebarCollapse}
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
                className="sidebar-diminish-toggle"
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  padding: '6px',
                  borderRadius: '6px',
                  color: 'var(--text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.15s ease',
                  flexShrink: 0,
                  marginLeft: '4px',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = '#F3F4F6';
                  e.currentTarget.style.color = 'var(--text-primary)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'none';
                  e.currentTarget.style.color = 'var(--text-secondary)';
                }}
              >
                <PanelLeftClose size={17} />
              </button>
            </>
          )}
        </div>

        <nav className="sidebar-nav">
          {navLinks.map((link) => {
            const isActive = pathname.startsWith(link.href) ||
              (link.name === 'Analytics' && (pathname.startsWith(`/${slug}/admin/analytics`) || pathname.startsWith(`/${slug}/admin/sales`) || pathname.startsWith(`/${slug}/admin/statements`)));
            return (
              <Link key={link.name} 
                href={link.href} 
                prefetch={false}
                className={`sidebar-link ${isActive ? 'active' : ''}`}
                onClick={() => setSidebarOpen(false)}
                title={link.name}
              >
                <span className="sidebar-link-icon">{link.icon}</span>
                <span className="sidebar-link-text">{link.name}</span>
                {link.name === 'Products' && (
                  <span className="sidebar-link-badge">
                    <Sparkles size={14} style={{ color: isActive ? 'var(--primary)' : '#F59E0B' }} />
                  </span>
                )}
              </Link>
            );
          })}
          {hasAIAccess && (
            <>
              <style>{`
                @keyframes askAiWandSparkle {
                  0%, 100% { transform: rotate(0deg) scale(1); filter: drop-shadow(0 0 0 transparent); }
                  35% { transform: rotate(-14deg) scale(1.18); filter: drop-shadow(0 0 6px var(--ask-ai-glow, rgba(5, 150, 105, 0.45))); }
                  70% { transform: rotate(10deg) scale(1.12); filter: drop-shadow(0 0 4px var(--ask-ai-glow, rgba(5, 150, 105, 0.35))); }
                }
                .ask-ai-sidebar-btn:hover {
                  transform: translateY(-1px);
                  box-shadow: 0 6px 18px var(--ask-ai-glow, rgba(5, 150, 105, 0.25)) !important;
                }
                .ask-ai-sidebar-btn:hover .ask-ai-wand-icon {
                  animation: askAiWandSparkle 0.9s ease-in-out infinite;
                }
              `}</style>
              <button
                ref={askAiButtonRef}
                type="button"
                className="ask-ai-sidebar-btn"
                onClick={() => {
                  setSidebarOpen(false);
                  handleAiOpenChange(true);
                }}
                title="Ask AI (⌘K)"
                aria-label="Ask AI"
                aria-expanded={isAiWidgetOpen}
                style={{
                  ['--ask-ai-glow' as string]: `${restaurant?.primary_color || '#059669'}40`,
                  width: isCollapsed ? '44px' : 'calc(100% - 24px)',
                  height: '40px',
                  margin: isCollapsed ? '8px auto 0' : '10px 12px 0',
                padding: isCollapsed ? '0' : '0 14px',
                borderRadius: '9999px',
                border: `2px solid ${restaurant?.primary_color || 'var(--primary, #059669)'}`,
                background: '#FFFFFF',
                color: '#0F172A',
                cursor: 'pointer',
                boxShadow: '0 4px 14px rgba(15, 23, 42, 0.08)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: isCollapsed ? 'center' : 'space-between',
                gap: '8px',
                fontSize: '13.5px',
                fontWeight: 700,
                transition: 'transform 0.15s ease, box-shadow 0.15s ease',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
                <WandSparkles
                  size={16}
                  className="ask-ai-wand-icon"
                  color={restaurant?.primary_color || '#059669'}
                  style={{ flexShrink: 0, transition: 'transform 0.2s ease' }}
                />
                {!isCollapsed && (
                  <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    Ask AI
                  </span>
                )}
              </span>
              {!isCollapsed && (
                <kbd
                  style={{
                    fontSize: '10px',
                    fontWeight: 700,
                    padding: '2px 6px',
                    borderRadius: '9999px',
                    background: '#F1F5F9',
                    color: '#475569',
                    border: '1px solid #E2E8F0',
                    fontFamily: 'inherit',
                    lineHeight: 1.2,
                  }}
                >
                  ⌘K
                </kbd>
              )}
            </button>
            </>
          )}
        </nav>
        <div className="sidebar-footer-section" style={{ borderTop: '1px solid var(--border)', padding: isCollapsed ? '12px 8px' : '12px 14px' }}>
          {currentUser ? (
            isCollapsed ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', width: '100%' }}>
                <div 
                  title={`${currentUser.name || 'User'} (${isSuperAdminOrOwner ? 'Owner' : (currentUser.role || 'Staff')})\n${currentUser.email}`}
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '50%',
                    background: isSuperAdminOrOwner ? '#EEF2FF' : '#F1F5F9',
                    color: isSuperAdminOrOwner ? '#4F46E5' : '#334155',
                    fontWeight: 700,
                    fontSize: '14px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    cursor: 'default',
                  }}
                >
                  {(currentUser.name || currentUser.email || 'U').charAt(0).toUpperCase()}
                </div>
                <button
                  onClick={handleLogout}
                  title="Log Out"
                  aria-label="Log Out"
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'transparent',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    color: 'var(--text-secondary)',
                    transition: 'all 0.15s ease',
                    padding: 0,
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.color = '#EF4444';
                    e.currentTarget.style.background = '#FEF2F2';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.color = 'var(--text-secondary)';
                    e.currentTarget.style.background = 'transparent';
                  }}
                >
                  <LogOut size={16} />
                </button>
              </div>
            ) : (
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                width: '100%',
                background: 'transparent',
                border: 'none',
                padding: '2px 0',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0, flex: 1 }}>
                  {/* Initial Avatar */}
                  <div 
                    title={`${currentUser.name || 'User'} (${isSuperAdminOrOwner ? 'Owner' : (currentUser.role || 'Staff')})\n${currentUser.email}`}
                    style={{
                      width: '34px',
                      height: '34px',
                      borderRadius: '50%',
                      background: isSuperAdminOrOwner ? '#EEF2FF' : '#F1F5F9',
                      color: isSuperAdminOrOwner ? '#4F46E5' : '#334155',
                      fontWeight: 700,
                      fontSize: '13px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {(currentUser.name || currentUser.email || 'U').charAt(0).toUpperCase()}
                  </div>

                  {/* User Details */}
                  <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <span
                      title={currentUser.name || 'Team Member'}
                      style={{
                        fontWeight: 700,
                        fontSize: '12.5px',
                        color: 'var(--text-primary)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        lineHeight: 1.25,
                      }}
                    >
                      {currentUser.name ? currentUser.name.trim().split(/\s+/)[0] : 'Team Member'}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
                      <span
                        style={{
                          padding: '1px 5px',
                          borderRadius: '999px',
                          fontSize: '9.5px',
                          fontWeight: 700,
                          background: isSuperAdminOrOwner ? '#EEF2FF' : '#ECFDF5',
                          color: isSuperAdminOrOwner ? '#4F46E5' : '#059669',
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                          textTransform: 'capitalize',
                          lineHeight: 1.3,
                        }}
                      >
                        {isSuperAdminOrOwner ? 'Owner' : (currentUser.role || 'Staff')}
                      </span>
                      {currentUser.email && (
                        <span
                          title={currentUser.email}
                          style={{
                            fontSize: '11px',
                            color: 'var(--text-secondary)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            minWidth: 0,
                          }}
                        >
                          {currentUser.email}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Clean Logout Button without Border */}
                <button
                  onClick={handleLogout}
                  title="Log Out"
                  aria-label="Log Out"
                  style={{
                    width: '30px',
                    height: '30px',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'transparent',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    color: 'var(--text-secondary)',
                    flexShrink: 0,
                    transition: 'all 0.15s ease',
                    padding: 0,
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.color = '#EF4444';
                    e.currentTarget.style.background = '#FEF2F2';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.color = 'var(--text-secondary)';
                    e.currentTarget.style.background = 'transparent';
                  }}
                >
                  <LogOut size={16} />
                </button>
              </div>
            )
          ) : (
            <button 
              className="sidebar-logout-btn" 
              onClick={handleLogout}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: isCollapsed ? 0 : '8px', border: 'none', background: 'transparent' }}
              title="Log Out"
            >
              {!isCollapsed && <span>Log Out</span>}
              <LogOut size={15} />
            </button>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main className={`admin-main ${isMaximized ? 'maximized-full' : ''} ${isCollapsed ? 'sidebar-collapsed' : ''}`}>
        {/* Mobile Header */}
        <div className="md:hidden" style={{ display: 'flex', alignItems: 'center', padding: '16px', background: 'var(--card)', borderBottom: '1px solid var(--border)', position: 'sticky', top: 0, zIndex: 40, gap: '16px' }}>
          <button 
            style={{ border: 'none', background: 'transparent', fontSize: '20px', cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center', color: 'var(--text-primary)' }}
            onClick={() => setSidebarOpen(true)}
          >
            ☰
          </button>
        </div>
        {children}
        <PrintStationListener />
        {hasAIAccess && (
          <>
            <AICoachMark
              enabled={hasAIAccess}
              isWidgetOpen={isAiWidgetOpen}
              anchorRef={askAiButtonRef}
              userIdentifier={coachMarkUserKey}
              primaryColor={restaurant?.primary_color || '#059669'}
              onTryIt={handleTryAiFromCoachMark}
              onDismiss={() => {}}
            />
            <AIAnalystWidget
              open={isAiWidgetOpen}
              onOpenChange={handleAiOpenChange}
              queuedPrompt={queuedAiPrompt}
              onQueuedPromptConsumed={() => setQueuedAiPrompt(null)}
              showFloatingTrigger={pathname.includes('/admin/analytics')}
            />
          </>
        )}
      </main>
    </div>

    <LogoutConfirmModal
      isOpen={showLogoutModal}
      onClose={() => setShowLogoutModal(false)}
      onConfirm={handleConfirmLogout}
      loading={isLoggingOut}
      userName={currentUser?.name || currentUser?.email}
    />
    </>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AdminLayoutProvider>
      <AdminLayoutInner>{children}</AdminLayoutInner>
    </AdminLayoutProvider>
  );
}
