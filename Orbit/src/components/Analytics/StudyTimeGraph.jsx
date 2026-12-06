import React, { useState, useEffect, useRef } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { getAnalyticsLogs, getAccountFirstOpenedAt } from '../../utils/store';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const StudyTimeGraph = ({ selectedDate, onSelectDate }) => {
    const [data, setData] = useState([]);
    const scrollContainerRef = useRef(null);
    // Theme observer (Removed unused theme state)
    // useEffect(() => { ... }, []);

    useEffect(() => {
        const processData = () => {
            const logs = getAnalyticsLogs();
            const firstOpened = getAccountFirstOpenedAt();
            let startDate = new Date(firstOpened);
            const now = new Date();

            // Normalize start date to beginning of day
            startDate.setHours(0, 0, 0, 0);
            now.setHours(23, 59, 59, 999);

            // SAFETY: Clamp start date to reasonable limit (e.g. 1 year ago) 
            // to prevent massive loops if firstOpened is 1970 or invalid.
            const minDate = new Date(now);
            minDate.setFullYear(minDate.getFullYear() - 1);
            if (startDate < minDate) {
                startDate = minDate;
            }

            const processed = [];
            let currentDate = new Date(startDate);

            // Helper to get ISO-like date key YYYY-MM-DD in LOCAL TIME
            const getKey = (d) => {
                const year = d.getFullYear();
                const month = String(d.getMonth() + 1).padStart(2, '0');
                const day = String(d.getDate()).padStart(2, '0');
                return `${year}-${month}-${day}`;
            };

            // 1. Map logs to date-based map
            const dailyMinutes = {};
            Object.values(logs).forEach(session => {
                const minutes = session.activeMinutes || session.summary?.totalActiveMinutes || 0;
                if (!minutes) return;
                const dateKey = getKey(new Date(session.startTime));
                dailyMinutes[dateKey] = (dailyMinutes[dateKey] || 0) + minutes;
            });

            // Calculate the latest date available in logs (for Future Simulation)
            let maxDate = new Date(now);
            Object.values(logs).forEach(log => {
                const d = new Date(log.startTime);
                if (d > maxDate) maxDate = d;
            });
            maxDate.setHours(23, 59, 59, 999);

            // Generate all days from start to maxDate (Now or Future)
            while (currentDate <= maxDate) {
                const key = getKey(currentDate);
                const minutes = dailyMinutes[key] || 0;

                processed.push({
                    label: currentDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
                    fullDate: key,
                    minutes: Math.round(minutes * 10) / 10,
                    rawDate: new Date(currentDate)
                });

                currentDate.setDate(currentDate.getDate() + 1);
            }

            // Assign comparison colors
            // Red: Decrease from prev, Green: Increase, Yellow: Same/Start
            const coloredData = processed.map((item, index) => {
                let color = '#eab308'; // Yellow (default/start)
                if (index > 0) {
                    const prev = processed[index - 1].minutes;
                    if (item.minutes > prev) color = '#22c55e'; // Green
                    else if (item.minutes < prev) color = '#ef4444'; // Red
                }
                return { ...item, color };
            });

            setData(coloredData);

            // Auto-select the last item (Today) if nothing selected, or if refreshing
            // This ensures the Pie Chart is visible by default
            if (coloredData.length > 0) {
                // If we already have a selection, try to keep it (match fullDate), otherwise default to last
                // Actually, for "Auto-refresh", we might want to stay on selected day.
                // But for "First Load", we want to select last.
                // Current simple logic: Only auto-select if nothing is selected yet OR if we want to force "Live" view.
                // Let's default to selecting the LATEST data to show progress.
                // We'll expose the latest item via callback if needed, but here we just need to ensure parent knows.

                // We can't call onSelectDate inside render or standard effect without risk of loop if onSelectDate causes re-render of this component.
                // But here setData triggers re-render of this component.
                // Let's use a ref or check if selectedDate is null.
            }
        };

        processData();

        // Refresh on Window Focus (to catch updates from Study Sessions)
        const handleFocus = () => {
            // console.log("Window focused, refreshing analytics...");
            processData();
        };

        window.addEventListener('focus', handleFocus);
        return () => window.removeEventListener('focus', handleFocus);
    }, []);

    // Effect to handle auto-selection after data update
    useEffect(() => {
        if (data.length > 0 && !selectedDate) {
            // Select the last item (Today/Current Week) by default
            onSelectDate(data[data.length - 1]);
        } else if (data.length > 0 && selectedDate) {
            // Attempt to preserve selection by finding the matching date in new data
            // This is useful if we refreshed execution logs but want to stay on the same day
            const found = data.find(d => d.fullDate === selectedDate.fullDate);
            if (found) {
                // Update with new values (minutes might have changed)
                if (found.minutes !== selectedDate.minutes) {
                    onSelectDate(found);
                }
            } else {
                // If selected date no longer exists (e.g. view mode switch?), select last
                onSelectDate(data[data.length - 1]);
            }
        }
    }, [data, selectedDate, onSelectDate]);

    // Auto-scroll to end on data load
    useEffect(() => {
        if (scrollContainerRef.current) {
            scrollContainerRef.current.scrollLeft = scrollContainerRef.current.scrollWidth;
        }
    }, [data]);

    const scrollLeft = () => scrollContainerRef.current?.scrollBy({ left: -300, behavior: 'smooth' });
    const scrollRight = () => scrollContainerRef.current?.scrollBy({ left: 300, behavior: 'smooth' });

    // Handle Click
    const handleBarClick = (entry) => {
        if (onSelectDate) {
            onSelectDate(entry);
        }
    };

    // Width calc: Ensure enough width for all bars (min 60px per bar)
    const minWidth = data?.length ? Math.max(100, data.length * 80) : '100%';

    return (
        <div className="relative group w-full bg-zinc-900/50 border border-zinc-800 rounded-2xl p-6">
            <h3 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
                Total Study Time (Daily)
            </h3>

            {/* Scroll Controls */}
            <button
                onClick={scrollLeft}
                className="absolute left-2 top-1/2 z-10 p-2 bg-zinc-800/80 rounded-full hover:bg-zinc-700 text-white opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-0"
                disabled={!data.length}
            >
                <ChevronLeft size={20} />
            </button>
            <button
                onClick={scrollRight}
                className="absolute right-2 top-1/2 z-10 p-2 bg-zinc-800/80 rounded-full hover:bg-zinc-700 text-white opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-0"
                disabled={!data.length}
            >
                <ChevronRight size={20} />
            </button>

            {/* Scrollable Container */}
            <div
                ref={scrollContainerRef}
                className="w-full overflow-x-auto pb-4 scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-transparent"
            >
                <div style={{ width: typeof minWidth === 'number' ? `${minWidth}px` : minWidth, height: '300px' }}>
                    <ResponsiveContainer width="100%" height="100%" minWidth={100} minHeight={100}>
                        <BarChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                            <XAxis
                                dataKey="label"
                                stroke="#71717a"
                                fontSize={12}
                                tickLine={false}
                                axisLine={false}
                            />
                            <YAxis
                                stroke="#71717a"
                                fontSize={12}
                                tickLine={false}
                                axisLine={false}
                                allowDecimals={false}
                                tickFormatter={(val) => `${Math.floor(val)}m`}
                            />
                            <Tooltip
                                cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                                contentStyle={{ backgroundColor: '#18181b', borderColor: '#27272a', borderRadius: '8px' }}
                                itemStyle={{ color: '#fff' }}
                                formatter={(value) => [`${value} mins`, 'Study Time']}
                            />
                            <Bar
                                dataKey="minutes"
                                radius={[4, 4, 0, 0]}
                                onClick={(data) => handleBarClick(data)}
                                animationDuration={500}
                            >
                                {data.map((entry) => (
                                    <Cell
                                        key={`cell-${entry.fullDate}`}
                                        fill={entry.color}
                                        stroke={selectedDate && selectedDate.fullDate === entry.fullDate ? '#fff' : 'none'}
                                        strokeWidth={2}
                                        style={{ cursor: 'pointer' }}
                                    />
                                ))}
                            </Bar>
                        </BarChart>
                    </ResponsiveContainer>
                </div>
            </div>

            <div className="mt-4 flex items-center justify-end gap-4 text-xs text-zinc-400">
                <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-sm bg-[#22c55e]"></div>
                    <span>Improved</span>
                </div>
                <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-sm bg-[#eab308]"></div>
                    <span>Stable/Start</span>
                </div>
                <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-sm bg-[#ef4444]"></div>
                    <span>Decreased</span>
                </div>
            </div>
        </div>
    );
};

export default StudyTimeGraph;
