import { Calendar, Flame, Target, TrendingUp, BookOpen, PlaySquare, X } from 'lucide-react';
import { useState, useEffect, useMemo, memo } from 'react';
import StudyIcon from './StudyIcon';
import YTPlayer from './YTPlayer';
import { getSyllabus, getUserProfile, getSyllabusConfig } from '../utils/store';
import { CustomAuth } from '../utils/CustomAuth';

const Dashboard = memo(({ onNavigate }) => {
    const [progress, setProgress] = useState({});
    const [userProfile] = useState(() => getUserProfile() || { name: 'Aspirant', targetExam: 'JEE Mains 2027', examDate: '2027-01-25' });
    const [config, setConfig] = useState(getSyllabusConfig());
    const [ytLink, setYtLink] = useState('');
    const [activeYtUrl, setActiveYtUrl] = useState(null);

    // Sync network requests on startup
    useEffect(() => {
        const syncNetwork = async () => {
            try {
                if (!window.electron) return;
                const { data: { session } } = await CustomAuth.getSession();
                if (session && session.user) {
                    // Step 1: Check for new chats/groups from Supabase acc_2
                    await window.electron.invoke('sync-network-requests', {
                        userId: session.user.id,
                        jwtToken: session.access_token
                    });

                    // Step 2: Incremental Turso pull for all known groups + chats
                    const [groups, chats] = await Promise.all([
                        window.electron.invoke('get-network-groups'),
                        window.electron.invoke('get-network-chats')
                    ]);
                    await window.electron.invoke('run-turso-incremental-sync', {
                        groups: groups || [],
                        chats: chats || []
                    });
                }
            } catch (error) {
                console.error('[Dashboard] Sync network requests failed:', error);
            }
        };
        // Run once on dashboard load
        syncNetwork();
    }, []);


    // Calculate actual progress from syllabus data
    // Calculate actual progress from syllabus data
    useEffect(() => {
        // Defer calculation to unblock main thread on mount
        const timer = setTimeout(() => {
            const currentSyllabus = getSyllabus();
            const currentConfig = getSyllabusConfig();

            if (!currentSyllabus || !currentConfig) return;

            setConfig(currentConfig);

            const newProgress = {};
            const uniqueSubjects = {};

            // Identify all unique subjects across classes
            currentConfig.classes.forEach(cls => {
                const subjects = cls.subjects || [];
                subjects.forEach(sub => {
                    // Initialize if seen for the first time
                    if (!uniqueSubjects[sub.id]) {
                        uniqueSubjects[sub.id] = { ...sub, totalChapters: 0, completedChapters: 0 };
                    }

                    // Count chapters for this subject in this class
                    const classChapters = currentSyllabus[cls.id]?.[sub.id] || [];
                    uniqueSubjects[sub.id].totalChapters += classChapters.length;
                    uniqueSubjects[sub.id].completedChapters += classChapters.filter(
                        (ch) => {
                            const status = typeof ch.status === 'string' ? ch.status : 'untouched';
                            return status === 'done';
                        }
                    ).length;
                });
            });

            // Calculate percentage for each unique subject
            Object.values(uniqueSubjects).forEach(sub => {
                if (sub.totalChapters > 0) {
                    newProgress[sub.id] = Math.round((sub.completedChapters / sub.totalChapters) * 100);
                } else {
                    newProgress[sub.id] = 0;
                }
            });

            setProgress(newProgress);
        }, 100);

        return () => clearTimeout(timer);
    }, []);

    // Calculate time until exam using the stored exam date (midnight local time)
    const examDate = useMemo(() => {
        const examDateStr = userProfile.examDate || '2027-05-27';
        const [year, month, day] = examDateStr.split('-').map(Number);
        return new Date(year, month - 1, day, 0, 0, 0, 0); // Midnight local time
    }, [userProfile.examDate]);
    const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0 });

    useEffect(() => {
        const calculateTime = () => {
            const now = new Date();
            const difference = examDate - now;

            if (difference > 0) {
                const days = Math.floor(difference / (1000 * 60 * 60 * 24));
                const hours = Math.floor((difference / (1000 * 60 * 60)) % 24);
                const minutes = Math.floor((difference / 1000 / 60) % 60);
                const seconds = Math.floor((difference / 1000) % 60);
                setTimeLeft({ days, hours, minutes, seconds });
            } else {
                setTimeLeft({ days: 0, hours: 0, minutes: 0, seconds: 0 });
            }
        };

        calculateTime(); // Initial call
        let animationFrameId;

        const loop = () => {
            calculateTime();
            animationFrameId = requestAnimationFrame(loop);
        };

        loop();

        return () => cancelAnimationFrame(animationFrameId);
    }, [userProfile.examDate, examDate]);

    // Calculate overall progress
    const subjectIds = Object.keys(progress);
    const totalProgress = subjectIds.reduce((acc, id) => acc + (progress[id] || 0), 0);
    const overallProgress = subjectIds.length > 0 ? Math.round(totalProgress / subjectIds.length) : 0;

    // Get unique subjects list for display (using config or progress keys)
    // We rebuild a display list from the config to ensure we have colors/icons
    // But since config is nested, we need to extract one instance of each subject ID.
    const displaySubjects = [];
    const seenIds = new Set();
    config.classes.forEach(cls => {
        (cls.subjects || []).forEach(sub => {
            if (!seenIds.has(sub.id)) {
                seenIds.add(sub.id);
                displaySubjects.push(sub);
            }
        });
    });

    return (
        <div className="p-8 max-w-7xl mx-auto">
            <div className="mb-8 mt-3">
                <h1 className="text-3xl font-bold mb-2">Welcome back, {userProfile.name}!</h1>
                <p className="text-secondary">Let's make today count towards your {userProfile.targetExam} goal.</p>
            </div>

            {/* Stats Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
                {/* Days Until Exam */}
                <div className="bg-surface border border-zinc-800 rounded-xl p-6 hover:border-primary transition-colors col-span-1 md:col-span-1">
                    <div className="flex items-start justify-between mb-3">
                        <div className="p-3 bg-blue-500/10 rounded-lg">
                            <Calendar className="text-blue-500" size={24} />
                        </div>
                        <span className="text-xs text-secondary">{userProfile.targetExam}</span>
                    </div>

                    <div className="flex flex-col items-center text-center px-1">
                        <div className="flex items-baseline justify-center w-full whitespace-nowrap">
                            {/* Days */}
                            <span className="text-5xl font-bold text-white leading-none">{timeLeft.days}</span>
                            <span className="text-lg text-white font-medium ml-2 mr-3">Days</span>

                            {/* Time */}
                            <div className="text-lg font-mono text-zinc-300 flex items-baseline gap-1.5">
                                <span>{String(timeLeft.hours).padStart(2, '0')}h</span>
                                <span className="text-zinc-600">:</span>
                                <span>{String(timeLeft.minutes).padStart(2, '0')}m</span>
                                <span className="text-zinc-600">:</span>
                                <span>{String(timeLeft.seconds).padStart(2, '0')}s</span>
                            </div>
                        </div>
                        {/* Remaining Text */}
                        <div className="text-lg text-secondary font-medium mt-1">Remaining</div>
                    </div>
                </div>

                {/* Overall Progress */}
                <div className="bg-surface border border-zinc-800 rounded-xl p-6 hover:border-accent transition-colors">
                    <div className="flex items-start justify-between mb-4">
                        <div className="p-3 bg-violet-500/10 rounded-lg">
                            <Target className="text-violet-500" size={24} />
                        </div>
                        <span className="text-xs text-secondary">Target: 100%</span>
                    </div>
                    <div className="text-4xl font-bold mb-1">{overallProgress}%</div>
                    <div className="text-sm text-secondary">Overall Progress</div>
                    <div className="mt-3 h-2 bg-zinc-800 rounded-full overflow-hidden">
                        <div
                            className="h-full bg-gradient-to-r from-violet-500 to-purple-600 transition-all duration-500"
                            style={{ width: `${overallProgress}%` }}
                        />
                    </div>
                </div>

                {/* Study Streak */}
                <div className="bg-surface border border-zinc-800 rounded-xl p-6 hover:border-orange-500 transition-colors">
                    <div className="flex items-start justify-between mb-4">
                        <div className="p-3 bg-orange-500/10 rounded-lg">
                            <Flame className="text-orange-500" size={24} />
                        </div>
                        <span className="text-xs text-secondary">Keep going!</span>
                    </div>
                    <div className="text-4xl font-bold mb-1">0</div>
                    <div className="text-sm text-secondary">Day Streak</div>
                    <div className="text-xs text-zinc-600 mt-2">Start tracking to build your streak!</div>
                </div>
            </div>

            {/* Quick Actions */}
            <div className="bg-surface border border-zinc-800 rounded-xl p-6 mb-8">
                <h2 className="text-xl font-semibold mb-4">Quick Actions</h2>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
                    <button
                        onClick={() => onNavigate && onNavigate('study')}
                        className="p-4 bg-zinc-800 hover:bg-zinc-700 rounded-lg text-left transition-colors flex flex-col items-start gap-2"
                    >
                        <StudyIcon size={24} />
                        <div className="text-sm font-medium">Start Study Session</div>
                    </button>
                    <button
                        onClick={() => onNavigate && onNavigate('planner')}
                        className="p-4 bg-zinc-800 hover:bg-zinc-700 rounded-lg text-left transition-colors"
                    >
                        <div className="text-2xl mb-2">📝</div>
                        <div className="text-sm font-medium">Open Daily Planner</div>
                    </button>
                    <button
                        onClick={() => onNavigate && onNavigate('syllabus')}
                        className="p-4 bg-zinc-800 hover:bg-zinc-700 rounded-lg text-left transition-colors"
                    >
                        <div className="text-2xl mb-2">📚</div>
                        <div className="text-sm font-medium">Track Syllabus</div>
                    </button>
                    <button
                        onClick={() => onNavigate && onNavigate('flashcards')}
                        className="p-4 bg-zinc-800 hover:bg-zinc-700 rounded-lg text-left transition-colors"
                    >
                        <div className="text-2xl mb-2">🎴</div>
                        <div className="text-sm font-medium">Flash Card Maker</div>
                    </button>
                </div>
                
                {/* YouTube App Exception Player Input */}
                <div className="flex items-center gap-2 mt-4 p-3 bg-zinc-900/50 rounded-lg border border-zinc-800/50">
                    <PlaySquare size={20} className="text-red-500 shrink-0 ml-1" />
                    <input 
                        type="text" 
                        placeholder="Paste YouTube Video Link to play inline..."
                        value={ytLink}
                        onChange={(e) => setYtLink(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && ytLink.trim()) {
                                setActiveYtUrl(ytLink.trim());
                                setYtLink('');
                            }
                        }}
                        className="flex-1 bg-transparent border-none outline-none text-sm text-white placeholder:text-zinc-600 px-2"
                    />
                    <button 
                        onClick={() => {
                            if (ytLink.trim()) {
                                setActiveYtUrl(ytLink.trim());
                                setYtLink('');
                            }
                        }}
                        className="px-3 py-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-500 text-xs font-semibold rounded-md transition-colors"
                    >
                        Play
                    </button>
                </div>
                
                {/* Inline YT Player */}
                {activeYtUrl && (
                    <div className="mt-4 rounded-xl overflow-hidden border border-zinc-800/50 relative">
                        <div className="absolute top-2 right-2 z-10 flex gap-2">
                            <button onClick={() => setActiveYtUrl(null)} className="p-1.5 bg-black/60 hover:bg-red-500/80 rounded-md text-white backdrop-blur-sm transition-colors shadow-lg">
                                <X size={16} />
                            </button>
                        </div>
                        <YTPlayer url={activeYtUrl} />
                    </div>
                )}
            </div>

            {/* Subject-wise Progress */}
            <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                <div className="flex items-center justify-between mb-4">
                    <h2 className="text-xl font-semibold">Subject-wise Progress</h2>
                    <TrendingUp className="text-green-500" size={20} />
                </div>
                <div className="space-y-4">
                    {displaySubjects.map((subject) => (
                        <div key={subject.id}>
                            <div className="flex justify-between items-center mb-2">
                                <div className="flex items-center gap-2">
                                    <span className="text-lg">{subject.icon}</span>
                                    <span className="text-sm font-medium">{subject.name}</span>
                                </div>
                                <span className="text-sm text-secondary">{progress[subject.id] || 0}%</span>
                            </div>
                            <div className="h-2 bg-zinc-800 rounded-full overflow-hidden">
                                <div
                                    className={`h-full bg-${subject.color}-500 transition-all duration-500`}
                                    style={{ width: `${progress[subject.id] || 0}%`, backgroundColor: subject.color === 'purple' ? '#a855f7' : subject.color === 'blue' ? '#3b82f6' : subject.color === 'green' ? '#22c55e' : subject.color }}
                                />
                            </div>
                        </div>
                    ))}
                    {displaySubjects.length === 0 && (
                        <p className="text-secondary text-sm">No subjects found. Go to Syllabus to configure.</p>
                    )}
                </div>

                <button
                    onClick={() => onNavigate && onNavigate('syllabus')}
                    className="mt-6 w-full py-2 px-4 bg-primary hover:bg-blue-600 text-white rounded-lg transition-colors flex items-center justify-center gap-2"
                >
                    <BookOpen size={18} />
                    <span>View Full Syllabus</span>
                </button>
            </div>
        </div>
    );
});

Dashboard.displayName = 'Dashboard';

export default Dashboard;

