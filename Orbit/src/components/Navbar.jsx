import { memo, useState } from 'react';
import { LayoutDashboard, FileText, TrendingUp, Settings, NotebookPen, Music, Gamepad2, Bot, GitBranch, FileEdit } from 'lucide-react';
import StudyIcon from './StudyIcon';
import LibraryIcon from './LibraryIcon';
import PlannerIcon from './PlannerIcon';
const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'syllabus', label: 'Syllabus', icon: FileText },
    { id: 'planner', label: 'Planner', icon: PlannerIcon },
    { id: 'library', label: 'Library', icon: LibraryIcon },
    { id: 'doc-editor', label: 'Document Editor', icon: FileEdit },
    { id: 'notebook', label: 'Notebook', icon: NotebookPen },
    { id: 'mindmap', label: 'MindForge', icon: GitBranch, isExternal: true },
    { id: 'game', label: 'Game', icon: Gamepad2 },
    { id: 'music', label: 'Music', icon: Music },
    { id: 'study', label: 'Study', icon: StudyIcon },
    { id: 'analytics', label: 'Analytics', icon: TrendingUp },
    { id: 'settings', label: 'Settings', icon: Settings },
];

const Navbar = memo(({ currentView, setCurrentView, mode = 'fixed', onToggleGemini }) => {
    const [hoveredItem, setHoveredItem] = useState(null);
    const [isHovering, setIsHovering] = useState(false);

    const isAutoHide = mode === 'auto-hide';
    // In fixed mode, always visible. In auto-hide mode, visible only when hovering.
    const isVisible = isAutoHide ? isHovering : true;

    return (
        <>
            {/* Hover trigger zone for auto-hide mode */}
            {isAutoHide && !isHovering && (
                <div
                    className="fixed left-0 top-0 w-4 h-full z-50"
                    onMouseEnter={() => setIsHovering(true)}
                />
            )}

            {/* Sidebar */}
            <div
                className={`fixed left-0 top-1/2 -translate-y-1/2 z-40 flex flex-col transition-all duration-300 ease-in-out border border-white/10 border-l-0 shadow-2xl rounded-r-2xl
                    ${isAutoHide ? (isVisible ? 'translate-x-0' : '-translate-x-[150%]') : ''}
                `}
                style={{ background: 'var(--navbar-bg)' }}
                onMouseLeave={() => isAutoHide && setIsHovering(false)}
            >
                {/* Nav items container */}
                <div
                    className={`flex flex-col ${isAutoHide ? 'gap-1 py-1' : 'gap-2 py-3'} px-1.5`}
                    style={{ WebkitAppRegion: 'no-drag' }}
                >
                    {navItems.map((item) => (
                        <div
                            key={item.id}
                            className="relative"
                            onMouseEnter={() => setHoveredItem(item.id)}
                            onMouseLeave={() => setHoveredItem(null)}
                        >
                            <button
                                onClick={() => {
                                    if (item.isExternal) {
                                        window.require('electron').ipcRenderer.invoke(`open-${item.id}`).catch(console.error);
                                    } else {
                                        setCurrentView(item.id);
                                    }
                                }}
                                className={`group w-[33px] h-[33px] rounded-lg flex items-center justify-center transition-all duration-200
                                    ${currentView === item.id
                                        ? 'bg-primary text-white shadow-lg shadow-primary/30'
                                        : 'text-zinc-400 hover:bg-white/10 hover:text-white'
                                    }`}
                            >
                                <item.icon size={20} />
                            </button>

                            {/* Slide-out label pill */}
                            <div
                                className={`absolute left-full top-1/2 -translate-y-1/2 ml-2 px-3 py-1.5 rounded-full
                                    bg-zinc-900 border border-zinc-700 text-white text-sm font-medium whitespace-nowrap
                                    shadow-lg transition-all duration-200 pointer-events-none
                                    ${hoveredItem === item.id
                                        ? 'opacity-100 translate-x-0'
                                        : 'opacity-0 -translate-x-2'
                                    }`}
                            >
                                {item.label}
                            </div>
                        </div>
                    ))}

                    {/* Separator before Gemini */}
                    <div className="mx-2 my-1 border-t border-white/10" />

                    {/* Dedicated Gemini Chat Button */}
                    <div
                        className="relative"
                        onMouseEnter={() => setHoveredItem('gemini')}
                        onMouseLeave={() => setHoveredItem(null)}
                    >
                        <button
                            onClick={onToggleGemini}
                            className={`w-[33px] h-[33px] rounded-lg flex items-center justify-center transition-all duration-200
                                text-blue-400 hover:bg-blue-500/20 hover:text-blue-300
                            `}
                        >
                            <Bot size={20} />
                        </button>

                        <div
                            className={`absolute left-full top-1/2 -translate-y-1/2 ml-2 px-3 py-1.5 rounded-full
                                bg-zinc-900 border border-zinc-700 text-white text-sm font-medium whitespace-nowrap
                                shadow-lg transition-all duration-200 pointer-events-none
                                ${hoveredItem === 'gemini'
                                    ? 'opacity-100 translate-x-0'
                                    : 'opacity-0 -translate-x-2'
                                }`}
                        >
                            Orbit AI
                        </div>
                    </div>

                    {/* Orbit Resource Library Button */}
                    <div
                        className="relative mt-2"
                        onMouseEnter={() => setHoveredItem('resource-library')}
                        onMouseLeave={() => setHoveredItem(null)}
                    >
                        <button
                            onClick={() => setCurrentView('resource-library')}
                            className={`w-[33px] h-[33px] rounded-lg flex items-center justify-center transition-all duration-200
                                ${currentView === 'resource-library'
                                    ? 'bg-primary text-white shadow-lg shadow-primary/30'
                                    : 'text-zinc-400 hover:bg-white/10 hover:text-white'
                                }
                            `}
                        >
                            <img 
                                src="./Orbit Resource Library.svg" 
                                alt="Resource Library" 
                                className={`w-5 h-5 ${currentView === 'resource-library' ? 'filter brightness-0 invert' : ''}`}
                            />
                        </button>

                        <div
                            className={`absolute left-full top-1/2 -translate-y-1/2 ml-2 px-3 py-1.5 rounded-full
                                bg-zinc-900 border border-zinc-700 text-white text-sm font-medium whitespace-nowrap
                                shadow-lg transition-all duration-200 pointer-events-none
                                ${hoveredItem === 'resource-library'
                                    ? 'opacity-100 translate-x-0'
                                    : 'opacity-0 -translate-x-2'
                                }`}
                        >
                            Orbit Resource Library
                        </div>
                    </div>

                    {/* Sharing Button */}
                    <div
                        className="relative mt-2"
                        onMouseEnter={() => setHoveredItem('sharing')}
                        onMouseLeave={() => setHoveredItem(null)}
                    >
                        <button
                            onClick={() => setCurrentView('sharing')}
                            className={`group w-[33px] h-[33px] rounded-lg flex items-center justify-center transition-all duration-200
                                ${currentView === 'sharing'
                                    ? 'bg-primary text-white shadow-lg shadow-primary/30'
                                    : 'text-zinc-400 hover:bg-white/10 hover:text-white'
                                }
                            `}
                        >
                            <img 
                                src="./Sharing.svg" 
                                alt="Sharing" 
                                className={`w-5 h-5 transition-all duration-200 
                                    ${currentView === 'sharing' 
                                        ? 'opacity-100' 
                                        : 'opacity-50 group-hover:opacity-100'
                                    }`}
                            />
                        </button>

                        <div
                            className={`absolute left-full top-1/2 -translate-y-1/2 ml-2 px-3 py-1.5 rounded-full
                                bg-zinc-900 border border-zinc-700 text-white text-sm font-medium whitespace-nowrap
                                shadow-lg transition-all duration-200 pointer-events-none
                                ${hoveredItem === 'sharing'
                                    ? 'opacity-100 translate-x-0'
                                    : 'opacity-0 -translate-x-2'
                                }`}
                        >
                            My Network
                        </div>
                    </div>
                </div>
            </div>
        </>
    );
});

Navbar.displayName = 'Navbar';

export default Navbar;
