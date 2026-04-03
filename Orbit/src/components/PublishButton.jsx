import React, { useState } from 'react';
import { Cloud } from 'lucide-react';
import PublishModal from './PublishModal';

export default function PublishButton() {
    const [showModal, setShowModal] = useState(false);

    return (
        <>
            <button 
                className="px-6 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-full text-sm font-bold transition-all active:scale-[0.95] shadow-lg shadow-blue-500/20 flex items-center gap-2"
                onClick={() => setShowModal(true)}
            >
                <Cloud size={16} />
                Publish
            </button>

            <PublishModal isOpen={showModal} onClose={() => setShowModal(false)} />
        </>
    );
}
