import React, { useState, useEffect } from 'react';
import { RefreshCw } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { connectGoogleDrive } from '../utils/driveAuth';

export default function PublishModal({ isOpen, onClose }) {
    const [publishTitle, setPublishTitle] = useState('');
    const [publishDesc, setPublishDesc] = useState('');
    const [publishFilePath, setPublishFilePath] = useState('');
    const [isPublishing, setIsPublishing] = useState(false);
    
    // Auth & pre-flight state
    const [authSession, setAuthSession] = useState(null);
    const [isChecking, setIsChecking] = useState(true);
    const [globalMsg, setGlobalMsg] = useState('');

    const showMsg = (msg) => {
        setGlobalMsg(msg);
        setTimeout(() => setGlobalMsg(''), 3000);
    };

    useEffect(() => {
        if (!isOpen) {
            // Reset state when closed
            setPublishTitle('');
            setPublishDesc('');
            setPublishFilePath('');
            setIsChecking(true);
            return;
        }

        let mounted = true;

        async function performPreFlight() {
            try {
                const { data: { session } } = await supabase.auth.getSession();
                if (!mounted) return;

                if (!session?.user?.id) {
                    showMsg("Please sign in to Orbit to publish resources.");
                    setIsChecking(false);
                    return;
                }

                setAuthSession(session);

                // Pre-flight DB check for publisher credentials
                const { data: tokenData } = await supabase
                    .from('publisher_tokens')
                    .select('user_id')
                    .eq('user_id', session.user.id)
                    .maybeSingle();

                if (!mounted) return;

                if (tokenData) {
                    setIsChecking(false);
                } else {
                    showMsg('Please authorize Google Drive to publish.');
                    setIsChecking(false);
                    onClose();
                    connectGoogleDrive();
                }

            } catch {
                if (mounted) {
                    showMsg('Error checking credentials.');
                    setIsChecking(false);
                }
            }
        }

        performPreFlight();

        return () => { mounted = false; };
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    if (isChecking) {
        return (
            <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                <div className="bg-zinc-900 border border-zinc-700 rounded-xl p-6 flex flex-col items-center gap-3">
                    <RefreshCw className="animate-spin text-blue-500" size={24} />
                    <p className="text-zinc-400 font-medium">Checking Credentials...</p>
                </div>
            </div>
        );
    }

    // If pre-flight failed due to no session, just show a message.
    if (!authSession?.user?.id) {
        return (
            <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                <div className="bg-zinc-900 border border-zinc-700 rounded-xl p-6 text-center shadow-xl">
                    <h3 className="text-xl font-bold mb-3 text-white">Sign In Required</h3>
                    <p className="text-zinc-400 mb-6 mx-auto max-w-sm">
                        You need to sign into your Orbit account inside the app to publish resources.
                    </p>
                    <button onClick={onClose} className="px-6 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors font-medium">
                        Close
                    </button>
                    {globalMsg && <div className="mt-4 text-amber-500 text-sm">{globalMsg}</div>}
                </div>
            </div>
        );
    }

    return (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-[#18181b] border border-zinc-800 rounded-2xl w-full max-w-md p-6 shadow-2xl relative">
                <h3 className="text-2xl font-bold mb-2 text-white">Publish Resource</h3>
                <p className="text-zinc-400 text-sm mb-6 pb-4 border-b border-zinc-800/50">
                    Upload your resource to the global library.
                </p>

                <div className="space-y-5">
                    <div>
                        <label className="block text-sm font-medium text-zinc-300 mb-1">Title</label>
                        <input
                            type="text"
                            value={publishTitle}
                            onChange={(e) => setPublishTitle(e.target.value)}
                            placeholder="e.g. Physics Formula Sheet"
                            className="w-full bg-black border border-zinc-800 rounded-lg px-4 py-2.5 text-white placeholder-zinc-500 focus:outline-none focus:border-blue-500/50 transition-colors"
                            disabled={isPublishing}
                            autoFocus
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-zinc-300 mb-1">Description</label>
                        <textarea
                            value={publishDesc}
                            onChange={(e) => setPublishDesc(e.target.value)}
                            placeholder="Briefly describe what this resource contains..."
                            className="w-full bg-black border border-zinc-800 rounded-lg px-4 py-2.5 text-white placeholder-zinc-500 min-h-[100px] resize-none focus:outline-none focus:border-blue-500/50 transition-colors"
                            disabled={isPublishing}
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-zinc-300 mb-1">Content File</label>
                        <div className="flex items-center gap-3">
                            <button
                                onClick={async () => {
                                    const path = await window.electron.invoke('dialog:openFile');
                                    if (path) setPublishFilePath(path);
                                }}
                                disabled={isPublishing}
                                className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg text-sm font-medium transition-colors"
                            >
                                Select File
                            </button>
                            <span className="text-xs text-zinc-400 truncate flex-1">
                                {publishFilePath ? publishFilePath.split(/[\\/]/).pop() : 'No file selected'}
                            </span>
                        </div>
                    </div>
                </div>

                {globalMsg && (
                    <div className="mt-4 p-3 bg-red-500/10 text-red-400 rounded-lg text-sm text-center">
                        {globalMsg}
                    </div>
                )}

                <div className="mt-8 flex gap-3">
                    <button
                        onClick={onClose}
                        className="flex-1 py-2.5 bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg font-medium transition-colors"
                        disabled={isPublishing}
                    >
                        Cancel
                    </button>
                    <button
                        disabled={isPublishing || !publishTitle.trim() || !publishDesc.trim() || !publishFilePath}
                        onClick={async () => {
                            setIsPublishing(true);
                            try {
                                // 1. Insert to Supabase to get UUID instantly
                                const { data: resourceData, error: dbError } = await supabase
                                    .from('resources')
                                    .insert({
                                        publisher_id: authSession.user.id,
                                        file_name: publishFilePath.split(/[\\/]/).pop(),
                                        metadata: {
                                            title: publishTitle,
                                            description: publishDesc
                                        }
                                    })
                                    .select()
                                    .single();
                                
                                if (dbError) throw new Error(dbError.message);
                                
                                // 2. Upload file to Drive using the IPC helper
                                const uploadRes = await window.electron.invoke('publish-resource-file', {
                                    filePath: publishFilePath,
                                    title: publishTitle,
                                    uuid: resourceData.id
                                });
                                
                                if (!uploadRes.success) throw new Error(uploadRes.error);
                                
                                // 3. Update Supabase with Drive file ID
                                await supabase
                                    .from('resources')
                                    .update({ drive_file_id: uploadRes.fileId })
                                    .eq('id', resourceData.id);
                                    
                                alert('Resource successfully published!');
                                onClose();
                                
                            } catch (err) {
                                console.error(err);
                                if (err.message.includes('invalid_grant') || err.message.includes('No access, refresh token, API key or refresh handler callback is set')) {
                                    showMsg('Google Drive connect required. Initializing...');
                                    onClose();
                                    connectGoogleDrive();
                                } else {
                                    showMsg(`Publish failed: ${err.message}`);
                                }
                            } finally {
                                setIsPublishing(false);
                            }
                        }}
                        className="flex-1 py-2.5 bg-blue-600 border border-blue-500/50 hover:bg-blue-500 text-white rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                    >
                        {isPublishing ? (
                            <>
                                <RefreshCw className="animate-spin" size={16} />
                                Publishing...
                            </>
                        ) : "Publish"}
                    </button>
                </div>
            </div>
        </div>
    );
}
