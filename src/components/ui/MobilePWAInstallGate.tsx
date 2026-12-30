'use client';

import React, { useEffect, useState } from 'react';
import { Download, Loader2, X, Share, PlusSquare, Smartphone } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __deferredPWAInstallPrompt?: BeforeInstallPromptEvent | null;
    __pwaInstalled?: boolean;
  }
}

interface MobilePWAInstallGateProps {
  children: React.ReactNode;
  restaurantName?: string;
  logoUrl?: string | null;
  primaryColor?: string;
}

export function MobilePWAInstallGate({
  children,
  restaurantName = 'Qdine',
  primaryColor = 'var(--primary, #971345)',
}: MobilePWAInstallGateProps) {
  const [checked, setChecked] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installing, setInstalling] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const ua = navigator.userAgent || '';
    const iosDetected =
      /iPhone|iPad|iPod/i.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    const checkStandalone = () =>
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      (window.navigator as any).standalone === true ||
      document.referrer.includes('android-app://');

    const storageKey = `qdine_pwa_installed_${window.location.pathname}`;
    const savedInstalled = (() => {
      try {
        return localStorage.getItem(storageKey) === '1';
      } catch {
        return false;
      }
    })();

    setIsIOS(iosDetected);
    setIsStandalone(checkStandalone());

    // Ensure a Service Worker is registered so Chrome/Edge/Android fire beforeinstallprompt
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => {
          if (regs.length === 0) {
            navigator.serviceWorker.register('/pwa-sw.js', { scope: '/' }).catch(() => {});
          }
        })
        .catch(() => {});
    }

    // Pick up any prompt captured before React hydration
    if (window.__deferredPWAInstallPrompt) {
      setDeferredPrompt(window.__deferredPWAInstallPrompt);
      // If Chrome fired beforeinstallprompt, the app is NOT currently installed
      try {
        localStorage.removeItem(storageKey);
      } catch {}
    } else if (window.__pwaInstalled || savedInstalled) {
      setIsInstalled(true);
    }

    // Check installed related apps if supported by browser
    const navAny = navigator as any;
    if (typeof navAny.getInstalledRelatedApps === 'function') {
      navAny
        .getInstalledRelatedApps()
        .then((apps: any[]) => {
          if (Array.isArray(apps) && apps.length > 0) {
            setIsInstalled(true);
          }
        })
        .catch(() => {});
    }

    setChecked(true);

    const standaloneQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayModeChange = () => {
      setIsStandalone(checkStandalone());
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.__deferredPWAInstallPrompt = promptEvent;
      setIsInstalled(false);
      setDeferredPrompt(promptEvent);
      try {
        localStorage.removeItem(storageKey);
      } catch {}
    };

    const handlePromptReady = () => {
      if (window.__deferredPWAInstallPrompt) {
        setIsInstalled(false);
        setDeferredPrompt(window.__deferredPWAInstallPrompt);
      }
    };

    const handleAppInstalled = () => {
      window.__deferredPWAInstallPrompt = null;
      window.__pwaInstalled = true;
      setDeferredPrompt(null);
      setInstalling(false);
      setIsInstalled(true);
      try {
        localStorage.setItem(storageKey, '1');
      } catch {}
    };

    standaloneQuery.addEventListener?.('change', handleDisplayModeChange);
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('pwa-prompt-ready', handlePromptReady);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('pwa-app-installed', handleAppInstalled);

    return () => {
      standaloneQuery.removeEventListener?.('change', handleDisplayModeChange);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('pwa-prompt-ready', handlePromptReady);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('pwa-app-installed', handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    const promptEvent = deferredPrompt || window.__deferredPWAInstallPrompt;
    if (!promptEvent) return;

    setInstalling(true);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === 'accepted') {
        window.__deferredPWAInstallPrompt = null;
        setDeferredPrompt(null);
        setIsInstalled(true);
      }
    } catch {
      // User dismissed or prompt failed
    } finally {
      setInstalling(false);
    }
  };

  // Only show when NOT standalone, NOT installed, and NOT dismissed:
  // - On Android / PC: only when browser offers native install (beforeinstallprompt), so already-installed devices never see it.
  // - On iOS: show clear Add-to-Home-Screen instructions when opened in Safari/browser.
  const canShowNativeInstall = Boolean(deferredPrompt);
  const showBanner =
    checked &&
    !isStandalone &&
    !isInstalled &&
    !dismissed &&
    (isIOS || canShowNativeInstall);

  return (
    <div style={{ position: 'relative', minHeight: '100dvh' }}>
      <style>{`
        @keyframes qdinePwaSlideIn {
          0% {
            opacity: 0;
            transform: translate(-50%, -16px) scale(0.98);
          }
          100% {
            opacity: 1;
            transform: translate(-50%, 0) scale(1);
          }
        }
        .qdine-pwa-install-btn {
          transition: transform 0.16s ease, opacity 0.16s ease;
        }
        .qdine-pwa-install-btn:hover:not(:disabled) {
          transform: translateY(-1px);
          opacity: 0.94;
        }
        .qdine-pwa-install-btn:active:not(:disabled) {
          transform: scale(0.97);
        }
      `}</style>

      {showBanner && (
        <div
          style={{
            position: 'fixed',
            top: '14px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 1000,
            width: 'calc(100% - 24px)',
            maxWidth: '440px',
            boxSizing: 'border-box',
            animation: 'qdinePwaSlideIn 0.32s cubic-bezier(0.16, 1, 0.3, 1) forwards',
          }}
        >
          <div
            style={{
              backgroundColor: 'var(--card, #FFFFFF)',
              border: `1px solid color-mix(in srgb, ${primaryColor} 28%, #E2E8F0)`,
              borderRadius: '14px',
              padding: '12px 14px',
              boxShadow: `0 10px 26px color-mix(in srgb, ${primaryColor} 14%, rgba(15, 23, 42, 0.08))`,
              display: 'flex',
              flexDirection: 'column',
              gap: isIOS ? '10px' : '0px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '11px', minWidth: 0 }}>
                <div
                  style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '50%',
                    backgroundColor: primaryColor,
                    color: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Download size={19} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: '14px',
                      fontWeight: 800,
                      color: '#0F172A',
                      lineHeight: 1.25,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    Install {restaurantName} App
                  </div>
                  <div
                    style={{
                      fontSize: '11.5px',
                      color: '#64748B',
                      lineHeight: 1.3,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    Add to home screen for faster access
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                {!isIOS && canShowNativeInstall && (
                  <button
                    type="button"
                    className="qdine-pwa-install-btn"
                    onClick={handleInstallClick}
                    disabled={installing}
                    style={{
                      padding: '8px 18px',
                      borderRadius: '9999px',
                      border: 'none',
                      backgroundColor: primaryColor,
                      color: '#FFFFFF',
                      fontSize: '13px',
                      fontWeight: 700,
                      cursor: installing ? 'not-allowed' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      flexShrink: 0,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {installing && <Loader2 size={14} className="animate-spin" />}
                    {installing ? 'Installing...' : 'Install'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setDismissed(true)}
                  aria-label="Dismiss install banner"
                  title="Dismiss"
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '50%',
                    border: 'none',
                    backgroundColor: 'transparent',
                    color: '#94A3B8',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {/* Clear iOS Add-to-Home-Screen instructions */}
            {isIOS && (
              <div
                style={{
                  backgroundColor: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  borderRadius: '10px',
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '7px',
                  fontSize: '12px',
                  color: '#475569',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Share size={14} style={{ color: primaryColor, flexShrink: 0 }} />
                  <span>1. Tap the <strong>Share</strong> icon and click on <strong>View More</strong>.</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <PlusSquare size={14} style={{ color: primaryColor, flexShrink: 0 }} />
                  <span>2. Scroll down and tap <strong>Add to Home Screen</strong>.</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Smartphone size={14} style={{ color: primaryColor, flexShrink: 0 }} />
                  <span>3. Tap <strong>Add</strong> and install <strong>{restaurantName}</strong> on iOS.</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {children}
    </div>
  );
}
