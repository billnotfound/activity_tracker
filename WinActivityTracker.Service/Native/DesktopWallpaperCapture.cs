using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace WinActivityTracker.Service.Native;

/// <summary>
/// Captures the user's actual Windows desktop wallpaper.
/// Prefers capturing the live WorkerW / Progman wallpaper layer when a dynamic
/// wallpaper host (e.g. Wallpaper Engine, Lively Wallpaper, Sucrose) is active,
/// and falls back to the static Windows wallpaper file (SPI_GETDESKWALLPAPER /
/// TranscodedWallpaper) when no dynamic wallpaper window is present or capture
/// yields an empty frame.
/// </summary>
public static class DesktopWallpaperCapture
{
    private const uint SPI_GETDESKWALLPAPER = 0x0073;
    private const uint PW_RENDERFULLCONTENT = 0x00000002;
    private const int MAX_CAPTURE_EDGE = 2560;
    private const long MAX_STATIC_FILE_BYTES = 32L * 1024 * 1024;

    private static int _activeStreamCount;
    public static int ActiveStreamCount => Volatile.Read(ref _activeStreamCount);

    internal static int IncrementActiveStreams() => Interlocked.Increment(ref _activeStreamCount);
    internal static int DecrementActiveStreams() => Interlocked.Decrement(ref _activeStreamCount);

    private static readonly ImageCodecInfo? JpegCodec = ImageCodecInfo.GetImageEncoders()
        .FirstOrDefault(c => c.FormatID == ImageFormat.Jpeg.Guid);

    public sealed record CapturedWallpaper(
        byte[] Bytes,
        string ContentType,
        string Source,
        string ETag,
        bool NotModified = false);

    public static CapturedWallpaper? Capture(
        bool forceLiveLayer = false,
        int maxEdge = MAX_CAPTURE_EDGE,
        long jpegQuality = 90L,
        string? ifNoneMatch = null)
    {
        var clampedMaxEdge = Math.Clamp(maxEdge, 640, MAX_CAPTURE_EDGE);
        var clampedQuality = Math.Clamp(jpegQuality, 55L, 95L);

        // 1. If a dynamic wallpaper engine is attached to the desktop WorkerW/Progman layer,
        //    capture that live wallpaper frame directly (without desktop icons or foreground windows).
        try
        {
            var liveTargets = FindDynamicWallpaperTargets(includeStaticWorkerW: forceLiveLayer);
            foreach (var hwnd in liveTargets)
            {
                var liveBytes = TryCaptureWindowAsJpeg(hwnd, clampedMaxEdge, clampedQuality);
                if (liveBytes is { Length: > 0 })
                {
                    var etag = ComputeBytesETag("live", liveBytes);
                    if (ETagMatches(ifNoneMatch, etag))
                        return new CapturedWallpaper(Array.Empty<byte>(), "image/jpeg", "workerw-live", etag, NotModified: true);
                    return new CapturedWallpaper(liveBytes, "image/jpeg", "workerw-live", etag);
                }
            }
        }
        catch
        {
            // Fall through safely to the static Windows wallpaper file.
        }

        // 2. Fallback: read the configured Windows static wallpaper file at native resolution.
        var staticPath = ResolveStaticWallpaperPath();
        if (!string.IsNullOrWhiteSpace(staticPath) && File.Exists(staticPath))
        {
            try
            {
                var info = new FileInfo(staticPath);
                if (info.Length > 0 && info.Length <= MAX_STATIC_FILE_BYTES)
                {
                    var etag = $"\"static-{info.Length:x}-{info.LastWriteTimeUtc.Ticks:x}\"";
                    if (ETagMatches(ifNoneMatch, etag))
                        return new CapturedWallpaper(Array.Empty<byte>(), "image/jpeg", "static-file", etag, NotModified: true);

                    var bytes = File.ReadAllBytes(staticPath);
                    var contentType = DetectImageMimeType(bytes, staticPath);
                    return new CapturedWallpaper(bytes, contentType, "static-file", etag);
                }
            }
            catch
            {
                // Ignore read failure and return null.
            }
        }

        return null;
    }

    internal static string ComputeBytesETag(string prefix, byte[] bytes)
    {
        Span<byte> hash = stackalloc byte[32];
        SHA256.HashData(bytes, hash);
        return $"\"{prefix}-{Convert.ToHexString(hash[..8]).ToLowerInvariant()}\"";
    }

