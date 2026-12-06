import React from 'react';

const StudyIcon = ({ size = 24, className = "" }) => {
    return (
        <div className={`relative flex items-center justify-center ${className}`} style={{ width: size, height: size }}>
            {/* Prominent dots around the glass (top part) only */}
            <svg
                width={size * 1.5}
                height={size * 1.5}
                viewBox="0 0 100 100"
                className="absolute pointer-events-none"
            >
                {[...Array(5)].map((_, i) => {
                    // Spread 5 dots across the top arc (approx 210 to 330 degrees)
                    const angle = (Math.PI * 1.1) + (i * (Math.PI * 0.8) / 4);
                    // Center is 50,50. Offset slightly upward (y-5) to center around the glass bulb
                    const x = 50 + 34 * Math.cos(angle);
                    const y = 45 + 34 * Math.sin(angle);
                    // Increased dot size for more prominence
                    const dotSize = 2.5 + (i % 2);
                    return (
                        <circle
                            key={i}
                            cx={x}
                            cy={y}
                            r={dotSize}
                            fill="currentColor"
                            // Increased opacity for more prominence
                            style={{ opacity: 0.6 }}
                        />
                    );
                })}
            </svg>

            {/* Standard Lightbulb (Normal White) */}
            <svg
                width={size}
                height={size}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="relative z-10"
            >
                <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-1 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .5 2.2 1.5 3.5.8.8 1.3 1.5 1.5 2.5" />
                <path d="M9 18h6" />
                <path d="M10 21h4" />
            </svg>
        </div>
    );
};

export default StudyIcon;
