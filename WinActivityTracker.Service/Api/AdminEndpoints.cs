using System.Diagnostics;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using WinActivityTracker.Core.Data;
using WinActivityTracker.Core.Services;
using WinActivityTracker.Service.Native;

namespace WinActivityTracker.Service.Api;

public static class AdminEndpoints
{
    public static void MapAdminEndpoints(this WebApplication app)
    {
        app.MapGet("/api/status", GetStatus);
        app.MapGet("/api/version", GetVersion);
        app.MapGet("/api/wallpaper/desktop", GetDesktopWallpaper);
        app.MapGet("/api/wallpaper/desktop/ws", StreamDesktopWallpaperAsync);
        app.MapGet("/api/settings", GetSettings);
        app.MapPut("/api/settings", PutSettings);
        app.MapGet("/api/paths", GetPaths);
        app.MapPut("/api/paths", PutPaths);
        app.MapGet("/api/db/stats", GetDbStats);
        app.MapPost("/api/db/cleanup", RunCleanup);
        app.MapPost("/api/db/reset", RunReset);
        app.MapPost("/api/db/vacuum", RunVacuum);
        app.MapPost("/api/db/import/preview", LegacyDatabaseImport.PreviewAsync);
        app.MapPost("/api/db/import", LegacyDatabaseImport.ImportAsync);
    }

    private static IResult GetStatus(SettingsService settings) =>
        Results.Ok(new
        {
            status = "running",
            trackingEnabled = settings.Settings.TrackingEnabled,
            timestamp = DateTime.UtcNow
        });

    private static IResult GetVersion()
    {
        var info = AppVersionInfo.Current;
        return Results.Ok(new
        {
            version = info.Version,
            informationalVersion = info.InformationalVersion,
            gitCommit = info.GitCommit,
            dirty = info.Dirty,
            rid = AppUpdateService.DetectRuntimeIdentifier(),
            selfContained = AppUpdateService.DetectSelfContained()
        });
    }

    private static IResult GetDesktopWallpaper(
        HttpContext context,
        string? mode = null,
        int? maxEdge = null,
        int? quality = null)
    {
        var forceLive = string.Equals(mode, "live", StringComparison.OrdinalIgnoreCase);
        var ifNoneMatch = context.Request.Headers.IfNoneMatch.FirstOrDefault();
        var captured = DesktopWallpaperCapture.Capture(
            forceLiveLayer: forceLive,
            maxEdge: maxEdge ?? 2560,
            jpegQuality: quality ?? 90,
            ifNoneMatch: ifNoneMatch);
        if (captured is null)
            return Results.NotFound(new { error = "Desktop wallpaper not found." });

        context.Response.Headers.CacheControl = "no-store";
        context.Response.Headers["X-Wallpaper-Source"] = captured.Source;
        if (!string.IsNullOrWhiteSpace(captured.ETag))
            context.Response.Headers.ETag = captured.ETag;

        if (captured.NotModified)
            return Results.StatusCode(StatusCodes.Status304NotModified);

        return Results.File(captured.Bytes, captured.ContentType);
    }

    private const int MAX_WALLPAPER_WS_STREAMS = 3;

