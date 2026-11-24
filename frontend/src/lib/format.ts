// Display formatters shared by server and client components.
//
// Pages are rendered on the server (UTC on Vercel/Render) and hydrated in the
// browser (Vietnam, UTC+7). Formatting a date without an explicit time zone
// gives different text on each side: wrong hours and hydration warnings.
// Always format through these helpers.

export const VN_TIME_ZONE = 'Asia/Ho_Chi_Minh';

type DateInput = string | number | Date;

export function formatDateTimeVN(
  value: DateInput,
  options: Intl.DateTimeFormatOptions = {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  },
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('vi-VN', { ...options, timeZone: VN_TIME_ZONE }).format(date);
}

export function formatDateVN(value: DateInput): string {
  return formatDateTimeVN(value, { day: '2-digit', month: '2-digit', year: 'numeric' });
}

const SALARY_PERIOD_LABELS: Record<string, string> = {
  HOURLY: 'giờ',
  DAILY: 'ngày',
  WEEKLY: 'tuần',
  MONTHLY: 'tháng',
  YEARLY: 'năm',
  ANNUAL: 'năm',
  PROJECT: 'dự án',
};

/** "tháng" for MONTHLY; unknown values are shown as-is rather than guessed. */
export function formatSalaryPeriod(period: string | null | undefined): string {
  if (!period) return '';
  return SALARY_PERIOD_LABELS[period.toUpperCase()] ?? period;
}

/** 15000000 + "VND" -> "15.000.000 ₫"; other currencies use their own symbol. */
export function formatMoney(amount: number, currency = 'VND'): string {
  try {
    return new Intl.NumberFormat('vi-VN', {
      style: 'currency',
      currency,
      maximumFractionDigits: currency === 'VND' ? 0 : 2,
    }).format(amount);
  } catch {
    return `${amount.toLocaleString('vi-VN')} ${currency}`;
  }
}
