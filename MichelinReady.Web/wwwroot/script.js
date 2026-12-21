const $ = id => document.getElementById(id);

const storageKey = "michelinReadyV4";

const units = [
    "g",
    "kg",
    "ml",
    "l",
    "pieces",
    "cloves",
    "cups",
    "tbsp",
    "tsp",
    "slices",
    "bunches",
    "cans"
];

let pantry = [];

let cookingHistory = [];
let savedRecipes = [];

const preferenceIds = ["mode", "people", "minutes", "mealOptions", "vegan", "menu", "michelin", "cuisine", "custom"];
const defaultPreferences = Object.fromEntries(preferenceIds.map(id => [id, $(id).type === "checkbox" ? $(id).checked : $(id).value]));

let plans = [];

let activePlan = null;

let revision = 0;

let timer = null;

let totalRecipeRequests = 0;
let mealGeneration = null;

// =====================================================
// HELPER FUNCTIONS
// =====================================================

function clean(value) {
    return value.trim().toLowerCase();
}

function round(value) {
    return Number(value.toFixed(3));
}

function escapeHtml(value) {

    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

// =====================================================
// LOCAL STORAGE
// =====================================================

function save() {

    if (accountSync.ownsState()) {
        accountSync.changed();
        return;
    }

    try {

        localStorage.setItem(
            storageKey,
            JSON.stringify(kitchenSnapshot())
        );

    } catch {

        $("pantryMessage").textContent =
            "Local storage unavailable. Changes are temporary.";
    }
}

function load() {
    resetKitchenState();

    try {
        applyKitchenState(JSON.parse(localStorage.getItem(storageKey)));
    } catch {
        resetKitchenState();
    }
}

function applyKitchenState(data) {
    resetKitchenState();
    if (!data) return;

    if (Array.isArray(data.pantry)) {
        pantry = data.pantry.filter(item =>
            item && typeof item.name === "string" && item.name.trim().length > 0 &&
            Number.isFinite(item.quantity) && item.quantity >= 0 && item.quantity <= 100000 &&
            units.includes(item.unit) && ["normal", "first", "exclude"].includes(item.condition));
    }

    if (Array.isArray(data.cookingHistory)) {
        cookingHistory = data.cookingHistory.filter(meal =>
            meal && typeof meal.name === "string" && Number.isFinite(meal.rescueScore) &&
            Number.isFinite(meal.priorityUses));
    }

    if (Array.isArray(data.savedRecipes)) {
        savedRecipes = data.savedRecipes.filter(entry =>
            entry && typeof entry.id === "string" && typeof entry.date === "string" &&
            validRecipeSnapshot(entry.recipe));
    }
    applyPreferences(data.preferences);
}

function readPreferences() {
    return Object.fromEntries(preferenceIds.map(id =>
        [id, $(id).type === "checkbox" ? $(id).checked : $(id).value]));
}

function applyPreferences(values = {}) {
    for (const id of preferenceIds) {
        const element = $(id);
        const value = values?.[id];
        if (element.type === "checkbox") {
            element.checked = typeof value === "boolean" ? value : defaultPreferences[id];
        } else if (element.tagName === "SELECT") {
            element.value = [...element.options].some(option => option.value === value) ? value : defaultPreferences[id];
        } else if (id === "people") {
            const count = Number(value);
            element.value = Number.isInteger(count) && count >= 1 && count <= 8 ? String(count) : defaultPreferences[id];
        } else {
            element.value = typeof value === "string" ? value.slice(0, 500) : defaultPreferences[id];
        }
    }
}

function resetKitchenState() {
    pantry = [];
    cookingHistory = [];
    savedRecipes = [];
    applyPreferences();
}

function kitchenSnapshot() {
    return { pantry, cookingHistory, savedRecipes, preferences: readPreferences() };
}

// =====================================================
// BACKEND API CONNECTION
// =====================================================

async function api(url, body, signal) {

    let response;

    try {

        response = await fetch(
            url,
            body === undefined
                ? { signal }
                : {
                    method: "POST",
                    signal,

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify(body)
                }
        );

    } catch {

        throw new Error(
            "Cannot connect to MichelinReady. " +
            "Please try again shortly."
        );
    }

    const text = await response.text();

    let data;

    try {

        data = text ? JSON.parse(text) : null;

    } catch {

        throw new Error(
            `Unexpected server response (${response.status}). ` +
            "Please try again shortly."
        );
    }

    if (!response.ok) {

        throw new Error(
            data?.error ||
            data?.detail ||
            data?.title ||
            `Request failed (${response.status}).`
        );
    }

    if (data === null) {

        throw new Error(
            "The server returned an empty response."
        );
    }

    return data;
}

// =====================================================
// REMOVE OUTDATED RECOMMENDATIONS
// =====================================================

function invalidate() {

    revision++;

    // Stop work on outdated pantry or preference data.
    if (mealGeneration) {
        mealGeneration.abort();
        mealGeneration = null;
        $("generate").disabled = false;
        $("generate").textContent = "Plan tonight’s meal →";
    }

    plans = [];

    activePlan = null;

    stopTimer();

    $("results").innerHTML = "";

    $("report").hidden = true;

    $("cooking").hidden = true;

    $("status").textContent = "";
}

function refresh() {

    save();

    invalidate();

    renderPantry();

    renderImpact();
}

// =====================================================
// ADD INGREDIENTS
// =====================================================

function addIngredient(name, quantity, unit) {

    name = clean(name);

    if (!name || name.length > 80) {
        $("pantryMessage").textContent =
            "Enter a valid ingredient name.";
        return false;
    }

    if (!Number.isFinite(quantity) ||
        quantity < 0 ||
        quantity > 100000 ||
        quantity !== round(quantity)) {

        $("pantryMessage").textContent =
            "Enter a quantity with up to 3 decimal places.";
        return false;
    }

    const existing = pantry.find(
        item => clean(item.name) === name
    );

    if (existing) {

        if (existing.unit !== unit) {
            $("pantryMessage").textContent =
                `"${name}" is already listed in ${existing.unit}. Adjust its card directly.`;
            return false;
        }

        if (existing.quantity + quantity > 100000) {
            $("pantryMessage").textContent =
                "Combined quantity is too large.";
            return false;
        }

        existing.quantity = round(
            existing.quantity + quantity
        );

        refresh();

        $("pantryMessage").textContent =
            `Updated ${name} to ${existing.quantity} ${existing.unit}.`;

        return true;

    } else {

        if (pantry.length >= 60) {
            $("pantryMessage").textContent =
                "Maximum 60 ingredients reached.";
            return false;
        }

        pantry.push({
            name,
            quantity,
            unit,
            condition: "normal"
        });
    }

    $("pantryMessage").textContent = "";

    refresh();

    return true;
}

$("add").onclick = () => {

    const success = addIngredient(
        $("name").value,
        Number($("quantity").value),
        $("unit").value
    );

    if (success) {

        $("name").value = "";

        $("quantity").value = 1;

        $("name").focus();
    }
};

$("name").onkeydown = event => {

    if (event.key === "Enter") {

        event.preventDefault();

        $("add").click();
    }
};

// Quick pantry staples

document.querySelectorAll("[data-name]")
    .forEach(button => {

        button.onclick = () => {

            const amount =
                button.dataset.unit === "ml"
                    ? 250
                    : 1;

            addIngredient(
                button.dataset.name,
                amount,
                button.dataset.unit
            );
        };
    });

// =====================================================
// DISPLAY AND EDIT INGREDIENTS
// =====================================================

function renderPantry() {

    $("ingredients").innerHTML = "";

    if (!pantry.length) {

        $("ingredients").innerHTML = `
            <div class="empty">
                <h3>Nothing on the counter yet</h3>
                <p>Add ingredients above, scan a photo, or load the sample fridge to test.</p>
            </div>
        `;

        return;
    }

    pantry.forEach((item, index) => {

        const card = document.createElement("div");

        card.className = "ingredient";

        if (item.condition === "first") {
            card.classList.add("priority");
        }

        if (item.condition === "exclude") {
            card.classList.add("excluded");
        }

        card.innerHTML = `
            <div class="ingredient-top">
                <div class="name-slot">
                    <button class="ingredient-name-btn" type="button" title="Click to rename">
                        ${escapeHtml(item.name)}
                    </button>
                    ${item.unconfirmed ? `<span class="unconfirmed-tag">check qty</span>` : ""}
                </div>

                <button class="remove" type="button" aria-label="Remove ingredient">
                    ×
                </button>
            </div>

            <div class="ingredient-amount">
                <input
                    type="number"
                    class="qty"
                    min="0"
                    max="100000"
                    step="0.001"
                    aria-label="Available quantity"
                    value="${escapeHtml(item.quantity)}">

                <select class="unit" aria-label="Unit">
                    ${units.map(unit => `
                        <option value="${unit}" ${unit === item.unit ? "selected" : ""}>
                            ${unit}
                        </option>
                    `).join("")}
                </select>
            </div>

            <div class="condition-pills" role="group" aria-label="Ingredient priority">
                <button type="button" data-cond="normal" class="${item.condition === "normal" ? "active" : ""}">
                    Normal
                </button>
                <button type="button" data-cond="first" class="${item.condition === "first" ? "active" : ""}">
                    Use soon
                </button>
                <button type="button" data-cond="exclude" class="${item.condition === "exclude" ? "active" : ""}">
                    Exclude
                </button>
            </div>
        `;

        // Inline click-to-rename (replaces browser prompt/alert)
        card.querySelector(".ingredient-name-btn").onclick = () => {

            const slot = card.querySelector(".name-slot");
            const input = document.createElement("input");
            input.type = "text";
            input.maxLength = 80;
            input.value = item.name;
            input.className = "inline-name-input";

            slot.replaceWith(input);
            input.focus();
            input.select();

            const commit = () => {
                const newName = clean(input.value);

                if (!newName || newName.length > 80) {
                    renderPantry();
                    return;
                }

                const duplicate = pantry.some(
                    (other, otherIndex) =>
                        otherIndex !== index &&
                        clean(other.name) === newName
                );

                if (duplicate) {
                    $("pantryMessage").textContent =
                        `"${newName}" is already in your pantry.`;
                    renderPantry();
                    return;
                }

                item.name = newName;
                delete item.unconfirmed;
                refresh();
            };

            input.onkeydown = e => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    input.blur();
                } else if (e.key === "Escape") {
                    renderPantry();
                }
            };

            input.onblur = commit;
        };

        // Remove ingredient
        card.querySelector(".remove").onclick = () => {
            pantry.splice(index, 1);
            refresh();
        };

        // Change quantity
        card.querySelector(".qty").oninput = event => {
            item.quantity = Number(event.target.value);
            if (item.unconfirmed) {
                delete item.unconfirmed;
                const tag = card.querySelector(".unconfirmed-tag");
                if (tag) tag.remove();
            }
            save();
            invalidate();
        };

        // Change measurement unit
        card.querySelector(".unit").onchange = event => {
            item.unit = event.target.value;
            save();
            invalidate();
        };

        // 3-way status pill toggle
        card.querySelectorAll(".condition-pills button").forEach(btn => {
            btn.onclick = () => {
                item.condition = btn.dataset.cond;
                refresh();
            };
        });

        $("ingredients").appendChild(card);
    });
}

