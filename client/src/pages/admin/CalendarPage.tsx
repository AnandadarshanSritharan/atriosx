import { useState } from 'react';
import AdminCalendar from '@/components/calendar/AdminCalendar';
import { PageHeader } from '@/components/shared/PageHeader';
import { Zap, Layers } from 'lucide-react';

export default function CalendarPage() {
  const [openQuickBook, setOpenQuickBook] = useState(false);
  const [bulkMode, setBulkMode] = useState(false);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <PageHeader 
        title="Booking Calendar" 
        subtitle="Manage facility schedules and manual walk-in bookings" 
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              onClick={() => setOpenQuickBook(true)}
              style={{
                padding: '10px 20px',
                background: '#c0c0c0',
                border: 'none',
                borderRadius: '8px',
                color: '#000000',
                fontWeight: 800,
                fontSize: '0.85rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                boxShadow: '0 4px 14px rgba(192,192,192,0.2)',
              }}
            >
              <Zap size={16} />
              Quick Booking
            </button>
            <button
              onClick={() => setBulkMode(prev => !prev)}
              style={{
                padding: '10px 18px',
                background: bulkMode ? '#1e3a5f' : '#161616',
                border: `1px solid ${bulkMode ? '#64b5f6' : '#2a2a2a'}`,
                borderRadius: '8px',
                color: bulkMode ? '#ffffff' : '#c0c0c0',
                fontWeight: 700,
                fontSize: '0.85rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <Layers size={16} color={bulkMode ? '#64b5f6' : '#c0c0c0'} />
              {bulkMode ? 'Selecting Tiles...' : 'Bulk Checkout'}
            </button>
          </div>
        }
      />
      <AdminCalendar 
        externalOpenModal={openQuickBook} 
        onExternalModalClose={() => setOpenQuickBook(false)}
        bulkMode={bulkMode}
        onBulkModeChange={setBulkMode}
      />
    </div>
  );
}
