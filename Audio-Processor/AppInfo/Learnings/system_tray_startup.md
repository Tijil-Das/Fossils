# Journey to a Zero-Flash System Tray Startup in Flet

This document logs our engineering journey, trials, and ultimate success in making a Flet desktop application start silently in the Windows system tray with **absolutely zero window flash**.

---

## The Goal
1. On opening the app, it must start silently in the system tray (`pystray`) with a native custom icon.
2. The main window must **never** flash, flicker, or show on screen for even a split second.
3. A single, non-looping Windows notification should notify the user that the app is running in the background.
4. A single left-click or double-click on the tray icon must restore the window to both the screen and the taskbar cleanly.
5. The window's close (`X`) button must intercept termination and hide the window back to the tray.

---

## The Challenges & Dead Ends

### Attempt 1: Early Window Hiding (`page.window.visible = False`)
* **Approach:** Set `page.window.visible = False` and move the coordinates off-screen (`page.window.left = -9999`) immediately inside the Flet main handler.
* **Failure:** A brief, highly visible window flash still occurred. Flet's Python code starts executing *after* the underlying Flutter host executable (`flet.exe`) has already initialized the OS-level window and rendered it on screen.

### Attempt 2: OS-Level Win32 Polling (`FindWindowW` / `ShowWindow`)
* **Approach:** Start a fast background thread (polling every 5ms) to find the window handle via `FindWindowW` and force-hide it using Windows ctypes (`ShowWindow(hwnd, SW_HIDE)`).
* **Failure:** While it shortened the flash duration, it was still a race condition. The OS would often draw the window for 1–2 frames before Python could intercept it, resulting in a distracting "split-second" flicker.

### Attempt 3: Lazy-Loading Flet from the System Tray
* **Approach:** Run `pystray` on the main thread first (which has no window). Only call Flet's `ft.app()` on a background thread when the user clicks "Open" in the tray.
* **Failure:** Python crashed with:
  `ValueError: signal only works in main thread of the main interpreter`
  Flet's startup sequence registers OS signal handlers (`SIGINT`, `SIGTERM`) for graceful teardown, which Python strictly restricts to the main thread.

### Attempt 4: Monkey-patching `subprocess.Popen`
* **Approach:** Intercept Flet's subprocess spawning by overriding `subprocess.Popen` to inject `STARTUPINFO` with `wShowWindow = SW_HIDE`.
* **Failure:** Flet's window still flashed. When we dug into Flet's source code (`flet_runtime/app.py`), we discovered that Flet's asynchronous engine launches the window using `asyncio.create_subprocess_exec` rather than standard `subprocess.Popen`.

---

## The Breakthrough: The Triple-Layer Shield

To achieve a 100% zero-flash startup, we combined native Flet features, a thread-signal monkey-patch, and a low-level asynchronous subprocess interception.

### Layer 1: Overcoming the Thread Signal Restriction
To allow Flet to run safely in a background thread (leaving the main thread to run `pystray`'s event loop), we monkey-patched `signal.signal`:
```python
_orig_signal = signal.signal
def _safe_signal(sig, handler):
    try:
        return _orig_signal(sig, handler)
    except (ValueError, OSError):
        pass  # Suppress the background-thread error
signal.signal = _safe_signal
```

### Layer 2: Intercepting Asynchronous Subprocess Spawning
We monkey-patched `asyncio.create_subprocess_exec` *before* importing Flet. When Flet launches the Flutter client (`flet.exe`), we inject `STARTUPINFO` with `wShowWindow = 0 (SW_HIDE)` at the Windows OS creation level:
```python
_orig_cse = asyncio.create_subprocess_exec

async def _hidden_create_subprocess_exec(*args, **kwargs):
    cmd = str(args[0]) if args else ""
    if "flet" in cmd.lower():
        si = subprocess.STARTUPINFO()
        si.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        si.wShowWindow = 0  # SW_HIDE
        kwargs.setdefault("startupinfo", si)
    return await _orig_cse(*args, **kwargs)

asyncio.create_subprocess_exec = _hidden_create_subprocess_exec
```
This guarantees the OS creates the subprocess window as hidden from the first CPU instruction.

### Layer 3: Flet Native Hidden View
We configure Flet to run with `view=ft.AppView.FLET_APP_HIDDEN`. This sets the internal environment variable `FLET_HIDE_WINDOW_ON_START = "true"` so that the Flutter binary is also natively informed to keep the window hidden.

---

## Final Architecture

```mermaid
graph TD
    A[main.py Starts] --> B[Patch signal.signal]
    B --> C[Patch asyncio.create_subprocess_exec]
    C --> D[Launch Flet in Background Thread]
    C --> E[Start Pystray on Main Thread]
    D --> F[Spawn flet.exe with SW_HIDE]
    F --> G[Flet Window Created Hidden - ZERO FLASH]
    E --> H[Show 1x Startup Toast Notification]
    
    H1[User clicks 'Open' on Tray] --> I[page.window.visible = True]
    I --> J[Window Renders on Screen & Taskbar]
    
    K[User Clicks Close 'X'] --> L[Intercept on_event]
    L --> M[page.window.visible = False]
    M --> N[Window Hidden back to Tray]
```

This triple-layer integration provides a seamless startup experience matching professional production-grade background utilities on Windows.
