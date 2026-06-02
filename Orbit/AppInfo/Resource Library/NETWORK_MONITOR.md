# Network Monitor — Frontend Integration Guide

This document shows **exactly** how to wire `window.networkMonitor` into `LiveStudyRoom.jsx` and `ResourceLibrary.jsx`. The backend module (`networkMonitor.cjs`) is already running.

---

## Session IDs

| Component        | Session ID          |
|------------------|---------------------|
| LiveStudyRoom    | `'live-room'`       |
| ResourceLibrary  | `'resource-library'`|

---

## Pattern (applies to both components)

```jsx
// 1. Add state to gate the main render
const [netState, setNetState] = useState('checking'); // 'checking' | 'online' | 'offline' | 'lost'
const SESSION_ID = 'live-room'; // or 'resource-library'

// 2. On mount — start monitor, subscribe to events
useEffect(() => {
    const cleanup = [];

    cleanup.push(
        window.networkMonitor.on('net:online',  ({ sessionId }) => {
            if (sessionId !== SESSION_ID) return;
            setNetState('online');
        }),
        window.networkMonitor.on('net:offline', ({ sessionId }) => {
            if (sessionId !== SESSION_ID) return;
            setNetState('offline');
        }),
        window.networkMonitor.on('net:lost',    ({ sessionId }) => {
            if (sessionId !== SESSION_ID) return;
            setNetState('lost'); // treat same as offline: show "enable internet" UI
        }),
    );

    // Start the monitor (triggers immediate gate check → fires net:online or net:offline)
    window.networkMonitor.start(SESSION_ID);

    // On unmount — stop monitor, remove listeners
    return () => {
        window.networkMonitor.stop(SESSION_ID);
        cleanup.forEach(fn => fn());
    };
}, []);

// 3. Gate render — don't show main content until online
if (netState === 'checking' || netState === 'offline' || netState === 'lost') {
    return (
        <div className="flex flex-col items-center justify-center h-full gap-4">
            {netState === 'checking' && <p>Checking connection...</p>}
            {(netState === 'offline' || netState === 'lost') && (
                <>
                    <p>{netState === 'lost' ? 'Connection lost.' : 'No internet connection.'}</p>
                    <button onClick={() => window.networkMonitor.openSettings()}>
                        Open Network Settings
                    </button>
                    <button onClick={() => window.networkMonitor.retry(SESSION_ID)}>
                        I've enabled internet — Retry
                    </button>
                </>
            )}
        </div>
    );
}

// 4. Normal render when online
return <YourMainComponent />;
```

---

## Notes

- **`net:lost`** fires when the 25s poller detects a drop mid-session. The module automatically re-enters the offline gate. The renderer just needs to show the "enable internet" UI identically to the initial `net:offline` case.
- **`retry(sessionId)`** re-runs the gate check synchronously in the main process. If online, `net:online` fires; if still offline, `net:offline` fires again. No polling between retries.
- **Stop on unmount** is mandatory — failure to call `stop()` will leave the 25s timer running after the component is gone.
- The monitor is purely a status oracle — it never touches any feed/live room logic. Both components manage their own startup sequences independently after receiving `net:online`.
