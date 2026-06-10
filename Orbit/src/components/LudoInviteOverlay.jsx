import { Dices } from 'lucide-react';

/**
 * LudoInviteOverlay — Global overlay shown when a friend sends a Ludo game invite.
 *
 * Rendered in App.jsx (same pattern as ChessInviteOverlay) so it appears
 * regardless of which view the user is currently on.
 *
 * Props:
 *   invite   — { remoteName: string } | null
 *   onAccept — () => void
 *   onReject — () => void
 */
export function LudoInviteOverlay({ invite, onAccept, onReject }) {
  if (!invite) return null;

  return (
    <div
      className="fixed inset-0 z-[9996] flex items-center justify-center"
      style={{ background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(6px)' }}
    >
      <div
        className="max-w-xs w-full mx-4 rounded-2xl p-7 text-center"
        style={{
          background: '#161A22',
          border: '1px solid rgba(16,185,129,0.3)',
          color: '#ECF0F1',
          boxShadow: '0 25px 60px rgba(0,0,0,0.6)',
        }}
      >
        {/* Icon */}
        <div
          className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4"
          style={{
            background: 'rgba(16,185,129,0.12)',
            border: '1px solid rgba(16,185,129,0.3)',
          }}
        >
          <Dices size={28} color="#10b981" />
        </div>

        <h3 className="text-lg font-bold mb-1">Ludo Invite</h3>
        <p className="text-sm mb-5" style={{ color: '#7F8C8D' }}>
          <strong style={{ color: '#ECF0F1' }}>{invite.remoteName}</strong> is
          challenging you to a Ludo game!
          <br />
          You'll play as{' '}
          <strong style={{ color: '#a6e3a1' }}>🟢 Green</strong>.
        </p>

        <div className="flex gap-3">
          <button
            onClick={onAccept}
            className="flex-1 py-3 rounded-xl font-semibold text-sm transition-all hover:opacity-90"
            style={{ background: '#10b981', color: '#fff' }}
          >
            Accept 🎲
          </button>
          <button
            onClick={onReject}
            className="flex-1 py-3 rounded-xl font-medium text-sm transition-all hover:opacity-80"
            style={{
              background: 'rgba(255,255,255,0.06)',
              color: '#7F8C8D',
              border: '1px solid #1E2530',
            }}
          >
            Decline
          </button>
        </div>
      </div>
    </div>
  );
}

export default LudoInviteOverlay;
