import { memo } from 'react';

// Library Icon — Three standing books with labels and bands
const LibraryIcon = memo(({ size = 24, className = '' }) => (
    <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        style={{ overflow: 'visible' }} // Allow content to spill out if needed
    >
        {/* Left Book */}
        <rect x="2" y="6" width="4" height="16" rx="0.5" />
        <rect x="3" y="9" width="2" height="2" strokeWidth="1" />

        {/* Middle Book — grounded */}
        <rect x="7" y="4" width="5" height="18" rx="0.5" />
        <line x1="7" y1="7" x2="11" y2="7" />
        <line x1="7" y1="21" x2="11" y2="21" />

        {/* Right Book — more slanted */}
        <g transform="rotate(-26 20 20)">
            <rect x="20" y="5" width="4" height="17" rx="0.5" />
            <line x1="20" y1="8" x2="22" y2="8" />
            <line x1="20" y1="21" x2="22" y2="21" />
        </g>
    </svg>
));

LibraryIcon.displayName = 'LibraryIcon';

export default LibraryIcon;
