'use client';
import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useRouter, useParams } from 'next/navigation';
import { toast, Toaster } from 'react-hot-toast';
import { useRestaurant, invalidateRestaurantCache } from '@/hooks/useRestaurant';
import PhoneInput from 'react-phone-number-input';
import 'react-phone-number-input/style.css';
import { Store, Eye, Tag, Sparkles, Receipt, MapPin, Navigation, Compass, Loader2, KeyRound, Mail, Lock, ShieldCheck, EyeOff, Save, Printer, ChevronDown, ChevronRight, ChevronsUpDown, UtensilsCrossed, QrCode, Power, ChefHat, Monitor, CheckCircle2, AlertTriangle, RotateCcw, X } from 'lucide-react';
import { AdminContentWrapper } from '@/components/AdminContentWrapper';
import { AdminPageHeader } from '@/components/AdminPageHeader';
import { LayoutMaximizeToggle } from '@/components/LayoutMaximizeToggle';
import { QRCodeGenerator } from '@/components/QRCodeGenerator';
import { ServiceToggle, checkOperatingHours } from '@/components/ServiceToggle';
import { CounterHardwareSettings } from '@/components/CounterHardwareSettings';
import { PrinterIllustration } from '@/components/ui/PrinterIllustration';
import { UpdatesAndPatchesCard } from '@/components/modules/settings/UpdatesAndPatchesCard';
import { RestaurantLogoUploader } from '@/components/modules/settings/RestaurantLogoUploader';

interface CollapsibleCardProps {
  id: string;
  title: string;
  icon: React.ReactNode;
  badge?: React.ReactNode;
  children: React.ReactNode;
  isCollapsed: boolean;
  onToggle: () => void;
  style?: React.CSSProperties;
}