    private static async Task StreamDesktopWallpaperAsync(
        HttpContext context,
        string? mode = null,
        int? maxEdge = null,
        int? quality = null,
        int? fps = null)
    {
        if (!context.WebSockets.IsWebSocketRequest)
        {
            context.Response.StatusCode = StatusCodes.Status400BadRequest;
            return;
        }

        var active = DesktopWallpaperCapture.IncrementActiveStreams();
        if (active > MAX_WALLPAPER_WS_STREAMS)
        {
            DesktopWallpaperCapture.DecrementActiveStreams();
            context.Response.StatusCode = StatusCodes.Status429TooManyRequests;
            return;
        }

        try
        {
            using var ws = await context.WebSockets.AcceptWebSocketAsync();
            var ct = context.RequestAborted;
            var forceLive = string.Equals(mode, "live", StringComparison.OrdinalIgnoreCase);
            var targetFps = Math.Clamp(fps ?? 60, 15, 60);
            var minFrameMs = 1000.0 / targetFps;

            using var session = new DesktopWallpaperCapture.LiveStreamSession(
                maxEdge: maxEdge ?? 1280,
                jpegQuality: quality ?? 72);

            // Credit semaphore keeps at most 1 frame in flight so localhost WebSocket
            // stays pinned to 1-frame latency (~16ms) with pipeline overlap between
            // server capture and browser decode+paint.
            using var frameCredit = new SemaphoreSlim(1, 2);
            using var streamCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            var recvTask = Task.Run(async () =>
            {
                var buf = new byte[64];
                try
                {
                    while (ws.State == WebSocketState.Open && !streamCts.IsCancellationRequested)
                    {
                        var result = await ws.ReceiveAsync(buf, streamCts.Token);
                        if (result.MessageType == WebSocketMessageType.Close)
                        {
                            streamCts.Cancel();
                            break;
                        }
                        if (result.Count > 0 && frameCredit.CurrentCount < 2)
                        {
                            frameCredit.Release();
                        }
                    }
                }
                catch
                {
                    streamCts.Cancel();
                }
            }, CancellationToken.None);

            var sw = Stopwatch.StartNew();
            string lastSource = string.Empty;

            try
            {
                while (ws.State == WebSocketState.Open && !streamCts.IsCancellationRequested)
                {
                    var frameStartMs = sw.Elapsed.TotalMilliseconds;
                    var frame = session.CaptureNextFrame(forceLiveLayer: forceLive);

                    if (frame is null)
                    {
                        await Task.Delay(500, streamCts.Token);
                        continue;
                    }

                    if (!string.Equals(lastSource, frame.Value.Source, StringComparison.Ordinal))
                    {
                        lastSource = frame.Value.Source;
                        var metaJson = JsonSerializer.SerializeToUtf8Bytes(new
                        {
                            type = "meta",
                            source = lastSource,
                            targetFps,
                        });
                        await ws.SendAsync(metaJson, WebSocketMessageType.Text, endOfMessage: true, streamCts.Token);
                    }

                    if (frame.Value.Changed && frame.Value.Payload.Count > 0)
                    {
                        // Wait for client ACK before pushing the next binary frame (backpressure)
                        var gotCredit = await frameCredit.WaitAsync(TimeSpan.FromSeconds(2), streamCts.Token);
                        if (!gotCredit) continue;

                        await ws.SendAsync(frame.Value.Payload, WebSocketMessageType.Binary, endOfMessage: true, streamCts.Token);
                    }

                    if (string.Equals(frame.Value.Source, "workerw-live", StringComparison.Ordinal))
                    {
                        var elapsedMs = sw.Elapsed.TotalMilliseconds - frameStartMs;
                        var remainMs = minFrameMs - elapsedMs;
                        if (remainMs >= 1.5)
                            await Task.Delay((int)Math.Floor(remainMs), streamCts.Token);
                    }
                    else
                    {
                        // Static wallpaper active: gently check for file changes or newly launched dynamic wallpaper
                        await Task.Delay(1000, streamCts.Token);
                    }
                }
            }
            catch (OperationCanceledException) { }
            catch (WebSocketException) { }

            streamCts.Cancel();
            if (ws.State == WebSocketState.CloseReceived)
            {
                try
                {
                    using var closeCts = new CancellationTokenSource(TimeSpan.FromMilliseconds(300));
                    await ws.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "closed", closeCts.Token);
                }
                catch { }
            }
            else if (ws.State == WebSocketState.Open)
            {
                try
                {
                    using var closeCts = new CancellationTokenSource(TimeSpan.FromMilliseconds(300));
                    await ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "closed", closeCts.Token);
                }
                catch { }
            }

