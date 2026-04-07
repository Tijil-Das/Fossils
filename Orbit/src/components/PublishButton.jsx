import React from 'react';
import { Cloud, Loader2 } from 'lucide-react';
import { usePublisherGate } from '../hooks/usePublisherGate';
import PublisherNoteModal   from './PublisherNoteModal';
import PublisherDetailsForm from './PublisherDetailsForm';
import PublishModal         from './PublishModal';

/**
 * PublishButton
 *
 * Single button used in both:
 *   - Settings → Sharing tab
 *   - ResourceLibrary header
 *
 * Clicking it triggers the sequential publisher gate:
 *   Drive Auth ─→ Publisher Note ─→ Publisher Details Form ─→ Publish Modal
 *
 * All gate state is managed by usePublisherGate().
 */
export default function PublishButton() {
  const {
    gateState,
    authSession,
    authProfile,
    isActionLoading,
    gateError,
    triggerPublish,
    approveNote,
    completeForm,
    closeGate,
  } = usePublisherGate();

  const isChecking = gateState === 'checking';

  return (
    <>
      {/* ── Trigger Button ── */}
      <button
        onClick={triggerPublish}
        disabled={isChecking}
        className="px-5 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-60 disabled:cursor-wait text-white rounded-full text-sm font-bold transition-all active:scale-[0.95] shadow-lg shadow-blue-500/20 flex items-center gap-2"
      >
        {isChecking ? (
          <Loader2 size={15} className="animate-spin" />
        ) : (
          <Cloud size={15} />
        )}
        {isChecking ? 'Checking...' : 'Publish'}
      </button>

      {/* ── Gate: Publisher Note ── */}
      <PublisherNoteModal
        isOpen={gateState === 'publisher-note'}
        isLoading={isActionLoading}
        error={gateError}
        onApprove={approveNote}
        onClose={closeGate}
      />

      {/* ── Gate: Publisher Details Form ── */}
      <PublisherDetailsForm
        isOpen={gateState === 'publisher-form'}
        isLoading={isActionLoading}
        error={gateError}
        authSession={authSession}
        authProfile={authProfile}
        onComplete={completeForm}
        onClose={closeGate}
      />

      {/* ── Gate: Publish Modal (all gates passed) ── */}
      <PublishModal
        isOpen={gateState === 'ready'}
        onClose={closeGate}
      />
    </>
  );
}
