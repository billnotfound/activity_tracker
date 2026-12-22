using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace WinActivityTracker.Service;

/// <summary>
/// Checks GitHub Releases for newer builds using the embedded publish-time
/// <see cref="AppVersionInfo.GitCommit"/> stamp, and downloads/launches the
/// matching NSIS installer on explicit user confirmation.
/// </summary>
public sealed partial class AppUpdateService : IDisposable
{
    public const string DefaultOwner = "billnotfound";
    public const string DefaultRepo = "activity_tracker";

    private static readonly TimeSpan CacheDuration = TimeSpan.FromMinutes(30);
    private const long MaxInstallerBytes = 128L * 1024 * 1024;
    private static readonly string[] AllowedDownloadHosts =
    [
        "github.com",
        "objects.githubusercontent.com",
        "release-assets.githubusercontent.com",
        "github-releases.githubusercontent.com"
    ];

    private readonly string _owner;
    private readonly string _repo;
    private readonly Func<AppVersionInfo> _versionProvider;
    private readonly Func<string> _ridProvider;
    private readonly Func<bool> _selfContainedProvider;
    private readonly Func<string, string, bool> _installerLauncher;
    private readonly string _downloadDirectory;
    private readonly HttpClient _http;
    private readonly bool _ownsHttp;
    private readonly SemaphoreSlim _checkGate = new(1, 1);
    private readonly object _stateLock = new();

    private UpdateCheckResult? _cachedCheck;
    private DateTimeOffset _cachedAt;
    private UpdateApplyStatus _applyStatus = UpdateApplyStatus.Idle;
    private bool _applyInFlight;

    public AppUpdateService()
        : this(
            DefaultOwner,
            DefaultRepo,
            () => AppVersionInfo.Current,
            DetectRuntimeIdentifier,
            DetectSelfContained,
            LaunchInstallerProcess,
            Path.Combine(Path.GetTempPath(), "WinActivityTracker-Update"),
            CreateDefaultHttpClient(),
            ownsHttp: true)
    {
    }

    internal AppUpdateService(
        string owner,
        string repo,
        Func<AppVersionInfo> versionProvider,
        Func<string> ridProvider,
        Func<bool> selfContainedProvider,
        Func<string, string, bool> installerLauncher,
        string downloadDirectory,
        HttpClient httpClient,
        bool ownsHttp = false)
    {
        _owner = owner;
        _repo = repo;
        _versionProvider = versionProvider;
        _ridProvider = ridProvider;
        _selfContainedProvider = selfContainedProvider;
        _installerLauncher = installerLauncher;
        _downloadDirectory = downloadDirectory;
        _http = httpClient;
        _ownsHttp = ownsHttp;
    }

    public static string DetectRuntimeIdentifier() => RuntimeInformation.ProcessArchitecture switch
    {
        Architecture.Arm64 => "win-arm64",
        Architecture.X86 => "win-x86",
        _ => "win-x64"
    };

    public static bool DetectSelfContained()
    {
        try
        {
            return File.Exists(Path.Combine(AppContext.BaseDirectory, "coreclr.dll"));
        }
        catch
        {
            return false;
        }
    }