            try { await recvTask; } catch { }
        }
        catch (OperationCanceledException) { }
        catch (WebSocketException) { }
        finally
        {
            DesktopWallpaperCapture.DecrementActiveStreams();
        }
    }

    private static IResult GetSettings(SettingsService settings) =>
        Results.Ok(settings.Settings);

    private static async Task<IResult> PutSettings(HttpContext context, SettingsService settings)
    {
        using var doc = await JsonDocument.ParseAsync(context.Request.Body);
        var json = doc.RootElement;

        var oldAutoStart = settings.Settings.AutoStartEnabled;
        settings.Update(json);

        if (json.TryGetProperty("autoStartEnabled", out var autoProp)
            || json.TryGetProperty("AutoStartEnabled", out autoProp))
        {
            var newAutoStart = autoProp.GetBoolean();
            if (newAutoStart != oldAutoStart)
                TrayApplicationContext.WriteRegistryAutoStart(newAutoStart);
        }

        return Results.Ok(settings.Settings);
    }

    private static IResult GetPaths(AppPaths appPaths)
    {
        var (regCfg, regData) = AppPaths.ReadRegistryValues();
        return Results.Ok(new
        {
            configDir = appPaths.ConfigDir,
            dataDir = appPaths.DataDir,
            registry = new { configDir = regCfg, dataDir = regData },
            message = I18nService._("admin.pathsChangeMessage")
        });
    }

    private static IResult PutPaths(PathInput input)
    {
        if (!string.IsNullOrWhiteSpace(input.ConfigDir))
        {
            try { Directory.CreateDirectory(input.ConfigDir); }
            catch (Exception ex) { return Results.BadRequest(new { error = I18nService._("admin.cannotCreateConfigDir", ex.Message) }); }
        }
        if (!string.IsNullOrWhiteSpace(input.DataDir))
        {
            try { Directory.CreateDirectory(input.DataDir); }
            catch (Exception ex) { return Results.BadRequest(new { error = I18nService._("admin.cannotCreateDataDir", ex.Message) }); }
        }

        AppPaths.WriteRegistry(
            string.IsNullOrWhiteSpace(input.ConfigDir) ? null : input.ConfigDir.Trim(),
            string.IsNullOrWhiteSpace(input.DataDir) ? null : input.DataDir.Trim());

        return Results.Ok(new
        {
            message = I18nService._("admin.pathsSaved"),
            configDir = input.ConfigDir,
            dataDir = input.DataDir
        });
    }

    private static async Task<IResult> GetDbStats(AppDbContext db)
    {
        var now = DateTime.UtcNow;

        var stats = await db.Database.SqlQuery<DbStatsRow>($"""
            SELECT
                (SELECT COUNT(*) FROM FocusChanges) AS FocusCount,
                (SELECT COUNT(*) FROM WindowSnapshots) AS WindowCount,
                (SELECT COUNT(*) FROM WindowSessions) AS SessionCount,
                (SELECT COUNT(*) FROM ProcessSnapshots) AS ProcessCount,
                (SELECT COUNT(*) FROM ProcessSessions) AS ProcessSessionCount,
                (SELECT COUNT(*) FROM MediaSessionRecords) AS MediaCount,
                (SELECT COUNT(*) FROM SystemEvents) AS SystemEventCount,
                (SELECT MIN(Timestamp) FROM FocusChanges) AS OldestRecord
        """).FirstAsync();

        return Results.Ok(new
        {
            focusChanges = stats.FocusCount,
            windowSnapshots = stats.WindowCount,
            windowSessions = stats.SessionCount,
            processSnapshots = stats.ProcessCount,
            processSessions = stats.ProcessSessionCount,
            mediaRecords = stats.MediaCount,
            systemEvents = stats.SystemEventCount,
            oldestRecord = stats.OldestRecord,
            newRecordsPerDay = Math.Round(
                stats.FocusCount / Math.Max(1, (now - (stats.OldestRecord ?? now)).TotalDays), 1)
        });
    }

    private static async Task<IResult> RunCleanup(
        int? days, bool? vacuum, AppDbContext db, SettingsService settings)
    {
        var retention = days ?? settings.Settings.DataRetentionDays;
        if (retention < 1)
            return Results.BadRequest(new { error = "Retention days must be at least 1." });

        DateTime cutoff;
        try { cutoff = DateTime.UtcNow.AddDays(-retention); }
        catch (ArgumentOutOfRangeException)
        {
            return Results.BadRequest(new { error = "Retention days are outside the supported range." });
        }

        await using var tx = await db.Database.BeginTransactionAsync();

        int deletedFocus, deletedWindows, deletedSessions, deletedProcesses,
            deletedProcSessions, deletedMedia, deletedSystemEvents;
        try
        {
            (deletedFocus, deletedSystemEvents) =
                await DeleteExpiredIntervalsAsync(db, cutoff);
            deletedWindows = await db.WindowSnapshots.Where(w => w.Timestamp < cutoff).ExecuteDeleteAsync();
            (deletedSessions, deletedProcSessions, deletedMedia) =
                await DeleteExpiredActivityAsync(db, cutoff);
            deletedProcesses = await db.ProcessSnapshots.Where(p => p.Timestamp < cutoff).ExecuteDeleteAsync();
            await db.TimeOffsetApplications
                .Where(j => j.MaxRowTimestamp < cutoff
                    && (j.RevertedAt != null
                        || db.TimeAnomalies.Any(a => a.Id == j.AnomalyId && a.DetectedAt < cutoff)
                        || !db.TimeAnomalies.Any(a => a.Id == j.AnomalyId)))
                .ExecuteDeleteAsync();
            await db.TimeAnomalies
                .Where(a => a.DetectedAt < cutoff
                    && !db.TimeOffsetApplications.Any(j => j.AnomalyId == a.Id))
                .ExecuteDeleteAsync();
            await tx.CommitAsync();
        }
        catch
        {
            await tx.RollbackAsync();
            throw;
        }

        await db.Database.ExecuteSqlRawAsync("PRAGMA optimize");

        JournalCompactionResult? journalCompaction = null;
        if (vacuum == true)
            journalCompaction = await ReclaimStorageAsync(db);

        return Results.Ok(new
        {
            retentionDays = retention,
            cutoff = cutoff,
            vacuumed = vacuum == true,
            compactedRepairJournals = journalCompaction?.CompactedRows ?? 0,
            repairJournalBytesSaved = journalCompaction?.BytesSaved ?? 0,
            deleted = new
            {
                focusChanges = deletedFocus,
                windowSnapshots = deletedWindows,
                windowSessions = deletedSessions,
                processSnapshots = deletedProcesses,
                processSessions = deletedProcSessions,
                mediaRecords = deletedMedia,
                systemEvents = deletedSystemEvents
            }
        });
    }

    public static async Task<(int FocusChanges, int SystemEvents)> DeleteExpiredIntervalsAsync(
        AppDbContext db, DateTime cutoff)
    {
        var focusChanges = await db.FocusChanges
            .Where(f => f.Timestamp < cutoff
                && (f.DurationSeconds <= 0 || f.Timestamp.AddSeconds(f.DurationSeconds) < cutoff))
            .ExecuteDeleteAsync();
        var systemEvents = await db.SystemEvents
            .Where(e => e.Timestamp < cutoff
                && (e.DurationSeconds <= 0 || e.Timestamp.AddSeconds(e.DurationSeconds) < cutoff))
            .ExecuteDeleteAsync();
        return (focusChanges, systemEvents);
    }

    public static async Task<(int Sessions, int ProcSessions, int Media)> DeleteExpiredActivityAsync(
        AppDbContext db, DateTime cutoff)
    {
        var sessions = await db.WindowSessions
            .Where(w => w.OpenTime < cutoff && w.CloseTime != null && w.CloseTime < cutoff)
            .ExecuteDeleteAsync();
        var procSessions = await db.ProcessSessions
            .Where(p => p.StartTime < cutoff && p.EndTime != null && p.EndTime < cutoff)
            .ExecuteDeleteAsync();
        var media = await db.MediaSessionRecords
            .Where(m => m.StartTime < cutoff && m.EndTime != null && m.EndTime < cutoff)
            .ExecuteDeleteAsync();
        return (sessions, procSessions, media);
    }

    private static async Task<IResult> RunReset(bool? confirm, AppDbContext db)
    {
        if (confirm != true)
            return Results.BadRequest(new { error = "Set ?confirm=true to delete all data. This cannot be undone." });

        var deleted = await DeleteAllUserRowsAsync(db);

        await db.Database.ExecuteSqlRawAsync("VACUUM");

        return Results.Ok(new
        {
            message = "All data deleted. Database schema preserved.",
            deleted
        });
    }

    /// <summary>
    /// 全量重置核心:事务内删除全部用户表数据。不清 sqlite_sequence——保留自增计数,
    /// 防止重置后新行复用旧 Id(tracker 内存缓存的陈旧 DbId 会误更新到新行)。
    /// </summary>
    public static async Task<Dictionary<string, int>> DeleteAllUserRowsAsync(AppDbContext db)
    {
        var tables = await db.Database.SqlQuery<string>($"""
            SELECT name AS Value FROM sqlite_master
            WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
        """).ToListAsync();

        var deleted = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        await using var tx = await db.Database.BeginTransactionAsync();
        foreach (var table in tables)
        {
            // Names come from sqlite_master and are quoted as SQLite identifiers.
            var quoted = QuoteSqliteIdentifier(table);
#pragma warning disable EF1003
            deleted[table] = await db.Database.ExecuteSqlRawAsync("DELETE FROM " + quoted);
#pragma warning restore EF1003
        }
        await tx.CommitAsync();
        return deleted;
    }

    private static async Task<IResult> RunVacuum(AppDbContext db)
    {
        var compacted = await ReclaimStorageAsync(db);
        return Results.Ok(new
        {
            message = "Database optimization complete.",
            compactedRepairJournals = compacted.CompactedRows,
            repairJournalBytesSaved = compacted.BytesSaved
        });
    }

    private static async Task<JournalCompactionResult> ReclaimStorageAsync(AppDbContext db)
    {
        var compacted = await TimeOffsetJournalCodec.CompactLegacyAsync(db);
        db.Database.SetCommandTimeout(TimeSpan.FromMinutes(30));
        await SqliteMaintenance.TryTruncateWalAsync(db);
        await db.Database.ExecuteSqlRawAsync("VACUUM");
        await SqliteMaintenance.TryTruncateWalAsync(db);
        return compacted;
    }

    private static string QuoteSqliteIdentifier(string value) =>
        "\"" + value.Replace("\"", "\"\"") + "\"";
}

internal sealed record PathInput(string? ConfigDir, string? DataDir);

internal sealed class DbStatsRow
{
    public int FocusCount { get; set; }
    public int WindowCount { get; set; }
    public int SessionCount { get; set; }
    public int ProcessCount { get; set; }
    public int ProcessSessionCount { get; set; }
    public int MediaCount { get; set; }
    public int SystemEventCount { get; set; }
    public DateTime? OldestRecord { get; set; }
}
