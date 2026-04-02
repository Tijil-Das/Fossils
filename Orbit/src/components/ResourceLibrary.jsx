import React from 'react';
import { LayoutTemplate } from 'lucide-react';
import { getTheme } from '../utils/store';

export default function ResourceLibrary() {
    const theme = getTheme();

    // Theme Variables
    const libBg = theme.libBg || '#1e1e1e';

    return (
        <div className="flex flex-col h-full text-white" style={{ backgroundColor: libBg }}>
            {/* Header */}
            <div className="h-14 border-b border-zinc-800 flex items-center justify-center font-semibold text-lg">
                Resource Library
            </div>

            <div className="flex-1 overflow-y-auto p-6 max-w-6xl mx-auto w-full">
                {/* Action Bar / Publish Row */}
                <div className="flex items-center justify-end mb-8 pb-6 border-b border-zinc-800/50">
                    <button 
                        className="px-6 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-full text-sm font-bold transition-all active:scale-[0.95] shadow-lg shadow-blue-500/20"
                        onClick={() => {}}
                    >
                        Publish
                    </button>
                </div>

                {/* Empty State / Content Section */}
                <div className="flex flex-col items-center justify-center py-20 text-zinc-500 border-2 border-dashed border-zinc-800 rounded-3xl">
                    <div className="p-4 bg-zinc-900/50 rounded-full mb-4">
                        <LayoutTemplate size={48} className="text-zinc-600" />
                    </div>
                    <h3 className="text-lg font-semibold text-zinc-300 mb-1">No Resources Found</h3>
                    <p className="text-sm max-w-xs text-center">Your library is currently empty. Click Publish to add your first resource.</p>
                </div>

            </div>
        </div>
    );
}