// =====================================================
// DEMONSTRATION PANTRY
// =====================================================

$("demo").onclick = () => {

    pantry = [
        { name: "spinach", quantity: 150, unit: "g", condition: "first" },
        { name: "mushroom", quantity: 200, unit: "g", condition: "first" },
        { name: "tomato", quantity: 2, unit: "pieces", condition: "first" },
        { name: "cooked rice", quantity: 400, unit: "g", condition: "normal" },
        { name: "egg", quantity: 3, unit: "pieces", condition: "normal" },
        { name: "garlic", quantity: 4, unit: "cloves", condition: "normal" },
        { name: "cooking oil", quantity: 3, unit: "tbsp", condition: "normal" },
        { name: "salt", quantity: 2, unit: "tsp", condition: "normal" },
        { name: "black pepper", quantity: 1, unit: "tsp", condition: "normal" },
        { name: "water", quantity: 500, unit: "ml", condition: "normal" }
    ];

    $("mode").value = "Rescue";
    $("people").value = 2;
    $("minutes").value = 45;
    $("michelin").checked = true;
    $("vegan").checked = false;
    $("menu").checked = false;
    $("custom").value = "";
    $("cuisine").value = "Any";

    refresh();
    updateMode();

    $("pantryMessage").textContent =
        "Sample fridge loaded — 3 perishable items flagged Use soon.";
};

