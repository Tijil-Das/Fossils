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
      className="fixed inset-0 z-[9996] flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(12px)' }}
    >
      <div
        className="max-w-sm w-full mx-auto rounded-[2rem] p-8 text-center shadow-2xl animate-in fade-in zoom-in-95 duration-300 relative overflow-hidden"
        style={{
          background: 'rgba(22, 26, 34, 0.95)',
          border: '1px solid rgba(255,255,255,0.1)',
        }}
      >
        <div className="absolute top-0 right-0 w-40 h-40 bg-emerald-500/20 blur-3xl rounded-full"></div>
        <div className="relative z-10">
          {/* Icon */}
          <div className="relative inline-block mb-6">
            <div className="absolute inset-0 bg-emerald-500/30 blur-xl rounded-full animate-pulse"></div>
            <div
              className="w-20 h-20 rounded-[1.5rem] flex items-center justify-center relative z-10 shadow-lg"
              style={{
                background: 'linear-gradient(135deg, rgba(16,185,129,0.2), rgba(39,174,96,0.2))',
                border: '1px solid rgba(16,185,129,0.4)',
              }}
            >
              <Dices size={40} className="text-emerald-400 drop-shadow-[0_0_8px_rgba(16,185,129,0.8)]" />
            </div>
          </div>

          <h3 className="text-3xl font-black mb-2 text-white tracking-tight">Ludo Invite</h3>
          <p className="text-sm font-medium mb-8 text-zinc-400 leading-relaxed">
            <strong className="text-white text-base">{invite.remoteName}</strong> is
            challenging you to a match!<br />
            You'll play as <strong className="text-emerald-400">🟢 Green</strong>.
          </p>

          <div className="flex gap-4">
            <button
              onClick={onAccept}
              className="flex-1 py-4 rounded-2xl font-bold text-sm transition-all hover:scale-[1.02] active:scale-95 shadow-lg shadow-emerald-500/20"
              style={{ background: 'linear-gradient(135deg, #10b981, #059669)', color: '#fff' }}
            >
              Accept 🎲
            </button>
            <button
              onClick={onReject}
              className="flex-1 py-4 rounded-2xl font-bold text-sm transition-all hover:bg-white/10 active:scale-95"
              style={{
                background: 'rgba(255,255,255,0.05)',
                color: '#a1a1aa',
                border: '1px solid rgba(255,255,255,0.1)',
              }}
            >
              Decline
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default LudoInviteOverlay;