    internal static bool ETagMatches(string? headerValue, string etag)
    {
        if (string.IsNullOrWhiteSpace(headerValue)) return false;
        var trimmed = headerValue.Trim();
        return string.Equals(trimmed, etag, StringComparison.Ordinal)
            || string.Equals(trimmed, $"W/{etag}", StringComparison.Ordinal);
    }

    /// <summary>
    /// Locates candidate HWNDs hosting a dynamic desktop wallpaper (read-only;
    /// never sends 0x052C or mutates Explorer's window hierarchy).
    /// Supports both Windows 10 / 11 classic WorkerW sibling trees and
    /// Windows 11 24H2+ unified Progman child WorkerW trees.
    /// </summary>
    private static List<IntPtr> FindDynamicWallpaperTargets(bool includeStaticWorkerW)
    {
        var targets = new List<IntPtr>();
        var seen = new HashSet<IntPtr>();

        void AddTarget(IntPtr h)
        {
            if (h != IntPtr.Zero && seen.Add(h))
                targets.Add(h);
        }

        var progman = FindWindowW("Progman", null);
        IntPtr defViewHost = IntPtr.Zero;
        IntPtr workerWBehindIcons = IntPtr.Zero;

        if (progman != IntPtr.Zero)
        {
            var defViewInProgman = FindWindowExW(progman, IntPtr.Zero, "SHELLDLL_DefView", null);
            if (defViewInProgman != IntPtr.Zero)
            {
                defViewHost = progman;
                // Windows 11 24H2+: WorkerW and/or dynamic wallpaper renderers live as children of Progman.
                var progmanChildren = GetDirectChildWindows(progman);
                foreach (var child in progmanChildren)
                {
                    if (child == defViewInProgman || !IsWindowVisible(child)) continue;
                    var cls = GetWindowClassName(child);
                    if (string.Equals(cls, "WorkerW", StringComparison.OrdinalIgnoreCase))
                    {
                        workerWBehindIcons = child;
                        CollectVisibleLargeChildren(child, AddTarget);
                    }
                    else if (IsLargeWindow(child))
                    {
                        AddTarget(child);
                    }
                }
            }
        }

        // Windows 10 / 11 (< 24H2) & third-party wallpaper hosts using top-level WorkerW windows
        var topLevelWorkerWs = new List<IntPtr>();
        EnumWindows((hwnd, _) =>
        {
            var cls = GetWindowClassName(hwnd);
            if (string.Equals(cls, "WorkerW", StringComparison.OrdinalIgnoreCase))
            {
                topLevelWorkerWs.Add(hwnd);
                if (defViewHost == IntPtr.Zero
                    && FindWindowExW(hwnd, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero)
                {
                    defViewHost = hwnd;
                }
            }
            return true;
        }, IntPtr.Zero);

        if (defViewHost != IntPtr.Zero && defViewHost != progman)
        {
            var siblingWorkerW = FindWindowExW(IntPtr.Zero, defViewHost, "WorkerW", null);
            if (siblingWorkerW != IntPtr.Zero)
            {
                workerWBehindIcons = siblingWorkerW;
                CollectVisibleLargeChildren(siblingWorkerW, AddTarget);
            }
        }

        // Scan any remaining top-level WorkerW windows (excluding the one hosting desktop icons)
        // that contain visible full-screen render children (e.g. Wallpaper Engine / Lively / MPV).
        foreach (var w in topLevelWorkerWs)
        {
            if (w == defViewHost) continue;
            if (FindWindowExW(w, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero) continue;
            if (!IsWindowVisible(w)) continue;
            var before = targets.Count;
            CollectVisibleLargeChildren(w, AddTarget);
            if (targets.Count > before && workerWBehindIcons == IntPtr.Zero)
                workerWBehindIcons = w;
        }

        // If a dynamic wallpaper child exists, also append its host WorkerW as a secondary capture target
        // in case the child itself uses DComp/parent redirection and PrintWindow succeeds on the parent WorkerW.
        if (targets.Count > 0 && workerWBehindIcons != IntPtr.Zero)
        {
            AddTarget(workerWBehindIcons);
        }
        else if (includeStaticWorkerW && workerWBehindIcons != IntPtr.Zero && IsWindowVisible(workerWBehindIcons))
        {
            AddTarget(workerWBehindIcons);
        }

        return targets;
    }

    private static void CollectVisibleLargeChildren(IntPtr parent, Action<IntPtr> addTarget)
    {
        foreach (var child in GetDirectChildWindows(parent))
        {
            if (!IsWindowVisible(child)) continue;
            var cls = GetWindowClassName(child);
            if (string.Equals(cls, "SHELLDLL_DefView", StringComparison.OrdinalIgnoreCase)) continue;
            if (IsLargeWindow(child))
                addTarget(child);
        }
    }

    private static List<IntPtr> GetDirectChildWindows(IntPtr parent)
    {
        var list = new List<IntPtr>();
        IntPtr child = IntPtr.Zero;
        for (int i = 0; i < 64; i++)
        {
            child = FindWindowExW(parent, child, null, null);
            if (child == IntPtr.Zero) break;
            list.Add(child);
        }
        return list;
    }

    private static bool IsLargeWindow(IntPtr hwnd)
    {
        if (!GetWindowRect(hwnd, out var rect)) return false;
        var w = rect.Right - rect.Left;
        var h = rect.Bottom - rect.Top;
        return w >= 200 && h >= 200;
    }

    private static byte[]? TryCaptureWindowAsJpeg(IntPtr hwnd, int maxEdge = MAX_CAPTURE_EDGE, long jpegQuality = 90L)
    {
        if (!GetWindowRect(hwnd, out var rect)) return null;
        int width = rect.Right - rect.Left;
        int height = rect.Bottom - rect.Top;
        if (width < 64 || height < 64 || width > 16384 || height > 16384)
            return null;

        using var rawBitmap = new Bitmap(width, height, PixelFormat.Format32bppArgb);
        bool captured;
        using (var graphics = Graphics.FromImage(rawBitmap))
        {
            graphics.Clear(Color.Black);
            IntPtr hdc = graphics.GetHdc();
            try
            {
                captured = PrintWindow(hwnd, hdc, PW_RENDERFULLCONTENT);
                if (!captured)
                    captured = PrintWindow(hwnd, hdc, 0);
            }
            finally
            {
                graphics.ReleaseHdc(hdc);
            }
        }

        if (!captured || !HasCapturedImageContent(rawBitmap))
            return null;

        // Crop to the primary monitor region when a multi-monitor virtual desktop WorkerW is captured,
        // so single-screen browsers receive the exact primary monitor wallpaper without distortion.
        Bitmap working = rawBitmap;
        Bitmap? cropped = null;
        Bitmap? resized = null;
        try
        {
            int primaryW = GetSystemMetrics(0 /* SM_CXSCREEN */);
            int primaryH = GetSystemMetrics(1 /* SM_CYSCREEN */);
            if (primaryW >= 320 && primaryH >= 240 && (width > primaryW + 32 || height > primaryH + 32))
            {
                int cropX = Math.Clamp(-rect.Left, 0, Math.Max(0, width - primaryW));
                int cropY = Math.Clamp(-rect.Top, 0, Math.Max(0, height - primaryH));
                int cropW = Math.Min(primaryW, width - cropX);
                int cropH = Math.Min(primaryH, height - cropY);
                if (cropW >= 320 && cropH >= 240)
                {
                    cropped = rawBitmap.Clone(new Rectangle(cropX, cropY, cropW, cropH), PixelFormat.Format32bppArgb);
                    if (HasCapturedImageContent(cropped))
                        working = cropped;
                }
            }

            if (working.Width > maxEdge || working.Height > maxEdge)
            {
                double scale = Math.Min((double)maxEdge / working.Width, (double)maxEdge / working.Height);
                int dstW = Math.Max(64, (int)Math.Round(working.Width * scale));
                int dstH = Math.Max(64, (int)Math.Round(working.Height * scale));
                resized = new Bitmap(dstW, dstH, PixelFormat.Format24bppRgb);
                using var g = Graphics.FromImage(resized);
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.CompositingQuality = CompositingQuality.HighQuality;
                g.DrawImage(working, 0, 0, dstW, dstH);
                working = resized;
            }

            return EncodeJpeg(working, jpegQuality);
        }
        finally
        {
            resized?.Dispose();
            cropped?.Dispose();
        }
    }

    internal static bool HasCapturedImageContent(Bitmap bitmap)
    {
        if (bitmap.Width < 16 || bitmap.Height < 16) return false;
        var rect = new Rectangle(0, 0, bitmap.Width, bitmap.Height);
        var data = bitmap.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        try
        {
            int stride = Math.Abs(data.Stride);
            int rows = bitmap.Height;
            int cols = bitmap.Width;
            const int samples = 16;
            int nonBlack = 0;

            for (int sy = 0; sy < samples; sy++)
            {
                int y = (int)((sy + 0.5) * rows / samples);
                IntPtr rowPtr = IntPtr.Add(data.Scan0, y * stride);
                for (int sx = 0; sx < samples; sx++)
                {
                    int x = (int)((sx + 0.5) * cols / samples);
                    int offset = x * 4;
                    byte b = Marshal.ReadByte(rowPtr, offset);
                    byte g = Marshal.ReadByte(rowPtr, offset + 1);
                    byte r = Marshal.ReadByte(rowPtr, offset + 2);
                    if (r > 3 || g > 3 || b > 3)
                    {
                        nonBlack++;
                        if (nonBlack >= 4) return true;
                    }
                }
            }
            return false;
        }
        finally
        {
            bitmap.UnlockBits(data);
        }
    }

    private static byte[] EncodeJpeg(Bitmap bitmap, long quality)
    {
        using var ms = new MemoryStream();
        var codec = JpegCodec;
        if (codec is not null)
        {
            using var encParams = new EncoderParameters(1);
            encParams.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, quality);
            bitmap.Save(ms, codec, encParams);
        }
        else
        {
            bitmap.Save(ms, ImageFormat.Jpeg);
        }
        return ms.ToArray();
    }

    internal static string? ResolveStaticWallpaperPath()
    {
        try
        {
            var buffer = new char[260];
            if (SystemParametersInfoW(SPI_GETDESKWALLPAPER, (uint)buffer.Length, buffer, 0))
            {
                var end = Array.IndexOf(buffer, '\0');
                var candidate = new string(buffer, 0, end >= 0 ? end : buffer.Length).Trim();
                if (!string.IsNullOrWhiteSpace(candidate) && File.Exists(candidate))
                    return candidate;
            }
        }
        catch { }

        try
        {
            var appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            var transcoded = Path.Combine(appData, "Microsoft", "Windows", "Themes", "TranscodedWallpaper");
            if (File.Exists(transcoded)) return transcoded;
        }
        catch { }

        return null;
    }

    internal static string DetectImageMimeType(byte[] data, string path)
    {
        if (data.Length >= 8 && data[0] == 0x89 && data[1] == 0x50 && data[2] == 0x4E && data[3] == 0x47)
            return "image/png";
        if (data.Length >= 3 && data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF)
            return "image/jpeg";
        if (data.Length >= 12 && data[0] == 0x52 && data[1] == 0x49 && data[2] == 0x46 && data[3] == 0x46
            && data[8] == 0x57 && data[9] == 0x45 && data[10] == 0x42 && data[11] == 0x50)
            return "image/webp";
        if (data.Length >= 2 && data[0] == 0x42 && data[1] == 0x4D)
            return "image/bmp";
        var ext = Path.GetExtension(path).ToLowerInvariant();
        return ext switch
        {
            ".png" => "image/png",
            ".webp" => "image/webp",
            ".bmp" => "image/bmp",
            _ => "image/jpeg"
        };
    }

    private static string GetWindowClassName(IntPtr hwnd)
    {
        var sb = new StringBuilder(64);
        int len = GetClassNameW(hwnd, sb, sb.Capacity);
        return len > 0 ? sb.ToString(0, len) : string.Empty;
    }

    private delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool SystemParametersInfoW(uint uiAction, uint uiParam, [Out] char[] pvParam, uint fWinIni);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr FindWindowW(string? lpClassName, string? lpWindowName);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr FindWindowExW(IntPtr hwndParent, IntPtr hwndChildAfter, string? lpszClass, string? lpszWindow);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassNameW(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool PrintWindow(IntPtr hwnd, IntPtr hdcBlt, uint nFlags);

    [DllImport("user32.dll")]
    private static extern bool IsWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern int GetSystemMetrics(int nIndex);

    /// <summary>
    /// Reusable, low-allocation desktop wallpaper frame capturer tuned for 30–60 FPS
    /// localhost WebSocket streaming. Reuses GDI Bitmaps, Graphics, MemoryStream, and
    /// JPEG EncoderParameters across frames so GC pressure stays near zero.
    /// </summary>
    public sealed class LiveStreamSession : IDisposable
    {
        private readonly int _maxEdge;
        private readonly EncoderParameters? _encoderParams;
        private readonly MemoryStream _encodeBuffer = new(96 * 1024);

        private IntPtr _cachedLiveHwnd = IntPtr.Zero;
        private long _lastDiscoveryTickMs;
        private bool _verifiedHwndContent;
        private int _framesSinceVerify;

        private Bitmap? _rawBitmap;
        private Bitmap? _scaledBitmap;
        private Graphics? _scaledGraphics;
        private string _lastStaticETag = string.Empty;
        private bool _disposed;

        public readonly record struct FrameResult(
            ArraySegment<byte> Payload,
            string ContentType,
            string Source,
            bool Changed);

        public LiveStreamSession(int maxEdge = 1280, long jpegQuality = 72L)
        {
            _maxEdge = Math.Clamp(maxEdge, 480, MAX_CAPTURE_EDGE);
            var quality = Math.Clamp(jpegQuality, 50L, 95L);
            if (JpegCodec is not null)
            {
                _encoderParams = new EncoderParameters(1);
                _encoderParams.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, quality);
            }
        }

        public FrameResult? CaptureNextFrame(bool forceLiveLayer = false)
        {
            ObjectDisposedException.ThrowIf(_disposed, this);

            var nowMs = Environment.TickCount64;
            var hwnd = ResolveOrRefreshLiveHwnd(nowMs, forceLiveLayer);

            if (hwnd != IntPtr.Zero)
            {
                var segment = CaptureHwndReused(hwnd);
                if (segment.Count > 0)
                {
                    _lastStaticETag = string.Empty;
                    return new FrameResult(segment, "image/jpeg", "workerw-live", Changed: true);
                }

                _cachedLiveHwnd = IntPtr.Zero;
                _verifiedHwndContent = false;
                _lastDiscoveryTickMs = 0;
            }

            var staticPath = ResolveStaticWallpaperPath();
            if (!string.IsNullOrWhiteSpace(staticPath) && File.Exists(staticPath))
            {
                try
                {
                    var info = new FileInfo(staticPath);
                    if (info.Length > 0 && info.Length <= MAX_STATIC_FILE_BYTES)
                    {
                        var etag = $"\"static-{info.Length:x}-{info.LastWriteTimeUtc.Ticks:x}\"";
                        if (string.Equals(_lastStaticETag, etag, StringComparison.Ordinal))
                            return new FrameResult(ArraySegment<byte>.Empty, "image/jpeg", "static-file", Changed: false);

                        var bytes = File.ReadAllBytes(staticPath);
                        var contentType = DetectImageMimeType(bytes, staticPath);
                        _lastStaticETag = etag;
                        return new FrameResult(new ArraySegment<byte>(bytes), contentType, "static-file", Changed: true);
                    }
                }
                catch { }
            }

            return null;
        }

        private IntPtr ResolveOrRefreshLiveHwnd(long nowMs, bool forceLiveLayer)
        {
            if (_cachedLiveHwnd != IntPtr.Zero
                && IsWindow(_cachedLiveHwnd)
                && IsWindowVisible(_cachedLiveHwnd)
                && (nowMs - _lastDiscoveryTickMs) < 2500)
            {
                return _cachedLiveHwnd;
            }

            if (_cachedLiveHwnd == IntPtr.Zero && _lastDiscoveryTickMs != 0 && (nowMs - _lastDiscoveryTickMs) < 1200)
                return IntPtr.Zero;

            _lastDiscoveryTickMs = nowMs;
            var targets = FindDynamicWallpaperTargets(includeStaticWorkerW: forceLiveLayer);
            if (targets.Count == 0)
            {
                _cachedLiveHwnd = IntPtr.Zero;
                _verifiedHwndContent = false;
                return IntPtr.Zero;
            }

            if (_cachedLiveHwnd != IntPtr.Zero && targets.Contains(_cachedLiveHwnd))
                return _cachedLiveHwnd;

            foreach (var candidate in targets)
            {
                var probe = CaptureHwndReused(candidate, forceContentVerify: true);
                if (probe.Count > 0)
                {
                    _cachedLiveHwnd = candidate;
                    _verifiedHwndContent = true;
                    _framesSinceVerify = 0;
                    return candidate;
                }
            }

            _cachedLiveHwnd = IntPtr.Zero;
            _verifiedHwndContent = false;
            return IntPtr.Zero;
        }

        private ArraySegment<byte> CaptureHwndReused(IntPtr hwnd, bool forceContentVerify = false)
        {
            if (!GetWindowRect(hwnd, out var rect)) return ArraySegment<byte>.Empty;
            int width = rect.Right - rect.Left;
            int height = rect.Bottom - rect.Top;
            if (width < 64 || height < 64 || width > 16384 || height > 16384)
                return ArraySegment<byte>.Empty;

            if (_rawBitmap is null || _rawBitmap.Width != width || _rawBitmap.Height != height)
            {
                _rawBitmap?.Dispose();
                _rawBitmap = new Bitmap(width, height, PixelFormat.Format32bppPArgb);
            }

            bool captured;
            using (var rawG = Graphics.FromImage(_rawBitmap))
            {
                IntPtr hdc = rawG.GetHdc();
                try
                {
                    captured = PrintWindow(hwnd, hdc, PW_RENDERFULLCONTENT);
                    if (!captured)
                        captured = PrintWindow(hwnd, hdc, 0);
                }
                finally
                {
                    rawG.ReleaseHdc(hdc);
                }
            }

            if (!captured) return ArraySegment<byte>.Empty;

            if (forceContentVerify || !_verifiedHwndContent || (++_framesSinceVerify >= 90))
            {
                _framesSinceVerify = 0;
                if (!HasCapturedImageContent(_rawBitmap))
                    return ArraySegment<byte>.Empty;
                _verifiedHwndContent = true;
            }

            int srcX = 0, srcY = 0, srcW = width, srcH = height;
            int primaryW = GetSystemMetrics(0 /* SM_CXSCREEN */);
            int primaryH = GetSystemMetrics(1 /* SM_CYSCREEN */);
            if (primaryW >= 320 && primaryH >= 240 && (width > primaryW + 32 || height > primaryH + 32))
            {
                int cropX = Math.Clamp(-rect.Left, 0, Math.Max(0, width - primaryW));
                int cropY = Math.Clamp(-rect.Top, 0, Math.Max(0, height - primaryH));
                int cropW = Math.Min(primaryW, width - cropX);
                int cropH = Math.Min(primaryH, height - cropY);
                if (cropW >= 320 && cropH >= 240)
                {
                    srcX = cropX;
                    srcY = cropY;
                    srcW = cropW;
                    srcH = cropH;
                }
            }

            int dstW = srcW;
            int dstH = srcH;
            if (dstW > _maxEdge || dstH > _maxEdge)
            {
                double scale = Math.Min((double)_maxEdge / dstW, (double)_maxEdge / dstH);
                dstW = Math.Max(64, (int)Math.Round(dstW * scale));
                dstH = Math.Max(64, (int)Math.Round(dstH * scale));
            }

            Bitmap toEncode;
            if (srcX == 0 && srcY == 0 && srcW == width && srcH == height && dstW == width && dstH == height)
            {
                toEncode = _rawBitmap;
            }
            else
            {
                if (_scaledBitmap is null || _scaledBitmap.Width != dstW || _scaledBitmap.Height != dstH)
                {
                    _scaledGraphics?.Dispose();
                    _scaledBitmap?.Dispose();
                    _scaledBitmap = new Bitmap(dstW, dstH, PixelFormat.Format24bppRgb);
                    _scaledGraphics = Graphics.FromImage(_scaledBitmap);
                    _scaledGraphics.CompositingMode = CompositingMode.SourceCopy;
                    _scaledGraphics.CompositingQuality = CompositingQuality.HighSpeed;
                    _scaledGraphics.InterpolationMode = InterpolationMode.Bilinear;
                    _scaledGraphics.PixelOffsetMode = PixelOffsetMode.HighSpeed;
                    _scaledGraphics.SmoothingMode = SmoothingMode.None;
                }

                _scaledGraphics!.DrawImage(
                    _rawBitmap,
                    new Rectangle(0, 0, dstW, dstH),
                    srcX, srcY, srcW, srcH,
                    GraphicsUnit.Pixel);
                toEncode = _scaledBitmap;
            }

            _encodeBuffer.SetLength(0);
            if (JpegCodec is not null && _encoderParams is not null)
                toEncode.Save(_encodeBuffer, JpegCodec, _encoderParams);
            else
                toEncode.Save(_encodeBuffer, ImageFormat.Jpeg);

            return _encodeBuffer.TryGetBuffer(out var seg)
                ? seg
                : new ArraySegment<byte>(_encodeBuffer.ToArray());
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            _scaledGraphics?.Dispose();
            _scaledBitmap?.Dispose();
            _rawBitmap?.Dispose();
            _encoderParams?.Dispose();
            _encodeBuffer.Dispose();
        }
    }
}