$("clear").onclick = () => {
    if (!pantry.length) return;
    pantry = [];
    refresh();
    $("scanStatus").textContent = "";
    $("pantryMessage").textContent = "Inventory cleared.";
};

// =====================================================
// MODE DESCRIPTIONS
// =====================================================

function updateMode() {

    const descriptions = {
        Strict:
            "Cooks strictly with what’s on hand — zero extra store trips.",
        Flexible:
            "Allows up to 2 extra ingredients if your shelf is missing a bridge item.",
        Discovery:
            "Explores broader restaurant ideas and calculates an exact buy-list delta.",
        Rescue:
            "Ranks meals by how much of your 'Use soon' produce gets cooked tonight. Zero shopping."
    };

    $("modeInfo").textContent =
        descriptions[$("mode").value];
}

preferenceIds.forEach(id => {
    $(id).addEventListener("input", () => {
        invalidate();
        updateMode();
        save();
    });
});

// =====================================================
// AI RECIPE GENERATION
// =====================================================

$("generate").onclick = generate;

async function generate() {

    if ($("generate").disabled) return;

    if (!pantry.some(item =>
        item.quantity > 0 &&
        item.condition !== "exclude")) {

        $("status").textContent =
            "Add at least one available ingredient with a quantity above 0.";
        return;
    }

    if (pantry.some(item =>
        !Number.isFinite(item.quantity) ||
        item.quantity < 0 ||
        item.quantity > 100000 ||
        item.quantity !== round(item.quantity))) {

        $("status").textContent =
            "Check your ingredient quantities (up to 3 decimal places).";
        return;
    }

    if ($("mode").value === "Rescue" &&
        !pantry.some(item =>
            item.quantity > 0 &&
            item.condition === "first")) {

        $("status").textContent =
            "Flag at least one perishable item as 'Use soon' for Waste Rescue mode.";
        return;
    }

    const people = Number($("people").value);

    if (!Number.isInteger(people) ||
        people < 1 ||
        people > 8) {

        $("status").textContent =
            "Choose between 1 and 8 servings.";
        return;
    }

    const request = {
        ingredients: pantry,
        people,
        minutes: Number($("minutes").value),
        mode: $("mode").value,
        vegan: $("vegan").checked,
        menu: $("menu").checked,
        michelin: $("michelin").checked,
        cuisine: $("cuisine").value,
        custom: $("custom").value
    };

    invalidate();

    const currentRevision = revision;
    const controller = new AbortController();
    mealGeneration = controller;
    const requestedOptions = Number($("mealOptions").value);

    $("generate").disabled = true;
    $("generate").textContent = "Planning meals & verifying quantities...";

    $("results").innerHTML = `
        <div class="loading">
            <div class="spinner"></div>
            <h2>Drafting tonight’s options</h2>
            <p class="muted">
                Each meal is generated and checked independently.
                Verified recommendations will appear as they finish.
            </p>
        </div>
    `;

    const combined = {
        aiCalls: 0,
        rejectedDrafts: 0,
        repaired: 0,
        accepted: 0,
        trace: []
    };
    const signatures = new Set();
    const warnings = [];
    let completed = 0;

    // Each option has its own HTTP request and timeout. A slow draft
    // cannot prevent the other verified recipes from being displayed.
    async function generateOption(optionId) {
        try {
            const data = await api(
                "/api/plan",
                { ...request, optionId },
                controller.signal
            );

            if (controller.signal.aborted || currentRevision !== revision) return;

            totalRecipeRequests += data.report.aiCalls;
            combined.aiCalls += data.report.aiCalls;
            combined.rejectedDrafts += data.report.rejectedDrafts;
            combined.repaired += data.report.repaired;
            combined.trace.push(...data.report.trace);

            for (const plan of data.plans) {
                const signature = plan.dishes.map(dish => clean(dish.name)).sort().join("|");
                if (signatures.has(signature)) {
                    combined.trace.push({
                        attempt: 0,
                        id: optionId,
                        status: "Duplicate omitted",
                        message: "An identical recommendation is already displayed."
                    });
                    continue;
                }
                signatures.add(signature);
                plans.push(plan);
            }

            if (data.report.warning) warnings.push(data.report.warning);

        } catch (error) {
            if (controller.signal.aborted || currentRevision !== revision) return;
            warnings.push(error.message);
            combined.trace.push({
                attempt: 0,
                id: optionId,
                status: "Option unavailable",
                message: error.message
            });
        }

        if (controller.signal.aborted || currentRevision !== revision) return;

        completed++;
        combined.accepted = plans.length;
        plans.sort((a, b) => b.score - a.score || a.buy.length - b.buy.length || a.minutes - b.minutes);
        $("apiUsage").textContent = `Session requests: ${totalRecipeRequests}`;
        renderReport(combined);

        if (plans.length || completed === requestedOptions) {
            const firstVisibleResult = !document.querySelector("#results .recipe-card");
            renderResults(requestedOptions - completed, warnings, combined.trace);
            if (firstVisibleResult && !activePlan) {
                $("results").scrollIntoView({ behavior: "smooth" });
            }
        }
        const progress = `${plans.length} of ${requestedOptions} verified meal options`;
        $("status").textContent = completed < requestedOptions
            ? `${progress} ready · ${requestedOptions - completed} still checking…`
            : plans.length < requestedOptions
                ? `${progress} ready. ${warnings[0] || "Some alternatives did not pass the checks or were duplicates."}`
                : `${progress} ready.`;
    }

    try {
        await Promise.allSettled(
            Array.from({ length: requestedOptions }, (_, index) => generateOption(index + 1))
        );

    } finally {
        if (mealGeneration === controller) {
            mealGeneration = null;
            $("generate").disabled = false;
            $("generate").textContent = "Plan tonight’s meal →";
        }
    }
}