function CollapsibleCard({
  title,
  icon,
  badge,
  children,
  isCollapsed,
  onToggle,
  style,
}: CollapsibleCardProps) {
  return (
    <div
      className="card"
      style={{
        padding: 0,
        overflow: 'hidden',
        border: '1px solid var(--border)',
        borderRadius: '12px',
        backgroundColor: '#FFFFFF',
        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
        ...style,
      }}
    >
      <div
        onClick={onToggle}
        style={{
          padding: '16px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          cursor: 'pointer',
          userSelect: 'none',
          backgroundColor: '#FFFFFF',
          transition: 'background-color 0.15s ease',
        }}
        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#F8FAFC')}
        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#FFFFFF')}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flexWrap: 'wrap' }}>
          {icon}
          <h2 style={{ fontSize: '15px', fontWeight: 800, color: '#0F172A', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
            {title}
          </h2>
          {badge}
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '28px',
            height: '28px',
            borderRadius: '6px',
            color: '#64748B',
            backgroundColor: '#F1F5F9',
            marginLeft: '8px',
            flexShrink: 0,
          }}
        >
          {isCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
        </div>
      </div>

      {!isCollapsed && (
        <div style={{ padding: '20px', borderTop: '1px solid #E2E8F0' }}>
          {children}
        </div>
      )}
    </div>
  );
}

export default function AdminSettings() {
  const router = useRouter();
  const params = useParams();
  const slug = params?.slug as string;
  const { restaurant, loading, refresh } = useRestaurant();
  const [saving, setSaving] = useState(false);
  const [portalMounted, setPortalMounted] = useState(false);

  useEffect(() => {
    setPortalMounted(true);
  }, []);

  // Standalone plans (Digital Menu & Queue Management) do not need kitchen workflows or hardware auto-printing
  const isStandalone = restaurant?.selected_product === 'DIGITAL_MENU' ||
                       restaurant?.selected_product === 'QUEUE_MANAGEMENT' ||
                       restaurant?.billing_tier === 'STANDALONE';
  const showKitchenAndHardware = !isStandalone && restaurant?.modules?.ONLINE_ORDERING !== false;

  // Auto-Print State (synced with orders and pos)
  const [autoPrintKot, setAutoPrintKot] = useState(false);
  const [isPrintStation, setIsPrintStation] = useState(false);
  const [isServiceOnline, setIsServiceOnline] = useState(true);
  const [latestVersion, setLatestVersion] = useState<string>('');

  const SECTION_KEYS = [
    'service_status',
    'profile',
    'menu',
    ...(showKitchenAndHardware ? ['kitchen_workflow'] : []),
    'hours',
    ...(showKitchenAndHardware ? ['autoprint'] : []),
    'gst',
    'preview',
    'qrcode',
    'updates_patches',
  ];

  // Collapsible Sections State (all collapsed by default)
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    SECTION_KEYS.forEach((k) => {
      initial[k] = true;
    });
    return initial;
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedStation = localStorage.getItem('qdine_is_print_station') === '1';
      setIsPrintStation(savedStation);
      const savedAutoPrint = localStorage.getItem('qdine_auto_print_kot') !== 'false';
      setAutoPrintKot(savedStation && savedAutoPrint);
    }
  }, []);

  const handleToggleAutoPrint = () => {
    if (!isPrintStation) {
      toast.error('Designate this device as the print station hub first');
      return;
    }
    const nextVal = !autoPrintKot;
    setAutoPrintKot(nextVal);
    if (typeof window !== 'undefined') {
      localStorage.setItem('qdine_auto_print_kot', String(nextVal));
      localStorage.setItem('qdine_auto_print_bill', String(nextVal));
    }
    toast.success(nextVal ? 'Auto-Print (KOT & Bill): Enabled' : 'Auto-Print: Paused', {
      icon: <PrinterIllustration size={20} status={nextVal ? 'success' : 'idle'} />,
    });
  };

  const handleTogglePrintStation = () => {
    const nextVal = !isPrintStation;
    setIsPrintStation(nextVal);
    if (typeof window !== 'undefined') {
      localStorage.setItem('qdine_is_print_station', nextVal ? '1' : '0');
      // When hub is enabled, turn on auto-print by default; if disabled, turn off
      if (nextVal) {
        setAutoPrintKot(true);
        localStorage.setItem('qdine_auto_print_kot', 'true');
        localStorage.setItem('qdine_auto_print_bill', 'true');
      } else {
        setAutoPrintKot(false);
        localStorage.setItem('qdine_auto_print_kot', 'false');
        localStorage.setItem('qdine_auto_print_bill', 'false');
      }
    }
    toast.success(nextVal ? 'This device is now the dedicated Print Station' : 'Print Station role disabled on this device');
  };

  const toggleSection = (key: string) => {
    setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const allCollapsed = SECTION_KEYS.every((k) => !!collapsedSections[k]);

  const toggleAllSections = () => {
    const nextState = !allCollapsed;
    const updated: Record<string, boolean> = {};
    SECTION_KEYS.forEach((k) => {
      updated[k] = nextState;
    });
    setCollapsedSections(updated);
  };

  // Form Fields State
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [addressStreet, setAddressStreet] = useState('');
  const [addressCity, setAddressCity] = useState('');
  const [addressState, setAddressState] = useState('');
  const [addressZip, setAddressZip] = useState('');
  const [addressCountry, setAddressCountry] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#971345');
  const [secondaryColor, setSecondaryColor] = useState('#ffffff');
  const [menuLayout, setMenuLayout] = useState<'LIST' | 'GRID'>('LIST');
  const [kitchenMode, setKitchenMode] = useState<'KOT' | 'KDS'>('KOT');
  const [menuTitle, setMenuTitle] = useState("Today's Specials");
  const [menuDescription, setMenuDescription] = useState("Hand-curated coastal delicacies prepared with traditional recipes.");

  // Admin Security & Credentials State
  const [adminEmail, setAdminEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [savingCredentials, setSavingCredentials] = useState(false);

  // Geo-location & AI Context State
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [country, setCountry] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [detectingLoc, setDetectingLoc] = useState(false);
  const [hasPromptedGeo, setHasPromptedGeo] = useState(false);

  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [openingTime, setOpeningTime] = useState('09:00:00');
  const [closingTime, setClosingTime] = useState('22:00:00');
  const [rolloverTime, setRolloverTime] = useState('00:00:00');
  const [pendingNavigationUrl, setPendingNavigationUrl] = useState<string | null>(null);

  const savedSnapshot = useMemo(() => {
    if (!restaurant) return null;
    const parts = (restaurant.address || '').split(',').map((s: string) => s.trim());
    const tzVal = restaurant.timezone || 'Asia/Kolkata';
    const openVal = restaurant.opening_time || '09:00:00';
    const closeVal = restaurant.closing_time || '22:00:00';
    const latVal = (restaurant as any).latitude;
    const lngVal = (restaurant as any).longitude;

    return {
      name: restaurant.name || '',
      phone: restaurant.phone || '',
      addressStreet: parts[0] || '',
      addressCity: parts[1] || '',
      addressState: parts[2] || '',
      addressZip: parts[3] || '',
      addressCountry: parts.slice(4).join(', ') || '',
      logoUrl: restaurant.logo_url || '',
      primaryColor: restaurant.primary_color || '#971345',
      secondaryColor: restaurant.secondary_color || '#ffffff',
      menuLayout: ((restaurant as any).menu_layout || 'LIST') as 'LIST' | 'GRID',
      kitchenMode: (((restaurant as any).kitchen_mode || 'KOT').toUpperCase() === 'KDS' ? 'KDS' : 'KOT') as 'KOT' | 'KDS',
      menuTitle: restaurant.menu_title || "Today's Specials",
      menuDescription: restaurant.menu_description || "Hand-curated coastal delicacies prepared with traditional recipes.",
      timezone: tzVal,
      openingTime: openVal,
      closingTime: closeVal,
      rolloverTime: restaurant.rollover_time || '00:00:00',
      isServiceOnline: checkOperatingHours(openVal, closeVal, tzVal),
      city: (restaurant as any).city || '',
      state: (restaurant as any).state || '',
      country: (restaurant as any).country || '',
      latitude: latVal != null ? String(latVal) : '',
      longitude: lngVal != null ? String(lngVal) : '',
    };
  }, [restaurant]);

  const hasUnsavedChanges = useMemo(() => {
    if (!savedSnapshot) return false;
    return (
      name !== savedSnapshot.name ||
      phone !== savedSnapshot.phone ||
      addressStreet !== savedSnapshot.addressStreet ||
      addressCity !== savedSnapshot.addressCity ||
      addressState !== savedSnapshot.addressState ||
      addressZip !== savedSnapshot.addressZip ||
      addressCountry !== savedSnapshot.addressCountry ||
      logoUrl !== savedSnapshot.logoUrl ||
      primaryColor !== savedSnapshot.primaryColor ||
      secondaryColor !== savedSnapshot.secondaryColor ||
      menuLayout !== savedSnapshot.menuLayout ||
      kitchenMode !== savedSnapshot.kitchenMode ||
      menuTitle !== savedSnapshot.menuTitle ||
      menuDescription !== savedSnapshot.menuDescription ||
      timezone !== savedSnapshot.timezone ||
      openingTime !== savedSnapshot.openingTime ||
      closingTime !== savedSnapshot.closingTime ||
      rolloverTime !== savedSnapshot.rolloverTime ||
      city !== savedSnapshot.city ||
      state !== savedSnapshot.state ||
      country !== savedSnapshot.country ||
      latitude !== savedSnapshot.latitude ||
      longitude !== savedSnapshot.longitude
    );
  }, [
    savedSnapshot,
    name, phone, addressStreet, addressCity, addressState, addressZip, addressCountry,
    logoUrl, primaryColor, secondaryColor, menuLayout, kitchenMode, menuTitle, menuDescription,
    timezone, openingTime, closingTime, rolloverTime,
    city, state, country, latitude, longitude,
  ]);

  const handleDiscardChanges = () => {
    if (!savedSnapshot) return;
    setName(savedSnapshot.name);
    setPhone(savedSnapshot.phone);
    setAddressStreet(savedSnapshot.addressStreet);
    setAddressCity(savedSnapshot.addressCity);
    setAddressState(savedSnapshot.addressState);
    setAddressZip(savedSnapshot.addressZip);
    setAddressCountry(savedSnapshot.addressCountry);
    setLogoUrl(savedSnapshot.logoUrl);
    setPrimaryColor(savedSnapshot.primaryColor);
    setSecondaryColor(savedSnapshot.secondaryColor);
    setMenuLayout(savedSnapshot.menuLayout);
    setKitchenMode(savedSnapshot.kitchenMode);
    setMenuTitle(savedSnapshot.menuTitle);
    setMenuDescription(savedSnapshot.menuDescription);
    setTimezone(savedSnapshot.timezone);
    setOpeningTime(savedSnapshot.openingTime);
    setClosingTime(savedSnapshot.closingTime);
    setRolloverTime(savedSnapshot.rolloverTime);
    setIsServiceOnline(savedSnapshot.isServiceOnline);
    setCity(savedSnapshot.city);
    setState(savedSnapshot.state);
    setCountry(savedSnapshot.country);
    setLatitude(savedSnapshot.latitude);
    setLongitude(savedSnapshot.longitude);
    toast.success('Changes discarded');
  };

  useEffect(() => {
    if (!hasUnsavedChanges) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };

    const handleLinkClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.target === '_blank' || anchor.hasAttribute('download')) return;

      const href = anchor.getAttribute('href');
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;

      const nextUrl = new URL(anchor.href, window.location.origin);
      if (nextUrl.origin !== window.location.origin) return;
      if (nextUrl.pathname === window.location.pathname && nextUrl.search === window.location.search) return;

      e.preventDefault();
      e.stopPropagation();
      setPendingNavigationUrl(nextUrl.pathname + nextUrl.search + nextUrl.hash);
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('click', handleLinkClick, true);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('click', handleLinkClick, true);
    };
  }, [hasUnsavedChanges]);

  const handleOpeningTimeChange = (newOpen: string) => {
    setOpeningTime(newOpen);
    const within = checkOperatingHours(newOpen, closingTime, timezone);
    setIsServiceOnline(within);
  };

  const handleClosingTimeChange = (newClose: string) => {
    setClosingTime(newClose);
    const within = checkOperatingHours(openingTime, newClose, timezone);
    setIsServiceOnline(within);
  };

  const handleTimezoneChange = (newTz: string) => {
    setTimezone(newTz);
    const within = checkOperatingHours(openingTime, closingTime, newTz);
    setIsServiceOnline(within);
  };

  const handleDetectLocation = (isAutoPrompt = false) => {
    if (typeof window === 'undefined' || !navigator.geolocation) {
      if (!isAutoPrompt) toast.error('Geolocation is not supported by your browser');
      return;
    }

    setDetectingLoc(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        setLatitude(lat.toFixed(7));
        setLongitude(lng.toFixed(7));

        try {
          const geoRes = await fetch(
            `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`
          );
          if (geoRes.ok) {
            const geoData = await geoRes.json();
            if (geoData.city || geoData.locality) setCity(geoData.city || geoData.locality);
            if (geoData.principalSubdivision) setState(geoData.principalSubdivision);
            if (geoData.countryName) setCountry(geoData.countryName);
          }
        } catch (err) {
          console.warn('Reverse geocode failed:', err);
        }

        setDetectingLoc(false);
        toast.success(
          isAutoPrompt
            ? '📍 Restaurant location auto-detected! Click Save to update profile.'
            : '📍 Coordinates detected successfully!'
        );
      },
      (error) => {
        setDetectingLoc(false);
        if (!isAutoPrompt) {
          if (error.code === error.PERMISSION_DENIED) {
            toast.error('Location permission was denied by your browser');
          } else {
            toast.error('Unable to retrieve GPS coordinates');
          }
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  useEffect(() => {
    if (restaurant) {
      setName(restaurant.name || '');
      setPhone(restaurant.phone || '');
      const parts = (restaurant.address || '').split(',').map((s: string) => s.trim());
      setAddressStreet(parts[0] || '');
      setAddressCity(parts[1] || '');
      setAddressState(parts[2] || '');
      setAddressZip(parts[3] || '');
      setAddressCountry(parts.slice(4).join(', ') || '');
      setLogoUrl(restaurant.logo_url || '');
      setPrimaryColor(restaurant.primary_color || '#971345');
      setSecondaryColor(restaurant.secondary_color || '#ffffff');
      setMenuLayout((restaurant as any).menu_layout || 'LIST');
      setKitchenMode(((restaurant as any).kitchen_mode || 'KOT').toUpperCase() === 'KDS' ? 'KDS' : 'KOT');
      setMenuTitle(restaurant.menu_title || "Today's Specials");
      setMenuDescription(restaurant.menu_description || "Hand-curated coastal delicacies prepared with traditional recipes.");
      const tzVal = restaurant.timezone || 'Asia/Kolkata';
      const openVal = restaurant.opening_time || '09:00:00';
      const closeVal = restaurant.closing_time || '22:00:00';
      setTimezone(tzVal);
      setOpeningTime(openVal);
      setClosingTime(closeVal);
      setRolloverTime(restaurant.rollover_time || '00:00:00');
      setIsServiceOnline(checkOperatingHours(openVal, closeVal, tzVal));

      // Location fields
      setCity((restaurant as any).city || '');
      setState((restaurant as any).state || '');
      setCountry((restaurant as any).country || '');
      const latVal = (restaurant as any).latitude;
      const lngVal = (restaurant as any).longitude;
      setLatitude(latVal != null ? String(latVal) : '');
      setLongitude(lngVal != null ? String(lngVal) : '');

      // Auto-trigger location permission ONCE if lat & long are null in database
      if ((latVal == null || lngVal == null) && !hasPromptedGeo) {
        setHasPromptedGeo(true);
        handleDetectLocation(true);
      }
    }
  }, [restaurant, hasPromptedGeo]);

  useEffect(() => {
    if (slug) {
      fetch('/api/admin/credentials', {
        headers: { 'x-restaurant-slug': slug as string }
      })
        .then(res => res.json())
        .then(data => {
          if (data.success && data.email) {
            setAdminEmail(data.email);
          }
        })
        .catch(err => console.error('Error fetching admin credentials:', err));
    }
  }, [slug]);

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminEmail.trim()) {
      toast.error('Admin Email is required');
      return;
    }
    if (newPassword) {
      if (newPassword.length < 6) {
        toast.error('New password must be at least 6 characters long');
        return;
      }
      if (newPassword !== confirmPassword) {
        toast.error('New password and confirmation do not match');
        return;
      }
    }

    setSavingCredentials(true);
    try {
      const res = await fetch('/api/admin/credentials', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-restaurant-slug': slug as string
        },
        body: JSON.stringify({
          email: adminEmail,
          currentPassword: currentPassword || undefined,
          newPassword: newPassword || undefined
        })
      });
      const data = await res.json();
      if (data.success) {
        toast.success('Admin login credentials updated successfully!');
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
      } else {
        toast.error(data.error || 'Failed to update credentials');
      }
    } catch {
      toast.error('Connection error while updating credentials');
    } finally {
      setSavingCredentials(false);
    }
  };

  const handleSaveProfile = async (e?: React.FormEvent): Promise<boolean> => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    if (!name.trim()) {
      toast.error('Name is required');
      return false;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/settings`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-restaurant-slug': slug
        },
        body: JSON.stringify({
          name,
          phone: phone || null,
          address: [addressStreet, addressCity, addressState, addressZip, addressCountry].filter(Boolean).join(', ') || null,
          logo_url: logoUrl || null,
          primary_color: primaryColor,
          secondary_color: secondaryColor,
          menu_layout: menuLayout,
          kitchen_mode: kitchenMode,
          menu_title: menuTitle || null,
          menu_description: menuDescription || null,
          timezone,
          opening_time: openingTime,
          closing_time: closingTime,
          rollover_time: rolloverTime,
          is_service_active: isServiceOnline,
          city: city || null,
          state: state || null,
          country: country || null,
          latitude: latitude !== '' ? Number(latitude) : null,
          longitude: longitude !== '' ? Number(longitude) : null,
        }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success('Settings updated successfully!');
        invalidateRestaurantCache();
        if (refresh) await refresh();
        return true;
      } else {
        toast.error(data.error || 'Failed to update settings');
        return false;
      }
    } catch {
      toast.error('Connection error while updating settings');
      return false;
    } finally {
      setSaving(false);
    }
  };

  if (loading) return null;

  return (
    <AdminContentWrapper fullWidth style={{ paddingTop: 0, paddingLeft: 0, paddingRight: 0, maxWidth: '100%', paddingBottom: '100px' }}>
      <style>{`
        .settings-page-header {
          height: 68px !important;
          min-height: 68px !important;
          display: flex !important;
          align-items: center !important;
          margin: 0 !important;
          padding: 0 20px !important;
          border-bottom: 1px solid var(--border) !important;
          background: #FFFFFF !important;
          box-sizing: border-box !important;
        }

        .settings-page-header .admin-page-header-container {
          height: 68px !important;
          min-height: 68px !important;
          display: flex !important;
          align-items: center !important;
          margin: 0 !important;
          padding: 0 !important;
          gap: 12px !important;
          width: 100% !important;
        }

        .settings-toolbar {
          display: flex !important;
          flex-wrap: nowrap !important;
          align-items: center !important;
          justify-content: flex-end !important;
          gap: 10px !important;
          width: 100% !important;
          min-width: 0 !important;
          margin-left: auto !important;
        }

        .settings-actions {
          display: flex !important;
          flex-wrap: nowrap !important;
          align-items: center !important;
          justify-content: flex-end !important;
          gap: 8px !important;
          margin-left: auto !important;
          flex-shrink: 0 !important;
        }

        @media (max-width: 768px) {
          .settings-page-header {
            height: auto !important;
            min-height: auto !important;
            padding: 10px 14px !important;
          }

          .settings-toolbar {
            justify-content: flex-end !important;
            align-items: center !important;
            margin-left: auto !important;
          }

          .settings-actions {
            width: 100% !important;
            margin-left: auto !important;
            justify-content: flex-end !important;
            flex-wrap: nowrap !important;
          }
        }

        @media (max-width: 480px) {
          .settings-actions {
            gap: 6px !important;
            justify-content: flex-end !important;
            margin-left: auto !important;
          }

          .settings-maximize-toggle {
            display: none !important;
          }
        }
      `}</style>
      <AdminPageHeader
        className="settings-page-header"
        style={{ paddingTop: 0, minHeight: '60px', display: 'flex', alignItems: 'center', marginBottom: 0 }}
        hideMaximize={true}
        search={
          <div className="settings-toolbar">
            {/* Right: Expand/Collapse All, Save Button & Maximize Toggle */}
            <div className="settings-actions">
              <button
                type="button"
                onClick={toggleAllSections}
                style={{
                  height: '36px',
                  padding: '0 10px',
                  borderRadius: '8px',
                  background: '#F8FAFC',
                  color: '#475569',
                  border: '1px solid #E2E8F0',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                  flexShrink: 0,
                }}
              >
                <ChevronsUpDown size={14} />
                <span>{allCollapsed ? 'Expand All' : 'Collapse All'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleSaveProfile()}
                disabled={saving}
                style={{
                  height: '36px',
                  padding: '0 14px',
                  borderRadius: '8px',
                  background: 'var(--primary, #971345)',
                  color: '#FFFFFF',
                  fontSize: '12px',
                  fontWeight: 700,
                  border: 'none',
                  cursor: saving ? 'not-allowed' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  boxShadow: '0 1px 2px rgba(0, 0, 0, 0.08)',
                  whiteSpace: 'nowrap',
                  opacity: saving ? 0.7 : 1,
                  transition: 'all 0.15s ease',
                  flexShrink: 0,
                }}
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                <span>{saving ? 'Saving...' : 'Save Settings'}</span>
              </button>

              {/* Left Border Separator */}
              <div className="settings-maximize-toggle" style={{ borderLeft: '1px solid #E2E8F0', paddingLeft: '8px', display: 'flex', alignItems: 'center', height: '32px' }}>
                <LayoutMaximizeToggle />
              </div>
            </div>
          </div>
        }
      />

      <div style={{ width: '100%', maxWidth: '100%', boxSizing: 'border-box', margin: 0, padding: '24px 20px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '20px', alignItems: 'start' }}>

          {/* Left Column: Service Status, Profile, Menu, Hours */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

            {/* 0. Store Service Status Card */}
            <CollapsibleCard
              id="service_status"
              title="Store Service Status"
              icon={<Power size={18} style={{ color: primaryColor || 'var(--primary, #971345)' }} />}
              badge={
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: '12px',
                    backgroundColor: isServiceOnline ? '#ECFDF5' : '#FEF2F2',
                    color: isServiceOnline ? '#047857' : '#DC2626',
                    border: isServiceOnline ? '1px solid #A7F3D0' : '1px solid #FECACA',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                  }}
                >
                  <span
                    style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      backgroundColor: isServiceOnline ? (primaryColor || '#10B981') : '#EF4444',
                    }}
                  />
                  {isServiceOnline ? 'SERVICE ONLINE' : 'SERVICE OFFLINE'}
                </span>
              }
              isCollapsed={!!collapsedSections['service_status']}
              onToggle={() => toggleSection('service_status')}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <ServiceToggle
                  primaryColor={primaryColor}
                  onStatusChange={(online) => setIsServiceOnline(online)}
                  openingTime={openingTime}
                  closingTime={closingTime}
                  timezone={timezone}
                  controlledActive={isServiceOnline}
                />

                {/* Operating Hours & Timezone */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '16px', padding: '16px', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <div>
                    <label style={S.label}>Timezone</label>
                    <select
                      value={timezone}
                      onChange={e => handleTimezoneChange(e.target.value)}
                      style={{ ...S.input, appearance: 'auto', backgroundColor: '#ffffff' }}
                    >
                      <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                      <option value="America/New_York">America/New_York (EST/EDT)</option>
                      <option value="America/Chicago">America/Chicago (CST/CDT)</option>
                      <option value="America/Denver">America/Denver (MST/MDT)</option>
                      <option value="America/Los_Angeles">America/Los_Angeles (PST/PDT)</option>
                      <option value="Europe/London">Europe/London (GMT/BST)</option>
                      <option value="Europe/Paris">Europe/Paris (CET/CEST)</option>
                      <option value="Australia/Sydney">Australia/Sydney (AEST/AEDT)</option>
                      <option value="Asia/Dubai">Asia/Dubai (GST)</option>
                      <option value="Asia/Singapore">Asia/Singapore (SGT)</option>
                      <option value="Asia/Tokyo">Asia/Tokyo (JST)</option>
                    </select>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '16px' }}>
                    <div>
                      <label style={S.label}>Opening Time</label>
                      <input type="time" value={openingTime} onChange={e => handleOpeningTimeChange(e.target.value)} style={S.input} />
                    </div>
                    <div>
                      <label style={S.label}>Closing Time</label>
                      <input type="time" value={closingTime} onChange={e => handleClosingTimeChange(e.target.value)} style={S.input} />
                    </div>
                  </div>

                  <div>
                    <label style={S.label}>Rollover Time (Business Day End)</label>
                    <p style={{ fontSize: '11px', color: '#64748b', marginTop: '-4px', marginBottom: '8px' }}>
                      Orders placed before this time count towards the previous day's sales (useful if open past midnight). Default is 00:00.
                    </p>
                    <input type="time" value={rolloverTime} onChange={e => setRolloverTime(e.target.value)} style={S.input} />
                  </div>
                </div>
              </div>
            </CollapsibleCard>

            {/* 1. Profile & Contact Card */}
            <CollapsibleCard
              id="profile"
              title="Profile & Contact"
              icon={<Store size={18} style={{ color: 'var(--primary, #971345)' }} />}
              isCollapsed={!!collapsedSections['profile']}
              onToggle={() => toggleSection('profile')}
            >
              <p style={{ ...S.cardDesc, marginBottom: '16px' }}>Configure restaurant name, logo, phone number, and physical address.</p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div>
                  <label style={S.label}>Restaurant Name *</label>
                  <input
                    type="text" required value={name} onChange={e => setName(e.target.value)}
                    style={S.input} placeholder="e.g. Renjz Kitchen"
                  />
                </div>

                <div>
                  <label style={S.label}>Phone Number</label>
                  <PhoneInput
                    international
                    countryCallingCodeEditable={false}
                    placeholder="Enter phone number"
                    value={phone as any}
                    onChange={val => setPhone(val ? String(val) : '')}
                    defaultCountry="IN"
                    style={{ ...S.input, display: 'flex', alignItems: 'center' }}
                  />
                  <style>{`
                    .PhoneInputInput {
                      border: none;
                      outline: none;
                      flex: 1;
                      font-size: 14px;
                      background: transparent;
                      color: #0f172a;
                      padding-left: 8px;
                    }
                    .PhoneInputCountry {
                      margin-right: 8px;
                    }
                  `}</style>
                </div>

                <div>
                  <RestaurantLogoUploader
                    value={logoUrl}
                    onChange={setLogoUrl}
                    restaurantName={name}
                    primaryColor={primaryColor}
                    disabled={saving}
                  />
                </div>

                <div>
                  <label style={S.label}>Address</label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <input type="text" value={addressStreet} onChange={e => setAddressStreet(e.target.value)} placeholder="Street Address" style={S.input} />
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' }}>
                      <input type="text" value={addressCity} onChange={e => setAddressCity(e.target.value)} placeholder="City" style={S.input} />
                      <input type="text" value={addressState} onChange={e => setAddressState(e.target.value)} placeholder="State / Province" style={S.input} />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' }}>
                      <input type="text" value={addressZip} onChange={e => setAddressZip(e.target.value)} placeholder="ZIP / Postal Code" style={S.input} />
                      <input type="text" value={addressCountry} onChange={e => setAddressCountry(e.target.value)} placeholder="Country" style={S.input} />
                    </div>
                  </div>
                </div>
              </div>
            </CollapsibleCard>

            {/* 2. Digital Menu & Presentation Card */}
            <CollapsibleCard
              id="menu"
              title="Digital Menu & Presentation"
              icon={<UtensilsCrossed size={18} style={{ color: 'var(--primary, #971345)' }} />}
              isCollapsed={!!collapsedSections['menu']}
              onToggle={() => toggleSection('menu')}
            >
              <p style={{ ...S.cardDesc, marginBottom: '16px' }}>Configure customer-facing header text, layout style, and brand colors.</p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div>
                  <label style={S.label}>Menu Header Title</label>
                  <input
                    type="text" value={menuTitle} onChange={e => setMenuTitle(e.target.value)}
                    style={S.input} placeholder="e.g. Today's Specials"
                  />
                </div>

                <div>
                  <label style={S.label}>Menu Header Description</label>
                  <textarea
                    value={menuDescription} onChange={e => setMenuDescription(e.target.value)}
                    style={{ ...S.input, height: '70px', resize: 'vertical' }}
                    placeholder="e.g. Hand-curated coastal delicacies prepared with traditional recipes."
                  />
                </div>

                {/* Menu Layout Switcher */}
                <div>
                  <label style={S.label}>Digital Menu Card Layout</label>
                  <p style={{ fontSize: '11px', color: '#64748b', marginTop: '-4px', marginBottom: '10px' }}>
                    Choose how items are displayed on the customer's mobile menu screen.
                  </p>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
                    <button
                      type="button" onClick={() => setMenuLayout('LIST')}
                      style={{
                        padding: '12px', borderRadius: '8px',
                        border: menuLayout === 'LIST' ? '2px solid #10b981' : '1px solid #cbd5e1',
                        background: menuLayout === 'LIST' ? '#ecfdf5' : '#ffffff',
                        color: menuLayout === 'LIST' ? '#047857' : '#334155',
                        cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px', transition: 'all 0.15s ease', boxSizing: 'border-box'
                      }}
                    >
                      <span style={{ fontSize: '20px' }}>≡</span>
                      <span style={{ fontWeight: 800, fontSize: '13px' }}>Horizontal List</span>
                    </button>

                    <button
                      type="button" onClick={() => setMenuLayout('GRID')}
                      style={{
                        padding: '12px', borderRadius: '8px',
                        border: menuLayout === 'GRID' ? '2px solid #10b981' : '1px solid #cbd5e1',
                        background: menuLayout === 'GRID' ? '#ecfdf5' : '#ffffff',
                        color: menuLayout === 'GRID' ? '#047857' : '#334155',
                        cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px', transition: 'all 0.15s ease', boxSizing: 'border-box'
                      }}
                    >
                      <span style={{ fontSize: '20px' }}>☷</span>
                      <span style={{ fontWeight: 800, fontSize: '13px' }}>2-Column Grid</span>
                    </button>
                  </div>
                </div>

                {/* Theme Colors Configuration */}
                <div style={{ padding: '16px', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <div>
                    <label style={S.label}>Primary Brand Color</label>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '6px', maxWidth: '320px' }}>
                      <input type="color" value={primaryColor} onChange={e => setPrimaryColor(e.target.value)} style={S.colorSwatch} />
                      <input type="text" value={primaryColor} onChange={e => setPrimaryColor(e.target.value)} maxLength={7} style={S.colorInput} placeholder="#971345" />
                    </div>
                  </div>
                </div>

                {/* Brand Live Preview */}
                <div style={{ marginTop: '4px' }}>
                  <div style={{ fontSize: '11px', fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Eye size={14} style={{ color: primaryColor || 'var(--primary, #971345)' }} />
                    <span>Brand Live Preview</span>
                  </div>

                  <div style={{ border: '1px solid #e2e8f0', borderRadius: '8px', overflow: 'hidden', backgroundColor: '#ffffff', boxShadow: '0 4px 12px rgba(0,0,0,0.03)' }}>
                    {/* Header Mockup */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '14px 18px', borderBottom: '1px solid #f1f5f9', backgroundColor: '#ffffff' }}>
                      {logoUrl ? (
                        <img src={logoUrl} alt="Logo" style={{ width: '34px', height: '34px', borderRadius: '6px', objectFit: 'cover' }} />
                      ) : (
                        <div style={{ width: '34px', height: '34px', borderRadius: '6px', backgroundColor: primaryColor, color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '14px' }}>
                          {name ? name.charAt(0).toUpperCase() : '🌿'}
                        </div>
                      )}
                      <span style={{ fontWeight: 800, fontSize: '16px', color: '#0f172a' }}>{name || 'Restaurant Name'}</span>
                    </div>

                    {/* Body Banner Mockup */}
                    <div style={{ padding: '24px 18px 12px 18px', background: 'linear-gradient(to bottom right, #fdfdfd, #f8fafc)' }}>
                      <div style={{ height: '8px', width: '120px', borderRadius: '4px', backgroundColor: primaryColor, marginBottom: '8px' }} />
                      <div style={{ height: '6px', width: '220px', borderRadius: '3px', backgroundColor: '#e2e8f0', marginBottom: '16px' }} />

                      {/* Category Pill Mockup */}
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <div style={{ padding: '6px 14px', borderRadius: '30px', backgroundColor: primaryColor, color: 'white', fontSize: '11px', fontWeight: 700 }}>All Specials</div>
                        <div style={{ padding: '6px 14px', borderRadius: '30px', backgroundColor: '#f1f5f9', color: '#64748b', fontSize: '11px', fontWeight: 600 }}>Starters</div>
                      </div>
                    </div>

                    {/* Mockup Item Cards */}
                    <div style={{ padding: '0 18px 18px 18px', backgroundColor: '#f8fafc' }}>
                      <div style={{ fontSize: '10px', fontWeight: 800, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '8px' }}>Layout Preview</div>
                      {menuLayout === 'GRID' ? (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' }}>
                          {[1, 2].map(i => (
                            <div key={i} style={{ backgroundColor: 'white', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '6px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                              <div style={{ height: '50px', backgroundColor: '#f1f5f9', borderRadius: '6px' }} />
                              <div style={{ height: '6px', width: '70%', backgroundColor: '#cbd5e1', borderRadius: '3px' }} />
                              <div style={{ height: '6px', width: '40%', backgroundColor: primaryColor, borderRadius: '3px', marginTop: 'auto' }} />
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          <div style={{ backgroundColor: 'white', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                              <div style={{ height: '6px', width: '60%', backgroundColor: '#cbd5e1', borderRadius: '3px' }} />
                              <div style={{ height: '6px', width: '40%', backgroundColor: primaryColor, borderRadius: '3px' }} />
                            </div>
                            <div style={{ width: '28px', height: '28px', backgroundColor: '#f1f5f9', borderRadius: '4px', flexShrink: 0 }} />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </CollapsibleCard>

            {/* Kitchen Operations & Workflow Card (Only for POS / Online Ordering) */}
            {showKitchenAndHardware && (
            <CollapsibleCard
              id="kitchen_workflow"
              title="Kitchen Workflow"
              icon={<ChefHat size={18} style={{ color: 'var(--primary, #971345)' }} />}
              badge={
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: '12px',
                    backgroundColor: kitchenMode === 'KDS' ? '#EFF6FF' : '#F0FDF4',
                    color: kitchenMode === 'KDS' ? '#1D4ED8' : '#15803D',
                    border: kitchenMode === 'KDS' ? '1px solid #BFDBFE' : '1px solid #BBF7D0',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                  }}
                >
                  {kitchenMode === 'KDS' ? 'KDS MODE' : 'KOT MODE'}
                </span>
              }
              isCollapsed={!!collapsedSections['kitchen_workflow']}
              onToggle={() => toggleSection('kitchen_workflow')}
            >
              <p style={{ ...S.cardDesc, marginBottom: '14px' }}>
                Choose the workflow your kitchen uses to process orders.
              </p>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
                {/* KOT Mode Card */}
                <button
                  type="button"
                  onClick={() => setKitchenMode('KOT')}
                  style={{
                    padding: '14px 16px',
                    borderRadius: '8px',
                    border: kitchenMode === 'KOT' ? '2px solid #10B981' : '1px solid #CBD5E1',
                    backgroundColor: kitchenMode === 'KOT' ? '#F0FDF4' : '#FFFFFF',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    textAlign: 'left',
                    transition: 'all 0.15s ease',
                    boxSizing: 'border-box',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div
                      style={{
                        width: '34px',
                        height: '34px',
                        borderRadius: '6px',
                        backgroundColor: kitchenMode === 'KOT' ? '#DCFCE7' : '#F1F5F9',
                        color: kitchenMode === 'KOT' ? '#15803D' : '#64748B',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <Printer size={18} />
                    </div>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: '13px', color: kitchenMode === 'KOT' ? '#15803D' : '#0F172A' }}>
                        KOT Mode
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748B', marginTop: '1px' }}>
                        Printed Kitchen Tickets
                      </div>
                    </div>
                  </div>
                  {kitchenMode === 'KOT' && <CheckCircle2 size={16} color="#10B981" />}
                </button>

                {/* KDS Mode Card */}
                <button
                  type="button"
                  onClick={() => setKitchenMode('KDS')}
                  style={{
                    padding: '14px 16px',
                    borderRadius: '8px',
                    border: kitchenMode === 'KDS' ? '2px solid #3B82F6' : '1px solid #CBD5E1',
                    backgroundColor: kitchenMode === 'KDS' ? '#EFF6FF' : '#FFFFFF',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    textAlign: 'left',
                    transition: 'all 0.15s ease',
                    boxSizing: 'border-box',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div
                      style={{
                        width: '34px',
                        height: '34px',
                        borderRadius: '6px',
                        backgroundColor: kitchenMode === 'KDS' ? '#DBEAFE' : '#F1F5F9',
                        color: kitchenMode === 'KDS' ? '#1D4ED8' : '#64748B',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <Monitor size={18} />
                    </div>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: '13px', color: kitchenMode === 'KDS' ? '#1D4ED8' : '#0F172A' }}>
                        KDS Mode
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748B', marginTop: '1px' }}>
                        Digital Kitchen Display
                      </div>
                    </div>
                  </div>
                  {kitchenMode === 'KDS' && <CheckCircle2 size={16} color="#3B82F6" />}
                </button>
              </div>
            </CollapsibleCard>
            )}

            {/* 4. Location & AI Context Card */}
            <CollapsibleCard
              id="hours"
              title="Location & AI Context"
              icon={<Compass size={18} style={{ color: 'var(--primary, #971345)' }} />}
              isCollapsed={!!collapsedSections['hours']}
              onToggle={() => toggleSection('hours')}
            >
              <p style={{ ...S.cardDesc, marginBottom: '16px' }}>Configure GPS coordinates for AI business intelligence and local weather insights.</p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {/* Geo-Location & AI Business Context */}
                <div style={{ padding: '16px', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                    <div>
                      <label style={{ ...S.label, margin: 0, display: 'flex', alignItems: 'center', gap: '6px', color: '#0f172a' }}>
                        <MapPin size={15} color={primaryColor || '#10b981'} /> Geo-Location & AI Context
                      </label>
                      <p style={{ fontSize: '11px', color: '#64748b', margin: '2px 0 0 0' }}>
                        Used for weather intelligence and local business insights.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDetectLocation(false)}
                      disabled={detectingLoc}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '6px',
                        backgroundColor: primaryColor || '#10b981',
                        color: '#ffffff',
                        border: 'none',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        boxShadow: '0 2px 4px rgba(0,0,0,0.08)'
                      }}
                    >
                      {detectingLoc ? <Loader2 size={13} className="animate-spin" /> : <Navigation size={13} />}
                      {detectingLoc ? 'Detecting...' : 'Detect GPS Location'}
                    </button>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px' }}>
                    <div>
                      <label style={S.label}>Latitude °</label>
                      <input
                        type="number" step="any" value={latitude} onChange={e => setLatitude(e.target.value)}
                        placeholder="e.g. 11.7750435" style={{ ...S.input, backgroundColor: '#ffffff' }}
                      />
                    </div>
                    <div>
                      <label style={S.label}>Longitude °</label>
                      <input
                        type="number" step="any" value={longitude} onChange={e => setLongitude(e.target.value)}
                        placeholder="e.g. 75.4968640" style={{ ...S.input, backgroundColor: '#ffffff' }}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(100px, 1fr))', gap: '8px' }}>
                    <div>
                      <label style={S.label}>City</label>
                      <input
                        type="text" value={city} onChange={e => setCity(e.target.value)}
                        placeholder="City" style={{ ...S.input, backgroundColor: '#ffffff' }}
                      />
                    </div>
                    <div>
                      <label style={S.label}>State</label>
                      <input
                        type="text" value={state} onChange={e => setState(e.target.value)}
                        placeholder="State" style={{ ...S.input, backgroundColor: '#ffffff' }}
                      />
                    </div>
                    <div>
                      <label style={S.label}>Country</label>
                      <input
                        type="text" value={country} onChange={e => setCountry(e.target.value)}
                        placeholder="Country" style={{ ...S.input, backgroundColor: '#ffffff' }}
                      />
                    </div>
                  </div>

                  <div style={{ fontSize: '11px', color: latitude && longitude ? '#15803d' : '#b45309', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: latitude && longitude ? '#22c55e' : '#f59e0b', display: 'inline-block' }} />
                    {latitude && longitude
                      ? `Coordinates Saved: ${latitude}, ${longitude}`
                      : 'Coordinates missing: AI weather intelligence will default to city location.'}
                  </div>
                </div>
              </div>
            </CollapsibleCard>

          </div>

          {/* Right Column: Auto-Print, GST, Live Preview, QR Code */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

            {/* 4. Auto-Print & Hardware Card (Only for POS / Online Ordering) */}
            {showKitchenAndHardware && (
            <CollapsibleCard
              id="autoprint"
              title="Auto-Print & Hardware"
              icon={<Printer size={18} style={{ color: 'var(--primary, #971345)' }} />}
              badge={
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: '12px',
                    backgroundColor: autoPrintKot ? '#ECFDF5' : '#F1F5F9',
                    color: autoPrintKot ? '#047857' : '#64748B',
                    border: autoPrintKot ? '1px solid #A7F3D0' : '1px solid #CBD5E1',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                  }}
                >
                  <span
                    style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      backgroundColor: isPrintStation && autoPrintKot ? '#10B981' : '#94A3B8',
                    }}
                  />
                  {isPrintStation && autoPrintKot ? 'AUTO-PRINT ON' : 'AUTO-PRINT OFF'}
                </span>
              }
              isCollapsed={!!collapsedSections['autoprint']}
              onToggle={() => toggleSection('autoprint')}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {/* 1. Print Station Designation Toggle (Hub) */}
                <div
                  onClick={handleTogglePrintStation}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '16px',
                    backgroundColor: '#F8FAFC',
                    borderRadius: '10px',
                    border: '1px solid #E2E8F0',
                    cursor: 'pointer',
                    userSelect: 'none',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1, paddingRight: '12px' }}>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A' }}>
                      This device is the print station
                    </div>
                  </div>

                  <div
                    role="switch"
                    aria-checked={isPrintStation}
                    style={{
                      width: '50px',
                      height: '28px',
                      borderRadius: '14px',
                      backgroundColor: isPrintStation ? 'var(--primary, #971345)' : '#CBD5E1',
                      position: 'relative',
                      transition: 'background-color 0.2s ease',
                      flexShrink: 0,
                    }}
                  >
                    <div
                      style={{
                        width: '22px',
                        height: '22px',
                        borderRadius: '50%',
                        backgroundColor: '#FFFFFF',
                        position: 'absolute',
                        top: '3px',
                        left: isPrintStation ? '25px' : '3px',
                        transition: 'left 0.2s ease',
                        boxShadow: '0 1px 3px rgba(0,0,0,0.25)',
                      }}
                    />
                  </div>
                </div>

                {/* 2. Auto-Print (KOT & Customer Bills) - Only enabled if device is print station hub */}
                <div
                  onClick={isPrintStation ? handleToggleAutoPrint : () => toast.error('Designate this device as the print station hub first')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '16px',
                    backgroundColor: '#F8FAFC',
                    borderRadius: '10px',
                    border: '1px solid #E2E8F0',
                    cursor: isPrintStation ? 'pointer' : 'not-allowed',
                    opacity: isPrintStation ? 1 : 0.45,
                    userSelect: 'none',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1, paddingRight: '12px' }}>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A' }}>
                      Auto-Print (KOT & Customer Bills)
                    </div>
                  </div>

                  <div
                    role="switch"
                    aria-checked={isPrintStation && autoPrintKot}
                    aria-disabled={!isPrintStation}
                    style={{
                      width: '50px',
                      height: '28px',
                      borderRadius: '14px',
                      backgroundColor: (isPrintStation && autoPrintKot) ? 'var(--primary, #971345)' : '#CBD5E1',
                      position: 'relative',
                      transition: 'background-color 0.2s ease',
                      flexShrink: 0,
                    }}
                  >
                    <div
                      style={{
                        width: '22px',
                        height: '22px',
                        borderRadius: '50%',
                        backgroundColor: '#FFFFFF',
                        position: 'absolute',
                        top: '3px',
                        left: (isPrintStation && autoPrintKot) ? '25px' : '3px',
                        transition: 'left 0.2s ease',
                        boxShadow: '0 1px 3px rgba(0,0,0,0.25)',
                      }}
                    />
                  </div>
                </div>

                <p style={{ fontSize: '11px', color: '#94A3B8', margin: 0 }}>
                  Compatible with 58mm & 80mm Bluetooth ESC/POS printers, USB thermal hardware, and browser print dialogs.
                </p>

                {/* Minimal Counter Printers Hardware Configuration */}
                {slug && (
                  <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: '14px' }}>
                    <CounterHardwareSettings slug={slug} primaryColor={primaryColor || 'var(--primary, #971345)'} />
                  </div>
                )}
              </div>
            </CollapsibleCard>
            )}

            {/* 5. GST Information Card (Read-Only) */}
            <CollapsibleCard
              id="gst"
              title="GST Information"
              icon={<Receipt size={18} style={{ color: 'var(--primary, #971345)' }} />}
              badge={
                <span style={{ fontSize: '11px', fontWeight: 600, padding: '2px 8px', borderRadius: '12px', backgroundColor: '#F1F5F9', color: '#64748B' }}>
                  Read-Only
                </span>
              }
              isCollapsed={!!collapsedSections['gst']}
              onToggle={() => toggleSection('gst')}
            >
              <p style={{ ...S.cardDesc, marginBottom: '16px' }}>Read-only tax configuration managed by the Super Admin platform.</p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div>
                  <label style={S.label}>GST Type</label>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a', padding: '10px 12px', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #cbd5e1', cursor: 'default' }}>
                    {restaurant?.gst_type || 'NONE'}
                  </div>
                </div>

                <div>
                  <label style={S.label}>GSTIN</label>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: restaurant?.gst_number ? '#0f172a' : '#94a3b8', padding: '10px 12px', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #cbd5e1', cursor: 'default' }}>
                    {restaurant?.gst_number || 'Not Configured'}
                  </div>
                </div>

                <div>
                  <label style={S.label}>GST Rate (%)</label>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#0f172a', padding: '10px 12px', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #cbd5e1', cursor: 'default' }}>
                    {restaurant?.gst_type !== 'NONE' ? `${(restaurant as any)?.gst_rate || 5}%` : '0%'}
                  </div>
                </div>
              </div>
            </CollapsibleCard>

            {/* 6. Menu QR Code Card */}
            {typeof window !== 'undefined' && slug && (
              <CollapsibleCard
                id="qrcode"
                title="Menu QR Code"
                icon={<QrCode size={18} style={{ color: 'var(--primary, #971345)' }} />}
                isCollapsed={!!collapsedSections['qrcode']}
                onToggle={() => toggleSection('qrcode')}
              >
                <QRCodeGenerator
                  hideCardWrapper={true}
                  url={`${(process.env.NEXT_PUBLIC_URL || window.location.origin).trim().replace(/\/+$/, '')}/${slug}/menu`}
                  title="Menu QR Code"
                  description="Download and print this QR code to allow customers to easily access your digital menu."
                  primaryColor={primaryColor}
                />
              </CollapsibleCard>
            )}

            {/* 7. Updates and Patches Card */}
            <CollapsibleCard
              id="updates_patches"
              title="Updates and Patches"
              icon={<Tag size={18} style={{ color: primaryColor || 'var(--primary, #971345)' }} />}
              badge={
                latestVersion ? (
                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: '12px',
                      backgroundColor: '#EFF6FF',
                      color: '#1D4ED8',
                      border: '1px solid #BFDBFE',
                    }}
                  >
                    {latestVersion}
                  </span>
                ) : null
              }
              isCollapsed={!!collapsedSections['updates_patches']}
              onToggle={() => toggleSection('updates_patches')}
            >
              <UpdatesAndPatchesCard primaryColor={primaryColor} onLatestVersion={setLatestVersion} />
            </CollapsibleCard>

          </div>
        </div>
      </div>

      {/* Floating On-Screen Alert Banner for Unsaved Changes */}
      {portalMounted && hasUnsavedChanges && !pendingNavigationUrl && createPortal(
        <div
          role="alert"
          style={{
            position: 'fixed',
            bottom: '16px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 9990,
            width: 'calc(100% - 24px)',
            maxWidth: '640px',
            backgroundColor: '#FFFFFF',
            color: '#0F172A',
            borderRadius: '12px',
            padding: '12px 16px',
            boxShadow: '0 10px 30px rgba(15, 23, 42, 0.14)',
            border: '1px solid #E2E8F0',
            borderLeft: `4px solid ${primaryColor || 'var(--primary, #971345)'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
            boxSizing: 'border-box',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: '1 1 220px' }}>
            <div
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '8px',
                backgroundColor: `${primaryColor || '#971345'}14`,
                color: primaryColor || 'var(--primary, #971345)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <AlertTriangle size={17} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A' }}>
                You have unsaved changes
              </div>
              <div style={{ fontSize: '11.5px', color: '#64748B' }}>
                Apply your changes or discard them before leaving.
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0, marginLeft: 'auto' }}>
            <button
              type="button"
              onClick={handleDiscardChanges}
              disabled={saving}
              style={{
                height: '34px',
                padding: '0 12px',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                backgroundColor: '#F8FAFC',
                color: '#475569',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: saving ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                whiteSpace: 'nowrap',
              }}
            >
              <RotateCcw size={13} />
              Discard
            </button>
            <button
              type="button"
              onClick={() => handleSaveProfile()}
              disabled={saving}
              style={{
                height: '34px',
                padding: '0 14px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: primaryColor || 'var(--primary, #971345)',
                color: '#FFFFFF',
                fontSize: '12.5px',
                fontWeight: 700,
                cursor: saving ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                whiteSpace: 'nowrap',
              }}
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              {saving ? 'Applying...' : 'Apply Changes'}
            </button>
          </div>
        </div>,
        document.body
      )}

      {/* Navigation Guard Modal when leaving Settings with unsaved changes */}
      {portalMounted && pendingNavigationUrl && createPortal(
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            overflowY: 'auto',
            boxSizing: 'border-box',
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            style={{
              width: '100%',
              maxWidth: '420px',
              maxHeight: 'calc(100dvh - 32px)',
              overflowY: 'auto',
              margin: 'auto',
              boxSizing: 'border-box',
              backgroundColor: '#FFFFFF',
              borderRadius: '14px',
              padding: '20px',
              boxShadow: '0 20px 45px rgba(15, 23, 42, 0.25)',
              border: '1px solid #E2E8F0',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                <div
                  style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '10px',
                    backgroundColor: `${primaryColor || '#971345'}14`,
                    color: primaryColor || 'var(--primary, #971345)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <AlertTriangle size={20} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>
                    Unsaved Changes
                  </h3>
                  <p style={{ margin: '2px 0 0 0', fontSize: '12.5px', color: '#64748B' }}>
                    You have modified settings that haven&apos;t been saved yet.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingNavigationUrl(null)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#94A3B8',
                  cursor: 'pointer',
                  padding: '4px',
                }}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ margin: '0 0 18px 0', fontSize: '13.5px', color: '#334155', lineHeight: 1.5 }}>
              Do you want to apply your changes or discard them before leaving?
            </p>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setPendingNavigationUrl(null)}
                disabled={saving}
                style={{
                  flex: '1 1 80px',
                  height: '38px',
                  padding: '0 12px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  backgroundColor: '#FFFFFF',
                  color: '#475569',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: saving ? 'not-allowed' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  whiteSpace: 'nowrap',
                }}
              >
                Stay
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingNavigationUrl;
                  handleDiscardChanges();
                  setPendingNavigationUrl(null);
                  if (target) router.push(target);
                }}
                disabled={saving}
                style={{
                  flex: '1 1 90px',
                  height: '38px',
                  padding: '0 14px',
                  borderRadius: '8px',
                  border: '1px solid #FECACA',
                  backgroundColor: '#FEF2F2',
                  color: '#DC2626',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: saving ? 'not-allowed' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  whiteSpace: 'nowrap',
                }}
              >
                Discard
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = pendingNavigationUrl;
                  const ok = await handleSaveProfile();
                  if (ok) {
                    setPendingNavigationUrl(null);
                    if (target) router.push(target);
                  }
                }}
                disabled={saving}
                style={{
                  flex: '2 1 150px',
                  height: '38px',
                  padding: '0 14px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: primaryColor || 'var(--primary, #971345)',
                  color: '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: saving ? 'not-allowed' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  whiteSpace: 'nowrap',
                }}
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                {saving ? 'Applying...' : 'Apply Changes'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </AdminContentWrapper>
  );
}

const S: Record<string, React.CSSProperties> = {
  cardTitle: { fontSize: '16px', fontWeight: 800, color: '#0f172a', margin: 0 },
  cardDesc: { fontSize: '12px', color: '#64748b', marginTop: '4px', margin: 0 },
  label: { display: 'block', fontSize: '11px', fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '6px' },
  input: { width: '100%', padding: '10px 12px', border: '1px solid #cbd5e1', borderRadius: '8px', color: '#0f172a', fontSize: '14px', outline: 'none', transition: 'border-color 0.2s', boxSizing: 'border-box' },
  colorSwatch: { width: '38px', height: '38px', padding: 0, border: '1px solid #cbd5e1', borderRadius: '6px', cursor: 'pointer', flexShrink: 0 },
  colorInput: { flex: 1, padding: '10px 12px', border: '1px solid #cbd5e1', borderRadius: '8px', color: '#0f172a', fontSize: '14px', fontFamily: 'monospace' },
};
