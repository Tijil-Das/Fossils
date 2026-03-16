const fs = require('fs');
let code = fs.readFileSync('src/components/GeminiChat.jsx', 'utf8');

// 1. Add createPortal import
if (!code.includes('createPortal')) {
    code = code.replace("import React, { useState, useEffect, useRef, useCallback } from 'react';", "import React, { useState, useEffect, useRef, useCallback } from 'react';\nimport { createPortal } from 'react-dom';");
}

// 2. Replace search results icon
const p1a = '<div className="relative group/info ml-auto flex-none p-1 text-[#71717a] hover:text-[#d4d4d8] transition-colors">';
const p1_end = '<CapabilityTooltip model={m} />\r\n                                                            </div>';
let i1 = code.indexOf(p1a);
if (i1 === -1) {
    // try formatting without \r
    const p1_end2 = '<CapabilityTooltip model={m} />\n                                                            </div>';
    let i2 = code.indexOf(p1a);
    if (i2 !== -1) {
        let iEnd = code.indexOf(p1_end2, i2) + p1_end2.length;
        code = code.substring(0, i2) + '<div className="ml-auto flex-none flex items-center justify-center">\n                                                                <ModelInfoIcon model={m} />\n                                                            </div>' + code.substring(iEnd);
    }
} else {
    let iEnd = code.indexOf(p1_end, i1) + p1_end.length;
    code = code.substring(0, i1) + '<div className="ml-auto flex-none flex items-center justify-center">\n                                                                <ModelInfoIcon model={m} />\n                                                            </div>' + code.substring(iEnd);
}

// 3. Replace models list icon
const p2a = '<div className="relative group/info flex-none p-1 text-[#52525b] hover:text-[#d4d4d8] transition-colors ml-1" onClick={e => e.stopPropagation()}>';
const p2_end = '<CapabilityTooltip model={m} />\r\n                                                                                </div>';
let i3 = code.indexOf(p2a);
if (i3 === -1) {
    const p2_end2 = '<CapabilityTooltip model={m} />\n                                                                                </div>';
    let i4 = code.indexOf(p2a);
    if (i4 !== -1) {
        let iEnd = code.indexOf(p2_end2, i4) + p2_end2.length;
        code = code.substring(0, i4) + '<div className="ml-1 flex items-center justify-center flex-none">\n                                                                                    <ModelInfoIcon model={m} size={12} />\n                                                                                </div>' + code.substring(iEnd);
    }
} else {
    let iEnd = code.indexOf(p2_end, i3) + p2_end.length;
    code = code.substring(0, i3) + '<div className="ml-1 flex items-center justify-center flex-none">\n                                                                                    <ModelInfoIcon model={m} size={12} />\n                                                                                </div>' + code.substring(iEnd);
}

// 4. Replace Tooltip body
const funcStartStr = '// Hover Tooltip for Model Capabilities';
const funcEndStr = 'export default GeminiChat;';
const fStart = code.lastIndexOf(funcStartStr);
const fEnd = code.lastIndexOf(funcEndStr);

const newBody = `// InfoIcon with Portal Tooltip wrapper
function ModelInfoIcon({ model, size = 14 }) {
    const [show, setShow] = useState(false);
    const [pos, setPos] = useState({ top: 0, left: 0 });
    const ref = useRef(null);

    const handleMouseEnter = () => {
        if (ref.current) {
            const rect = ref.current.getBoundingClientRect();
            setPos({ top: rect.top, left: rect.left + rect.width / 2 });
        }
        setShow(true);
    };

    return (
        <div 
            ref={ref}
            className="p-1 text-[#71717a] hover:text-[#d4d4d8] transition-colors cursor-help"
            onMouseEnter={handleMouseEnter}
            onMouseLeave={() => setShow(false)}
            onClick={e => e.stopPropagation()}
        >
            <Info size={size} />
            {show && createPortal(
                <CapabilityTooltip model={model} pos={pos} />,
                document.body
            )}
        </div>
    );
}

// Hover Tooltip for Model Capabilities (Top Layer via Portal)
function CapabilityTooltip({ model, pos }) {
    const renderFlag = (val) => {
        if (val === null || val === undefined) return <span className="text-[#a1a1aa] text-[11px] font-medium tracking-wide">N/A</span>;
        return val ? <Check size={14} className="text-[#a1a1aa] font-bold" /> : <X size={14} className="text-[#a1a1aa] font-bold" />;
    };
    const renderStr = (val) => {
        if (!val) return <span className="text-[#a1a1aa] text-[11px] font-medium tracking-wide">N/A</span>;
        return <span className="text-[#e4e4e7] text-[11px] truncate max-w-[80px]" title={val}>{val}</span>;
    };

    return (
        <div 
            className="fixed z-[99999] bg-[#18181b] border border-[#3f3f46] rounded-md shadow-2xl p-4 flex flex-col gap-3 pointer-events-none"
            style={{ 
                top: pos.top - 8, 
                left: pos.left, 
                transform: 'translate(-50%, -100%)',
                width: 240
            }}
        >
            {/* Description Row */}
            {model.description && (
                <div className="flex flex-col gap-1 w-full pb-3 border-b border-[#3f3f46]">
                    <span className="text-[#a1a1aa] text-xs font-medium tracking-wide">Description:</span>
                    <span className="text-[#e4e4e7] text-[11px] max-h-24 overflow-y-auto leading-relaxed" style={{ scrollbarWidth: 'none' }}>
                        {model.description}
                    </span>
                </div>
            )}

            {/* Web Search Row */}
            <div className="flex items-center justify-between pb-3 border-b border-[#3f3f46]">
                <span className="text-[#a1a1aa] text-[11px] font-bold tracking-wide">Web Search:</span>
                <div className="text-right">
                    {renderFlag(model.webSearch)}
                </div>
            </div>

            {/* Media Matrix */}
            <div className="grid grid-cols-[1fr_1fr] text-center items-center text-[11px]">
                <div className="text-left text-[#a1a1aa] font-bold tracking-wide border-r border-[#3f3f46] pr-2 py-2">Media</div>
                <div className="text-center text-[#a1a1aa] font-bold tracking-wide pl-2 py-2">Input</div>

                <div className="text-left text-[#e4e4e7] font-medium border-r border-t border-[#3f3f46] pr-2 py-3">Image</div>
                <div className="border-t border-[#3f3f46] pl-2 py-3 flex items-center justify-center">
                    {renderFlag(model.mediaImageIn)}
                </div>

                <div className="text-left text-[#e4e4e7] font-medium border-r border-t border-[#3f3f46] pr-2 py-3">Others</div>
                <div className="border-t border-[#3f3f46] pl-2 py-3 flex items-center justify-center">
                    {model.mediaOtherIn === null || model.mediaOtherIn === undefined ? renderFlag(null) :
                        (typeof model.mediaOtherIn === 'boolean' ? renderFlag(model.mediaOtherIn) : renderStr(model.mediaOtherIn))
                    }
                </div>
            </div>
            {/* Tooltip caret pointing down */}
            <div className="absolute -bottom-[5px] left-1/2 -translate-x-1/2 w-2.5 h-2.5 bg-[#18181b] border-r border-b border-[#3f3f46] rotate-45"></div>
        </div>
    );
}

`;

if (fStart !== -1 && fEnd !== -1) {
    code = code.substring(0, fStart) + newBody + code.substring(fEnd);
}

fs.writeFileSync('src/components/GeminiChat.jsx', code);
console.log('Patch complete.');
