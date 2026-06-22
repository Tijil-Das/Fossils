# cloudflared Binaries

This folder holds the platform-specific `cloudflared` executables bundled into the app via `electron-builder`'s `extraResources`.

## What to place here

| File                  | Platform      | Download from                                                              |
|-----------------------|---------------|----------------------------------------------------------------------------|
| `cloudflared.exe`     | Windows x64   | https://github.com/cloudflare/cloudflared/releases/latest                  |
| `cloudflared`         | macOS (arm64) | https://github.com/cloudflare/cloudflared/releases/latest                  |
| `cloudflared-linux`   | Linux x64     | https://github.com/cloudflare/cloudflared/releases/latest                  |

## Steps (Windows dev / CI)

```powershell
# Create the folder
New-Item -ItemType Directory -Force resources\cloudflared

# Download the latest Windows binary
Invoke-WebRequest `
  -Uri "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" `
  -OutFile "resources\cloudflared\cloudflared.exe"
```

## How it is resolved at runtime

`electron/tunnelWindow.cjs` calls:

```js
path.join(process.resourcesPath, 'cloudflared', 'cloudflared.exe')
```

`process.resourcesPath` points to the `resources/` folder inside the packaged app.
In dev mode (`app.isPackaged === false`) it falls back to `cloudflared` on PATH
— install with `winget install Cloudflare.cloudflared`.
