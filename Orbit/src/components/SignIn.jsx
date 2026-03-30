import React from 'react';

export default function SignIn({ onSignIn }) {
    const handleGoogleSignIn = async () => {
        try {
            const { ipcRenderer } = window.require('electron');
            const user = await ipcRenderer.invoke('google-login');
            if (user) {
                // Trigger refresh up chain
                if (onSignIn) onSignIn();
            }
        } catch (error) {
            console.error('Google Sign In Failed:', error);
        }
    };

    return (
        <div className="flex flex-col items-center justify-center min-h-screen bg-black text-white p-8 font-sans">
            <div className="bg-zinc-900/50 p-10 rounded-2xl border border-zinc-800 shadow-2xl max-w-md w-full text-center fade-up relative overflow-hidden">
                <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-blue-500 via-purple-500 to-primary"></div>
                <img src="/Orbit_Logo.svg" alt="Orbit Logo" className="w-20 h-20 mx-auto mb-6 drop-shadow-[0_0_15px_rgba(91,140,255,0.3)]" />
                <h1 className="text-3xl font-bold mb-3 tracking-tight">Welcome to Orbit</h1>
                <p className="text-zinc-400 text-sm mb-10 leading-relaxed">
                    Sign in to sync your study progress, cloud backups, and active sessions across all devices securely.
                </p>

                <button
                    onClick={handleGoogleSignIn}
                    className="w-full flex items-center justify-center gap-3 bg-white hover:bg-zinc-100 text-black px-6 py-3.5 rounded-xl font-semibold transition-all shadow-md hover:shadow-lg active:scale-[0.98]"
                >
                    <img src="/Google.svg" className="w-5 h-5" alt="Google" />
                    Sign in with Google
                </button>

                <p className="mt-8 text-xs text-zinc-500">
                    Your offline data is preserved internally.
                </p>
            </div>
        </div>
    );
}
