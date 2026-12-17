import React, { useState, useEffect, useMemo } from 'react';
import FullCalendar from '@fullcalendar/react';
import resourceTimelinePlugin from '@fullcalendar/resource-timeline';
import interactionPlugin from '@fullcalendar/interaction';
import timeGridPlugin from '@fullcalendar/timegrid';
import dayGridPlugin from '@fullcalendar/daygrid';
import { useCalendarBookings } from '@/hooks/useBookings';
import { useFacilities } from '@/hooks/useFacilities';
import { AdminBookingModal } from './AdminBookingModal';
import { BookingDetailsModal } from './BookingDetailsModal';
import { BulkCheckoutModal } from './BulkCheckoutModal';
import CalendarAlerts from './CalendarAlerts';
import { getLiveCheckoutEstimate } from '@/utils/bookingPricing';
import { Zap, Clock, Layers, CheckCircle, X } from 'lucide-react';
import { format } from 'date-fns';

interface AdminCalendarProps {
  externalOpenModal?: boolean;
  onExternalModalClose?: () => void;
  bulkMode?: boolean;
  onBulkModeChange?: (val: boolean) => void;
}

export default function AdminCalendar({
  externalOpenModal,
  onExternalModalClose,
  bulkMode: bulkModeProp,
  onBulkModeChange,
}: AdminCalendarProps) {
  const [dateRange, setDateRange] = useState({
    start: new Date().toISOString().split('T')[0],
    end: new Date(Date.now() + 86400000 * 7).toISOString().split('T')[0],
  });

  const { data: facilities } = useFacilities();
  const { data: bookings } = useCalendarBookings(dateRange.start, dateRange.end);

  const [modalState, setModalState] = useState<{ type: 'none' | 'new' | 'detail'; data?: any }>({ type: 'none' });
  const [internalBulkMode, setInternalBulkMode] = useState(false);
  const [selectedMap, setSelectedMap] = useState<Record<string, any>>({});
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [bulkNotice, setBulkNotice] = useState<{ type: 'info' | 'success'; text: string } | null>(null);
  const [bulkTickNow, setBulkTickNow] = useState<Date>(() => new Date());

  const bulkMode = bulkModeProp !== undefined ? bulkModeProp : internalBulkMode;
  const setBulkMode = (val: boolean) => {
    if (onBulkModeChange) onBulkModeChange(val);
    setInternalBulkMode(val);
    if (!val) {
      setSelectedMap({});
      setIsBulkModalOpen(false);
    }
  };

  // Clear selection when bulkMode turns off, and refresh live "End Now" estimates every 15s when active
  useEffect(() => {
    if (!bulkMode) {
      setSelectedMap({});
      setIsBulkModalOpen(false);
      return;
    }
    setBulkTickNow(new Date());
    const id = setInterval(() => setBulkTickNow(new Date()), 15000);
    return () => clearInterval(id);
  }, [bulkMode]);

  // Keep selectedMap synced with latest fetched booking data (so edits/totals stay fresh)
  useEffect(() => {
    if (!bookings || Object.keys(selectedMap).length === 0) return;
    const byId = new Map<string, any>();
    for (const ev of bookings) {
      const b = ev.extendedProps?.booking || ev;
      if (b?._id) byId.set(String(b._id), b);
    }
    setSelectedMap(prev => {
      const next: Record<string, any> = {};
      for (const id of Object.keys(prev)) {
        const fresh = byId.get(id);
        if (fresh && fresh.status !== 'cancelled' && fresh.status !== 'no_show') {
          next[id] = fresh;
        } else if (!fresh) {
          next[id] = prev[id];
        }
      }
      return next;
    });
  }, [bookings]);

  // Sync external open trigger
  useEffect(() => {
    if (externalOpenModal) {
      setBulkMode(false);
      const nowStr = format(new Date(), 'HH:mm');
      const todayStr = format(new Date(), 'yyyy-MM-dd');
      setModalState({
        type: 'new',
        data: {
          date: todayStr,
          startTime: nowStr,
          facilityId: facilities?.[0]?._id,
        },
      });
      if (onExternalModalClose) onExternalModalClose();
    }
  }, [externalOpenModal]);

  const handleCloseModal = () => {
    setModalState({ type: 'none' });
    if (onExternalModalClose) onExternalModalClose();
  };

  const selectedList = useMemo(() => Object.values(selectedMap), [selectedMap]);
  const { selectedTotal, hasEarlyEndEstimate } = useMemo(() => {
    let total = 0;
    let early = false;
    for (const b of selectedList) {
      const est = getLiveCheckoutEstimate(b, bulkTickNow);
      total += est.price;
      if (est.isEarlyEndEstimate) early = true;
    }
    return { selectedTotal: total, hasEarlyEndEstimate: early };
  }, [selectedList, bulkTickNow]);

  const resources = facilities?.map(f => ({
    id: f._id,
    title: f.name,
    eventColor: f.color || '#3d85c8',
  })) || [];

  // The backend /calendar endpoint already returns FullCalendar formatted event objects
  // Inject bulk mode, selection state, and live end-now estimate so FullCalendar re-renders tiles cleanly
  const events = useMemo(() => {
    return (bookings || []).map((ev: any) => {
      const bookingObj = ev.extendedProps?.booking || ev;
      const id = String(bookingObj?._id || ev.id || '');
      const est = bulkMode ? getLiveCheckoutEstimate(bookingObj, bulkTickNow) : null;
      return {
        ...ev,
        extendedProps: {
          ...ev.extendedProps,
          _bulkMode: bulkMode,
          _isSelected: Boolean(selectedMap[id]),
          _livePrice: est ? est.price : Number(bookingObj?.totalAmount ?? bookingObj?.total ?? 0),
        },
      };
    });
  }, [bookings, bulkMode, selectedMap, bulkTickNow]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Calendar Card Toolbar */}
      <div style={{
        background: bulkMode ? '#0e1722' : '#111111',
        border: `1px solid ${bulkMode ? '#3d85c8' : '#2a2a2a'}`,
        borderRadius: '14px',
        padding: '16px 20px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px',
        transition: 'all 0.15s',
      }}>
        {!bulkMode ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button
              onClick={() => {
                const nowStr = format(new Date(), 'HH:mm');
                const todayStr = format(new Date(), 'yyyy-MM-dd');
                setModalState({
                  type: 'new',
                  data: {
                    date: todayStr,
                    startTime: nowStr,
                    facilityId: facilities?.[0]?._id,
                  },
                });
              }}
              style={{
                padding: '9px 18px',
                background: '#c0c0c0',
                border: 'none',
                borderRadius: '8px',
                color: '#000000',
                fontWeight: 800,
                fontSize: '0.82rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                boxShadow: '0 2px 8px rgba(192,192,192,0.2)',
              }}
            >
              <Zap size={14} />
              Quick Booking
            </button>
            <button
              onClick={() => {
                setBulkNotice(null);
                setBulkMode(true);
              }}
              style={{
                padding: '9px 16px',
                background: '#161616',
                border: '1px solid #2a2a2a',
                borderRadius: '8px',
                color: '#c0c0c0',
                fontWeight: 700,
                fontSize: '0.82rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Layers size={14} />
              Bulk Checkout
            </button>
            <span style={{ fontSize: '0.78rem', color: '#6b6b6b' }}>
              Click anywhere on the timeline or click Quick Booking to reserve a station.
            </span>
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', flexWrap: 'wrap', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <span style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                background: '#1e3a5f',
                borderRadius: '8px',
                color: '#90caf9',
                fontSize: '0.8rem',
                fontWeight: 800,
              }}>
                <Layers size={14} />
                Bulk Checkout Mode
              </span>
              <span style={{ fontSize: '0.82rem', color: '#c0c0c0' }}>
                Click tiles on the calendar to select/deselect ({selectedList.length} selected)
              </span>
              {selectedList.length > 0 && (
                <span style={{
                  padding: '5px 12px',
                  background: '#111111',
                  border: '1px solid #2a2a2a',
                  borderRadius: '8px',
                  fontSize: '0.82rem',
                  fontWeight: 800,
                  color: '#64b5f6',
                }}>
                  Overall Total{hasEarlyEndEstimate ? ' (End Now)' : ''}: Rs. {selectedTotal.toLocaleString()}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {selectedList.length > 0 && (
                <button
                  onClick={() => setSelectedMap({})}
                  style={{
                    padding: '8px 12px',
                    background: 'transparent',
                    border: '1px solid #2a2a2a',
                    borderRadius: '8px',
                    color: '#8b8b8b',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Clear
                </button>
              )}
              <button
                onClick={() => setBulkMode(false)}
                style={{
                  padding: '8px 14px',
                  background: 'transparent',
                  border: '1px solid #2a2a2a',
                  borderRadius: '8px',
                  color: '#c0c0c0',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                disabled={selectedList.length === 0}
                onClick={() => setIsBulkModalOpen(true)}
                style={{
                  padding: '9px 18px',
                  background: selectedList.length === 0 ? '#333333' : '#c0c0c0',
                  border: 'none',
                  borderRadius: '8px',
                  color: selectedList.length === 0 ? '#777777' : '#000000',
                  fontSize: '0.82rem',
                  fontWeight: 800,
                  cursor: selectedList.length === 0 ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <CheckCircle size={14} />
                Review &amp; Checkout ({selectedList.length})
              </button>
            </div>
          </div>
        )}

        {/* Legend (hidden during active bulk bar to keep bar clean, or shown when not bulkMode) */}
        {!bulkMode && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '0.72rem', color: '#8b8b8b' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#3d85c8' }} /> Ongoing
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#d4a017' }} /> Pending
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#2d7a4f' }} /> Completed
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#8b2020' }} /> No Show
            </span>
          </div>
        )}
      </div>

      {/* Optional status/success notice */}
      {bulkNotice && (
        <div style={{
          padding: '10px 16px',
          borderRadius: '10px',
          background: bulkNotice.type === 'success' ? '#0d2218' : '#1f180b',
          border: `1px solid ${bulkNotice.type === 'success' ? '#2d7a4f' : '#d4a017'}`,
          color: bulkNotice.type === 'success' ? '#6fcf97' : '#f5b82e',
          fontSize: '0.82rem',
          fontWeight: 600,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
        }}>
          <span>{bulkNotice.text}</span>
          <button
            onClick={() => setBulkNotice(null)}
            style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', display: 'flex' }}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Main FullCalendar Component */}
      <div style={{
        minHeight: '750px',
        background: '#111111',
        border: '1px solid #2a2a2a',
        borderRadius: '14px',
        padding: '16px',
        boxShadow: '0 4px 20px rgba(0,0,0,0.5)',
        position: 'relative',
        zIndex: 0,
      }}>
        <FullCalendar
          plugins={[resourceTimelinePlugin, interactionPlugin, timeGridPlugin, dayGridPlugin]}
          initialView="resourceTimelineDay"
          headerToolbar={{
            left: 'prev,next today',
            center: 'title',
            right: 'resourceTimelineDay,timeGridWeek,dayGridMonth',
          }}
          nowIndicator={true}
          scrollTime={format(new Date(), 'HH:00:00')}
          resources={resources}
          events={events}
          editable={false}
          selectable={!bulkMode}
          slotMinTime="08:00:00"
          slotMaxTime="24:00:00"
          slotDuration="00:15:00"
          slotLabelInterval="01:00:00"
          slotLabelFormat={{
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          }}
          height="750px"
          datesSet={(arg: any) => {
            setDateRange({
              start: arg.startStr.split('T')[0],
              end: arg.endStr.split('T')[0],
            });
          }}
          select={(info: any) => {
            if (bulkMode) return;
            const dateStr = info.startStr.split('T')[0];
            const timePart = info.startStr.includes('T') ? info.startStr.split('T')[1]?.substring(0, 5) : format(new Date(), 'HH:mm');
            setModalState({
              type: 'new',
              data: {
                facilityId: info.resource?.id || facilities?.[0]?._id,
                date: dateStr,
                startTime: timePart || '09:00',
              },
            });
          }}
          eventContent={(eventInfo: any) => {
            const ext = eventInfo.event.extendedProps || {};
            const b = ext.booking;
            const timeLabel = ext.timeLabel || `${b?.startTime || ''} – ${b?.endTime || ''}`;
            const name = ext.customerName || ext.customer?.name || b?.customer?.name || 'Walk-in Guest';
            const bookingNum = ext.bookingNumber || b?.bookingNumber || '';
            const status = ext.status || b?.status;
            const isBulkMode = Boolean(ext._bulkMode);
            const isSelected = Boolean(ext._isSelected);
            const isBlocked = status === 'cancelled' || status === 'no_show' || status === 'no-show';
            const price = ext._livePrice !== undefined ? Number(ext._livePrice) : Number(b?.totalAmount ?? b?.total ?? 0);

            const now = new Date();
            const nowMs = now.getTime();
            const todayStr = format(now, 'yyyy-MM-dd');
            const dateStr = b?.date || eventInfo.event.startStr?.split('T')[0];
            const isToday = dateStr === todayStr;
            const endTimeStr = b?.endTime || ext.endTime;
            const endMs = isToday && endTimeStr ? new Date(`${dateStr}T${endTimeStr}:00`).getTime() : 0;
            const diffMins = endMs ? (endMs - nowMs) / 60000 : 999;
            const isEndingSoon = isToday && !isBlocked && status !== 'completed' && diffMins > 0 && diffMins <= 5;
            const isJustFinished = isToday && !isBlocked && diffMins <= 0 && diffMins >= -15;

            return (
              <div style={{
                padding: '3px 8px',
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                overflow: 'hidden',
                lineHeight: 1.25,
                borderRadius: '4px',
                opacity: isBulkMode && isBlocked ? 0.35 : 1,
                cursor: isBulkMode ? (isBlocked ? 'not-allowed' : 'pointer') : 'pointer',
                animation: !isBulkMode && isEndingSoon ? 'pulseBorderAmber 1.5s infinite' : undefined,
                border: isBulkMode
                  ? (isSelected ? '2px solid #ffffff' : (!isBlocked ? '1px dashed rgba(255,255,255,0.45)' : undefined))
                  : (isEndingSoon ? '1px solid #f5b82e' : undefined),
                boxShadow: isBulkMode && isSelected ? 'inset 0 0 0 1px #64b5f6, 0 0 10px rgba(100,181,246,0.5)' : undefined,
              }}>
                <div style={{
                  fontWeight: 800,
                  fontSize: '0.74rem',
                  color: '#ffffff',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '4px',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', overflow: 'hidden' }}>
                    {isBulkMode && !isBlocked ? (
                      <span style={{
                        width: '13px',
                        height: '13px',
                        borderRadius: '50%',
                        background: isSelected ? '#ffffff' : 'rgba(0,0,0,0.4)',
                        border: '1.5px solid #ffffff',
                        color: '#000000',
                        fontSize: '0.58rem',
                        fontWeight: 900,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}>
                        {isSelected ? '✓' : ''}
                      </span>
                    ) : (
                      <Clock size={11} style={{ flexShrink: 0 }} />
                    )}
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{timeLabel}</span>
                  </div>
                  {isBulkMode && !isBlocked ? (
                    <span style={{
                      fontSize: '0.62rem',
                      fontWeight: 800,
                      background: isSelected ? '#ffffff' : 'rgba(0,0,0,0.45)',
                      color: isSelected ? '#000000' : '#ffffff',
                      padding: '1px 5px',
                      borderRadius: '4px',
                      flexShrink: 0,
                    }}>
                      Rs.{price}
                    </span>
                  ) : (
                    <>
                      {isEndingSoon && (
                        <span style={{
                          fontSize: '0.62rem',
                          fontWeight: 800,
                          background: '#d4a017',
                          color: '#000000',
                          padding: '1px 5px',
                          borderRadius: '4px',
                          flexShrink: 0,
                        }}>
                          {Math.ceil(diffMins)}m left
                        </span>
                      )}
                      {isJustFinished && (
                        <span style={{
                          fontSize: '0.62rem',
                          fontWeight: 800,
                          background: '#ff453a',
                          color: '#ffffff',
                          padding: '1px 5px',
                          borderRadius: '4px',
                          flexShrink: 0,
                        }}>
                          Finished
                        </span>
                      )}
                    </>
                  )}
                </div>
                <div style={{
                  fontSize: '0.68rem',
                  color: '#ffffffdd',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  fontWeight: 600,
                }}>
                  {name} {bookingNum ? `· ${bookingNum}` : ''}
                </div>
              </div>
            );
          }}
          eventClick={(info: any) => {
            const ext = info.event.extendedProps || {};
            const bookingData = ext.booking || {
              _id: info.event.id,
              bookingNumber: ext.bookingNumber,
              status: ext.status,
              facility: ext.facility,
              customer: ext.customer,
              date: info.event.startStr?.split('T')[0],
              startTime: ext.startTime,
              endTime: ext.endTime,
            };

            if (bulkMode) {
              const st = ext.status || bookingData.status;
              if (st === 'cancelled' || st === 'no_show' || st === 'no-show') {
                setBulkNotice({ type: 'info', text: 'Cancelled or No-Show bookings cannot be selected for Bulk Checkout.' });
                return;
              }
              setBulkNotice(null);
              const id = String(bookingData._id || info.event.id);
              setSelectedMap(prev => {
                if (prev[id]) {
                  const copy = { ...prev };
                  delete copy[id];
                  return copy;
                }
                return { ...prev, [id]: bookingData };
              });
              return;
            }

            setModalState({
              type: 'detail',
              data: bookingData,
            });
          }}
        />

        <AdminBookingModal
          isOpen={modalState.type === 'new'}
          onClose={handleCloseModal}
          initialData={modalState.data}
          facilities={facilities || []}
        />

        <BookingDetailsModal
          isOpen={modalState.type === 'detail'}
          onClose={handleCloseModal}
          booking={modalState.data}
          onSwitchStation={(oldBooking, newStartTime) => {
            setModalState({
              type: 'new',
              data: {
                date: oldBooking.date || format(new Date(), 'yyyy-MM-dd'),
                startTime: newStartTime || format(new Date(), 'HH:mm'),
                name: oldBooking.customer?.name || oldBooking.name || '',
                phone: oldBooking.customer?.phone || oldBooking.phone || '',
                notes: `Switched from ${oldBooking.facility?.name || 'previous station'} (${oldBooking.bookingNumber})`,
              },
            });
          }}
        />

        <BulkCheckoutModal
          isOpen={isBulkModalOpen}
          onClose={() => setIsBulkModalOpen(false)}
          selectedBookings={selectedList}
          onRemoveBooking={(id) => {
            setSelectedMap(prev => {
              const copy = { ...prev };
              delete copy[id];
              return copy;
            });
          }}
          onSuccess={(summary) => {
            setIsBulkModalOpen(false);
            setBulkMode(false);
            setSelectedMap({});
            if (summary) {
              setBulkNotice({
                type: 'success',
                text: `Bulk Checkout Complete — ${summary.completedNowCount} booking(s) completed${summary.alreadyCompletedCount > 0 ? ` + ${summary.alreadyCompletedCount} already-completed included` : ''}. Overall Bill Total: Rs. ${Number(summary.overallBillTotal || 0).toLocaleString()}.`,
              });
            }
          }}
        />

        <CalendarAlerts
          events={events}
          onOpenBooking={(bookingData) => setModalState({ type: 'detail', data: bookingData })}
        />
      </div>
    </div>
  );
}
