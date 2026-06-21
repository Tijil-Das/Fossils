import { useState, useEffect } from 'react';
import TimelineCanvas from './TimelineCanvas';
import { Calendar, X } from 'lucide-react';

const Planner = () => {
    const [isOpen, setIsOpen] = useState(false);
    const [planStartTime, setPlanStartTime] = useState(null);
    const [planEndTime, setPlanEndTime] = useState(null);
    const [panelDimensions, setPanelDimensions] = useState({ width: 1200, height: 540 });

    useEffect(() => {
        if (!isOpen) return;

        const updateSizes = () => {
            const rawW = Math.min(1200, Math.floor(window.innerWidth * 0.92));
            const rawH = Math.min(540, Math.floor(window.innerHeight * 0.80));
            
            const w = rawW % 2 === 0 ? rawW : rawW - 1;
            const h = rawH % 2 === 0 ? rawH : rawH - 1;
            
            setPanelDimensions({ width: w, height: h });
        };

        updateSizes();
        window.addEventListener('resize', updateSizes);
        return () => window.removeEventListener('resize', updateSizes);
    }, [isOpen]);

    const handlePlanForToday = () => {
        const now = new Date();
        const start = new Date(now.getTime() + 20 * 60000);
        const endOfPlan = new Date(start);
        endOfPlan.setHours(23, 59, 0, 0);
        if (endOfPlan <= start) {
            endOfPlan.setDate(endOfPlan.getDate() + 1);
        }
        setPlanStartTime(start);
        setPlanEndTime(endOfPlan);
        setIsOpen(true);
    };

    // The panel will only close via the cross button now

    return (
        <div className="h-full flex flex-col overflow-hidden bg-zinc-950 items-center justify-center relative">

            {/* Original Landing Screen */}
            <div className="text-center max-w-md p-8">
                <div className="bg-zinc-900/50 w-20 h-20 rounded-2xl flex items-center justify-center mx-auto mb-6 border border-zinc-800/60 shadow-xl shadow-black/50">
                    <Calendar className="text-blue-500" size={32} />
                </div>
                <h1 className="text-3xl font-bold text-white mb-3 tracking-tight">Daily Planner</h1>
                <p className="text-zinc-400 mb-8 leading-relaxed">
                    Take control of your schedule. Build your day on a visual timeline to block out focus sessions and free time.
                </p>
                <button
                    onClick={handlePlanForToday}
                    className="group relative inline-flex items-center justify-center gap-2 px-8 py-3.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-semibold shadow-lg shadow-blue-900/20 transition-all hover:scale-[1.02] active:scale-[0.98] overflow-hidden"
                >
                    <span className="relative z-10">Plan for Today</span>
                    <div className="absolute inset-0 bg-gradient-to-r from-blue-400/0 via-white/20 to-blue-400/0 translate-x-[-100%] group-hover:translate-x-[100%] transition-transform duration-700 ease-in-out" />
                </button>
            </div>

            {/* Overlay Panel — opens over the app when Plan for Today is clicked */}
            {isOpen && planStartTime && planEndTime && (
                <>
                    {/* Backdrop dimmer */}
                    <div
                        className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40"
                    />

                    {/* Centering wrapper using flexbox layout (eliminating translate centering) */}
                    <div className="fixed inset-0 z-50 flex items-center justify-center pointer-events-none">
                        {/* The Panel — forced to even-numbered integer dimensions */}
                        <div
                            className="pointer-events-auto rounded-2xl overflow-hidden shadow-2xl border border-zinc-700/60"
                            style={{
                                width: `${panelDimensions.width}px`,
                                height: 'fit-content',
                                maxHeight: '95vh',
                                imageRendering: 'crisp-edges',
                                animation: 'panelIn 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.1) forwards'
                            }}
                        >
                            {/* Full TimelineCanvas lives here */}
                            <TimelineCanvas
                                startTime={planStartTime}
                                endTime={planEndTime}
                                onStartTimeChange={(newStart) => setPlanStartTime(newStart)}
                                onClose={() => setIsOpen(false)}
                            />
                        </div>
                    </div>
                </>
            )}

            <style dangerouslySetInnerHTML={{__html: `
                @keyframes panelIn {
                    from { opacity: 0; transform: scale(0.96); }
                    to   { opacity: 1; transform: scale(1); }
                }
            `}} />
        </div>
    );
};

export default Planner;