// =====================================================
// CULINARY TECHNIQUE TOOLTIPS (SKILL-LEVEL CARDS)
// =====================================================

const techniqueGlossary = {
    deglaze: "Add liquid to a hot pan to dissolve browned flavor bits stuck to the bottom.",
    emulsify: "Whisk fat and water-based liquid rapidly until they bind into a glossy, unified sauce.",
    baste: "Spoon hot fat or pan juices repeatedly over food to keep it moist and golden.",
    sear: "Cook over high heat without moving until a deep brown, flavorful crust forms.",
    reduce: "Simmer uncovered to evaporate water and concentrate flavor and thickness.",
    chiffonade: "Stack leafy herbs or greens, roll tightly, and slice into delicate ribbons.",
    julienne: "Cut vegetables into uniform, thin matchstick strips for even cooking.",
    blanch: "Boil briefly, then plunge into cold water to lock in bright color and crisp texture.",
    fold: "Gently turn ingredients over one another with a spatula to preserve trapped air.",
    temper: "Warm delicate ingredients (like eggs) gradually with hot liquid so they don't curdle.",
    simmer: "Cook gently just below a boil, with small steady bubbles breaking the surface."
};

const techniqueRegex = new RegExp(
    `\\b(${Object.keys(techniqueGlossary).join("|")})(s|ed|ing)?\\b`,
    "gi"
);

function formatCulinaryText(rawText) {
    const safe = escapeHtml(rawText);
    const seen = new Set();

    return safe.replace(techniqueRegex, (match, root) => {
        const key = root.toLowerCase();
        if (seen.has(key)) return match;
        seen.add(key);
        const tip = escapeHtml(techniqueGlossary[key]);
        return `<dfn class="tech-term" data-tip="${tip}">${match}</dfn>`;
    });
}

// =====================================================
// AI TRANSPARENCY REPORT
// =====================================================

function renderReport(report) {

    $("report").hidden = false;

    const values = [
        [report.aiCalls, "Model passes"],
        [report.rejectedDrafts, "Filtered drafts"],
        [report.repaired, "Auto-repaired"],
        [report.accepted, "Passed checks"]
    ];

    $("reportStats").innerHTML =
        values.map(([value, label]) => `
            <div class="stat">
                <small>${label}</small>
                <strong>${value}</strong>
            </div>
        `).join("");

    $("trace").innerHTML =
        report.trace.map(entry => {

            const success =
                entry.status === "Accepted" ||
                entry.status === "Corrected";

            return `
                <div class="trace-row">
                    <strong class="${success ? "good" : "bad"}">
                        ${entry.attempt ? `Pass ${entry.attempt} · ` : ""}${entry.id ? `Draft ${entry.id} · ` : ""}${escapeHtml(entry.status)}
                    </strong>
                    <p>${escapeHtml(entry.message)}</p>
                </div>
            `;
        }).join("");
}

// =====================================================
// DISPLAY INGREDIENT LISTS
// =====================================================

function ingredientList(items) {

    const prioritySet = new Set(
        pantry
            .filter(p => p.condition === "first")
            .map(p => clean(p.name))
    );

    return `
        <ul class="cookbook-ingredients">
            ${items.map(item => {
        const isRescued = prioritySet.has(clean(item.name));
        return `
                    <li>
                        <span class="ing-name">
                            ${escapeHtml(item.name)}
                            ${isRescued ? `<span class="rescue-dot" title="Rescues a 'Use soon' item"></span>` : ""}
                        </span>
                        <span class="ing-qty">
                            ${escapeHtml(item.quantity)} ${escapeHtml(item.unit)}
                        </span>
                    </li>
                `;
    }).join("")}
        </ul>
    `;
}

// =====================================================
// RESCUE UTILIZATION VISUALIZATION
// =====================================================

function utilizationHtml(plan) {

    if (!plan.utilization.length) return "";

    return `
        <div class="rescue">
            <div class="rescue-header">
                <strong>${plan.rescueScore}% perishable rescue rate</strong>
                <small>Share of "Use soon" items cooked in this meal</small>
            </div>

            <div class="rescue-grid">
                ${plan.utilization.map(item => `
                    <div class="rescue-item">
                        <small>
                            <span>${escapeHtml(item.name)}</span>
                            <span>${item.used}/${item.available} ${escapeHtml(item.unit)} (${item.percentage}%)</span>
                        </small>
                        <div class="progress">
                            <div style="width:${item.percentage}%"></div>
                        </div>
                    </div>
                `).join("")}
            </div>
        </div>
    `;
}

// =====================================================
// DISPLAY RECIPES
// =====================================================

