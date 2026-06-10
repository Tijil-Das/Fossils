import { Gamepad2, Bird, Crown, Dices } from 'lucide-react';

const GameSection = ({ onNavigate }) => {
    const handleLaunchFlappy = () => {
        try {
            const { ipcRenderer } = window.require('electron');
            ipcRenderer.invoke('open-game-window');
        } catch (error) {
            console.error('Failed to launch game window:', error);
        }
    };

    return (
        <div className="h-full w-full p-8 flex flex-col items-center justify-center relative overflow-hidden">
            {/* Title */}
            <h1 className="text-5xl font-bold mb-4 text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-purple-400 drop-shadow-lg z-10 font-outfit">
                Take a Break
            </h1>
            <p className="text-zinc-500 text-sm mb-12 z-10">
                Choose a game to relax and recharge.
            </p>

            <div className="flex flex-wrap justify-center gap-8 z-10 max-w-5xl w-full">
                {/* Flappy Bird Card */}
                <button
                    onClick={handleLaunchFlappy}
                    className="group relative w-[380px] h-64 rounded-3xl overflow-hidden border border-zinc-800 bg-surface hover:border-blue-500 transition-all duration-500 hover:scale-105 hover:shadow-2xl hover:shadow-blue-500/20 flex flex-col items-center justify-center gap-5"
                >
                    <div className="absolute inset-0 bg-blue-500/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                    <div className="p-5 bg-blue-500/10 rounded-full group-hover:bg-blue-500/20 transition-colors duration-500">
                        <Bird size={48} className="text-blue-400 transition-colors" />
                    </div>
                    <div className="flex flex-col items-center gap-1">
                        <span className="text-xl font-semibold text-white tracking-wide">
                            Flappy Bird Game
                        </span>
                        <span className="text-xs text-zinc-500">Opens in a separate window</span>
                    </div>
                </button>

                {/* Tic-Tac-Toe Card */}
                <button
                    onClick={() => onNavigate('tictactoe')}
                    className="group relative w-[380px] h-64 rounded-3xl overflow-hidden border border-zinc-800 bg-surface hover:border-purple-500 transition-all duration-500 hover:scale-105 hover:shadow-2xl hover:shadow-purple-500/20 flex flex-col items-center justify-center gap-5"
                >
                    <div className="absolute inset-0 bg-purple-500/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                    <div className="p-5 bg-purple-500/10 rounded-full group-hover:bg-purple-500/20 transition-colors duration-500">
                        <Gamepad2 size={48} className="text-purple-400 transition-colors" />
                    </div>
                    <div className="flex flex-col items-center gap-1">
                        <span className="text-xl font-semibold text-white tracking-wide">
                            Tic-Tac-Toe
                        </span>
                        <span className="text-xs text-zinc-500">3×3 Classic · 9×9 Ultimate</span>
                    </div>
                </button>

                {/* Chess Card */}
                <button
                    onClick={() => onNavigate('chess')}
                    className="group relative w-[380px] h-64 rounded-3xl overflow-hidden border border-zinc-800 bg-surface hover:border-amber-500 transition-all duration-500 hover:scale-105 hover:shadow-2xl hover:shadow-amber-500/20 flex flex-col items-center justify-center gap-5"
                >
                    <div className="absolute inset-0 bg-amber-500/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                    {/* Subtle chess pattern background */}
                    <div className="absolute inset-0 opacity-5 group-hover:opacity-10 transition-opacity duration-500"
                        style={{
                            backgroundImage: 'repeating-conic-gradient(#BDC3C7 0% 25%, transparent 0% 50%)',
                            backgroundSize: '24px 24px',
                        }}
                    />
                    <div className="p-5 bg-amber-500/10 rounded-full group-hover:bg-amber-500/20 transition-colors duration-500">
                        <Crown size={48} className="text-amber-400 transition-colors" />
                    </div>
                    <div className="flex flex-col items-center gap-1">
                        <span className="text-xl font-semibold text-white tracking-wide">
                            Chess vs AI
                        </span>
                        <span className="text-xs text-zinc-500">Grandmaster-level AI · Agentic play</span>
                    </div>
                </button>

                {/* Ludo Card */}
                <button
                    onClick={() => onNavigate('ludo')}
                    className="group relative w-[380px] h-64 rounded-3xl overflow-hidden border border-zinc-800 bg-surface hover:border-emerald-500 transition-all duration-500 hover:scale-105 hover:shadow-2xl hover:shadow-emerald-500/20 flex flex-col items-center justify-center gap-5"
                >
                    <div className="absolute inset-0 bg-emerald-500/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                    <div className="p-5 bg-emerald-500/10 rounded-full group-hover:bg-emerald-500/20 transition-colors duration-500">
                        <Dices size={48} className="text-emerald-400 transition-colors" />
                    </div>
                    <div className="flex flex-col items-center gap-1">
                        <span className="text-xl font-semibold text-white tracking-wide">
                            Ludo vs AI
                        </span>
                        <span className="text-xs text-zinc-500">Classic Board Game · Agentic play</span>
                    </div>
                </button>
            </div>
        </div>
    );
};

export default GameSection;
