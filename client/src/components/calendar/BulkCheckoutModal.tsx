import React, { useState, useEffect, useMemo } from 'react';
import { useQueryClient, useMutation } from '@tanstack/react-query';
import { bookingsApi } from '@/api/bookings';
import { TimePicker12 } from '@/components/shared/TimePicker12';
import { CheckCircle, Clock, Layers, Trash2, X, Info } from 'lucide-react';
import { format } from 'date-fns';

interface BulkCheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedBookings: any[];
  onRemoveBooking: (id: string) => void;
  onSuccess: (summary: any) => void;
}

function getEffectiveHourlyRate(booking: any): number {
  if (booking?.rateSnapshot && booking.rateSnapshot > 0) return Number(booking.rateSnapshot);
  if (booking?.facility?.hourlyRate && booking.facility.hourlyRate > 0) return Number(booking.facility.hourlyRate);
  const originalDur = Number(booking?.durationMinutes ?? booking?.duration ?? 60);
  const currentTot = Number(booking?.totalAmount ?? booking?.total ?? 0);
  if (originalDur > 0 && currentTot > 0) {
    return (currentTot / originalDur) * 60;
  }
  return 600;
}

function calcMinutesBetween(startTime: string, endTime: string, fallbackDuration: number): number {
  if (!startTime || !endTime) return fallbackDuration;
  const [sH, sM] = startTime.split(':').map(Number);
  const [eH, eM] = endTime.split(':').map(Number);
  const startMins = (sH || 0) * 60 + (sM || 0);
  let endMins = (eH || 0) * 60 + (eM || 0);
  if (endMins < startMins) endMins += 24 * 60;
  return Math.max(0, endMins - startMins);
}

