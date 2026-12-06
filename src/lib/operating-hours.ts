import sql from '@/lib/db';

export interface OperatingHoursCheckResult {
  isWithinOperatingHours: boolean;
  openingTime: string | null;
  closingTime: string | null;
  timezone: string;
  formattedRange: string;
}

function formatTime24To12(timeStr?: string | null): string {
  if (!timeStr) return '';
  const parts = String(timeStr).split(':');
  const hour = parseInt(parts[0] || '0', 10);
  const minute = parts[1] || '00';
  if (Number.isNaN(hour)) return String(timeStr);
  const period = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 || 12;
  return `${h12}:${minute} ${period}`;
}

/**
 * Checks whether the current time in the restaurant's timezone falls within
 * its configured opening_time and closing_time (supporting overnight schedules).
 */
function toSecondsSinceMidnight(timeValue: string): number | null {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(timeValue.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3] || '0');
  if (Number.isNaN(hours) || Number.isNaN(minutes) || Number.isNaN(seconds)) return null;
  return hours * 3600 + minutes * 60 + seconds;
}

export async function checkRestaurantOperatingHours(restaurantId: string): Promise<OperatingHoursCheckResult> {
  const rows = await sql`
    SELECT
      opening_time,
      closing_time,
      COALESCE(NULLIF(TRIM(timezone), ''), 'Asia/Kolkata') as timezone,
      (CURRENT_TIMESTAMP AT TIME ZONE COALESCE(NULLIF(TRIM(timezone), ''), 'Asia/Kolkata'))::time as current_time_in_tz
    FROM restaurants
    WHERE id = ${restaurantId}
    LIMIT 1
  `;

  const row = rows[0];
  const openingTime: string | null = row?.opening_time || null;
  const closingTime: string | null = row?.closing_time || null;
  const currentTime: string | null = row?.current_time_in_tz || null;
  const timezone: string = row?.timezone || 'Asia/Kolkata';

  let isWithinOperatingHours = true;
  if (openingTime && closingTime && currentTime) {
    const openSec = toSecondsSinceMidnight(openingTime);
    const closeSec = toSecondsSinceMidnight(closingTime);
    const currSec = toSecondsSinceMidnight(currentTime);
    if (openSec !== null && closeSec !== null && currSec !== null) {
      if (openSec < closeSec) {
        isWithinOperatingHours = currSec >= openSec && currSec < closeSec;
      } else if (openSec > closeSec) {
        isWithinOperatingHours = currSec >= openSec || currSec < closeSec;
      }
    }
  }

  const formattedRange =
    openingTime && closingTime
      ? `${formatTime24To12(openingTime)} – ${formatTime24To12(closingTime)}`
      : '';

  return {
    isWithinOperatingHours,
    openingTime,
    closingTime,
    timezone,
    formattedRange,
  };
}

