import { pool } from '@/lib/db';
import { getRestaurantContext } from './restaurant-context.service';
import { getWeather } from './weather.service';

export async function getHolidays(
  restaurantId: string,
  args: { startDate?: string; endDate?: string } = {}
) {
  const { currentBusinessDate } = await getRestaurantContext(restaurantId);
  const nowStr = currentBusinessDate || new Date().toISOString().split('T')[0];
  const parts = nowStr.split('-');
  const yearStr = parts[0] || '2026';
  const monthStr = parts[1] || '08';
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);

  const defaultStart = `${yearStr}-${monthStr}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const defaultEnd = `${yearStr}-${monthStr}-${String(lastDay).padStart(2, '0')}`;

  const startDate = args?.startDate || defaultStart;
  const endDate = args?.endDate || defaultEnd;

  const restRes = await pool.query(
    `SELECT country_code, state_code, district, city FROM restaurants WHERE id = $1 LIMIT 1`,
    [restaurantId]
  );

  const countryCode = restRes.rows[0]?.country_code || 'IN';
  const stateCode = restRes.rows[0]?.state_code || 'KL';

  const holidayRes = await pool.query(
    `SELECT name, holiday_date, holiday_type, is_public_holiday, source
     FROM holidays
     WHERE holiday_date >= $1::date AND holiday_date <= $2::date
       AND (country_code = $3 OR country_code IS NULL)
       AND (state_code IS NULL OR state_code = $4)
     ORDER BY holiday_date ASC`,
    [startDate, endDate, countryCode, stateCode]
  );

  return {
    restaurant_location: {
      country_code: countryCode,
      state_code: stateCode,
    },
    period: {
      start: startDate,
      end: endDate,
    },
    total_holidays: holidayRes.rows.length,
    holidays: holidayRes.rows.map(h => {
      let formattedDate = h.holiday_date;
      if (h.holiday_date instanceof Date) {
        formattedDate = h.holiday_date.toISOString().split('T')[0];
      } else if (typeof h.holiday_date === 'string') {
        formattedDate = h.holiday_date.split('T')[0];
      }
      return {
        name: h.name,
        date: formattedDate,
        type: h.holiday_type,
        is_public_holiday: h.is_public_holiday,
        source: h.source,
      };
    }),
  };
}

export async function getWeatherTool(
  restaurantId: string,
  args: { startDate?: string; endDate?: string; includeHourly?: boolean } = {}
) {
  const { currentBusinessDate } = await getRestaurantContext(restaurantId);
  const nowStr = currentBusinessDate || new Date().toISOString().split('T')[0];
  const startDate = args?.startDate || nowStr;
  const endDate = args?.endDate || nowStr;

  return await getWeather({
    restaurantId,
    startDate,
    endDate,
    includeHourly: args?.includeHourly,
  });
}