function renderResults(remaining = 0, warnings = [], trace = []) {

    if (!plans.length) {
        const failures = [...new Set(warnings.filter(Boolean))];
        const rejections = trace.filter(entry => entry.status === "Rejected");
        const latestRejectionByOption = new Map(
            rejections.map(entry => [entry.id, entry.message])
        );
        const reasons = [...new Set(latestRejectionByOption.values())];
        const title = failures.length
            ? (reasons.length ? "No verified recipes returned" : "AI could not complete the meal suggestions")
            : "No recipes matched every constraint";
        const advice = failures.length
            ? "An AI request failed or did not finish. Try again, or select fewer meal options. See the specific reason below."
            : "Try adding another staple, relaxing your maximum cooking time, or switching from Strict to Flexible mode.";

        $("results").innerHTML = `
            <div class="panel">
                <h2>${title}</h2>
                <p class="muted">${advice}</p>
                ${failures.length ? `
                    <div role="alert">
                        <strong>AI request issues</strong>
                        <ul>${failures.map(reason => `<li>${escapeHtml(reason)}</li>`).join("")}</ul>
                    </div>` : ""}
                ${reasons.length ? `
                    <div>
                        <strong>Why recipes were rejected</strong>
                        <ul>${reasons.map(reason => `<li>${escapeHtml(reason)}</li>`).join("")}</ul>
                    </div>` : ""}
                <button id="retry" class="secondary" type="button">
                    Try again
                </button>
                <button id="viewValidation" class="secondary" type="button">
                    View validation details
                </button>
            </div>
        `;

        $("retry").onclick = generate;
        $("viewValidation").onclick = () => {
            $("report").querySelector("details").open = true;
            $("report").scrollIntoView({ behavior: "smooth" });
        };
        return;
    }

    $("results").innerHTML = `
        <div class="results-header">
            <div>
                <p class="eyebrow">03 / Verified Recommendations</p>
                <h2>Recommended for tonight</h2>
                ${remaining ? `<p class="muted" role="status">${remaining} more option${remaining === 1 ? "" : "s"} being checked…</p>` : ""}
            </div>
            <button id="regenerateTop" class="secondary" type="button" ${remaining ? "disabled" : ""}>
                ↻ Draft alternatives
            </button>
        </div>
    `;

    $("regenerateTop").onclick = generate;

    const servingsCount = Number($("people").value);
    const servingsLabel = `${servingsCount} ${servingsCount === 1 ? "serving" : "servings"}`;

    plans.forEach((plan, index) => {

        const card = document.createElement("article");
        card.className = "recipe-card";

        const dishCount = plan.dishes.length;
        const dishLabel = dishCount === 1 ? "1 dish" : `${dishCount} courses`;

        const details = plan.dishes.map(dish => `
            <div class="recipe-section">
                <div class="dish-header">
                    <h3>${escapeHtml(dish.name)}</h3>
                    <span class="badge">${escapeHtml(dish.difficulty)}</span>
                </div>

                <p class="dish-description">
                    ${escapeHtml(dish.description)}
                </p>

                <div class="dish-columns">
                    <div>
                        <h4 class="dish-col-title">Ingredients</h4>
                        ${ingredientList(dish.ingredients)}
                    </div>

                    <div>
                        <div class="flavor-note">
                            <strong>Flavor &amp; balance</strong>
                            <p>${escapeHtml(dish.pairing)}</p>
                        </div>

                        ${$("michelin").checked && dish.upgrade ? `
                            <div class="upgrade">
                                <strong>Chef’s technique &amp; plating</strong>
                                <p>${formatCulinaryText(dish.upgrade)}</p>
                            </div>
                        ` : ""}

                        <details>
                            <summary>Preview method (${dish.steps.length} steps)</summary>
                            <ol>
                                ${dish.steps.map(step =>
            `<li>${formatCulinaryText(step)}</li>`
        ).join("")}
                            </ol>
                        </details>
                    </div>
                </div>
            </div>
        `).join("");

        card.innerHTML = `
            <div class="recipe-meta-bar">
                <div class="recipe-meta-left">
                    <span class="badge">${plan.match}% in pantry</span>
                    <span>${plan.minutes} min</span>
                    <span>·</span>
                    <span>${servingsLabel}</span>
                    <span>·</span>
                    <span>${dishLabel}</span>
                </div>

                ${index === 0 ? `<span class="rank-tag">Best fit</span>` : ""}
            </div>

            <p class="recipe-rationale">
                ${escapeHtml(plan.explanation)}
            </p>

            ${utilizationHtml(plan)}

            ${details}

            ${plan.dishes.length > 1 ? `
                <div class="recipe-section">
                    <h4 class="dish-col-title">Combined menu quantities</h4>
                    ${ingredientList(plan.need)}
                </div>
            ` : ""}

            ${plan.buy.length ? `
                <div class="shopping-delta">
                    <strong>Shopping delta (missing quantities)</strong>
                    ${ingredientList(plan.buy)}
                    <button class="secondary copy" type="button" style="margin-top: 10px;">
                        Copy buy-list
                    </button>
                </div>
            ` : ""}

            <div class="recipe-footer-bar">
                <span class="${plan.buy.length ? "muted" : "good"}">
                    ${plan.buy.length
                ? `${plan.buy.length} extra item${plan.buy.length === 1 ? "" : "s"} needed before cooking`
                : "✓ Every quantity is covered by your current inventory"}
                </span>

                <button class="secondary save-recipe" type="button" aria-pressed="false">♡ Save recipe</button>
                <button class="primary start" type="button">
                    ${plan.buy.length ? "Review & cook →" : "Start cooking →"}
                </button>
            </div>
        `;

        card.querySelector(".start").onclick =
            () => startCooking(index);

        const recipe = recipeSnapshot(plan, servingsCount);
        const saveButton = card.querySelector(".save-recipe");
        function updateSaveButton() {
            const saved = findSavedRecipe(recipe);
            saveButton.textContent = saved ? "♥ Saved" : "♡ Save recipe";
            saveButton.setAttribute("aria-pressed", String(!!saved));
        }
        updateSaveButton();
        saveButton.onclick = () => {
            toggleSavedRecipe(recipe);
            updateSaveButton();
        };

        const copyButton = card.querySelector(".copy");

        if (copyButton) {
            copyButton.onclick = async () => {
                const text = plan.buy.map(item =>
                    `${item.name}: ${item.quantity} ${item.unit}`
                ).join("\n");

                try {
                    await navigator.clipboard.writeText(text);
                    copyButton.textContent = "✓ Copied to clipboard";
                } catch {
                    copyButton.textContent = "Clipboard unavailable";
                }
            };
        }

        $("results").appendChild(card);
    });
}

