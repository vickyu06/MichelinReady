using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http.Features;
using System.Security.Cryptography;

// Guest and signed-in browsers share the same rules. No account or personal
// identifier is required. The random cookie expires when the browser closes.
internal sealed class AiProtection
{
    private const string CookieName = "mr_ai_guest";
    private readonly IDataProtector protector = new EphemeralDataProtectionProvider()
        .CreateProtector("MichelinReady.AiGuest.v1");
    private readonly Dictionary<string, int> minute = new(), hour = new();
    private readonly object gate = new();
    private long lastMinute = -1, lastHour = -1, lastDay = -1;
    private int hourlyCalls, dailyCalls;
    private readonly int perMinute, perHour, peerLimit, dailyLimit, hourlyLimit;
    private readonly TimeProvider clock;

    internal AiProtection(IConfiguration config, TimeProvider? clock = null)
    {
        this.clock = clock ?? TimeProvider.System;
        int Limit(string name, int fallback) => config.GetValue(name, fallback) is > 0 and var n
            ? n : throw new InvalidOperationException($"{name} must be positive.");
        perMinute = Limit("AI_VISITOR_REQUESTS_PER_MINUTE", 12);
        perHour = Limit("AI_VISITOR_REQUESTS_PER_HOUR", 36);
        peerLimit = Limit("AI_PEER_REQUESTS_PER_MINUTE", 60);
        hourlyLimit = Limit("AI_CALLS_PER_HOUR", 120);
        dailyLimit = Limit("AI_CALLS_PER_DAY", 600);
    }

    private long Rotate()
    {
        long now = clock.GetUtcNow().ToUnixTimeSeconds();
        if (lastMinute != now / 60) { lastMinute = now / 60; minute.Clear(); }
        if (lastHour != now / 3600) { lastHour = now / 3600; hour.Clear(); hourlyCalls = 0; }
        if (lastDay != now / 86400) { lastDay = now / 86400; dailyCalls = 0; }
        return now;
    }

    // One atomic reservation per provider call, including translation and retries.
    internal int ReserveCall()
    {
        lock (gate)
        {
            long now = Rotate();
            if (dailyCalls >= dailyLimit) return (int)(86400 - now % 86400);
            if (hourlyCalls >= hourlyLimit) return (int)(3600 - now % 3600);
            hourlyCalls++;
            dailyCalls++;
            return 0;
        }
    }

    private string Visitor(HttpContext context, string peer)
    {
        var token = context.Request.Cookies[CookieName];
        if (token is { Length: > 0 and < 512 })
        {
            try { return "guest:" + protector.Unprotect(token); }
            catch (CryptographicException) { /* Expired after restart or invalid. */ }
        }
        context.Response.Cookies.Append(CookieName, protector.Protect(Guid.NewGuid().ToString("N")),
            new CookieOptions { HttpOnly = true, SameSite = SameSiteMode.Lax, Path = "/api",
                Secure = context.Request.IsHttps || !context.RequestServices.GetRequiredService<IHostEnvironment>().IsDevelopment() });
        // Missing or invalid cookies share a bucket instead of minting unlimited quotas.
        return "anonymous:" + peer;
    }

    private int CheckVisitor(string visitor, string peer)
    {
        lock (gate)
        {
            long now = Rotate();
            int minuteWait = (int)(60 - now % 60);
            // Never trust a caller-supplied forwarding header. A reverse proxy may
            // share this coarser ceiling across multiple guest browsers.
            if (minute.Count >= 20000 || minute.GetValueOrDefault(peer) >= peerLimit ||
                minute.GetValueOrDefault(visitor) >= perMinute) return minuteWait;
            if (hour.Count >= 50000 || hour.GetValueOrDefault(visitor) >= perHour)
                return (int)(3600 - now % 3600);
            minute[peer] = minute.GetValueOrDefault(peer) + 1;
            minute[visitor] = minute.GetValueOrDefault(visitor) + 1;
            hour[visitor] = hour.GetValueOrDefault(visitor) + 1;
            return 0;
        }
    }

    internal async Task Invoke(HttpContext context, RequestDelegate next)
    {
        var request = context.Request;
        string peer = "peer:" + context.Connection.RemoteIpAddress?.MapToIPv6().ToString();
        if (HttpMethods.IsGet(request.Method) && request.Path.Equals("/api/status", StringComparison.OrdinalIgnoreCase))
        {
            context.Response.Headers.CacheControl = "no-store";
            Visitor(context, peer);
        }
        // All current POST routes invoke AI. Apply limits before JSON binding.
        if (HttpMethods.IsPost(request.Method) && request.Path.StartsWithSegments("/api"))
        {
            async Task Reject(int status, string error)
            {
                context.Response.StatusCode = status;
                await context.Response.WriteAsJsonAsync(new { error });
            }
            if (request.Headers["Sec-Fetch-Site"] == "cross-site")
            { await Reject(403, "Cross-site requests are not supported."); return; }
            if (!request.HasJsonContentType())
            { await Reject(415, "Send a JSON request."); return; }
            int maxBytes = request.Path.Value?.TrimEnd('/').ToLowerInvariant() switch
            {
                "/api/scan" => 6100000,
                "/api/translate-ingredient" => 2048,
                _ => 131072
            };
            if (request.ContentLength > maxBytes)
            { await Reject(413, "Request too large."); return; }
            var size = context.Features.Get<IHttpMaxRequestBodySizeFeature>();
            if (size is { IsReadOnly: false }) size.MaxRequestBodySize = Math.Min(size.MaxRequestBodySize ?? maxBytes, maxBytes);
            int retry = CheckVisitor(Visitor(context, peer), peer);
            if (retry > 0)
            {
                context.Response.Headers.RetryAfter = retry.ToString();
                await Reject(429, $"AI request limit reached. Try again in {(retry + 59) / 60} minute(s).");
                return;
            }
        }
        await next(context);
    }
}
