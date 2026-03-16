import { memo } from 'react';

// Custom Planner Icon - Page with two bigger checkboxes, one ticked
const PlannerIcon = memo(({ size = 24, className = '' }) => (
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
    >
        {/* Paper outline */}
        <rect x="3" y="2" width="18" height="20" rx="2" />

        {/* Item 1 - Checked (bigger box) */}
        <rect x="6" y="6" width="4" height="4" rx="0.5" />
        <path d="M6.5 8 L8 9.5 L10.5 6" strokeWidth="1.8" /> {/* Tick */}
        <line x1="13" y1="8" x2="18" y2="8" /> {/* Text line */}

        {/* Item 2 - Unchecked (bigger box) */}
        <rect x="6" y="14" width="4" height="4" rx="0.5" />
        <line x1="13" y1="16" x2="18" y2="16" /> {/* Text line */}
    </svg>
));

PlannerIcon.displayName = 'PlannerIcon';

export default PlannerIcon;