// =====================================================
// PERSONAL COOKBOOK — read-only historical recipe copies
// =====================================================

function recipeSnapshot(plan, servings) {
    return {
        servings,
        minutes: plan.minutes,
        dishes: plan.dishes.map(dish => ({
            name: dish.name,
            description: dish.description,
            ingredients: dish.ingredients.map(({name, quantity, unit}) => ({name, quantity, unit})),
            steps: [...dish.steps],
            pairing: dish.pairing || "",
            upgrade: dish.upgrade || ""
        }))
    };
}

function validRecipeSnapshot(recipe) {
    return !!recipe && Number.isInteger(recipe.servings) && recipe.servings >= 1 && recipe.servings <= 8 &&
        Number.isFinite(recipe.minutes) && recipe.minutes > 0 &&
        Array.isArray(recipe.dishes) && recipe.dishes.length > 0 &&
        recipe.dishes.every(dish => dish && typeof dish.name === "string" &&
            Array.isArray(dish.ingredients) && dish.ingredients.every(ingredient =>
                ingredient && typeof ingredient.name === "string" &&
                typeof ingredient.unit === "string" && Number.isFinite(ingredient.quantity)) &&
            Array.isArray(dish.steps) && dish.steps.every(step => typeof step === "string"));
}

function recipeKey(recipe) {
    return JSON.stringify([recipe.servings, recipe.minutes, recipe.dishes.map(dish =>
        [dish.name, dish.ingredients.map(i => [i.name, i.quantity, i.unit]), dish.steps])]);
}

function findSavedRecipe(recipe) {
    return savedRecipes.find(entry => recipeKey(entry.recipe) === recipeKey(recipe));
}

function toggleSavedRecipe(recipe) {
    if (!validRecipeSnapshot(recipe)) return;
    const existing = findSavedRecipe(recipe);
    if (existing) {
        savedRecipes = savedRecipes.filter(entry => entry.id !== existing.id);
        $("cookbookMessage").textContent = "Recipe removed from your cookbook.";
    } else {
        // Keep enough headroom for the server's one-megabyte cookbook limit.
        const entry = { id: crypto.randomUUID(), date: new Date().toISOString(), recipe };
        const updated = [entry, ...savedRecipes];
        if (new TextEncoder().encode(JSON.stringify(updated)).length > 800000) {
            $("cookbookMessage").textContent = "Cookbook is full. Remove a saved recipe before adding another.";
            $("cookbook").scrollIntoView({ behavior: "smooth" });
            return;
        }
        savedRecipes = updated;
        $("cookbookMessage").textContent = "Recipe added to your cookbook.";
    }
    save();
    renderCookbook();
}

function recipeDetails(recipe) {
    return `<details class="saved-recipe-details">
        <summary>View recipe · ${escapeHtml(recipe.minutes)} min · ${escapeHtml(recipe.servings)} servings</summary>
        ${recipe.dishes.map(dish => `<div class="saved-dish">
            <h3>${escapeHtml(dish.name)}</h3>
            <p>${escapeHtml(dish.description)}</p>
            <h4>Ingredients</h4>
            <ul class="cookbook-ingredients">${dish.ingredients.map(item =>
                `<li><span>${escapeHtml(item.name)}</span><span>${escapeHtml(item.quantity)} ${escapeHtml(item.unit)}</span></li>`).join("")}</ul>
            <h4>Method</h4>
            <ol>${dish.steps.map(step => `<li>${escapeHtml(step)}</li>`).join("")}</ol>
            ${dish.pairing ? `<p><strong>Flavor &amp; balance:</strong> ${escapeHtml(dish.pairing)}</p>` : ""}
            ${dish.upgrade ? `<p><strong>Chef’s technique:</strong> ${escapeHtml(dish.upgrade)}</p>` : ""}
        </div>`).join("")}
    </details>`;
}

function renderCookbook() {
    $("savedRecipeCount").textContent = `${savedRecipes.length} saved`;
    const container = $("savedRecipeList");
    container.innerHTML = "";
    if (!savedRecipes.length) {
        container.innerHTML = '<p class="muted">No saved recipes yet. Generate a meal and select Save recipe to start your collection.</p>';
        return;
    }
    for (const entry of savedRecipes) {
        const card = document.createElement("article");
        card.className = "saved-recipe-card";
        card.innerHTML = `<div class="heading-row"><strong>${escapeHtml(entry.recipe.dishes.map(dish => dish.name).join(" + "))}</strong>
            <button type="button" class="secondary remove-saved">Remove</button></div>
            <p class="muted">Saved ${escapeHtml(new Date(entry.date).toLocaleDateString())}</p>
            ${recipeDetails(entry.recipe)}`;
        card.querySelector(".remove-saved").onclick = () => {
            toggleSavedRecipe(entry.recipe);
            // Keep all result-card controls consistent if the current plans still exist.
            document.querySelectorAll("#results .save-recipe").forEach((button, index) => {
                const current = plans[index];
                if (!current) return;
                const saved = findSavedRecipe(recipeSnapshot(current, Number($("people").value)));
                button.textContent = saved ? "♥ Saved" : "♡ Save recipe";
                button.setAttribute("aria-pressed", String(!!saved));
            });
        };
        container.appendChild(card);
    }
}

// =====================================================
// COOKING ASSISTANT
// =====================================================

function extractMinutes(stepText) {
    const match = stepText.match(/\b(\d{1,3})\s*(?:-\s*(\d{1,3})\s*)?(?:min|mins|minute|minutes)\b/i);
    if (!match) return null;
    const mins = Number(match[2] || match[1]);
    return mins >= 1 && mins <= 180 ? mins : null;
}

