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
- `AI_SCAN_REASONING_EFFORT=none` (default; Adaption photo recognition only). Set to `default` for a standard-mode comparison. Photo scans keep the same model, structured response, manual ingredient review, and a 90-second overall deadline. No explicit completion-token cap applies to scans. Check `pantry_scan` / `Profile=scan-none` in the token logs; compare clear and blurry images without guessing uncertain ingredients.

Check the server's `AI TOKEN USAGE` logs for profile, duration, output and reasoning tokens when reported. Run the benchmark against a running server using `python3 scripts/benchmark_recipes.py --options 1 --details` from the repository root for a quick single-option check, or omit `--options 1` to generate three. Use `--menu-only --details` for a focused two-dish test. It consumes live API credits; compare approved recipe content and timings as well as the deterministic lab results.

### Chinese recipe display

Select Chinese before generating a recipe. The verified English recipe is generated first; one optional translation call and at most one targeted repair call use Adaption's `translation-none` profile without the recipe token cap, with a shared 35-second deadline bounded by the overall recipe deadline. A narrowly source-matched local cooking template can restore certain rejected poaching steps without another API call. Remaining rejected fields use a repair with explicitly named segment slots, token meanings, and field-specific failure diagnostics; the server reconstructs protected placeholders in original order and reruns the same field checks. Dish/step count must match. Each translated field must preserve every ingredient/number placeholder exactly once and pass the existing text checks. Quantity-free names, descriptions and flavor notes can reorder placeholders for natural Chinese wording; cooking steps, techniques and all fields containing numeric values still require the original order. The source masking also protects common source-authorized shorthand (e.g. rice in a cooked-rice dish), egg components and selected culinary terms such as moisture and caramelization (which must not be mistaken for adding sugar). Both translation and repair receive the unmasked original as semantic context while returning only protected text; this helps preserve cooking actions and ingredient roles without relaxing validation. After successful field validation, a deterministic display formatter localizes protected quantities and units (without changing values), adds classifiers for adjacent bare egg and tomato counts, and removes selected redundant words and spacing. No extra model call is needed. Curated food matches are named in rejection diagnostics without echoing custom pantry entries. Rejected fields display the original English, and the UI explicitly marks partial translations. Original quantities, ingredient allocations, cooking timers, pantry deductions and saved recipe snapshots remain authoritative. Translation is not an allergy-safety or semantic correctness guarantee.

Run `python3 scripts/benchmark_recipes.py --options 1 --chinese --details` against a locally running app. This requests a Chinese recipe and reports full, partial or unavailable translation and field-specific rejection reasons. The benchmark fails on partial/unavailable translation so they cannot be mistaken for a full pass. Use `--pantry cabbage`, `--pantry regional` or `--pantry dragon-chives` to exercise different Chinese ingredients, and `--details` to inspect translated flavor notes as well as steps. It uses live API credits.

## API routes

- `GET /api/status`: provider name, model and configuration status (never the key)
- `POST /api/plan`: generate and validate one recipe plan (optional `optionId`: 1–3)
- `POST /api/scan`: identify ingredients from a photo
- `GET /api/lab`: deterministic constraint validation tests

## Optional Supabase user accounts (Google sign-in)

Guests still use browser-local storage. To enable optional account sign-in and
cross-device pantry/cooking-history sync:

1. Create a Supabase project with Data API enabled. In SQL Editor run
   `supabase/kitchen_state.sql`, then `supabase/kitchen_library.sql`. This creates
   one private kitchen record per user with explicit authenticated-only grants,
   ownership policies, preferences and saved recipes. For an existing setup,
   only run the additive library migration before updating the frontend; it
   preserves existing records.
2. In Authentication → URL Configuration, set the Site URL to the public Render
   URL (including a trailing slash) and allow the exact production and local
   root redirect URLs, e.g. `https://michelinready.onrender.com/` and
   `http://localhost:5236/`.
