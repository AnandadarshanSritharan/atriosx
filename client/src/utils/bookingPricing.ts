import { format } from 'date-fns';

export function getEffectiveHourlyRate(booking: any): number {
  if (booking?.rateSnapshot && booking.rateSnapshot > 0) return Number(booking.rateSnapshot);
  if (booking?.facility?.hourlyRate && booking.facility.hourlyRate > 0) return Number(booking.facility.hourlyRate);
  const originalDur = Number(booking?.durationMinutes ?? booking?.duration ?? 60);
  const currentTot = Number(booking?.totalAmount ?? booking?.total ?? 0);
  if (originalDur > 0 && currentTot > 0) {
    return (currentTot / originalDur) * 60;
  }
  return 600;
}

export function calcMinutesBetween(startTime: string, endTime: string, fallbackDuration: number = 60): number {
  if (!startTime || !endTime) return fallbackDuration;
  const [sH, sM] = startTime.split(':').map(Number);
  const [eH, eM] = endTime.split(':').map(Number);
  const startMins = (sH || 0) * 60 + (sM || 0);
  let endMins = (eH || 0) * 60 + (eM || 0);
  if (endMins < startMins) endMins += 24 * 60;
  return Math.max(0, endMins - startMins);
}

/**
 * Returns true when an active (non-completed, non-cancelled) booking on today's date
 * has already started and has not yet reached its scheduled endTime.
 */
export function isBookingInProgressNow(booking: any, now: Date = new Date()): boolean {
  if (!booking) return false;
  const status = booking.status;
  if (status === 'completed' || status === 'cancelled' || status === 'no_show' || status === 'no-show') {
    return false;
  }
  const todayStr = format(now, 'yyyy-MM-dd');
  if (booking.date !== todayStr || !booking.startTime || !booking.endTime) {
    return false;
  }

  const [sH, sM] = String(booking.startTime).split(':').map(Number);
  const [eH, eM] = String(booking.endTime).split(':').map(Number);
  const startMins = (sH || 0) * 60 + (sM || 0);
  let endMins = (eH || 0) * 60 + (eM || 0);
  if (endMins <= startMins) endMins += 24 * 60;

  const nowMins = now.getHours() * 60 + now.getMinutes();
  return nowMins >= startMins && nowMins < endMins;
}

/**
 * Estimates the checkout price for a booking right now:
 * - Already completed / finished / future bookings -> keeps saved total.
 * - Currently in-progress bookings -> calculates exact per-minute price up to `now`.
 */
export function getLiveCheckoutEstimate(booking: any, now: Date = new Date()) {
  const originalDuration = Number(booking?.durationMinutes ?? booking?.duration ?? 60);
  const originalTotal = Number(booking?.totalAmount ?? booking?.total ?? 0);
  const hourlyRate = getEffectiveHourlyRate(booking);

  if (isBookingInProgressNow(booking, now)) {
    const nowStr = format(now, 'HH:mm');
    const actualMins = calcMinutesBetween(booking.startTime, nowStr, originalDuration);
    const livePrice = actualMins <= 0 ? 0 : Math.round((hourlyRate / 60) * actualMins);
    return {
      price: livePrice,
      durationMinutes: actualMins,
      endTime: nowStr,
      isEarlyEndEstimate: true,
      hourlyRate,
    };
  }

  return {
    price: originalTotal,
    durationMinutes: originalDuration,
    endTime: booking?.endTime || '',
    isEarlyEndEstimate: false,
    hourlyRate,
  };
}