function startCooking(index) {

    stopTimer();

    activePlan = plans[index];

    $("cooking").hidden = false;
    $("cookingMessage").textContent = "";

    $("cookingTitle").textContent =
        activePlan.dishes.map(dish => dish.name).join(" + ");

    $("steps").innerHTML = "";

    if (activePlan.buy.length) {

        $("steps").innerHTML += `
            <div class="shopping-delta">
                <strong>Missing ingredients check</strong>
                ${ingredientList(activePlan.buy)}
                <label style="display:flex; align-items:center; gap:8px; margin-top:12px; cursor:pointer;">
                    <input type="checkbox" id="purchased">
                    <span>I picked up these extra quantities</span>
                </label>
            </div>
        `;
    }

    activePlan.dishes.forEach(dish => {

        $("steps").innerHTML += `
            <div class="recipe-section" style="margin-top:16px; padding-top:16px;">
                <h3>${escapeHtml(dish.name)}</h3>
                ${ingredientList(dish.ingredients)}
            </div>
        `;

        dish.steps.forEach((step, stepIdx) => {

            const detectedMins = extractMinutes(step);

            $("steps").innerHTML += `
                <label class="step">
                    <input type="checkbox" class="cook-check">
                    <span class="step-body">
                        <span class="step-num">${String(stepIdx + 1).padStart(2, "0")}</span>
                        ${formatCulinaryText(step)}
                        ${detectedMins
                    ? `<button type="button" class="step-timer-chip" data-mins="${detectedMins}">Set ${detectedMins}m timer</button>`
                    : ""}
                    </span>
                </label>
            `;
        });

        if ($("michelin").checked && dish.upgrade) {
            $("steps").innerHTML += `
                <div class="upgrade" style="margin-top:12px;">
                    <strong>Chef’s finishing touch</strong>
                    <p>${formatCulinaryText(dish.upgrade)}</p>
                </div>
            `;
        }
    });

    // Wire 1-click inline step timer chips
    $("steps").querySelectorAll(".step-timer-chip").forEach(chip => {
        chip.onclick = e => {
            e.preventDefault();
            e.stopPropagation();
            $("timerMinutes").value = chip.dataset.mins;
            $("startTimer").click();
            document.querySelector(".timer-box").scrollIntoView({
                behavior: "smooth",
                block: "nearest"
            });
        };
    });

    $("steps").querySelectorAll(".cook-check").forEach(box => {
        box.onchange = () => {
            $("cookingMessage").textContent = "";
        };
    });

    $("cooking").scrollIntoView({
        behavior: "smooth"
    });
}

// =====================================================
// COMPLETE MEAL AND DEDUCT PANTRY
// =====================================================

$("finish").onclick = () => {

    if (!activePlan) return;

    const checks = [...document.querySelectorAll(".cook-check")];
    const remaining = checks.filter(c => !c.checked).length;

    if (!checks.length || remaining > 0) {
        $("cookingMessage").textContent =
            `Check off ${remaining} remaining cooking step${remaining === 1 ? "" : "s"} before completing.`;
        return;
    }

    if (activePlan.buy.length && !$("purchased").checked) {
        $("cookingMessage").textContent =
            "Confirm above that you picked up the missing ingredients first.";
        return;
    }

    $("cookingMessage").textContent = "";

    for (const required of activePlan.need) {
        const item = pantry.find(ingredient =>
            clean(ingredient.name) === clean(required.name)
        );

        if (item && item.condition !== "exclude") {
            item.quantity = round(
                Math.max(0, item.quantity - required.quantity)
            );
        }
    }

    cookingHistory.unshift({
        name: activePlan.dishes.map(dish => dish.name).join(" + "),
        date: new Date().toISOString(),
        servings: Number($("people").value),
        priorityUses: activePlan.first.length,
        hadPriority: activePlan.utilization.length > 0,
        rescueScore: activePlan.rescueScore,
        noShopping: activePlan.buy.length === 0,
        utilization: activePlan.utilization,
        recipe: recipeSnapshot(activePlan, Number($("people").value))
    });

    refresh();

    $("pantryMessage").textContent =
        "Meal logged — used quantities deducted from your pantry.";

    $("impact").scrollIntoView({
        behavior: "smooth"
    });
};

// =====================================================
// IMPACT DASHBOARD
// =====================================================

function renderImpact() {

    const mealCount = cookingHistory.length;

    const priorityUses = cookingHistory.reduce(
        (total, meal) => total + meal.priorityUses,
        0
    );

    const withoutShopping = cookingHistory.filter(
        meal => meal.noShopping
    ).length;

    const priorityMeals = cookingHistory.filter(
        meal => meal.hadPriority
    );

    const average = priorityMeals.length
        ? priorityMeals.reduce(
            (total, meal) => total + meal.rescueScore,
            0
        ) / priorityMeals.length
        : 0;

    $("mealCount").textContent = mealCount;
    $("priorityCount").textContent = priorityUses;
    $("noShopCount").textContent = withoutShopping;

    $("averageRescue").textContent =
        priorityMeals.length
            ? `${average.toFixed(1)}%`
            : "—";

    $("impactBar").style.width =
        `${Math.min(100, Math.max(0, average))}%`;

    $("impactMessage").textContent =
        mealCount
            ? "Tracked across finished cooking sessions. Rescue rate reflects the average share of 'Use soon' perishables cooked per meal."
            : "Finish cooking a recipe to start logging rescued perishables and zero-trip dinners.";

    $("historyList").innerHTML = cookingHistory.length
        ? cookingHistory.map(meal => `
            <div class="history-row">
                <strong>${escapeHtml(meal.name)}</strong>
                <p class="muted">
                    ${new Date(meal.date).toLocaleDateString()}
                    · ${escapeHtml(meal.servings)} servings
                    · ${meal.noShopping ? "Zero extra shopping" : "Used shopping delta"}
                </p>
                ${validRecipeSnapshot(meal.recipe) ? recipeDetails(meal.recipe) : ""}
                ${meal.hadPriority ? `
                    <p class="good">
                        ${escapeHtml(meal.rescueScore)}% perishable rescue rate
                    </p>
                ` : ""}
            </div>
        `).join("")
        : `<p class="muted">No cooked meals logged yet.</p>`;
}

