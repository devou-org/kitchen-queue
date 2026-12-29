'use client';

import React, { useEffect, useState } from 'react';
import { Download, CheckCircle2, Loader2, ExternalLink, X } from 'lucide-react';
import toast from 'react-hot-toast';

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
  const [isMobileDevice, setIsMobileDevice] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installing, setInstalling] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);
  const [dismissedOnDesktop, setDismissedOnDesktop] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const ua = navigator.userAgent || '';
    const iosDetected =
      /iPhone|iPad|iPod/i.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const mobileUA =
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) || iosDetected;
    const narrowTouch = window.matchMedia('(max-width: 768px) and (pointer: coarse)').matches;

    const checkStandalone = () =>
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      (window.navigator as any).standalone === true ||
      document.referrer.includes('android-app://');

    setIsIOS(iosDetected);
    setIsMobileDevice(mobileUA || narrowTouch);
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
    }
    if (window.__pwaInstalled) {
      setJustInstalled(true);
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
      setDeferredPrompt(promptEvent);
    };

    const handlePromptReady = () => {
      if (window.__deferredPWAInstallPrompt) {
        setDeferredPrompt(window.__deferredPWAInstallPrompt);
      }
    };

    const handleAppInstalled = () => {
      window.__deferredPWAInstallPrompt = null;
      window.__pwaInstalled = true;
      setDeferredPrompt(null);
      setInstalling(false);
      setJustInstalled(true);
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
    if (promptEvent) {
      setInstalling(true);
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice.outcome === 'accepted') {
          window.__deferredPWAInstallPrompt = null;
          setDeferredPrompt(null);
          setJustInstalled(true);
        }
      } catch {
        // User dismissed or prompt failed
      } finally {
        setInstalling(false);
      }
      return;
    }

    // Informative fallback only when browser hasn't offered native prompt (e.g., iOS Safari or already installed)
    if (isIOS) {
      toast('In Safari, tap Share → "Add to Home Screen" to install.', { icon: '📲' });
    } else if (isMobileDevice) {
      toast('Tap browser menu (⋮) → "Install app", or open the installed app from your Home Screen.', { icon: '📲' });
    } else {
      toast('Click the install icon in your browser address bar (or menu → Install app).', { icon: '💻' });
    }
  };

  // Mandatory on mobile browsers not running as an installed PWA; also shown as dismissible pop-up on PC
  const isMandatoryMobileGate = checked && isMobileDevice && !isStandalone;
  const showBanner = checked && !isStandalone && (isMandatoryMobileGate || !dismissedOnDesktop);

  return (
    <div style={{ position: 'relative', minHeight: '100dvh' }}>
      <style>{`
        @keyframes qdinePwaPopIn {
          0% {
            opacity: 0;
            transform: translate(-50%, -18px) scale(0.97);
          }
          100% {
            opacity: 1;
            transform: translate(-50%, 0) scale(1);
          }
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
            animation: 'qdinePwaPopIn 0.35s cubic-bezier(0.16, 1, 0.3, 1) forwards',
          }}
        >
          <div
            style={{
              backgroundColor: 'var(--card, #FFFFFF)',
              border: `1px solid color-mix(in srgb, ${primaryColor} 28%, #E2E8F0)`,
              borderRadius: '14px',
              padding: '10px 14px',
              boxShadow: `0 8px 24px color-mix(in srgb, ${primaryColor} 14%, rgba(15, 23, 42, 0.08))`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
            }}
          >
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
                {justInstalled ? <CheckCircle2 size={20} /> : <Download size={19} />}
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
                  {justInstalled ? `${restaurantName} Installed!` : `Install ${restaurantName} App`}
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
                  {justInstalled
                    ? `Open ${restaurantName} from Home Screen`
                    : isMandatoryMobileGate
                      ? 'Install as an app to continue'
                      : 'Add to home screen for faster access'}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
              {justInstalled ? (
                <button
                  type="button"
                  onClick={() => {
                    window.open(window.location.href, '_blank', 'noopener,noreferrer');
                  }}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '9999px',
                    border: 'none',
                    backgroundColor: primaryColor,
                    color: '#FFFFFF',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    flexShrink: 0,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <ExternalLink size={13} />
                  Open App
                </button>
              ) : (
                <button
                  type="button"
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

              {!isMandatoryMobileGate && (
                <button
                  type="button"
                  onClick={() => setDismissedOnDesktop(true)}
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
              )}
            </div>
          </div>
        </div>
      )}

      <div
        onSubmitCapture={(e) => {
          if (isMandatoryMobileGate) {
            e.preventDefault();
            e.stopPropagation();
            handleInstallClick();
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
