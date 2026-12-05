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
export async function checkRestaurantOperatingHours(restaurantId: string): Promise<OperatingHoursCheckResult> {
  const rows = await sql`
    SELECT
      opening_time,
      closing_time,
      COALESCE(timezone, 'Asia/Kolkata') as timezone,
      (CURRENT_TIMESTAMP AT TIME ZONE COALESCE(timezone, 'Asia/Kolkata'))::time as current_time_in_tz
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
    if (openingTime < closingTime) {
      isWithinOperatingHours = currentTime >= openingTime && currentTime < closingTime;
    } else if (openingTime > closingTime) {
      isWithinOperatingHours = currentTime >= openingTime || currentTime < closingTime;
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