$("resetHistory").onclick = () => {
    if (!cookingHistory.length) return;
    if (!window.confirm("Clear your cooking history and impact statistics?")) return;
    cookingHistory = [];
    save();
    renderImpact();
};

// =====================================================
// KITCHEN TIMER (WITH SOFT WEB-AUDIO CHIME)
// =====================================================

function playTimerChime() {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        [523.25, 659.25, 783.99].forEach((freq, i) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.value = freq;
            gain.gain.setValueAtTime(0.12, ctx.currentTime + i * 0.18);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.18 + 0.45);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(ctx.currentTime + i * 0.18);
            osc.stop(ctx.currentTime + i * 0.18 + 0.45);
        });
    } catch {
        // Audio blocked or unsupported; visual cue still triggers
    }
}

function stopTimer() {
    clearInterval(timer);
    timer = null;
    const box = document.querySelector(".timer-box");
    if (box) box.classList.remove("timer-done");
    const mins = Number($("timerMinutes")?.value) || 5;
    $("timerDisplay").textContent = `${String(mins).padStart(2, "0")}:00`;
}

$("startTimer").onclick = () => {

    const minutes = Number($("timerMinutes").value);

    if (!Number.isInteger(minutes) ||
        minutes < 1 ||
        minutes > 180) {

        $("cookingMessage").textContent =
            "Set the timer between 1 and 180 minutes.";
        return;
    }

    $("cookingMessage").textContent = "";
    stopTimer();

    const box = document.querySelector(".timer-box");
    const end = Date.now() + minutes * 60000;

    function tick() {

        const remaining = Math.max(
            0,
            Math.ceil((end - Date.now()) / 1000)
        );

        const mins = Math.floor(remaining / 60);
        const secs = remaining % 60;

        $("timerDisplay").textContent =
            String(mins).padStart(2, "0") +
            ":" +
            String(secs).padStart(2, "0");

        if (remaining === 0) {
            clearInterval(timer);
            timer = null;
            $("timerDisplay").textContent = "Time’s up!";
            if (box) box.classList.add("timer-done");
            playTimerChime();
        }
    }

    tick();
    timer = setInterval(tick, 1000);
};

$("stopTimer").onclick = stopTimer;

// =====================================================
// IMAGE RECOGNITION
// =====================================================

function readImage(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

$("scan").onclick = async () => {

    const accountAtScan = accountSync.epoch();
    const file = $("photo").files[0];

    if (!file) {
        $("scanStatus").textContent =
            "Choose a JPG or PNG photo first.";
        return;
    }

    if (!["image/jpeg", "image/png"].includes(file.type)
        || file.size > 4 * 1024 * 1024) {

        $("scanStatus").textContent =
            "Upload a JPG or PNG under 4 MB.";
        return;
    }

    $("scan").disabled = true;
    $("scanStatus").textContent = "Reading photo...";

    try {

        const image = await readImage(file);
        const detected = await api("/api/scan", { image });
        if (accountAtScan !== accountSync.epoch()) return;

        let added = 0;

        for (const name of detected) {

            if (pantry.length >= 60) break;

            if (pantry.some(item =>
                clean(item.name) === clean(name))) {
                continue;
            }

            pantry.push({
                name: clean(name),
                quantity: 1,
                unit: "pieces",
                condition: "normal",
                unconfirmed: true
            });

            added++;
        }

        refresh();

        $("scanStatus").textContent =
            detected.length
                ? `Found ${detected.join(", ")} (${added} added). Adjust quantities or units if needed.`
                : "No clear ingredients spotted — try a closer angle or add manually.";

    } catch (error) {

        if (accountAtScan === accountSync.epoch()) $("scanStatus").textContent = error.message;

    } finally {

        if (accountAtScan === accountSync.epoch()) $("scan").disabled = false;
    }
};

// =====================================================
// VALIDATION LABORATORY
// =====================================================

$("runTests").onclick = async () => {

    $("runTests").disabled = true;
    $("testResults").textContent = "Executing validation cases...";

    try {

        const tests = await api("/api/lab");
        const passed = tests.filter(test => test.passed).length;

        $("testResults").innerHTML = `
            <h3 class="${passed === tests.length ? "good" : "bad"}" style="margin-top:16px; font-family:var(--font-mono); font-size:15px;">
                ${passed}/${tests.length} guardrails passing
            </h3>

            ${tests.map(test => `
                <div class="test-row">
                    <strong class="${test.passed ? "good" : "bad"}" style="font-family:var(--font-mono);">
                        ${test.passed ? "PASS" : "FAIL"} · ${escapeHtml(test.name)}
                    </strong>
                    <p class="muted">${escapeHtml(test.explanation)}</p>
                </div>
            `).join("")}
        `;

    } catch (error) {

        $("testResults").textContent = error.message;

    } finally {

        $("runTests").disabled = false;
    }
};

// =====================================================
// INITIALIZE APPLICATION
// =====================================================

async function initialize() {

    load();
    renderPantry();
    renderImpact();
    renderCookbook();
    updateMode();
    void accountSync.initialize();

    try {

        const status = await api("/api/status");

        const providerName =
            status.provider === "adaption"
                ? "Adaption"
                : "Gemini";

        $("modelStatus").textContent = status.model || "";

        if (status.configured) {
            $("providerStatus").textContent = `${providerName} · Ready`;
            $("providerStatus").className = "good";
            $("providerStatus").parentElement.title =
                `${providerName} (${status.model})`;
        } else {
            $("providerStatus").textContent = `${providerName} · Unavailable`;
            $("providerStatus").className = "bad";
            $("status").textContent =
                "The shared AI service is temporarily unavailable. You can still run the validation suite.";
        }

    } catch (error) {

        $("providerStatus").textContent = "Offline";
        $("providerStatus").className = "bad";
        $("status").textContent = error.message;
    }
}

initialize();