'use client';

import React, { useEffect, useState } from 'react';
import { Download, CheckCircle2, Loader2, ExternalLink } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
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
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installing, setInstalling] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);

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

    setIsMobileDevice(mobileUA || narrowTouch);
    setIsStandalone(checkStandalone());
    setChecked(true);

    const standaloneQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayModeChange = () => {
      setIsStandalone(checkStandalone());
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setInstalling(false);
      setJustInstalled(true);
    };

    standaloneQuery.addEventListener?.('change', handleDisplayModeChange);
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      standaloneQuery.removeEventListener?.('change', handleDisplayModeChange);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setJustInstalled(true);
        setDeferredPrompt(null);
      }
    } catch {
      // User dismissed or prompt failed
    } finally {
      setInstalling(false);
    }
  };

  // Mandatory only on mobile browsers not yet running as an installed PWA
  const isMandatoryMobileGate = checked && isMobileDevice && !isStandalone;
  const showBanner = isMandatoryMobileGate || (checked && !isStandalone && Boolean(deferredPrompt));

  return (
    <div style={{ position: 'relative', minHeight: '100dvh' }}>
      {showBanner && (
        <div
          style={{
            position: 'fixed',
            top: '12px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 1000,
            width: 'calc(100% - 24px)',
            maxWidth: '440px',
            boxSizing: 'border-box',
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
          </div>
        </div>
      )}

      <div
        style={{
          paddingTop: showBanner ? '56px' : 0,
        }}
        onSubmitCapture={(e) => {
          if (isMandatoryMobileGate) {
            e.preventDefault();
            e.stopPropagation();
            if (deferredPrompt) {
              handleInstallClick();
            }
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
