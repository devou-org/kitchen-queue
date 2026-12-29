import { CURRENCY_SYMBOL } from './constants';

export function formatPrice(amount: number | string): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : amount;
  return `${CURRENCY_SYMBOL}${Number(num || 0).toFixed(2)}`;
}

export function formatDate(date: string | Date | null | undefined): string {
  if (!date) return '-';
  const d = new Date(date);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(date: string | Date | null | undefined, timeZone?: string): string {
  if (!date) return '-';
  const d = new Date(date);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    ...(timeZone ? { timeZone } : {}),
  });
}

export function formatTime(date: string | Date): string {
  try {
    const d = new Date(date);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '';
  }
}

export function formatWaitTime(seconds: number): string {
  if (!seconds || seconds <= 0) return 'Ready soon';
  const minutes = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  if (minutes === 0) return `${secs}s`;
  if (secs === 0) return `${minutes} min`;
  return `${minutes} min ${secs}s`;
}

export function formatOrdinal(n: number): string {
  const suffixes = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (suffixes[(v - 20) % 10] || suffixes[v] || suffixes[0]);
}

export function formatHour(hour: number): string {
  if (hour === 0) return '12 AM';
  if (hour < 12) return `${hour} AM`;
  if (hour === 12) return '12 PM';
  return `${hour - 12} PM`;
}

export function getTimeAgo(date: string | Date): string {
  const now = Date.now();
  const then = new Date(date).getTime();
  const diff = Math.floor((now - then) / 1000);

  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function calculateTax(subtotal: number, rate = 0.10): number {
  return Math.round(subtotal * rate * 100) / 100;
}

export function calculateTotal(subtotal: number, taxRate = 0.10): number {
  return Math.round((subtotal + calculateTax(subtotal, taxRate)) * 100) / 100;
}

export function getCurrentBusinessDate(timezone: string = 'Asia/Kolkata', rolloverTime: string = '00:00:00'): string {
  const now = new Date();
  const timeStr = now.toLocaleTimeString('en-GB', { timeZone: timezone });
  const dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone });
  let localDateStr = dateFormatter.format(now);
  if (rolloverTime !== '00:00:00' && timeStr < rolloverTime) {
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    localDateStr = dateFormatter.format(yesterday);
  }
  return localDateStr;
}