    private static HttpClient CreateDefaultHttpClient()
    {
        var handler = new SocketsHttpHandler
        {
            AllowAutoRedirect = false,
            PooledConnectionLifetime = TimeSpan.FromMinutes(5)
        };
        var client = new HttpClient(handler, disposeHandler: true)
        {
            Timeout = TimeSpan.FromSeconds(20)
        };
        client.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("taskmonitor114", AppVersionInfo.Current.Version));
        client.DefaultRequestHeaders.Accept.Add(new MediaTypeWithQualityHeaderValue("application/vnd.github+json"));
        return client;
    }

    private static bool LaunchInstallerProcess(string exePath, string arguments)
    {
        var psi = new ProcessStartInfo
        {
            FileName = exePath,
            Arguments = arguments,
            UseShellExecute = true,
            WorkingDirectory = Path.GetDirectoryName(exePath) ?? Path.GetTempPath()
        };
        using var proc = Process.Start(psi);
        return proc != null;
    }

    public UpdateApplyStatus GetApplyStatus()
    {
        lock (_stateLock) return _applyStatus;
    }

    private void SetApplyStatus(UpdateApplyStatus status)
    {
        lock (_stateLock) _applyStatus = status;
    }

    public async Task<UpdateCheckResult> CheckForUpdateAsync(bool force = false, CancellationToken ct = default)
    {
        if (!force && _cachedCheck is { } hit && DateTimeOffset.UtcNow - _cachedAt < CacheDuration)
            return hit;

        await _checkGate.WaitAsync(ct);
        try
        {
            if (!force && _cachedCheck is { } secondHit && DateTimeOffset.UtcNow - _cachedAt < CacheDuration)
                return secondHit;

            var current = BuildCurrentInfo();
            var result = await FetchAndEvaluateAsync(current, ct);
            if (result.Status != "unavailable")
            {
                _cachedCheck = result;
                _cachedAt = DateTimeOffset.UtcNow;
            }
            return result;
        }
        finally
        {
            _checkGate.Release();
        }
    }

    private UpdateCurrentInfo BuildCurrentInfo()
    {
        var info = _versionProvider();
        return new UpdateCurrentInfo(
            info.Version,
            info.InformationalVersion,
            info.GitCommit,
            info.Dirty,
            _ridProvider(),
            _selfContainedProvider());
    }

    private async Task<UpdateCheckResult> FetchAndEvaluateAsync(UpdateCurrentInfo current, CancellationToken ct)
    {
        var checkedAt = DateTimeOffset.UtcNow;
        try
        {
            var releasesUrl = $"https://api.github.com/repos/{_owner}/{_repo}/releases?per_page=10";
            using var resp = await SendGetAsync(releasesUrl, ct);
            if (resp.StatusCode is HttpStatusCode.Forbidden or HttpStatusCode.TooManyRequests)
            {
                return Unavailable(current, checkedAt, "rateLimited", "GitHub API rate limit reached.");
            }
            if (!resp.IsSuccessStatusCode)
            {
                return Unavailable(current, checkedAt, "httpError", $"HTTP {(int)resp.StatusCode}");
            }

            await using var stream = await resp.Content.ReadAsStreamAsync(ct);
            using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
            var release = SelectBestRelease(doc.RootElement);
            if (release is null)
            {
                return Unavailable(current, checkedAt, "noReleases", "No published releases found.");
            }

            var releaseCommit = await ResolveReleaseCommitAsync(release, ct);
            var asset = SelectBestAsset(release.Assets, current.Rid, current.SelfContained);
            var downloadUrl = asset != null && IsAllowedDownloadUrl(asset.DownloadUrl, _owner, _repo)
                ? asset.DownloadUrl
                : null;

            CommitCompareResult? compare = null;
            if (!string.IsNullOrWhiteSpace(current.GitCommit)
                && !string.IsNullOrWhiteSpace(releaseCommit)
                && !IsSameCommit(current.GitCommit, releaseCommit))
            {
                compare = await CompareCommitsAsync(current.GitCommit, releaseCommit, ct);
            }

            var classification = ClassifyUpdate(current, release.TagName, releaseCommit, compare);
            var shortCommit = ShortCommit(releaseCommit);
            var latest = new UpdateReleaseInfo(
                release.TagName,
                string.IsNullOrWhiteSpace(release.Name) ? release.TagName : release.Name,
                shortCommit,
                release.PublishedAt,
                release.Prerelease,
                release.HtmlUrl,
                TruncateNotes(release.Body),
                asset?.Name,
                asset?.Size ?? 0,
                downloadUrl);

            return new UpdateCheckResult(
                classification.Status,
                classification.Reason,
                classification.AheadBy,
                classification.BehindBy,
                current,
                latest,
                checkedAt,
                ErrorCode: null,
                Error: null);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            return Unavailable(current, checkedAt, "networkError", ex.Message);
        }
    }

    private static UpdateCheckResult Unavailable(
        UpdateCurrentInfo current, DateTimeOffset checkedAt, string code, string message) =>
        new("unavailable", code, 0, 0, current, null, checkedAt, code, message);

    private async Task<HttpResponseMessage> SendGetAsync(string url, CancellationToken ct)
    {
        using var req = new HttpRequestMessage(HttpMethod.Get, url);
        return await _http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
    }

    private async Task<string?> ResolveReleaseCommitAsync(GitHubReleaseCandidate release, CancellationToken ct)
    {
        if (IsFullCommitSha(release.TargetCommitish))
            return release.TargetCommitish;

        if (string.IsNullOrWhiteSpace(release.TagName))
            return null;

        try
        {
            var tagRefUrl = $"https://api.github.com/repos/{_owner}/{_repo}/git/ref/tags/{Uri.EscapeDataString(release.TagName)}";
            using var resp = await SendGetAsync(tagRefUrl, ct);
            if (!resp.IsSuccessStatusCode) return null;

            await using var stream = await resp.Content.ReadAsStreamAsync(ct);
            using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
            if (!doc.RootElement.TryGetProperty("object", out var obj)) return null;
            var sha = obj.TryGetProperty("sha", out var shaProp) ? shaProp.GetString() : null;
            var objType = obj.TryGetProperty("type", out var typeProp) ? typeProp.GetString() : null;

            if (string.Equals(objType, "tag", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(sha))
            {
                // Dereference annotated tag to underlying commit SHA.
                var tagObjUrl = $"https://api.github.com/repos/{_owner}/{_repo}/git/tags/{Uri.EscapeDataString(sha)}";
                using var tagResp = await SendGetAsync(tagObjUrl, ct);
                if (tagResp.IsSuccessStatusCode)
                {
                    await using var tagStream = await tagResp.Content.ReadAsStreamAsync(ct);
                    using var tagDoc = await JsonDocument.ParseAsync(tagStream, cancellationToken: ct);
                    if (tagDoc.RootElement.TryGetProperty("object", out var targetObj)
                        && targetObj.TryGetProperty("sha", out var targetSha))
                    {
                        var deref = targetSha.GetString();
                        if (!string.IsNullOrWhiteSpace(deref)) return deref;
                    }
                }
            }

            return sha;
        }
        catch
        {
            return null;
        }
    }

    private async Task<CommitCompareResult?> CompareCommitsAsync(string baseCommit, string headCommit, CancellationToken ct)
    {
        try
        {
            var url = $"https://api.github.com/repos/{_owner}/{_repo}/compare/{Uri.EscapeDataString(baseCommit)}...{Uri.EscapeDataString(headCommit)}";
            using var resp = await SendGetAsync(url, ct);
            if (!resp.IsSuccessStatusCode) return null;

            await using var stream = await resp.Content.ReadAsStreamAsync(ct);
            using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
            var status = doc.RootElement.TryGetProperty("status", out var s) ? s.GetString() : null;
            var ahead = doc.RootElement.TryGetProperty("ahead_by", out var a) && a.TryGetInt32(out var av) ? av : 0;
            var behind = doc.RootElement.TryGetProperty("behind_by", out var b) && b.TryGetInt32(out var bv) ? bv : 0;
            return string.IsNullOrWhiteSpace(status) ? null : new CommitCompareResult(status, ahead, behind);
        }
        catch
        {
            return null;
        }
    }

    public async Task<UpdateApplyStartResult> StartApplyUpdateAsync(string? expectedTag = null, CancellationToken ct = default)
    {
        var check = await CheckForUpdateAsync(force: false, ct);
        if (check.Status != "updateAvailable" || check.Latest is null)
        {
            return new UpdateApplyStartResult(false, "noUpdate", "No newer release is currently available.", GetApplyStatus());
        }

        if (!string.IsNullOrWhiteSpace(expectedTag)
            && !string.Equals(expectedTag.Trim(), check.Latest.Tag, StringComparison.OrdinalIgnoreCase))
        {
            return new UpdateApplyStartResult(false, "tagMismatch", "Available release changed; check again.", GetApplyStatus());
        }

        if (string.IsNullOrWhiteSpace(check.Latest.AssetName)
            || string.IsNullOrWhiteSpace(check.Latest.DownloadUrl)
            || !IsAllowedDownloadUrl(check.Latest.DownloadUrl, _owner, _repo))
        {
            return new UpdateApplyStartResult(false, "noAsset", "No matching Windows installer found for this release.", GetApplyStatus());
        }

        var safeName = SanitizeInstallerFileName(check.Latest.AssetName);
        if (safeName is null)
        {
            return new UpdateApplyStartResult(false, "invalidAsset", "Release asset filename is invalid.", GetApplyStatus());
        }

        lock (_stateLock)
        {
            if (_applyInFlight)
            {
                return new UpdateApplyStartResult(true, null, null, _applyStatus);
            }
            _applyInFlight = true;
            _applyStatus = new UpdateApplyStatus("downloading", check.Latest.Tag, safeName, 0, check.Latest.AssetSize, 0, null);
        }

        var downloadUrl = check.Latest.DownloadUrl;
        var expectedSize = check.Latest.AssetSize;
        var targetTag = check.Latest.Tag;

        _ = Task.Run(() => DownloadAndLaunchAsync(targetTag, safeName, downloadUrl, expectedSize));
        return new UpdateApplyStartResult(true, null, null, GetApplyStatus());
    }

    internal async Task DownloadAndLaunchAsync(string targetTag, string safeFileName, string downloadUrl, long expectedSize)
    {
        string? partPath = null;
        try
        {
            Directory.CreateDirectory(_downloadDirectory);
            var finalPath = Path.Combine(_downloadDirectory, safeFileName);
            partPath = finalPath + ".part";

            using var resp = await DownloadWithSafeRedirectsAsync(downloadUrl, CancellationToken.None);
            if (!resp.IsSuccessStatusCode)
            {
                SetApplyStatus(new UpdateApplyStatus("failed", targetTag, safeFileName, 0, expectedSize, 0, $"Download failed (HTTP {(int)resp.StatusCode})."));
                return;
            }

            var totalBytes = resp.Content.Headers.ContentLength ?? expectedSize;
            if (totalBytes > MaxInstallerBytes)
            {
                SetApplyStatus(new UpdateApplyStatus("failed", targetTag, safeFileName, 0, totalBytes, 0, "Installer exceeds safety size limit."));
                return;
            }

            long downloaded = 0;
            var header = new byte[2];
            int headerRead = 0;
            var buffer = new byte[64 * 1024];
            var lastProgressTick = Environment.TickCount64;

            await using (var remote = await resp.Content.ReadAsStreamAsync())
            await using (var file = new FileStream(partPath, FileMode.Create, FileAccess.Write, FileShare.None, buffer.Length, useAsync: true))
            {
                while (true)
                {
                    var read = await remote.ReadAsync(buffer);
                    if (read <= 0) break;

                    if (headerRead < 2)
                    {
                        var take = Math.Min(2 - headerRead, read);
                        Array.Copy(buffer, 0, header, headerRead, take);
                        headerRead += take;
                    }

                    downloaded += read;
                    if (downloaded > MaxInstallerBytes)
                    {
                        SetApplyStatus(new UpdateApplyStatus("failed", targetTag, safeFileName, downloaded, totalBytes, 0, "Installer exceeds safety size limit."));
                        return;
                    }

                    await file.WriteAsync(buffer.AsMemory(0, read));

                    var nowTick = Environment.TickCount64;
                    if (nowTick - lastProgressTick >= 100)
                    {
                        lastProgressTick = nowTick;
                        var pct = totalBytes > 0 ? (int)Math.Clamp(downloaded * 100L / totalBytes, 0, 99) : 0;
                        SetApplyStatus(new UpdateApplyStatus("downloading", targetTag, safeFileName, downloaded, totalBytes, pct, null));
                    }
                }
            }

            SetApplyStatus(new UpdateApplyStatus("verifying", targetTag, safeFileName, downloaded, totalBytes > 0 ? totalBytes : downloaded, 100, null));

            if (headerRead < 2 || header[0] != (byte)'M' || header[1] != (byte)'Z')
            {
                SetApplyStatus(new UpdateApplyStatus("failed", targetTag, safeFileName, downloaded, totalBytes, 0, "Downloaded file is not a valid Windows executable."));
                return;
            }

            if (expectedSize > 0 && downloaded != expectedSize)
            {
                SetApplyStatus(new UpdateApplyStatus("failed", targetTag, safeFileName, downloaded, expectedSize, 0, "Downloaded file size mismatch."));
                return;
            }

            File.Move(partPath, finalPath, overwrite: true);
            partPath = null;

            SetApplyStatus(new UpdateApplyStatus("launching", targetTag, safeFileName, downloaded, downloaded, 100, null));

            if (!_installerLauncher(finalPath, "/S"))
            {
                SetApplyStatus(new UpdateApplyStatus("failed", targetTag, safeFileName, downloaded, downloaded, 100, "Failed to launch installer process."));
            }
        }
        catch (Exception ex)
        {
            SetApplyStatus(new UpdateApplyStatus("failed", targetTag, safeFileName, 0, expectedSize, 0, ex.Message));
        }
        finally
        {
            if (partPath != null)
            {
                try { if (File.Exists(partPath)) File.Delete(partPath); } catch { }
            }
            lock (_stateLock) _applyInFlight = false;
        }
    }

    private async Task<HttpResponseMessage> DownloadWithSafeRedirectsAsync(string url, CancellationToken ct)
    {
        var current = url;
        for (var hop = 0; hop < 5; hop++)
        {
            if (!IsAllowedRedirectUrl(current, hop == 0, _owner, _repo))
                throw new InvalidOperationException("Blocked untrusted download host.");

            using var req = new HttpRequestMessage(HttpMethod.Get, current);
            req.Headers.Accept.Clear();
            req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/octet-stream"));
            var resp = await _http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);

            if ((int)resp.StatusCode is >= 300 and < 400 && resp.Headers.Location is { } loc)
            {
                var next = loc.IsAbsoluteUri ? loc : new Uri(new Uri(current), loc);
                resp.Dispose();
                current = next.ToString();
                continue;
            }

            return resp;
        }

        throw new InvalidOperationException("Too many redirects while downloading update.");
    }

    // ---------- Pure static logic (unit-testable) ----------

    internal static GitHubReleaseCandidate? SelectBestRelease(JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Array) return null;
        foreach (var item in root.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Object) continue;
            if (item.TryGetProperty("draft", out var draftProp) && draftProp.ValueKind == JsonValueKind.True)
                continue;

            var tagName = item.TryGetProperty("tag_name", out var t) ? t.GetString() : null;
            if (string.IsNullOrWhiteSpace(tagName)) continue;

            var name = item.TryGetProperty("name", out var n) ? n.GetString() : null;
            var targetCommitish = item.TryGetProperty("target_commitish", out var c) ? c.GetString() : null;
            var htmlUrl = item.TryGetProperty("html_url", out var h) ? h.GetString() : null;
            var body = item.TryGetProperty("body", out var b) ? b.GetString() : null;
            var publishedAt = item.TryGetProperty("published_at", out var p) ? p.GetString() : null;
            var prerelease = item.TryGetProperty("prerelease", out var pre) && pre.ValueKind == JsonValueKind.True;

            var assets = new List<GitHubReleaseAsset>();
            if (item.TryGetProperty("assets", out var assetsProp) && assetsProp.ValueKind == JsonValueKind.Array)
            {
                foreach (var a in assetsProp.EnumerateArray())
                {
                    var assetName = a.TryGetProperty("name", out var an) ? an.GetString() : null;
                    var assetUrl = a.TryGetProperty("browser_download_url", out var au) ? au.GetString() : null;
                    var assetSize = a.TryGetProperty("size", out var sz) && sz.TryGetInt64(out var sv) ? sv : 0;
                    if (!string.IsNullOrWhiteSpace(assetName) && !string.IsNullOrWhiteSpace(assetUrl))
                        assets.Add(new GitHubReleaseAsset(assetName, assetUrl, assetSize));
                }
            }

            return new GitHubReleaseCandidate(
                tagName.Trim(),
                name?.Trim() ?? "",
                targetCommitish?.Trim(),
                htmlUrl?.Trim() ?? "",
                body ?? "",
                publishedAt,
                prerelease,
                assets);
        }
        return null;
    }

    public static GitHubReleaseAsset? SelectBestAsset(
        IReadOnlyList<GitHubReleaseAsset> assets, string archRid, bool selfContained)
    {
        if (assets.Count == 0) return null;
        var rid = string.IsNullOrWhiteSpace(archRid) ? "win-x64" : archRid.Trim().ToLowerInvariant();
        var exeAssets = assets.Where(a => a.Name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)).ToList();
        if (exeAssets.Count == 0) return null;

        bool MatchesArch(string name) =>
            name.Contains(rid, StringComparison.OrdinalIgnoreCase);
        bool IsSc(string name) =>
            name.Contains("selfcontained", StringComparison.OrdinalIgnoreCase);

        // 1. Exact arch + exact self-contained mode
        var exact = exeAssets.FirstOrDefault(a => MatchesArch(a.Name) && IsSc(a.Name) == selfContained);
        if (exact != null) return exact;

        // 2. Exact arch, alternate self-contained mode (self-contained works everywhere; framework fallback if needed)
        var sameArch = exeAssets.FirstOrDefault(a => MatchesArch(a.Name));
        return sameArch;
    }

    public static UpdateClassification ClassifyUpdate(
        UpdateCurrentInfo current,
        string releaseTag,
        string? releaseCommitSha,
        CommitCompareResult? compare)
    {
        if (!string.IsNullOrWhiteSpace(current.GitCommit) && !string.IsNullOrWhiteSpace(releaseCommitSha))
        {
            if (IsSameCommit(current.GitCommit, releaseCommitSha))
                return new UpdateClassification("upToDate", "commitMatch", 0, 0);

            if (compare != null)
            {
                if (string.Equals(compare.Status, "identical", StringComparison.OrdinalIgnoreCase))
                    return new UpdateClassification("upToDate", "commitMatch", 0, 0);
                if (string.Equals(compare.Status, "ahead", StringComparison.OrdinalIgnoreCase))
                    return new UpdateClassification("updateAvailable", "commitBehind", compare.AheadBy, compare.BehindBy);
                if (string.Equals(compare.Status, "behind", StringComparison.OrdinalIgnoreCase))
                    return new UpdateClassification("aheadOfRelease", "commitAhead", compare.AheadBy, compare.BehindBy);
            }
        }

        // Fallback to version tag comparison when git commit is missing, diverged, or compare API failed.
        var cmp = CompareVersions(releaseTag, current.Version);
        if (cmp > 0)
            return new UpdateClassification("updateAvailable", "versionNewer", compare?.AheadBy ?? 0, compare?.BehindBy ?? 0);
        if (cmp < 0)
            return new UpdateClassification("aheadOfRelease", "versionAhead", compare?.AheadBy ?? 0, compare?.BehindBy ?? 0);

        return new UpdateClassification("upToDate", "versionMatch", 0, 0);
    }

    public static bool IsSameCommit(string? localCommit, string? remoteCommit)
    {
        if (string.IsNullOrWhiteSpace(localCommit) || string.IsNullOrWhiteSpace(remoteCommit))
            return false;
        var a = localCommit.Trim();
        var b = remoteCommit.Trim();
        var minLen = Math.Min(a.Length, b.Length);
        if (minLen < 7) return false;
        return a.StartsWith(b, StringComparison.OrdinalIgnoreCase)
            || b.StartsWith(a, StringComparison.OrdinalIgnoreCase);
    }

    public static int CompareVersions(string? left, string? right)
    {
        var a = ParseVersion(left);
        var b = ParseVersion(right);
        var maxNums = Math.Max(a.Numbers.Length, b.Numbers.Length);
        for (var i = 0; i < maxNums; i++)
        {
            var na = i < a.Numbers.Length ? a.Numbers[i] : 0;
            var nb = i < b.Numbers.Length ? b.Numbers[i] : 0;
            if (na != nb) return na.CompareTo(nb);
        }

        // Release without prerelease suffix > prerelease with suffix (e.g. 0.1.6 > 0.1.6-b)
        if (string.IsNullOrEmpty(a.Suffix) && string.IsNullOrEmpty(b.Suffix)) return 0;
        if (string.IsNullOrEmpty(a.Suffix)) return 1;
        if (string.IsNullOrEmpty(b.Suffix)) return -1;
        return string.Compare(a.Suffix, b.Suffix, StringComparison.OrdinalIgnoreCase);
    }

    private static (int[] Numbers, string Suffix) ParseVersion(string? raw)
    {
        var clean = (raw ?? "").Trim();
        if (clean.StartsWith('v') || clean.StartsWith('V')) clean = clean[1..];
        var plus = clean.IndexOf('+');
        if (plus >= 0) clean = clean[..plus];

        var m = VersionPattern().Match(clean);
        if (!m.Success) return ([0], clean);

        var nums = m.Groups["nums"].Value
            .Split('.', StringSplitOptions.RemoveEmptyEntries)
            .Select(s => int.TryParse(s, out var v) ? v : 0)
            .ToArray();
        var suffix = m.Groups["suffix"].Value.TrimStart('-', '.', '_');
        return (nums.Length > 0 ? nums : [0], suffix);
    }

    public static bool IsAllowedDownloadUrl(string? url, string owner = DefaultOwner, string repo = DefaultRepo)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)) return false;
        if (!string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase)) return false;
        if (!string.Equals(uri.Host, "github.com", StringComparison.OrdinalIgnoreCase)) return false;
        var expectedPrefix = $"/{owner}/{repo}/releases/download/";
        return uri.AbsolutePath.StartsWith(expectedPrefix, StringComparison.OrdinalIgnoreCase)
            && !uri.AbsolutePath.Contains("..", StringComparison.Ordinal);
    }

    private static bool IsAllowedRedirectUrl(string? url, bool isInitial, string owner, string repo)
    {
        if (isInitial) return IsAllowedDownloadUrl(url, owner, repo);
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)) return false;
        if (!string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase)) return false;
        return AllowedDownloadHosts.Any(h => string.Equals(uri.Host, h, StringComparison.OrdinalIgnoreCase));
    }

    public static string? SanitizeInstallerFileName(string? name)
    {
        if (string.IsNullOrWhiteSpace(name)) return null;
        var leaf = Path.GetFileName(name.Trim());
        if (string.IsNullOrWhiteSpace(leaf) || !SafeInstallerNamePattern().IsMatch(leaf)) return null;
        return leaf;
    }

    private static bool IsFullCommitSha(string? value) =>
        !string.IsNullOrWhiteSpace(value) && FullShaPattern().IsMatch(value.Trim());

    private static string? ShortCommit(string? sha)
    {
        if (string.IsNullOrWhiteSpace(sha)) return null;
        var s = sha.Trim();
        return s.Length > 12 ? s[..12] : s;
    }

    private static string TruncateNotes(string? body)
    {
        if (string.IsNullOrWhiteSpace(body)) return "";
        var clean = body.Trim();
        return clean.Length <= 600 ? clean : clean[..600].TrimEnd() + "…";
    }

    public void Dispose()
    {
        if (_ownsHttp) _http.Dispose();
        _checkGate.Dispose();
    }

    [GeneratedRegex(@"^(?<nums>\d+(?:\.\d+)*)(?<suffix>.*)$")]
    private static partial Regex VersionPattern();

    [GeneratedRegex(@"^[0-9a-fA-F]{40}$")]
    private static partial Regex FullShaPattern();

    [GeneratedRegex(@"^[A-Za-z0-9._-]+\.exe$")]
    private static partial Regex SafeInstallerNamePattern();
}

