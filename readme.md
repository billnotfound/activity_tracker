# WinActivityTracker

## An activity tracker, simple and work.

Based on .NET and Vue.

Database and settings are stored in `%LOCALAPPDATA%\WinActivityTracker` by default. Paths
can be customized via Web UI, registry (`HKCU\Software\WinActivityTracker`), or the
`WTA_CONFIG_DIR` environment variable.

Storage usage: ~1 MB/Day. (~0.5 MB/day if compress is on) Tracks focus changes, window sessions, process sessions, and media playback.

## How to build?
### Requirements:
 - Windows 10 build 19041 or later
 - .NET SDK 10.0 (with Windows targeting pack / Windows workload)
 - Node.js & pnpm
 - Optional: NSIS 3.08+ (only needed if you want to build the installer)

First, you may want to get the code.
```bash
    git clone https://github.com/billnotfound/activity_tracker.git
    cd activity_tracker
```

Then restore dependencies.

```bash
   dotnet restore WinActivityTracker.slnx
   cd WinActivityTracker.Web && pnpm install && cd ..
 ```

Frontend (must be first)

 ```bash
   cd WinActivityTracker.Web && pnpm build && cd ..
 ```
This outputs the Vue SPA into `WinActivityTracker.Web/wwwroot/`. The `CopyVueDistPublish` MSBuild target then copies it into the publish output automatically.

Minimal backend publish
 ```bash
   dotnet publish WinActivityTracker.Service -c Release -o publish
 ```
 This produces a framework-dependent win-x64 `publish/taskmonitor114.exe`.

