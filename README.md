# MichelinReady

**Turn expiring produce into restaurant-grade dinner.**

MichelinReady is an AI-assisted meal planning app built to reduce household food waste by turning ingredients you already have into practical, personalized meals—backed by deterministic C# validation guardrails.

Built for **ForgeHacks December 2026** (*AI for Social Good* track) · **[Live Website](https://michelinready.onrender.com/)**

## Table of Contents

- [Try It in 30 Seconds](#try-it-in-30-seconds)
- [The Problem & Solution](#the-problem--solution)
- [Key Features](#key-features)
- [Architecture](#architecture)
- [Social Impact](#social-impact)
- [Technology Stack](#technology-stack)
- [Project Structure](#project-structure)
- [API Routes](#api-routes)
- [Run Locally](#run-locally)
- [Deployment & Technical Documentation](#deployment--technical-documentation)
- [Validation & Testing](#validation--testing)
  - [Live AI Performance Benchmark](#live-ai-performance-benchmark)
- [Disclaimer](#disclaimer)
- [Contributors](#contributors)

---

## Try It in 30 Seconds

1. Open **[michelinready.onrender.com](https://michelinready.onrender.com/)** and click **Start cooking** (opens `/plan.html`).
2. Click **Load sample fridge** to populate a pantry with three items flagged **Use soon**.
3. Click **Plan tonight's meal** to generate verified recipes, then expand the **Verification Log**—or visit `/plan.html#lab` to run the deterministic C# validation suite (works even without an AI key).

No account or personal API key is required for guest mode.

## The Problem & Solution

**The Problem:** Households often waste food because they forget what is in the fridge, struggle to use perishables before they spoil, or run out of meal ideas. Conventional recipe platforms flip the workflow backwards—asking you to pick a recipe first and buy extra groceries afterward.

**Our Solution:** MichelinReady starts with what is already on your shelf. It uses AI to propose meals while a **deterministic C# validation engine** checks ingredient quantities, unit consistency, dietary rules, and exclusions—automatically running targeted repairs when a draft fails a rule. No unvalidated draft is ever shown.

## Key Features

- **Photo-based ingredient recognition** — scan fridge or counter photos and review items before adding them to your pantry
- **Expiry-aware pantry management** — flag perishables as **Use soon**, mark allergens or dislikes as **Exclude**, and track quantities with units
- **Food Waste Rescue & multiple meal modes** — Strict, Flexible, Discovery, and Waste Rescue modes with 1–3 independent recipe options per run
- **Deterministic validation & targeted AI repair** — checks shared pantry budgets, dietary constraints, and excluded ingredients before displaying recipes
- **Shopping delta lists** — generates a copyable list of only the missing quantities when extra ingredients are allowed
- **Interactive cooking guidance** — step checklists, contextual timers, and optional Michelin technique & plating notes
- **Personal cookbook & cooking log (`/profile.html`)** — searchable, filterable saved recipes, completed meal history, and food rescue statistics
- **Optional Google sign-in & cloud sync** — cross-device sync via Supabase with full guest `localStorage` fallback
- **Bilingual UI (English / Chinese)** — shared curated ingredient catalog, autocomplete, AI-assisted ingredient confirmation for uncatalogued Chinese names, and guarded Chinese recipe translation

## Architecture

```mermaid
flowchart TD
    U["User"] --> UI

    subgraph Frontend["Frontend · HTML, CSS, JavaScript"]
        UI["MichelinReady Web Interface"]
        UI --> P["Pantry & Meal Preferences"]
        UI --> K["Cookbook & Impact Dashboard"]
    end

    subgraph Backend["Backend · ASP.NET Core / C#"]
        API["API Endpoints"]
        V{"Deterministic<br/>Constraint Validator"}
        R["Targeted<br/>Recipe Repair"]
        O["Verified Recipe Response"]
        T["Guarded Chinese<br/>Translation"]
    end

    AI["Adaption Labs AI API"]
    DB[("Supabase Auth & PostgreSQL")]
    LS[("Guest Local Storage")]

    P --> API
    API -->|"Generate recipe"| AI
    AI -->|"Structured recipe draft"| V
    V -->|"Failed"| R
    R -->|"Validation feedback"| AI
    V -->|"Passed"| O

    O -->|"English mode"| UI
    O -->|"Chinese mode"| T
    T <-.->|"Translation / repair"| AI
    T -->|"Checked Chinese fields or English fallback"| UI

    API <-->|"Photo scan / Ingredient lookup"| AI
    API -->|"Ingredient suggestions for review"| UI

    Frontend <-->|"Signed-in sync"| DB
    Frontend <-->|"Guest mode"| LS

    style V fill:#153b2d,color:#ffffff,stroke:#153b2d
    style O fill:#e0f0e5,color:#153b2d,stroke:#387354
    style R fill:#f8e9d5,color:#795324,stroke:#c49e59
    style T fill:#f3efe6,color:#3b3120,stroke:#b89a5a
    style AI fill:#dce9f7,color:#254b72,stroke:#7597ba
```

### Application Pages

- `/` — Home hub with quick navigation and live pantry, cookbook, and meal counts.
- `/plan.html` — Meal planner, pantry management, verified recipes, interactive cooking assistant, and constraint validation lab (`#lab`).
- `/profile.html` — My Kitchen dashboard containing saved recipes, searchable cooking history, food rescue statistics, and remembered preferences.
- `/privacy.html` — Public privacy notice covering guest mode, optional Google sign-in, and AI request processing.

## Social Impact

MichelinReady supports **UN Sustainable Development Goal 12: Responsible Consumption and Production** by:

- Helping households use perishable ingredients before they spoil
- Reducing avoidable food waste through priority-ranked meal planning
- Cutting unnecessary grocery purchases with strict pantry budgeting and shopping deltas
- Making zero-waste meal planning more accessible through bilingual (EN / ZH) support

## Technology Stack

| Component | Technology |
| --- | --- |
| Frontend | HTML, CSS, JavaScript |
| Backend | C#, ASP.NET Core, .NET 10 |
| AI | Adaption Labs API (optional Google Gemini provider) |
| Authentication | Google OAuth, Supabase Auth |
| Database | Supabase PostgreSQL |
| Deployment | Render, Docker |
| Testing | C# deterministic validation suite, Python benchmark script |

## Project Structure

```text
michelin-ready/
├── MichelinReady.Web/
│   ├── Program.cs                  # API routes, AI client, validation engine & lab
│   ├── IngredientNames.cs          # Curated alias lookup & normalization
│   ├── RecipeTranslation.cs        # Guarded Chinese recipe translation
│   └── wwwroot/
│       ├── index.html / home.js    # Home hub
│       ├── plan.html / script.js   # Planner, recipes, cooking mode & validation lab
│       ├── profile.html / profile.js # My Kitchen cookbook, impact & preferences
│       ├── privacy.html / privacy.js # Public privacy notice
│       ├── kitchen.js              # Shared state, cookbook & impact rendering
│       ├── accounts.js             # Optional Supabase Google sign-in & sync
│       ├── i18n.js                 # English / Chinese UI translations
│       ├── ingredients-data.js     # Single shared ingredient catalog
│       └── style.css               # Design system & responsive styles
├── scripts/
│   └── benchmark_recipes.py        # Live latency & validation benchmark harness
├── supabase/
│   ├── kitchen_state.sql           # Base private kitchen table & RLS policies
│   └── kitchen_library.sql         # Additive cookbook & preferences migration
└── Dockerfile                      # Container build for port 8080
```

## API Routes

| Method & Route | Purpose |
| --- | --- |
| `GET /api/status` | Provider name, model, and configuration status (never exposes keys) |
| `POST /api/plan` | Generate and validate one meal plan (optional `optionId`: 1–3) |
| `POST /api/scan` | Identify ingredients from an uploaded photo |
| `POST /api/translate-ingredient` | Suggest a precise English identity for an uncatalogued Chinese ingredient (requires user confirmation) |
| `GET /api/lab` | Run the deterministic C# constraint validation suite |
| `GET /api/account-config` | Public Supabase URL & publishable key status when accounts are configured |
| `GET /api/privacy-contact` | Configured public privacy contact email |

## Run Locally

Requires the **.NET 10 SDK**. The backend holds a single shared API key; never put secrets in JavaScript, HTML, or Git commits.

### macOS / zsh

```sh
cd MichelinReady.Web
read -rs "ADAPTION_API_KEY?Paste your Adaption API key: "
echo
export ADAPTION_API_KEY
dotnet run
```

### Windows (PowerShell 7+)

```powershell
cd MichelinReady.Web
$env:ADAPTION_API_KEY = Read-Host "Paste your Adaption API key" -MaskInput
dotnet run
```

*(On Windows PowerShell 5.1, omit `-MaskInput` or store the key with `dotnet user-secrets` below.)*

### Optional: .NET User Secrets (Development only)

```sh
dotnet user-secrets set ADAPTION_API_KEY "<your-key>" --project MichelinReady.Web
dotnet run --project MichelinReady.Web
```

Open the localhost URL printed in the terminal. The navbar status should display **Adaption · Ready**. If no key is configured, AI endpoints return service unavailable while the validation lab at `/plan.html#lab` remains runnable.

---

## Deployment & Technical Documentation

<details>
<summary><strong>1. Container Deployment & Rate Limits (Render / Docker)</strong></summary>

Deploy the **whole ASP.NET application** (not only `wwwroot`). Build from the repository root using the included `Dockerfile`, expose port `8080`, and supply these runtime environment variables via your host's private secret settings:

| Environment Variable | Default / Notes |
| --- | --- |
| `AI_PROVIDER` | `adaption` (set to `gemini` with `GEMINI_API_KEY` for optional Gemini mode) |
| `ADAPTION_API_KEY` | Project owner's private API key |
| `AI_CALLS_PER_HOUR` | `120` |
| `AI_MAX_CONCURRENT_CALLS` | `3` |
| `AI_MAX_QUEUED_CALLS` | `6` (bounded waiting queue) |
| `PRIVACY_CONTACT_EMAIL` | Optional public support address shown on `/privacy.html` |

Use one running service instance for demo limits. Limits count actual AI calls (including correction passes), are shared across all visitors, reset on restart, and are not a monetary spending cap—monitor provider billing/balance separately.

**Post-deploy checklist:**
1. Open the public URL in an incognito browser and confirm status reads **Adaption · Ready**.
2. Add a pantry item (or load the sample fridge) and generate a recipe.
3. Test photo scanning and the validation suite at `/plan.html#lab`.

</details>

<details>
<summary><strong>2. Recipe Speed, Quality & Token Logging</strong></summary>

- **Model & fast drafts:** Default Adaption model is `qwen3.5-397b`. First drafts use non-reasoning mode (`AI_RECIPE_REASONING_EFFORT=none`) and enforce dish count in the structured output schema for optimized menu drafts.
- **Targeted repair:** If a draft fails a deterministic check, a fast correction pass sends only the validation errors (two-dish menus share a single pantry budget and allow up to three fast allocation attempts). If an optimized call is unsupported, truncated, or requires a fallback retry, the server falls back to standard settings within the overall deadline.
- **Multiple options:** Users can request 1–3 independent meal options (default 3). Each option calls `/api/plan` with a distinct culinary direction, streams into the UI as it finishes, and omits exact duplicate dish combinations. Note that 3 options can consume up to 9 provider calls if each needs 2 correction passes.
- **Photo scans:** Use `AI_SCAN_REASONING_EFFORT=none` by default with a 90-second deadline and manual review before items enter the pantry.
- **Token logs:** Successful AI calls log an `AI TOKEN USAGE` line (profile, duration, input/output/total tokens, cumulative process total) to server logs only—never exposed to visitors.

**Optional server settings:**
- `AI_RECIPE_REASONING_EFFORT=none` (`default` disables first-draft optimization)
- `AI_RECIPE_MAX_TOKENS=0` (no explicit cap; positive values apply only to optimized drafts)
- `AI_RECIPE_TIMEOUT_SECONDS=120` (whole generation and correction loop)
- `AI_SCAN_REASONING_EFFORT=none` (`default` for standard-mode comparison)

**Live benchmark commands** *(consumes live API credits)*:
```sh
python3 scripts/benchmark_recipes.py --options 1 --details
python3 scripts/benchmark_recipes.py --menu-only --details
python3 scripts/benchmark_recipes.py --options 1 --chinese --details
```

</details>

<details>
<summary><strong>3. Shared Ingredient Catalog & Guarded Chinese Translation</strong></summary>

- **Single shared catalog:** `MichelinReady.Web/wwwroot/ingredients-data.js` is embedded in the ASP.NET assembly and loaded by the browser before `kitchen.js`. It stores exact ingredient aliases and Chinese display labels while keeping distinct forms/ingredients separate.
- **Unknown Chinese names:** When a typed Chinese name is not in the catalog, the planner opens a confirmation panel calling `POST /api/translate-ingredient`. The AI suggests a precise English name (or empty when uncertain), and the user must explicitly confirm or edit it before adding. Confirmed mappings are saved privately in the user's kitchen preferences JSON (no schema change). Recipe validation always runs against the confirmed English identity.
- **Guarded Chinese recipe display:** The verified English recipe is generated first. One optional translation call and at most one targeted repair pass run under Adaption's `translation-none` profile with a shared 35-second deadline (bounded by the overall recipe deadline).
  - Protected placeholders preserve ingredient names, numbers, and quantities exactly once.
  - Quantity-free names, descriptions, and flavor notes may reorder placeholders for natural Chinese wording; cooking steps, techniques, and numeric fields require original order.
  - After field validation, a deterministic formatter localizes protected units/quantities without changing values.
  - Any rejected field falls back to its verified English text and marks the translation as partial. Original English quantities, allocations, timers, and deductions remain authoritative.
- **Testing variants:** Use `--pantry cabbage`, `--pantry regional`, or `--pantry dragon-chives` with `scripts/benchmark_recipes.py --chinese`.

</details>

<details>
<summary><strong>4. Optional Supabase Accounts (Google Sign-In)</strong></summary>

Guests continue using browser-local storage when Supabase is not configured. To enable optional cross-device sync:

1. Create a Supabase project with Data API enabled. In SQL Editor run `supabase/kitchen_state.sql`, then `supabase/kitchen_library.sql` (for existing setups, run only the additive library migration).
2. In **Authentication → URL Configuration**, set the Site URL to your public URL (with trailing slash) and allow exact root redirect URLs (e.g., `https://michelinready.onrender.com/` and `http://localhost:5236/`).
3. Enable **Google** under **Authentication → Sign In / Providers** using a Web OAuth client configured with your site origins and Supabase callback URL.
4. Set `SUPABASE_URL` (HTTPS URL) and `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...` only—never a secret/service-role key) via `dotnet user-secrets` locally and environment variables on Render.
5. Verify guest import confirmation, `"kitchen synced"` across two browsers, sign-out isolation, and account-to-account isolation.

Sync runs on account load and after edits (not realtime) using optimistic version checks. Concurrent conflicts keep unsaved edits on screen until resolved. Saved state includes pantry items, completed-meal history (with full recipe snapshots), saved recipes, and meal setup preferences. *(Note: saved meal preferences are remembered and applied, but automatic prompt personalization from past cooking history is not implemented in this version.)*

</details>

## Validation & Testing

**Deterministic C# validation suite:** **93 / 93 passed (100%)** · 0 failed *(final release test run)*

Every generated recipe must pass these server-side checks before it is shown to users:

- **Quantities & shared budgets:** prevents negative/zero placeholders and over-allocating shared ingredients across multi-dish menus
- **Exclusions & dietary rules:** hard-filters excluded ingredients and dietary constraints across ingredient lists and recipe text
- **Measurement units & timing:** catches mismatched units (e.g., `g` vs. `ml`) and recipes exceeding the selected max time
- **Meal mode restrictions:** enforces Strict, Flexible, Discovery, and Waste Rescue rules
- **Recipe text & translation consistency:** verifies placeholder preservation and flags undeclared additions

**Run it yourself (no API key required):** open `/plan.html#lab` and click **Run validation test suite**, or call `GET /api/lab`. For live end-to-end LLM checks (which consume API credits), see `scripts/benchmark_recipes.py`.

> *Scope note: These tests verify predefined constraint scenarios—they are not a guarantee of universal recipe correctness or comprehensive allergen safety.*

### Live AI Performance Benchmark

Tested on **December 23, 2026** using `qwen3.5-397b` (Adaption API) via `scripts/benchmark_recipes.py`. *Waste Rescue Options 1–3 ran in parallel; the two-dish menu and Chinese translation scenarios ran separately.*

| Scenario | Response Time | AI Calls | Result |
| --- | ---: | ---: | --- |
| Waste Rescue Option 1 | 9.0 s | 1 | Passed |
| Waste Rescue Option 2 | 10.9 s | 1 | Passed |
| Waste Rescue Option 3 | 15.9 s | 2 | Passed after recipe repair |
| Two-Dish Rescue Menu | 17.1 s | 1 | Passed |
| Chinese Recipe Generation | 15.4 s | 3 | Passed after translation repair |

**Summary:** **5/5** verified · **13.7 s** avg response time · **1/1** recipe repair recovered · **1/1** translation repair recovered

> **Guardrails caught in action:**
> - **Recipe repair (Option 3):** The C# validator flagged undeclared **vinegar** in the initial draft, rejected it, and accepted the corrected output after one repair call.
> - **Translation repair (Chinese):** The guarded translator caught a rejected field on the first pass and recovered it before displaying the full translated recipe. *(3 calls total: English draft + translation + targeted field repair.)*

*Note: Small-scale benchmark on sample pantry data—not a guarantee of latency or pass rates across all configurations.*

## Disclaimer

- The curated ingredient catalog, limited text screening, dietary notes, and AI-assisted translations are **not** a comprehensive allergen database or safety guarantee.
- Always verify ingredient labels, allergens, and food safety before cooking or serving.
- `MichelinReady` is an independent student hackathon prototype.

## Contributors

- [Wei Qi You](https://github.com/vickyu06)
- [Haihang Liu](https://github.com/Asian19)