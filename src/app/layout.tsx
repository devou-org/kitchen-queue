import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Toaster } from 'react-hot-toast';
import Script from 'next/script';
import { GlobalLoadingScreen } from '@/components/ui/Loading';
import { MicrosoftClarity } from '@/components/MicrosoftClarity';
import { NetworkDetector } from '@/components/NetworkDetector';

export const metadata: Metadata = {
  title: "Renjz Kitchen | Taste of Home in every bite",
  description: 'Real-time restaurant queue management system. Browse menu, order online, track your queue position live.',
  keywords: 'restaurant, queue, order, food, menu, tracking, Renjz Kitchen',
  icons: {
    icon: 'https://ik.imagekit.io/j2q8x5lu0/Renjzkitchen/renjz.jpg',
    shortcut: 'https://ik.imagekit.io/j2q8x5lu0/Renjzkitchen/renjz.jpg',
    apple: 'https://ik.imagekit.io/j2q8x5lu0/Renjzkitchen/renjz.jpg',
  },
  openGraph: {
    title: 'Renjz Kitchen – Authentic Coastal Flavors',
    description: 'Order food and track your queue in real-time',
    type: 'website',
  },
};

export const viewport: Viewport = {
  themeColor: '#000000',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `window.addEventListener('beforeinstallprompt', function(e) { e.preventDefault(); window.__deferredPWAInstallPrompt = e; window.dispatchEvent(new Event('pwa-prompt-ready')); }); window.addEventListener('appinstalled', function() { window.__deferredPWAInstallPrompt = null; window.__pwaInstalled = true; window.dispatchEvent(new Event('pwa-app-installed')); });`,
          }}
        />
      </head>
      <body suppressHydrationWarning>
        <Script id="cleanup-legacy" strategy="beforeInteractive">
          {`try { localStorage.removeItem('user_mobile'); localStorage.removeItem('user_data'); } catch(e) {}`}
        </Script>
        <MicrosoftClarity />
        <NetworkDetector />
        {children}
        <Toaster
          position="top-right"
          containerStyle={{ zIndex: 9999999 }}
          toastOptions={{
            duration: 1000,
            style: {
              fontFamily: 'Inter, sans-serif',
              fontSize: '14px',
              fontWeight: 500,
              zIndex: 9999999,
            },
            success: {
              duration: 1000,
              style: {
                background: '#065F46',
                color: 'white',
              },
            },
            error: {
              duration: 1200,
              style: {
                background: '#991B1B',
                color: 'white',
              },
            },
          }}
        />
        <GlobalLoadingScreen />
      </body>
    </html>
  );
}