export function BulkCheckoutModal({
  isOpen,
  onClose,
  selectedBookings,
  onRemoveBooking,
  onSuccess,
}: BulkCheckoutModalProps) {
  const queryClient = useQueryClient();
  const [endNowMap, setEndNowMap] = useState<Record<string, boolean>>({});
  const [endTimeMap, setEndTimeMap] = useState<Record<string, string>>({});
  const [customPriceMap, setCustomPriceMap] = useState<Record<string, string>>({});
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card' | 'transfer'>('cash');
  const [errorMsg, setErrorMsg] = useState('');

  // Reset per-open state
  useEffect(() => {
    if (isOpen) {
      setEndNowMap({});
      setEndTimeMap({});
      setCustomPriceMap({});
      setErrorMsg('');
    }
  }, [isOpen]);

  // Deduplicate selected bookings by _id so no tile can ever appear or sum twice
  const uniqueBookings = useMemo(() => {
    const seen = new Set<string>();
    return (selectedBookings || []).filter(b => {
      const id = String(b?._id || b?.id || '');
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }, [selectedBookings]);

  // Compute live line item breakdown
  const lineItems = useMemo(() => {
    const nowStr = format(new Date(), 'HH:mm');
    return uniqueBookings.map(b => {
      const id = String(b._id || b.id);
      const isAlreadyCompleted = b.status === 'completed';
      const originalDuration = Number(b.durationMinutes ?? b.duration ?? 60);
      const originalTotal = Number(b.totalAmount ?? b.total ?? 0);
      const isEndNow = !isAlreadyCompleted && Boolean(endNowMap[id]);
      const targetEndTime = isEndNow ? (endTimeMap[id] || nowStr) : b.endTime;
      const hourlyRate = getEffectiveHourlyRate(b);

      const computedDuration = isEndNow
        ? calcMinutesBetween(b.startTime, targetEndTime, originalDuration)
        : originalDuration;

      const autoPrice = isEndNow
        ? (computedDuration <= 0 ? 0 : Math.round((hourlyRate / 60) * computedDuration))
        : originalTotal;

      const customVal = customPriceMap[id];
      const hasCustomPrice = !isAlreadyCompleted && customVal !== undefined && customVal !== '';
      const finalPrice = hasCustomPrice ? Math.max(0, Number(customVal) || 0) : autoPrice;

      return {
        booking: b,
        id,
        isAlreadyCompleted,
        isEndNow,
        targetEndTime,
        computedDuration,
        hourlyRate,
        autoPrice,
        finalPrice,
        hasCustomPrice,
      };
    });
  }, [uniqueBookings, endNowMap, endTimeMap, customPriceMap]);

  const totals = useMemo(() => {
    let alreadyCompletedTotal = 0;
    let alreadyCompletedCount = 0;
    let activeTotal = 0;
    let activeCount = 0;

    for (const item of lineItems) {
      if (item.isAlreadyCompleted) {
        alreadyCompletedTotal += item.finalPrice;
        alreadyCompletedCount += 1;
      } else {
        activeTotal += item.finalPrice;
        activeCount += 1;
      }
    }

    return {
      alreadyCompletedTotal,
      alreadyCompletedCount,
      activeTotal,
      activeCount,
      overallTotal: alreadyCompletedTotal + activeTotal,
    };
  }, [lineItems]);

  const bulkCheckoutMutation = useMutation({
    mutationFn: bookingsApi.bulkCheckout,
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['bookings'] });
      queryClient.invalidateQueries({ queryKey: ['calendar'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      onSuccess(res.data?.data?.summary);
    },
    onError: (err: any) => {
      setErrorMsg(err?.response?.data?.message || 'Failed to complete bulk checkout');
    },
  });

  if (!isOpen) return null;

  const handleToggleEndNow = (id: string) => {
    const next = !endNowMap[id];
    setEndNowMap(prev => ({ ...prev, [id]: next }));
    if (next && !endTimeMap[id]) {
      setEndTimeMap(prev => ({ ...prev, [id]: format(new Date(), 'HH:mm') }));
    }
    setCustomPriceMap(prev => {
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  };

  const handleSetAllOngoingEndNow = () => {
    const nowStr = format(new Date(), 'HH:mm');
    const nextEndNow: Record<string, boolean> = { ...endNowMap };
    const nextEndTime: Record<string, string> = { ...endTimeMap };
    for (const item of lineItems) {
      if (!item.isAlreadyCompleted) {
        nextEndNow[item.id] = true;
        nextEndTime[item.id] = nowStr;
      }
    }
    setEndNowMap(nextEndNow);
    setEndTimeMap(nextEndTime);
    setCustomPriceMap({});
  };

  const handleSubmit = () => {
    if (lineItems.length === 0) return;
    setErrorMsg('');
    const payloadItems = lineItems.map(item => {
      if (item.isAlreadyCompleted) {
        return { bookingId: item.id };
      }
      return {
        bookingId: item.id,
        ...(item.isEndNow ? { endTime: item.targetEndTime, durationMinutes: item.computedDuration } : {}),
        ...(item.isEndNow || item.hasCustomPrice ? { total: item.finalPrice } : {}),
      };
    });

    bulkCheckoutMutation.mutate({
      items: payloadItems,
      paymentMethod,
    });
  };

  const isSubmitting = bulkCheckoutMutation.isPending;

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      background: 'rgba(0,0,0,0.85)',
      zIndex: 9999,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '20px',
      overflowY: 'auto',
    }}>
      <div style={{
        background: '#111111',
        border: '1px solid #2a2a2a',
        borderRadius: '16px',
        padding: '26px',
        width: '100%',
        maxWidth: '620px',
        boxShadow: '0 24px 48px rgba(0,0,0,0.75)',
        maxHeight: '90vh',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
      }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Layers size={20} color="#64b5f6" />
              <h2 style={{ fontSize: '1.3rem', fontWeight: 800, color: '#ffffff', margin: 0 }}>
                Bulk Checkout
              </h2>
              <span style={{
                padding: '2px 9px',
                borderRadius: '20px',
                fontSize: '0.72rem',
                fontWeight: 700,
                background: '#1e3a5f',
                color: '#64b5f6',
              }}>
                {lineItems.length} {lineItems.length === 1 ? 'Tile' : 'Tiles'}
              </span>
            </div>
            <p style={{ color: '#6b6b6b', fontSize: '0.8rem', margin: '4px 0 0 0' }}>
              Review selected stations, calculate combined customer bill, and complete active sessions at once.
            </p>
          </div>
          <button
            onClick={onClose}
            style={{ background: 'transparent', border: 'none', color: '#6b6b6b', cursor: 'pointer', padding: '4px' }}
          >
            <X size={18} />
          </button>
        </div>

        {errorMsg && (
          <div style={{ padding: '10px 14px', background: '#2a0e0e', border: '1px solid #6b1f1f', borderRadius: '8px', color: '#ff6b6b', fontSize: '0.82rem' }}>
            {errorMsg}
          </div>
        )}

        {/* Double-count prevention info banner */}
        {totals.alreadyCompletedCount > 0 && (
          <div style={{
            padding: '10px 14px',
            background: '#0d2218',
            border: '1px solid #2d7a4f',
            borderRadius: '10px',
            color: '#6fcf97',
            fontSize: '0.78rem',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            lineHeight: 1.4,
          }}>
            <Info size={16} style={{ flexShrink: 0 }} />
            <span>
              Includes <strong>{totals.alreadyCompletedCount}</strong> already-completed {totals.alreadyCompletedCount === 1 ? 'tile' : 'tiles'} (<strong>Rs. {totals.alreadyCompletedTotal.toLocaleString()}</strong>) in the customer's overall bill total. Revenue will <strong>not</strong> be added twice.
            </span>
          </div>
        )}

        {/* Quick action for ongoing tiles */}
        {totals.activeCount > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.74rem', color: '#8b8b8b', fontWeight: 600 }}>
              {totals.activeCount} active {totals.activeCount === 1 ? 'session' : 'sessions'} to complete
            </span>
            <button
              type="button"
              onClick={handleSetAllOngoingEndNow}
              style={{
                background: '#1a2a3a',
                border: '1px solid #2a4a6a',
                borderRadius: '7px',
                color: '#90caf9',
                fontSize: '0.74rem',
                fontWeight: 700,
                padding: '6px 12px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Clock size={13} />
              Set All Ongoing to End Now
            </button>
          </div>
        )}

        {/* Selected Tiles List */}
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          overflowY: 'auto',
          maxHeight: '340px',
          paddingRight: '4px',
        }}>
          {lineItems.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '32px', color: '#6b6b6b', fontSize: '0.85rem' }}>
              No tiles selected. Go back and select tiles on the calendar.
            </div>
          ) : (
            lineItems.map(item => {
              const { booking: b, id, isAlreadyCompleted, isEndNow, targetEndTime, computedDuration, finalPrice } = item;
              const facName = b.facility?.name || 'Station';
              const custName = b.customer?.name && !b.customer.name.startsWith('walkin-')
                ? b.customer.name
                : (b.name || 'Walk-in Guest');

              return (
                <div
                  key={id}
                  style={{
                    background: '#161616',
                    border: `1px solid ${isAlreadyCompleted ? '#2d7a4f60' : '#2a2a2a'}`,
                    borderRadius: '10px',
                    padding: '12px 14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 800, color: '#ffffff', fontSize: '0.9rem' }}>
                          {facName}
                        </span>
                        <span style={{ fontSize: '0.72rem', color: '#8b8b8b' }}>
                          {b.bookingNumber}
                        </span>
                        <span style={{
                          padding: '2px 8px',
                          borderRadius: '12px',
                          fontSize: '0.66rem',
                          fontWeight: 700,
                          background: isAlreadyCompleted ? '#2d7a4f25' : (b.status === 'pending' ? '#d4a01725' : '#3d85c825'),
                          color: isAlreadyCompleted ? '#6fcf97' : (b.status === 'pending' ? '#f5b82e' : '#64b5f6'),
                        }}>
                          {isAlreadyCompleted ? 'Already Completed' : (b.status === 'pending' ? 'Pending' : 'Ongoing')}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.76rem', color: '#8b8b8b', marginTop: '4px' }}>
                        {custName} · {b.startTime} – {targetEndTime} ({computedDuration}m)
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
                      <span style={{
                        fontSize: '1rem',
                        fontWeight: 800,
                        color: isAlreadyCompleted ? '#6fcf97' : '#ffffff',
                      }}>
                        Rs. {finalPrice.toLocaleString()}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRemoveBooking(id)}
                        title="Remove from checkout"
                        style={{
                          background: 'transparent',
                          border: '1px solid #2a2a2a',
                          borderRadius: '6px',
                          color: '#8b8b8b',
                          padding: '5px',
                          cursor: 'pointer',
                          display: 'flex',
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  {/* Controls for active (non-completed) tile */}
                  {!isAlreadyCompleted && (
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      flexWrap: 'wrap',
                      paddingTop: '8px',
                      borderTop: '1px solid #222222',
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => handleToggleEndNow(id)}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '6px',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            background: isEndNow ? '#1e3a5f' : '#0a0a0a',
                            border: `1px solid ${isEndNow ? '#3d85c8' : '#2a2a2a'}`,
                            color: isEndNow ? '#90caf9' : '#8b8b8b',
                          }}
                        >
                          {isEndNow ? '✓ Ended Early (Per-Min)' : 'End Early Now'}
                        </button>
                        {isEndNow && (
                          <TimePicker12
                            value={targetEndTime}
                            onChange={val => setEndTimeMap(prev => ({ ...prev, [id]: val }))}
                          />
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '0.7rem', color: '#6b6b6b' }}>Rs.</span>
                        <input
                          type="number"
                          min="0"
                          placeholder={String(item.autoPrice)}
                          value={customPriceMap[id] ?? ''}
                          onChange={e => setCustomPriceMap(prev => ({ ...prev, [id]: e.target.value }))}
                          style={{
                            width: '84px',
                            padding: '4px 8px',
                            background: '#0a0a0a',
                            border: '1px solid #2a2a2a',
                            borderRadius: '6px',
                            color: '#ffffff',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            outline: 'none',
                            textAlign: 'right',
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Payment Method & Grand Total Summary */}
        <div style={{
          background: '#0d141c',
          border: '1px solid #1e3a5f',
          borderRadius: '12px',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}>
          {/* Payment method selector */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.75rem', color: '#8b8b8b', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Payment Method
            </span>
            <div style={{ display: 'flex', gap: '6px' }}>
              {(['cash', 'card', 'transfer'] as const).map(method => (
                <button
                  key={method}
                  type="button"
                  onClick={() => setPaymentMethod(method)}
                  style={{
                    padding: '5px 12px',
                    borderRadius: '6px',
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    textTransform: 'capitalize',
                    cursor: 'pointer',
                    background: paymentMethod === method ? '#c0c0c0' : '#161616',
                    color: paymentMethod === method ? '#000000' : '#8b8b8b',
                    border: `1px solid ${paymentMethod === method ? '#c0c0c0' : '#2a2a2a'}`,
                  }}
                >
                  {method}
                </button>
              ))}
            </div>
          </div>

          <div style={{ borderTop: '1px solid #1e3a5f60', paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {totals.alreadyCompletedCount > 0 && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: '#8b8b8b' }}>
                  <span>New Active Tiles ({totals.activeCount})</span>
                  <span style={{ color: '#ffffff', fontWeight: 600 }}>Rs. {totals.activeTotal.toLocaleString()}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: '#6fcf97' }}>
                  <span>Already Completed Tiles ({totals.alreadyCompletedCount}) · not added twice</span>
                  <span style={{ fontWeight: 600 }}>Rs. {totals.alreadyCompletedTotal.toLocaleString()}</span>
                </div>
              </>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: totals.alreadyCompletedCount > 0 ? '6px' : 0 }}>
              <span style={{ fontSize: '0.9rem', fontWeight: 800, color: '#ffffff' }}>
                Overall Bill Total
              </span>
              <span style={{ fontSize: '1.45rem', fontWeight: 900, color: '#64b5f6' }}>
                Rs. {totals.overallTotal.toLocaleString()}
              </span>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '11px 18px',
              background: 'transparent',
              border: '1px solid #2a2a2a',
              borderRadius: '8px',
              color: '#c0c0c0',
              fontSize: '0.82rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Back to Selection
          </button>
          <button
            type="button"
            disabled={isSubmitting || lineItems.length === 0}
            onClick={handleSubmit}
            style={{
              padding: '11px 22px',
              background: isSubmitting || lineItems.length === 0 ? '#555555' : '#c0c0c0',
              border: 'none',
              borderRadius: '8px',
              color: '#000000',
              fontSize: '0.85rem',
              fontWeight: 800,
              cursor: isSubmitting || lineItems.length === 0 ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <CheckCircle size={16} />
            {isSubmitting
              ? 'Completing...'
              : totals.activeCount > 0
                ? `Complete All (${totals.activeCount}) · Rs. ${totals.overallTotal.toLocaleString()}`
                : `Confirm & Mark Paid · Rs. ${totals.overallTotal.toLocaleString()}`}
          </button>
        </div>
      </div>
    </div>
  );
}
