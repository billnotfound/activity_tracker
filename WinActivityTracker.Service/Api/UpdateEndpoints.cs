namespace WinActivityTracker.Service.Api;

public static class UpdateEndpoints
{
    public static void MapUpdateEndpoints(this WebApplication app)
    {
        app.MapGet("/api/update/check", CheckAsync);
        app.MapGet("/api/update/status", GetStatus);
        app.MapPost("/api/update/apply", ApplyAsync);
    }

    private static async Task<IResult> CheckAsync(
        bool? force, AppUpdateService updates, CancellationToken ct)
    {
        var result = await updates.CheckForUpdateAsync(force == true, ct);
        return Results.Ok(result);
    }

    private static IResult GetStatus(AppUpdateService updates) =>
        Results.Ok(updates.GetApplyStatus());

    private static async Task<IResult> ApplyAsync(
        HttpRequest request, AppUpdateService updates, CancellationToken ct)
    {
        string? tag = null;
        if (request.HasJsonContentType() && (request.ContentLength ?? 0) > 0)
        {
            var input = await request.ReadFromJsonAsync<UpdateApplyRequest>(ct);
            tag = input?.Tag;
        }
        var result = await updates.StartApplyUpdateAsync(tag, ct);
        if (!result.Started)
            return Results.BadRequest(new { errorCode = result.ErrorCode, error = result.Error, status = result.Status });
        return Results.Accepted("/api/update/status", result.Status);
    }
}

internal sealed record UpdateApplyRequest(string? Tag);
