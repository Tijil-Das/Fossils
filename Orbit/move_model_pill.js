const fs = require('fs');
const path = 'C:\\Users\\tijil\\.gemini\\antigravity\\scratch\\Orbit\\src\\components\\GeminiChat.jsx';
let content = fs.readFileSync(path, 'utf8');

// 1. Add Plus, Mic, ChevronUp to imports
content = content.replace(
    "EyeOff, Info, Check, Pencil, ArrowUp, Pause } from 'lucide-react';",
    "EyeOff, Info, Check, Pencil, ArrowUp, Pause, Plus, Mic, ChevronUp } from 'lucide-react';"
);

// 2. Add showPlusMenu state
content = content.replace(
    "const [showModelDropdown, setShowModelDropdown] = useState(false);",
    "const [showModelDropdown, setShowModelDropdown] = useState(false);\n    const [showPlusMenu, setShowPlusMenu] = useState(false);"
);

// 3. Extract Model Selector
const startIndex = content.indexOf('                    {/* Model Selector */}');
const endIndexStr = '                        })()}\\n\\n                    </div>';
const endIndex = content.indexOf(endIndexStr, startIndex) + endIndexStr.length;

if (startIndex === -1 || endIndex <= startIndex) {
    console.error('Could not find Model Selector block!');
    process.exit(1);
}

let modelSelectorCode = content.substring(startIndex, endIndex);

// Change Model Selector styling
modelSelectorCode = modelSelectorCode.replace('<ChevronDown size={10}', '<ChevronUp size={10}');
modelSelectorCode = modelSelectorCode.replace('absolute right-0 top-full mt-1', 'absolute left-0 bottom-full mb-2');
// Add background to the pill to match the new dark bottom bar look
modelSelectorCode = modelSelectorCode.replace('className="flex items-center justify-between w-[160px] px-3 py-1.5 rounded-full text-xs font-medium text-white/60 hover:text-white hover:bg-white/10 border border-white/10 transition-all"', 'className="flex items-center justify-between w-[160px] px-3 py-1.5 rounded-full text-xs font-medium text-white/60 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition-all"');

// remove Model Selector from original location
content = content.substring(0, startIndex) + content.substring(endIndex);

// 4. Rebuild Input Area
const inputAreaStart = content.indexOf('            {/* Input Area */}');
const inputAreaEndStrLatest = '                    )}\\n                </div>\\n            </div>';
let inputAreaEnd = content.indexOf(inputAreaEndStrLatest, inputAreaStart);

if (inputAreaEnd === -1) {
    console.error('Could not find Input Area end!');
    process.exit(1);
}
inputAreaEnd += inputAreaEndStrLatest.length;

