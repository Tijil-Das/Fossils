import React from 'react';
import { Rocket, BookOpen, X } from 'lucide-react';

/**
 * PublisherNoteModal
 *
 * Shown when the user has a valid Drive token but has not yet
 * acknowledged the publisher note (profiles.publisher_approval === false).
 *
 * Props:
 *   isOpen        boolean
 *   isLoading     boolean  — disables buttons while approveNote() runs
 *   error         string   — error message from gate
 *   onApprove     fn       — calls gate.approveNote()
 *   onClose       fn       — calls gate.closeGate()
 */
export default function PublisherNoteModal({ isOpen, isLoading, error, onApprove, onClose }) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="bg-[#0f0f0f] border border-zinc-800 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">

        {/* ── Header ── */}
        <div className="relative bg-gradient-to-br from-blue-950/60 via-indigo-950/30 to-transparent border-b border-blue-500/15 px-8 pt-8 pb-6">
          {/* Close button */}
          <button
            onClick={onClose}
            disabled={isLoading}
            className="absolute top-4 right-4 p-1.5 text-zinc-600 hover:text-zinc-300 rounded-lg hover:bg-zinc-800/60 transition-all"
          >
            <X size={16} />
          </button>

          <div className="flex items-center gap-3 mb-3">
            <div className="p-2.5 bg-blue-500/10 ring-1 ring-blue-500/25 rounded-xl shadow-inner shadow-blue-500/5">
              <Rocket size={22} className="text-blue-400" />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-white tracking-tight leading-tight">
                Become a Publisher
              </h2>
              <p className="text-xs text-blue-400/60 mt-0.5 font-medium tracking-wide uppercase">
                Orbit Resource Library
              </p>
            </div>
          </div>

          <p className="text-zinc-400 text-sm leading-relaxed mt-1">
            Before sharing your resources with the Orbit community, please read the following note carefully.
          </p>
        </div>

        {/* ── Note Body ── */}
        <div className="px-8 py-6">
          <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-xl p-5 min-h-[130px] flex items-start gap-3">
            <BookOpen size={16} className="text-zinc-600 flex-shrink-0 mt-0.5" />
            <p className="text-sm text-zinc-500 leading-relaxed italic">
              {/* Publisher note content — to be filled in later */}
              The publisher note will be displayed here.
            </p>
          </div>

          {/* Error */}
          {error && (
            <div className="mt-4 px-4 py-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-sm">
              {error}
            </div>
          )}
        </div>

        {/* ── Actions ── */}
        <div className="px-8 pb-8 flex flex-col gap-2.5">
          <button
            onClick={onApprove}
            disabled={isLoading}
            className="w-full py-3 bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-500 hover:to-blue-400 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-xl transition-all active:scale-[0.98] shadow-lg shadow-blue-500/20 flex items-center justify-center gap-2.5 text-sm"
          >
            {isLoading ? (
              <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              <Rocket size={15} />
            )}
            Ok, I want to Publish
          </button>

          <button
            onClick={onClose}
            disabled={isLoading}
            className="w-full py-2.5 text-zinc-600 hover:text-zinc-300 font-medium text-sm transition-colors rounded-xl hover:bg-zinc-900/50"
          >
            Cancel
          </button>
        </div>

      </div>
    </div>
  );
}