3. Enable Google in Authentication → Sign In / Providers. Create a Web OAuth
   client in Google Auth Platform; add both site origins and the Supabase
   callback URL displayed by the Google provider. Enter the Google client ID
   and secret into Supabase only. Publish the Google consent configuration or
   add the test users before testing.
4. Configure the following ASP.NET settings locally using `dotnet user-secrets
   set NAME VALUE --project MichelinReady.Web`, and add the same environment
   variables to Render before redeployment:
   - `SUPABASE_URL` — the project's HTTPS URL.
   - `SUPABASE_PUBLISHABLE_KEY` — the browser-safe key beginning with
     `sb_publishable_`. Never use a secret/service-role key here.
5. Sign in and confirm a guest import explicitly if desired. Add an ingredient
   and wait for "kitchen synced". Sign in as the same account in another browser
   and check the data. Sign out and verify the original guest data is separate.
   Test with a *different* account and verify its kitchen is empty and it cannot
   read or modify another account's record through the Data API.

The existing AI endpoints and validation are unaffected. The browser uses the
pinned Supabase JS SDK from a CDN only when configured. Sync occurs on account
load and after edits, not in realtime; concurrent writes use an optimistic
version check. If there is a conflict, unsaved edits remain on the page until
the user discards them and signs in again. A failed save is reported and can
be retried before leaving. Account synchronization stores pantry, completed-meal history, saved recipes
and meal preferences. New history entries include the full historical recipe.
Existing history entries without the full recipe remain readable. The cookbook
does not start cooking against stale validation; it displays the original
recipe and asks users to check their current pantry and dietary needs.
Existing vegan selection is retained; other dietary notes are saved as AI
preferences, not hard allergen guarantees. Personalized AI recommendations are
not implemented in this version.

### Personal dashboard

`/profile.html` is the separate My Kitchen page containing saved recipes,
previously cooked meals, waste-rescue statistics and the remembered meal
preferences. It shares the same Supabase account record and guest localStorage
state as the recipe workspace at `/`. No additional SQL migration is required.
Both pages use the same Google callback at the root URL; after signing in,
the user can open My Kitchen from the navigation.

### Public privacy notice / Google production sign-in

The public `/privacy.html` page describes account and AI request processing
and is linked from both the homepage and My Kitchen. Configure
`PRIVACY_CONTACT_EMAIL` in Render with the team's approved public support
address (not a credential). Review the policy before publishing, confirm that
the team can respond to data requests, and use the deployed policy URL in the
Google Auth Platform Branding settings. The Google project's domain/brand
verification requirements may still apply.

### Ingredient catalogue

`MichelinReady.Web/wwwroot/ingredients-data.js` is the single shared catalogue (a JSON payload wrapped as a script), embedded in the ASP.NET assembly and loaded by the browser before `kitchen.js`. Add exact ingredient aliases and Chinese display labels there; keep distinct forms and ingredients distinct. The planner provides autocomplete. Unknown Chinese names now open a confirmation panel, which calls `POST /api/translate-ingredient` with the single typed label. The shared AI service proposes a precise English ingredient, or returns an empty suggestion when uncertain. The user must confirm or correct it before the pantry changes; failed requests still permit manual English entry. Existing catalogue matches skip the AI entirely. Previously confirmed names are retained as a bounded, private list in the existing kitchen preferences JSON (guest browser or signed-in Supabase account), with no schema change. Repeat lookups reuse the saved name but still require confirmation. Recipe validation receives the confirmed English identity, not arbitrary Chinese input. Localized ingredient lists can display the user-confirmed Chinese label; uncatalogued ingredient mentions in recipe prose may retain protected English names. This suggestion mechanism uses the same server-side AI rate/concurrency limits and is not allergen verification. The curated catalogue and dietary checks are not a comprehensive allergen database.

Recipe translation also recognizes unambiguous source shorthand (e.g. chicken in a chicken-breast dish, melon in a bitter-melon dish); these display-only mappings never merge pantry ingredient identities. Explicit quantity-of-ingredient phrases are protected together, and dimensional units such as inches/cm are preserved.