const newInputArea = `            {/* Input Area */}
            <div className="flex-none p-0 rounded-b-2xl overflow-hidden z-10 relative bg-white/5 border-t border-white/10 flex flex-col">
                {/* Attachment previews */}
                {attachments.length > 0 && (
                    <div className="flex gap-2 flex-wrap px-3 py-2 border-b border-white/5">
                        {attachments.map((att, i) => (
                            <AttachmentPreview key={i} att={att} onRemove={() => setAttachments(prev => prev.filter((_, j) => j !== i))} />
                        ))}
                    </div>
                )}
                {attachments.length > 0 && activeProvider !== 'gemini' && (() => {
                    const providerVision = { groq: true, mistral: true };
                    if (!providerVision[activeProvider]) {
                        return (
                            <div className="mx-2 mt-2 px-2 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-300/80 text-xs flex items-center gap-2">
                                <span>⚠</span>
                                <span><b>{activeProvider}</b> doesn't support file attachments — files will be noted as text.</span>
                            </div>
                        );
                    }
                    return null;
                })()}

                <textarea
                    ref={inputRef}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    onPaste={handlePaste}
                    placeholder={
                        editingIndex !== null ? 'Finish editing above before sending…' :
                        isGeneratingMindMap ? 'Generating mind map…' :
                        isStreaming ? (agentMode ? 'Agent is thinking/acting…' : 'AI is typing…') :
                        webSearchMode ? 'Ask anything — I\\'ll search the web…' :
                        agentMode ? 'Command the Agent to do something…' :
                        'Message Orbit AI… (or paste/drop files)'
                    }
                    disabled={isStreaming || isGeneratingMindMap || editingIndex !== null}
                    className="w-full bg-transparent text-white placeholder-white/30 px-4 py-3 outline-none resize-none max-h-32 min-h-[44px] text-sm"
                    style={{ fieldSizing: 'content' }}
                    rows={1}
                />
                
                <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept={ACCEPTED_TYPES}
                    className="hidden"
                    onChange={e => { if (e.target.files?.length) processFiles(e.target.files); e.target.value = ''; }}
                />

                <div className="flex items-center justify-between px-2 pb-2">
                    <div className="flex items-center gap-2">
                        {/* Plus Menu Button */}
                        <div className="relative">
                            <button 
                                onClick={() => setShowPlusMenu(v => !v)} 
                                className="w-[30px] h-[30px] rounded-full bg-white/10 flex items-center justify-center hover:bg-white/20 text-white/50 hover:text-white transition-colors ml-1"
                            >
                                <Plus size={16} />
                            </button>
                            {showPlusMenu && (
                                <div className="absolute bottom-full left-0 mb-2 p-1.5 bg-[#18181b] border border-[#3f3f46] rounded-xl shadow-2xl flex flex-col gap-1 z-50 min-w-[160px]">
                                    <button 
                                        className="flex items-center gap-2 px-3 py-2 hover:bg-white/5 rounded-lg text-white/70 hover:text-white text-xs transition-colors" 
                                        onClick={() => { fileInputRef.current?.click(); setShowPlusMenu(false); }}
                                    >
                                        <Paperclip size={14} /> Attach Files
                                    </button>
                                    {(() => {
                                        const activeModelObj = availableModels.find(m => m.id === activeModel);
                                        const canWebSearch = activeModelObj ? !!activeModelObj.webSearch : false;
                                        return (
                                            <button 
                                                className={"flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-colors " + (!canWebSearch ? "text-white/20 cursor-not-allowed" : "hover:bg-white/5 text-white/70 hover:text-white")}
                                                onClick={() => { 
                                                    if (canWebSearch) { 
                                                        setWebSearchMode(v => !v); 
                                                        if (!webSearchMode) setAgentMode(false); 
                                                    }
                                                    setShowPlusMenu(false); 
                                                }}
                                                disabled={!canWebSearch}
                                            >
                                                <Globe size={14} className={webSearchMode ? "text-blue-400" : ""} /> Web Search {webSearchMode ? '(ON)' : ''}
                                            </button>
                                        );
                                    })()}
                                    <button 
                                        className="flex items-center gap-2 px-3 py-2 hover:bg-white/5 rounded-lg text-white/70 hover:text-white text-xs transition-colors" 
                                        onClick={() => { setAgentMode(v => !v); if (!agentMode) setWebSearchMode(false); setShowPlusMenu(false); }}
                                    >
                                        <Wand2 size={14} className={agentMode ? "text-amber-400" : ""} /> Agent Mode {agentMode ? '(ON)' : ''}
                                    </button>
                                </div>
                            )}
                        </div>

${modelSelectorCode.split('\\n').map(line => '    ' + line).join('\\n')}
                    </div>
                    
                    <div className="flex items-center gap-1 mr-1">
                        <button className="p-2 text-white/40 hover:text-white transition-colors" title="Voice Input (Coming Soon)">
                            <Mic size={18} />
                        </button>
                        {isStreaming ? (
                            <button
                                onClick={() => window.electron.send('cancel-gemini-message')}
                                className="p-2 rounded-full transition-all duration-200 flex items-center justify-center bg-red-600/80 text-white hover:bg-red-500 shadow-md shadow-red-900/40"
                                title="Stop generating"
                            >
                                <Pause size={18} fill="currentColor" />
                            </button>
                        ) : (
                            <button
                                onClick={handleSend}
                                disabled={(!input.trim() && attachments.length === 0) || isGeneratingMindMap}
                                className={"p-2 rounded-full transition-all duration-200 flex items-center justify-center " + (((!input.trim() && attachments.length === 0) || isGeneratingMindMap) ? "bg-white/10 text-white/20" : agentMode ? "bg-amber-600 text-white hover:bg-amber-500 shadow-md shadow-amber-900/50" : "bg-blue-600 text-white hover:bg-blue-500 shadow-md shadow-blue-900/50")}
                            >
                                {isGeneratingMindMap ? <Loader2 size={18} className="animate-spin" /> : agentMode ? <Wand2 size={18} /> : <ArrowUp size={18} strokeWidth={2.5} />}
                            </button>
                        )}
                    </div>
                </div>
            </div>`;

content = content.substring(0, inputAreaStart) + newInputArea + content.substring(inputAreaEnd);

fs.writeFileSync(path, content, 'utf8');
console.log('Successfully relocated model dropdown and rebuilt Input Area!');
