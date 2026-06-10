import { useState } from 'react';
import TimelineCanvas from './TimelineCanvas';
import { Calendar } from 'lucide-react';

const Planner = () => {
    const [isPlanning, setIsPlanning] = useState(false);
    const [planStartTime, setPlanStartTime] = useState(null);
    const [planEndTime, setPlanEndTime] = useState(null);

    const handlePlanForToday = () => {
        const now = new Date();
        // Round to the nearest minute to avoid seconds/milliseconds offsets
        const coeff = 1000 * 60;
        const roundedStart = new Date(Math.round(now.getTime() / coeff) * coeff);
        
        const endOfPlan = new Date(roundedStart);
        endOfPlan.setHours(23, 59, 0, 0);
        if (endOfPlan <= roundedStart) {
            // If already at or past 11:59 PM, set to 11:59 PM of the next day
            endOfPlan.setDate(endOfPlan.getDate() + 1);
        }
        
        setPlanStartTime(roundedStart);
        setPlanEndTime(endOfPlan);
        setIsPlanning(true);
    };

    if (isPlanning) {
        return <TimelineCanvas startTime={planStartTime} endTime={planEndTime} />;
    }

    return (
        <div className="h-full flex flex-col overflow-hidden bg-zinc-950 items-center justify-center">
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
        </div>
    );
};

export default Planner;
