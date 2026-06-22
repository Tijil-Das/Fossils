import React, { createContext, useContext, useState, useCallback, useRef } from 'react';
import { AlertCircle, HelpCircle, AlertTriangle, CheckCircle2, X } from 'lucide-react';

const DialogContext = createContext();

export const useDialog = () => {
    const context = useContext(DialogContext);
    if (!context) {
        throw new Error('useDialog must be used within a DialogProvider');
    }
    return context;
};

export const DialogProvider = ({ children }) => {
    const [dialogs, setDialogs] = useState([]);
    
    // Auto-incrementing ID for dialogs
    const nextId = useRef(0);

    const closeDialog = useCallback((id) => {
        setDialogs(prev => prev.filter(d => d.id !== id));
    }, []);

    const addDialog = useCallback((config) => {
        const id = nextId.current++;
        return new Promise((resolve) => {
            setDialogs(prev => [...prev, { ...config, id, resolve }]);
        });
    }, []);

    const showAlert = useCallback((title, message, options = {}) => {
        return addDialog({ type: 'alert', title, message, ...options });
    }, [addDialog]);

    const showConfirm = useCallback((title, message, options = {}) => {
        return addDialog({ type: 'confirm', title, message, ...options });
    }, [addDialog]);

    const showPrompt = useCallback((title, message, defaultValue = '', options = {}) => {
        return addDialog({ type: 'prompt', title, message, defaultValue, ...options });
    }, [addDialog]);

    const handleResolve = (id, result, resolveFn) => {
        resolveFn(result);
        closeDialog(id);
    };

    return (
        <DialogContext.Provider value={{ showAlert, showConfirm, showPrompt }}>
            {children}
            
            {/* Dialog Renderer */}
            {dialogs.length > 0 && (
                <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm transition-opacity">
                    {dialogs.map((dialog, index) => {
                        // Only show the top-most dialog in focus
                        const isTop = index === dialogs.length - 1;
                        if (!isTop) return null;

                        const { id, type, title, message, resolve, variant = 'default', confirmText = 'Confirm', cancelText = 'Cancel', okText = 'OK', defaultValue = '' } = dialog;

                        // Icons based on variant
                        const Icon = variant === 'danger' ? AlertTriangle : 
                                     variant === 'success' ? CheckCircle2 : 
                                     variant === 'info' ? AlertCircle : HelpCircle;

                        const iconColor = variant === 'danger' ? 'text-red-400' :
                                          variant === 'success' ? 'text-green-400' :
                                          variant === 'info' ? 'text-blue-400' : 'text-zinc-400';

                        return (
                            <div 
                                key={id}
                                className="bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-200"
                            >
                                <div className="p-6">
                                    <div className="flex gap-4">
                                        <div className={`mt-0.5 p-2 bg-white/5 rounded-full h-fit ${iconColor}`}>
                                            <Icon size={24} />
                                        </div>
                                        <div className="flex-1">
                                            <h3 className="text-xl font-semibold text-white mb-2">{title}</h3>
                                            <p className="text-zinc-400 text-sm leading-relaxed whitespace-pre-wrap">{message}</p>
                                            
                                            {type === 'prompt' && (
                                                <div className="mt-4">
                                                    <input 
                                                        type="text" 
                                                        id={`prompt-input-${id}`}
                                                        defaultValue={defaultValue}
                                                        className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                                                        autoFocus
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter') handleResolve(id, e.target.value, resolve);
                                                            if (e.key === 'Escape') handleResolve(id, null, resolve);
                                                        }}
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                                
                                <div className="p-4 bg-zinc-900/50 border-t border-zinc-800 flex justify-end gap-3">
                                    {type === 'alert' && (
                                        <button 
                                            onClick={() => handleResolve(id, true, resolve)}
                                            className="px-5 py-2 rounded-lg font-medium bg-blue-500/20 text-blue-400 hover:bg-blue-500/30 transition-colors"
                                            autoFocus
                                        >
                                            {okText}
                                        </button>
                                    )}

                                    {type === 'confirm' && (
                                        <>
                                            <button 
                                                onClick={() => handleResolve(id, false, resolve)}
                                                className="px-5 py-2 rounded-lg font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors"
                                            >
                                                {cancelText}
                                            </button>
                                            <button 
                                                onClick={() => handleResolve(id, true, resolve)}
                                                className={`px-5 py-2 rounded-lg font-medium transition-colors ${
                                                    variant === 'danger' 
                                                        ? 'bg-red-500/20 text-red-400 hover:bg-red-500/30' 
                                                        : 'bg-blue-500/20 text-blue-400 hover:bg-blue-500/30'
                                                }`}
                                                autoFocus
                                            >
                                                {confirmText}
                                            </button>
                                        </>
                                    )}

                                    {type === 'prompt' && (
                                        <>
                                            <button 
                                                onClick={() => handleResolve(id, null, resolve)}
                                                className="px-5 py-2 rounded-lg font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors"
                                            >
                                                {cancelText}
                                            </button>
                                            <button 
                                                onClick={() => {
                                                    const val = document.getElementById(`prompt-input-${id}`)?.value || '';
                                                    handleResolve(id, val, resolve);
                                                }}
                                                className="px-5 py-2 rounded-lg font-medium bg-blue-500/20 text-blue-400 hover:bg-blue-500/30 transition-colors"
                                            >
                                                {confirmText}
                                            </button>
                                        </>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </DialogContext.Provider>
    );
};
