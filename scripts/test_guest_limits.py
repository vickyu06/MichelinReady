"""Offline guest integration test. Build a disposable copy with an in-process AI stub."""
import json, os, shutil, socket, subprocess, tempfile, time
from http.client import HTTPConnection
from pathlib import Path

root = Path(__file__).resolve().parents[1]
if not __debug__:
    raise RuntimeError("Run this test without Python optimization so assertions are active.")


def calls():
    path = target / "calls"
    return path.read_text().splitlines() if path.exists() else []


dummy = "local-test-credential"
food = dict(name="spinach", quantity=100, unit="g")
dish = dict(name="Wilted spinach", description="Simple spinach.", minutes=5,
            difficulty="Easy", ingredients=[food], steps=["Wash spinach.", "Wilt spinach.", "Serve."],
            upgrade="", pairing="Light and fresh.")
plan = dict(ingredients=[dict(food, condition="first")], people=1, minutes=30,
            mode="Strict", vegan=False, menu=False, michelin=False, cuisine="Any", custom="")
scan = dict(image="data:image/jpeg;base64,/9j/2Q==")
lookup = dict(name="藕带")


def request(path, data=None, cookie="", extra=None):
    connection = HTTPConnection("127.0.0.1", port, timeout=30)
    headers = {"Content-Type": "application/json", "Cookie": cookie, **(extra or {})}
    connection.request("GET" if data is None else "POST", "/api/" + path,
                       None if data is None else json.dumps(data), headers)
    response = connection.getresponse()
    raw = response.read()
    connection.close()
    assert dummy.encode() not in raw
    return response.status, response.headers, json.loads(raw or b"null")


with tempfile.TemporaryDirectory() as directory:
    target = Path(directory) / "Web"
    shutil.copytree(root / "MichelinReady.Web", target, ignore=shutil.ignore_patterns("bin", "obj", ".env*"))
    program = target / "Program.cs"
    source = program.read_text()
    registration = "builder.Services.AddHttpClient();"
    assert source.count(registration) == 1
    source = source.replace(registration,
        'builder.Services.AddHttpClient("").ConfigurePrimaryHttpMessageHandler(() => new FakeProvider());')
    replies = {"michelin_recipes": {"plans": [{"id": 1, "dishes": [dish]}]},
               "pantry_scan": {"ingredients": ["spinach"]},
               "ingredient_recognition": {"englishName": "lotus root shoots"}}
    (target / "responses.json").write_text(json.dumps(replies))
    program.write_text(source + """
class FakeProvider : HttpMessageHandler
{
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        using var payload = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(ct));
        var name = payload.RootElement.GetProperty("response_format").GetProperty("json_schema").GetProperty("name").GetString()!;
        File.AppendAllLines("calls", new[] { name });
        using var data = JsonDocument.Parse(File.ReadAllText("responses.json"));
        var content = data.RootElement.GetProperty(name).GetRawText();
        return new HttpResponseMessage(System.Net.HttpStatusCode.OK) {
            Content = JsonContent.Create(new { choices = new[] { new { message = new { content } } } })
        };
    }
}
""")
    subprocess.run(["dotnet", "build", "-v:q"], cwd=target, check=True)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    env = dict(os.environ, ASPNETCORE_ENVIRONMENT="Production", DOTNET_ENVIRONMENT="Production",
               DOTNET_USE_POLLING_FILE_WATCHER="1", DOTNET_HOSTBUILDER__RELOADCONFIGONCHANGE="false",
               NO_PROXY="127.0.0.1,localhost", no_proxy="127.0.0.1,localhost", AI_PROVIDER="adaption", ADAPTION_API_KEY=dummy, AI_CALLS_PER_DAY="4",
               AI_CALLS_PER_HOUR="20", AI_VISITOR_REQUESTS_PER_HOUR="3", AI_VISITOR_REQUESTS_PER_MINUTE="10",
               AI_PEER_REQUESTS_PER_MINUTE="60")
    app = subprocess.Popen(["dotnet", "bin/Debug/net10.0/MichelinReady.Web.dll", "--urls",
                            f"http://127.0.0.1:{port}"], env=env, cwd=target, stdout=subprocess.DEVNULL)
    try:
        for _ in range(600):
            if app.poll() is not None:
                raise RuntimeError(f"Local server exited {app.returncode}")
            try:
                status, headers, _ = request("status")
                break
            except ConnectionRefusedError:
                time.sleep(.1)
        else:
            raise RuntimeError("Local server failed to start")
        assert status == 200 and "httponly" in headers["Set-Cookie"].lower()
        first = headers["Set-Cookie"].split(";")[0]
        second = request("status")[1]["Set-Cookie"].split(";")[0]
        assert first != second
        assert request("plan", plan, first, {"Sec-Fetch-Site": "cross-site"})[0] == 403
        assert request("scan", scan, first, {"Content-Type": "text/plain"})[0] == 415
        assert request("translate-ingredient", {"name": "x"*3000}, first)[0] == 413
        assert not calls()
        photo = request("scan", scan, first)
        assert photo[2] == ["spinach"], (photo[0], photo[2], calls())
        assert request("translate-ingredient", lookup, first)[2]["englishName"] == "lotus root shoots"
        result = request("plan", plan, first)
        assert result[0] == 200 and result[2]["plans"], result
        blocked = request("plan", plan, first)
        assert blocked[0] == 429 and int(blocked[1]["Retry-After"]) > 0 and len(calls()) == 3
        assert request("scan", scan, second)[0] == 200
        assert request("plan", plan, second)[0] == 429 and len(calls()) == 4
        lab = request("lab")[2]
        assert lab and all(test["passed"] for test in lab)
        print(f"PASS: guest scan, lookup, recipe, isolation, daily cap, request guards and {len(lab)} validation checks")
    finally:
        app.terminate()
        app.wait(timeout=10)
