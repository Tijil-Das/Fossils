export function launchTask(taskPayload, navigate) {
    if (!taskPayload) return;

    const { block, subBlock } = taskPayload;
    
    // Determine target route based on sub-block or block type
    if (subBlock) {
        if (subBlock.type === 'study') {
            // Check if wifi is disabled for the block -> offline study
            if (block.wifiDisabled) {
                // Pre-configure the session for offline study (FocusTimer)
                // The actual state update would be in FocusTimer or store, but we can set session/subject/chapter if available
                // For now, we navigate to the offline study view:
                navigate('study');
            } else {
                // Navigate to live study view or open live study window
                // Our App.jsx handles 'live-study' mode typically via an external window, or we can just set currentView
                // Since there is no 'live-study' in the main App.jsx switch (only standalone), we should probably 
                // send an IPC message to open the live study window.
                if (window.electron && window.electron.invoke) {
                    window.electron.invoke('open-live-study-window', {
                        subject: subBlock.subject,
                        goal: block.goal,
                        studyTillUtc: block.endTime ? new Date(block.endTime).getTime() : null
                    }).catch(err => {
                        console.error("Failed to open live study window:", err);
                        // Fallback
                        navigate('study');
                    });
                } else {
                    navigate('study');
                }
            }
        } else if (subBlock.type === 'game') {
            const subject = subBlock.subject?.toLowerCase() || '';
            if (subject.includes('tic') || subject.includes('toe')) {
                navigate('tictactoe');
            } else if (subject.includes('chess')) {
                navigate('chess');
            } else if (subject.includes('ludo')) {
                navigate('ludo');
            } else {
                // Default game view (Flappy Bird)
                navigate('game');
            }
        }
    } else {
        // No sub-block, check block color/type
        if (block.color === 'bg-red-600') {
            navigate('study');
        } else if (block.color === 'bg-yellow-500' || block.color === 'bg-amber-500') {
            navigate('game');
        }
    }
}
