# MichelinReady

The start of Michelin star meals. MichelinReady creates AI-assisted meal plans using your pantry inventory, validates recipes against constraints, and identifies ingredients in photos.

## One shared API key

The browser calls the ASP.NET backend at `/api/plan` and `/api/scan`. The backend uses one project-owned Adaption key for all visitors. The key must never be included in JavaScript, HTML, Git commits, or public configuration.

### Run locally (macOS / zsh)

Install the .NET 10 SDK if needed, then open Terminal in the repository:

```sh
cd MichelinReady.Web
read -rs "ADAPTION_API_KEY?Paste your Adaption API key: "
echo
export ADAPTION_API_KEY
dotnet run
```

The prompt hides the key while you type. Open the localhost URL shown in Terminal. The API status should show Adaption · Ready when a key is configured.

Alternatively, while working in Development, store the key in .NET User Secrets outside the repository:

```sh
read -rs "ADAPTION_API_KEY?Paste your Adaption API key: "
echo
dotnet user-secrets set ADAPTION_API_KEY "$ADAPTION_API_KEY"
unset ADAPTION_API_KEY
dotnet run
```

User Secrets are a local development convenience, not encrypted production secret storage.

### Deploy for the hackathon

Deploy the **whole ASP.NET application**, not only the static files in `wwwroot`. The included Dockerfile can be used with a container hosting service. Build from the repository root and expose port 8080; supply the following variables through the hosting service's private environment/secret settings at **runtime**:

| Environment variable | Value |
| --- | --- |
| `AI_PROVIDER` | `adaption` (default) |
| `ADAPTION_API_KEY` | The project owner's private API key |
| `AI_CALLS_PER_HOUR` | `120` by default |
| `AI_MAX_CONCURRENT_CALLS` | `3` by default |
| `AI_MAX_QUEUED_CALLS` | `6` by default; bounded waiting queue |

Do not put secrets in the Dockerfile, build arguments, repository, or generated static files. Use one running service instance for this demo. If you choose the optional Gemini provider instead, set `AI_PROVIDER=gemini` and configure `GEMINI_API_KEY` privately.

Verify the deployment:
1. Visit the public website from an incognito/private browser.
2. Confirm the status shows Adaption · Ready.
3. Add a pantry item and generate a recipe.
4. Test photo scanning and the validation laboratory.
5. Share the public link with judges. Visitors do not need their own keys.

The limits count actual AI calls (including up to three attempts per meal plan), and are shared across all visitors per running server instance. They reset on restart and are not a monetary spending cap. Monitor the Adaption credit balance and use any available provider-side spending/usage controls.

If no key is configured, the AI features return a service-unavailable response while the deterministic validation lab remains runnable.

## Monitor AI token usage

After a successful AI response, the backend logs an `AI TOKEN USAGE` line with provider-reported input, output and total tokens, plus cumulative totals since the current server process started. This includes recipe generation, correction passes and photo scanning. Read the local terminal or the hosting platform's private logs.

These counters reset on restart and only include responses that returned usage data. Canceled, timed-out, failed or unreported requests might still consume credits, so the Adaption account balance/billing information is authoritative. The website does not expose the API key or the server-wide usage totals to visitors.

## Multiple meal options

The meal setup lets users choose one, two, or three independent recommendations (three by default). Each option uses a separate request to `/api/plan`, with a different culinary direction and the same pantry constraints. The web app displays validated options as they finish, omits exact duplicate dish-name combinations, and retains successful options if another request fails. Each request has a configurable 120-second total time budget for generation and correction attempts.

Three options can spend up to nine provider calls if every option requires two correction attempts. The existing hourly and concurrent limits apply to all calls, so consider selecting one or two options when credits are limited or several users are testing.

## Recipe speed and quality

The default Adaption model remains `qwen3.5-397b`. First drafts request non-reasoning mode through Adaption's documented reasoning setting and have no explicit completion-token cap by default; every resulting recipe still passes the same C# validation checks. Optimized menu drafts additionally enforce the required dish count in the structured output schema; the standard fallback uses the original schema for provider compatibility. If the fast draft fails a deterministic recipe constraint, a targeted correction uses the same fast profile. Two-dish menus explicitly share a single pantry budget, forbid zero-quantity placeholders in their optimized schema, and use up to three fast allocation attempts to avoid a long reasoning retry. Menu corrections send only validation errors instead of copying invalid allocations. If an optimized response is unsupported or truncated, or a second correction is needed, the original standard model settings are used within the overall time budget. The validation lab also checks excluded ingredients in recipe text and common undeclared additions in cooking or plating instructions. This limited text screening cannot prove that every natural-language quantity or allergen is correct. No unvalidated draft is shown.

Optional server-side settings:
- `AI_RECIPE_REASONING_EFFORT=none` (default); set to `default` to disable first-draft optimization for comparison.
- `AI_RECIPE_MAX_TOKENS=0` (no explicit cap; positive values apply only to optimized drafts).
- `AI_RECIPE_TIMEOUT_SECONDS=120` (whole generation and correction loop).

Check the server's `AI TOKEN USAGE` logs for profile, duration, output and reasoning tokens when reported. Run the benchmark against a running server using `python3 scripts/benchmark_recipes.py --options 1 --details` from the repository root for a quick single-option check, or omit `--options 1` to generate three. Use `--menu-only --details` for a focused two-dish test. It consumes live API credits; compare approved recipe content and timings as well as the deterministic lab results.

## API routes

- `GET /api/status`: provider name, model and configuration status (never the key)
- `POST /api/plan`: generate and validate one recipe plan (optional `optionId`: 1–3)
- `POST /api/scan`: identify ingredients from a photo
- `GET /api/lab`: deterministic constraint validation tests