public sealed record GitHubReleaseAsset(string Name, string DownloadUrl, long Size);

internal sealed record GitHubReleaseCandidate(
    string TagName,
    string Name,
    string? TargetCommitish,
    string HtmlUrl,
    string Body,
    string? PublishedAt,
    bool Prerelease,
    IReadOnlyList<GitHubReleaseAsset> Assets);

public sealed record CommitCompareResult(string Status, int AheadBy, int BehindBy);

public sealed record UpdateClassification(string Status, string Reason, int AheadBy, int BehindBy);

public sealed record UpdateCurrentInfo(
    string Version,
    string InformationalVersion,
    string? GitCommit,
    bool Dirty,
    string Rid,
    bool SelfContained);

public sealed record UpdateReleaseInfo(
    string Tag,
    string Name,
    string? Commit,
    string? PublishedAt,
    bool Prerelease,
    string ReleaseUrl,
    string Notes,
    string? AssetName,
    long AssetSize,
    string? DownloadUrl);

public sealed record UpdateCheckResult(
    string Status,
    string Reason,
    int AheadBy,
    int BehindBy,
    UpdateCurrentInfo Current,
    UpdateReleaseInfo? Latest,
    DateTimeOffset CheckedAt,
    string? ErrorCode,
    string? Error);

public sealed record UpdateApplyStatus(
    string Phase,
    string? TargetTag,
    string? FileName,
    long DownloadedBytes,
    long TotalBytes,
    int Percent,
    string? Error)
{
    public static readonly UpdateApplyStatus Idle = new("idle", null, null, 0, 0, 0, null);
}

public sealed record UpdateApplyStartResult(
    bool Started,
    string? ErrorCode,
    string? Error,
    UpdateApplyStatus Status);
