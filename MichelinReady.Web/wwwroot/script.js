let plans = [];

let activePlan = null;

let revision = 0;

let timer = null;

let totalRecipeRequests = 0;
let mealGeneration = null;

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
        $("generate").textContent = uiText("Plan tonight’s meal →");
    }

    plans = [];

    activePlan = null;

    stopTimer();

    $("results").innerHTML = "";

    $("report").hidden = true;

    $("cooking").hidden = true;
    $("mealLogged").hidden = true;
    $("cookbookMessage").textContent = "";
    $("recipeSaveFeedback").hidden = true;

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

    name = canonicalIngredientName(name);
    if (containsHan(name)) {
        $("pantryMessage").textContent = uiText("Unsupported Chinese ingredient name. Choose a suggestion or enter its specific English name.");
        return false;
    }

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
        item => canonicalIngredientName(item.name) === name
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

// Only unlisted Chinese names reach the AI. Confirmation is always explicit,
// including when reusing a private, previously confirmed suggestion.
let ingredientRecognition = null;

function cancelIngredientRecognition() {
    ingredientRecognition?.controller.abort();
    ingredientRecognition = null;
    $("ingredientRecognition").hidden = true;
    $("recognitionEnglish").value = "";
    $("recognitionEnglish").disabled = true;
    $("recognitionConfirm").disabled = true;
    $("add").disabled = false;
}

async function requestIngredientRecognition(raw, onConfirm, fromRename = false) {
    cancelIngredientRecognition();
    const name = clean(raw.normalize("NFKC"));
    if (!validChineseIngredientInput(name)) {
        $("pantryMessage").textContent = uiText("Enter one Chinese ingredient name (up to 80 characters).");
        return;
    }
    const pending = { name, onConfirm, controller: new AbortController(), epoch: accountSync.epoch() };
    ingredientRecognition = pending;
    $("pantryMessage").textContent = "";
    $("ingredientRecognition").hidden = false;
    const current = () => ingredientRecognition === pending && pending.epoch === accountSync.epoch();
    const showSuggestion = (english, message) => {
        if (!current()) return;
        $("recognitionStatus").textContent = uiFormat(message, { name });
        $("recognitionEnglish").value = confirmedEnglishName(english);
        $("recognitionEnglish").disabled = false;
        $("recognitionConfirm").disabled = !confirmedEnglishName(english);
        $("add").disabled = false;
        if (fromRename) $("ingredientRecognition").scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
    if (confirmedIngredientNames.has(name)) {
        showSuggestion(confirmedIngredientNames.get(name), 'Your previously confirmed name for “{name}”. Review or edit it before confirming.');
        return;
    }
    $("add").disabled = true;
    $("recognitionStatus").textContent = uiFormat('Looking up “{name}” with AI…', { name });
    if (fromRename) $("ingredientRecognition").scrollIntoView({ block: "nearest", behavior: "smooth" });
    try {
        const result = await api("/api/translate-ingredient", { name }, pending.controller.signal);
        const suggested = confirmedEnglishName(result?.englishName);
        showSuggestion(suggested, suggested
            ? 'AI suggested an English name for “{name}”. Review or edit it before confirming.'
            : 'Could not identify “{name}” confidently. Enter its exact English name, or cancel.');
    } catch {
        showSuggestion("", 'AI lookup unavailable for “{name}”. Enter its exact English name, or cancel.');
    }
}

$("recognitionCancel").onclick = cancelIngredientRecognition;
$("recognitionEnglish").oninput = () => {
    $("recognitionConfirm").disabled = !confirmedEnglishName($("recognitionEnglish").value);
};
$("recognitionEnglish").onkeydown = event => {
    if (event.key === "Enter") { event.preventDefault(); $("recognitionConfirm").click(); }
    if (event.key === "Escape") cancelIngredientRecognition();
};
$("recognitionConfirm").onclick = () => {
    const pending = ingredientRecognition;
    if (!pending || pending.epoch !== accountSync.epoch()) { cancelIngredientRecognition(); return; }
    const english = confirmedEnglishName($("recognitionEnglish").value);
    if (!english) { $("recognitionStatus").textContent = uiText("Enter one exact English ingredient name."); return; }
    if (!pending.onConfirm(english)) return;
    rememberIngredientName(pending.name, english);
    cancelIngredientRecognition();
    save();
    renderPantry();
};
for (const id of ["name", "quantity", "unit"]) {
    $(id).addEventListener("input", () => { if (ingredientRecognition) cancelIngredientRecognition(); });
}

$("add").onclick = () => {
    const raw = $("name").value;
    const name = canonicalIngredientName(raw);
    const quantity = Number($("quantity").value);
    const unit = $("unit").value;
    const add = english => {
        const success = addIngredient(english, quantity, unit);
        if (success) {
            $("name").value = "";
            $("quantity").value = 1;
            $("name").focus();
        }
        return success;
    };
    if (containsHan(name)) {
        if (!Number.isFinite(quantity) || quantity < 0 || quantity > 100000 || quantity !== round(quantity)) {
            $("pantryMessage").textContent = "Enter a quantity with up to 3 decimal places.";
            return;
        }
        void requestIngredientRecognition(raw, add);
    } else {
        cancelIngredientRecognition();
        add(name);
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
function getExpiryStatus(expiryDate) {
    if (!expiryDate) return null;

    const now = new Date();

    const today = Date.UTC(
        now.getFullYear(),
        now.getMonth(),
        now.getDate()
    );

    const expiry = new Date(
        `${expiryDate}T00:00:00Z`
    ).getTime();

    if (!Number.isFinite(expiry)) return null;

    const days = Math.round(
        (expiry - today) / 86400000
    );

    if (days < 0) {
        return {
            label: uiText("Date passed — review item"),
            type: "expired"
        };
    }

    if (days === 0) {
        return {
            label: uiText("Date is today"),
            type: "soon"
        };
    }

    return {
        label: uiFormat(days === 1 ? "{n} day remaining" : "{n} days remaining", { n: days }),
        type: days <= 3 ? "soon" : "fresh"
    };
}

function getExpiryCandidates() {
    return pantry.filter(item =>
        item.quantity > 0 &&
        item.condition === "normal" &&
        getExpiryStatus(item.expiryDate)?.type === "soon"
    );
}

function updateExpiryRescueButton() {
    const candidates = getExpiryCandidates();
    const button = $("prioritiseExpiry");

    button.hidden = candidates.length === 0;

    button.textContent =
        uiFormat(candidates.length === 1 ? "Prioritise {n} approaching-expiry ingredient" : "Prioritise {n} approaching-expiry ingredients", { n: candidates.length });
}

$("prioritiseExpiry").onclick = () => {
    const candidates = getExpiryCandidates();

    candidates.forEach(item => {
        item.condition = "first";
    });

    refresh();

    $("pantryMessage").textContent =
        uiFormat("{n} ingredient(s) marked as Use soon.", { n: candidates.length });
};

function renderPantry() {

    $("ingredients").innerHTML = "";

    updateExpiryRescueButton();

    if (!pantry.length) {

        $("ingredients").innerHTML = `
            <div class="empty">
                <h3>${uiText("Nothing on the counter yet")}</h3>
                <p>${uiText("Add ingredients above, scan a photo, or load the sample fridge to test.")}</p>
            </div>
        `;

        return;
    }

    pantry.forEach((item, index) => {

        const expiryStatus = getExpiryStatus(item.expiryDate);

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
                    <button class="ingredient-name-btn" type="button" title="${uiText("Click to rename")}">
                        ${escapeHtml(ingredientDisplayName(item.name))}
                    </button>
                    ${item.unconfirmed ? `<span class="unconfirmed-tag">${uiText("check qty")}</span>` : ""}
                </div>

                <button class="remove" type="button" aria-label="${uiText("Remove ingredient")}">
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
                    aria-label="${uiText("Available quantity")}"
                    value="${escapeHtml(item.quantity)}">

                <select class="unit" aria-label="${uiText("Unit")}">
                    ${units.map(unit => `
                        <option value="${unit}" ${unit === item.unit ? "selected" : ""}>
                            ${uiText(unit)}
                        </option>
                    `).join("")}
                </select>
            </div>

            <label class = "ingredient-expiry">
                <span>${uiText("Expiry date (optional)")}</span>
                <input
                    type="date"
                    class="expiry-date"
                    value="${escapeHtml(item.expiryDate || "")}">
            </label>

            ${expiryStatus ? `
                <span class="expiry-badge ${expiryStatus.type}">
                    ${escapeHtml(expiryStatus.label)}
                </span>
            ` : ""}

            <div class="condition-pills" role="group" aria-label="${uiText("Ingredient priority")}">
                <button type="button" data-cond="normal" class="${item.condition === "normal" ? "active" : ""}">
                    ${uiText("Normal")}
                </button>
                <button type="button" data-cond="first" class="${item.condition === "first" ? "active" : ""}">
                    ${uiText("Use soon")}
                </button>
                <button type="button" data-cond="exclude" class="${item.condition === "exclude" ? "active" : ""}">
                    ${uiText("Exclude")}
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

            let cancelled = false;
            const finishRename = newName => {
                if (!pantry.includes(item)) {
                    $("pantryMessage").textContent = uiText("Ingredient no longer in pantry.");
                    return false;
                }
                if (!newName || newName.length > 80) { renderPantry(); return false; }
                if (pantry.some(other => other !== item && canonicalIngredientName(other.name) === newName)) {
                    $("pantryMessage").textContent = `"${newName}" is already in your pantry.`;
                    renderPantry();
                    return false;
                }
                item.name = newName;
                delete item.unconfirmed;
                refresh();
                return true;
            };
            const commit = () => {
                if (cancelled || !pantry.includes(item)) return;
                const raw = input.value;
                const newName = canonicalIngredientName(raw);
                if (containsHan(newName)) {
                    renderPantry();
                    void requestIngredientRecognition(raw, finishRename, true);
                } else finishRename(newName);
            };

            input.onkeydown = e => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    input.blur();
                } else if (e.key === "Escape") {
                    cancelled = true;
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
            updateExpiryRescueButton();
        };

        // Change measurement unit
        card.querySelector(".unit").onchange = event => {
            item.unit = event.target.value;
            save();
            invalidate();
        };

        // Change expiry date
        card.querySelector(".expiry-date").onchange = event => {
            if (event.target.value) {
                item.expiryDate = event.target.value;
            } else {
                delete item.expiryDate;
            }

            save();
            renderPantry();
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
        uiText(descriptions[$("mode").value]);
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

    const canonicalNames = pantry.map(item => canonicalIngredientName(item.name));
    if (canonicalNames.some(containsHan)) {
        $("status").textContent = uiText("Check unsupported Chinese ingredient names in your pantry before planning.");
        return;
    }
    if (new Set(canonicalNames).size !== canonicalNames.length) {
        $("status").textContent = uiText("Some pantry items have the same ingredient identity. Combine or rename them before planning.");
        return;
    }

    if (!pantry.some(item =>
        item.quantity > 0 &&
        item.condition !== "exclude")) {

        $("status").textContent =
            uiText("Add at least one available ingredient with a quantity above 0.");
        return;
    }

    if (pantry.some(item =>
        !Number.isFinite(item.quantity) ||
        item.quantity < 0 ||
        item.quantity > 100000 ||
        item.quantity !== round(item.quantity))) {

        $("status").textContent =
            uiText("Check your ingredient quantities (up to 3 decimal places).");
        return;
    }

    if ($("mode").value === "Rescue" &&
        !pantry.some(item =>
            item.quantity > 0 &&
            item.condition === "first")) {

        $("status").textContent =
            uiText("Flag at least one perishable item as 'Use soon' for Waste Rescue mode.");
        return;
    }

    const people = Number($("people").value);

    if (!Number.isInteger(people) ||
        people < 1 ||
        people > 8) {

        $("status").textContent =
            uiText("Choose between 1 and 8 servings.");
        return;
    }

    const request = {
        ingredients: pantry.map(item => ({ ...item, name: canonicalIngredientName(item.name) })),
        people,
        minutes: Number($("minutes").value),
        mode: $("mode").value,
        vegan: $("vegan").checked,
        menu: $("menu").checked,
        michelin: $("michelin").checked,
        cuisine: $("cuisine").value,
        custom: $("custom").value,
        language: currentLanguage
    };

    invalidate();

    const currentRevision = revision;
    const controller = new AbortController();
    mealGeneration = controller;
    const requestedOptions = Number($("mealOptions").value);

    $("generate").disabled = true;
    $("generate").textContent = uiText("Planning meals & verifying quantities...");

    $("results").innerHTML = `
        <div class="loading">
            <div class="spinner"></div>
            <h2>${uiMarkup("Drafting tonight’s options")}</h2>
            <p class="muted">
                ${uiMarkup("Each meal is generated and checked independently. Verified recommendations will appear as they finish.")}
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
                plan.translationRequested = request.language === "zh";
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
        $("apiUsage").textContent = uiFormat("Session requests: {n}", { n: totalRecipeRequests });
        renderReport(combined);

        if (plans.length || completed === requestedOptions) {
            const firstVisibleResult = !document.querySelector("#results .recipe-card");
            renderResults(requestedOptions - completed, warnings, combined.trace);
            if (firstVisibleResult && !activePlan) {
                $("results").scrollIntoView({ behavior: "smooth" });
            }
        }
        const progress = uiFormat("{n} of {total} verified meal options", { n: plans.length, total: requestedOptions });
        $("status").textContent = completed < requestedOptions
            ? uiFormat("{progress} ready · {n} still checking…", { progress, n: requestedOptions - completed })
            : plans.length < requestedOptions
                ? `${uiFormat("{progress} ready.", { progress })} ${warnings[0] || uiText("Some alternatives did not pass the checks or were duplicates.")}`
                : uiFormat("{progress} ready.", { progress });
    }

    try {
        await Promise.allSettled(
            Array.from({ length: requestedOptions }, (_, index) => generateOption(index + 1))
        );

    } finally {
        if (mealGeneration === controller) {
            mealGeneration = null;
            $("generate").disabled = false;
            $("generate").textContent = uiText("Plan tonight’s meal →");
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
                <small>${uiMarkup(label)}</small>
                <strong>${value}</strong>
            </div>
        `).join("");

    $("trace").innerHTML =
        report.trace.map(entry => {

            const success =
                entry.status === "Accepted" ||
                entry.status === "Corrected" || entry.status === "Translation accepted";

            return `
                <div class="trace-row">
                    <strong class="${success ? "good" : "bad"}">
                        ${entry.attempt ? `${uiMarkup("Pass {n}", { n: entry.attempt })} · ` : ""}${entry.id ? `${uiMarkup("Draft {n}", { n: entry.id })} · ` : ""}${uiMarkup(entry.status)}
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
            .map(p => canonicalIngredientName(p.name))
    );

    return `
        <ul class="cookbook-ingredients">
            ${items.map(item => {
        const isRescued = prioritySet.has(canonicalIngredientName(item.name));
        return `
                    <li>
                        <span class="ing-name">
                            ${ingredientNameMarkup(item.name)}
                            ${isRescued ? `<span class="rescue-dot" title="${escapeHtml(uiText("Rescues a 'Use soon' item"))}"></span>` : ""}
                        </span>
                        <span class="ing-qty">
                            ${escapeHtml(item.quantity)} ${uiMarkup(item.unit)}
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
                <strong>${plan.rescueScore}% ${uiMarkup("perishable rescue rate")}</strong>
                <small>${uiMarkup("Share of \"Use soon\" items cooked in this meal")}</small>
            </div>

            <div class="rescue-grid">
                ${plan.utilization.map(item => `
                    <div class="rescue-item">
                        <small>
                            <span>${ingredientNameMarkup(item.name)}</span>
                            <span>${item.used}/${item.available} ${uiMarkup(item.unit)} (${item.percentage}%)</span>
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

// Localized prose is display-only. English recipe steps remain the cooking reference.
function localizedRecipeText(original, translated, culinary = false) {
    const english = culinary ? formatCulinaryText(original) : escapeHtml(original);
    if (typeof translated !== "string" || !translated.trim()) return english;
    const chinese = escapeHtml(translated);
    if (culinary) {
        return '<span data-recipe-zh lang="zh-Hans"' + (currentLanguage === "zh" ? "" : " hidden") +
            '>' + chinese + '<br></span><span lang="en">' + english + '</span>';
    }
    return '<span data-recipe-zh lang="zh-Hans"' + (currentLanguage === "zh" ? "" : " hidden") +
        '>' + chinese + '</span><span data-recipe-en lang="en"' + (currentLanguage === "zh" ? " hidden" : "") +
        '>' + english + '</span>';
}

function recipeExplanationMarkup(plan) {
    const english = plan.explanation || "";
    const rescue = english.match(/^Uses (\d+(?:\.\d+)?)% of your priority ingredients on average, without extra shopping\.$/);
    const match = english.match(/^Matches (\d+(?:\.\d+)?)% of required ingredient types and uses (\d+) priority ingredient\(s\)\.$/);
    const chinese = rescue ? `平均使用${rescue[1]}%的优先食材，无需额外采购。`
        : match ? `现有食材满足${match[1]}%的所需食材种类，使用${match[2]}种优先食材。` : "";
    return localizedRecipeText(english, chinese);
}

function recipeTranslationNote(plan) {
    const key = plan.chineseDishes
        ? (plan.chineseTranslationPartial
            ? "Some Chinese fields could not be verified. Those fields stay in English; English instructions remain the reference."
            : "AI-assisted Chinese translation. English instructions remain the reference.")
        : plan.translationRequested
            ? "Chinese translation unavailable. Showing the original verified English recipe."
            : "Generate in Chinese mode to request a Chinese translation.";
    return '<p class="muted" data-recipe-zh' + (currentLanguage === "zh" ? "" : " hidden") + '>' + uiMarkup(key) + '</p>';
}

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
                <h2>${uiMarkup(title)}</h2>
                <p class="muted">${uiMarkup(advice)}</p>
                ${failures.length ? `
                    <div role="alert">
                        <strong>${uiMarkup("AI request issues")}</strong>
                        <ul>${failures.map(reason => `<li>${escapeHtml(reason)}</li>`).join("")}</ul>
                    </div>` : ""}
                ${reasons.length ? `
                    <div>
                        <strong>${uiMarkup("Why recipes were rejected")}</strong>
                        <ul>${reasons.map(reason => `<li>${escapeHtml(reason)}</li>`).join("")}</ul>
                    </div>` : ""}
                <button id="retry" class="secondary" type="button">
                    ${uiMarkup("Try again")}
                </button>
                <button id="viewValidation" class="secondary" type="button">
                    ${uiMarkup("View validation details")}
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

    $("recipeSaveFeedback").hidden = false;
    $("results").innerHTML = `
        <div class="results-header">
            <div>
                <p class="eyebrow">${uiMarkup("03 / Verified Recommendations")}</p>
                <h2>${uiMarkup("Recommended for tonight")}</h2>
                ${remaining ? `<p class="muted" role="status">${uiMarkup(remaining === 1 ? "{n} more option being checked…" : "{n} more options being checked…", { n: remaining })}</p>` : ""}
            </div>
            <button id="regenerateTop" class="secondary" type="button" ${remaining ? "disabled" : ""}>
                ${uiMarkup("↻ Draft alternatives")}
            </button>
        </div>
    `;

    $("regenerateTop").onclick = generate;

    const servingsCount = Number($("people").value);
    const servingsLabel = uiMarkup(servingsCount === 1 ? "{n} serving" : "{n} servings", { n: servingsCount });

    plans.forEach((plan, index) => {

        const card = document.createElement("article");
        card.className = "recipe-card";

        const dishCount = plan.dishes.length;
        const dishLabel = dishCount === 1 ? uiMarkup("1 dish") : uiMarkup("{n} courses", { n: dishCount });

        const details = plan.dishes.map((dish, dishIdx) => `
            <div class="recipe-section">
                <div class="dish-header">
                    <h3>${localizedRecipeText(dish.name, plan.chineseDishes?.[dishIdx]?.name)}</h3>
                    <span class="badge">${uiMarkup(dish.difficulty)}</span>
                </div>

                <p class="dish-description">
                    ${localizedRecipeText(dish.description, plan.chineseDishes?.[dishIdx]?.description)}
                </p>

                <div class="dish-columns">
                    <div>
                        <h4 class="dish-col-title">${uiMarkup("Ingredients")}</h4>
                        ${ingredientList(dish.ingredients)}
                    </div>

                    <div>
                        <div class="flavor-note">
                            <strong>${uiMarkup("Flavor & balance")}</strong>
                            <p>${localizedRecipeText(dish.pairing, plan.chineseDishes?.[dishIdx]?.pairing)}</p>
                        </div>

                        ${$("michelin").checked && dish.upgrade ? `
                            <div class="upgrade">
                                <strong>${uiMarkup("Chef’s technique & plating")}</strong>
                                <p>${localizedRecipeText(dish.upgrade, plan.chineseDishes?.[dishIdx]?.upgrade, true)}</p>
                            </div>
                        ` : ""}

                        <details>
                            <summary>${uiMarkup("Preview method ({n} steps)", { n: dish.steps.length })}</summary>
                            <ol>
                                ${dish.steps.map((step, stepIdx) =>
            `<li>${localizedRecipeText(step, plan.chineseDishes?.[dishIdx]?.steps?.[stepIdx], true)}</li>`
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
                    <span class="badge">${plan.match}% ${uiMarkup("in pantry")}</span>
                    <span>${plan.minutes} ${uiMarkup("min")}</span>
                    <span>·</span>
                    <span>${servingsLabel}</span>
                    <span>·</span>
                    <span>${dishLabel}</span>
                </div>

                ${index === 0 ? `<span class="rank-tag">${uiMarkup("Best fit")}</span>` : ""}
            </div>

            <p class="recipe-rationale">
                ${recipeExplanationMarkup(plan)}
            </p>

            ${recipeTranslationNote(plan)}

            ${utilizationHtml(plan)}

            ${details}

            ${plan.dishes.length > 1 ? `
                <div class="recipe-section">
                    <h4 class="dish-col-title">${uiMarkup("Combined menu quantities")}</h4>
                    ${ingredientList(plan.need)}
                </div>
            ` : ""}

            ${plan.buy.length ? `
                <div class="shopping-delta">
                    <strong>${uiMarkup("Shopping delta (missing quantities)")}</strong>
                    ${ingredientList(plan.buy)}
                    <button class="secondary copy copy-shopping-list" type="button">
                        ${uiMarkup("Copy buy-list")}
                    </button>
                </div>
            ` : ""}

            <div class="recipe-footer-bar">
                <span class="${plan.buy.length ? "muted" : "good"}">
                    ${plan.buy.length
                ? uiMarkup(plan.buy.length === 1 ? "{n} extra item needed before cooking" : "{n} extra items needed before cooking", { n: plan.buy.length })
                : uiMarkup("✓ Every quantity is covered by your current inventory")}
                </span>

                <button class="secondary save-recipe" type="button" aria-pressed="false">${uiMarkup("♡ Save recipe")}</button>
                <button class="primary start" type="button">
                    ${uiMarkup(plan.buy.length ? "Review & cook →" : "Start cooking →")}
                </button>
            </div>

            <p class="card-save-feedback" aria-hidden="true"></p>
        `;

        card.querySelector(".start").onclick =
            () => startCooking(index);

        const recipe = recipeSnapshot(plan, servingsCount);
        const saveButton = card.querySelector(".save-recipe");
        function updateSaveButton() {
            const saved = findSavedRecipe(recipe);
            saveButton.innerHTML = uiMarkup(saved ? "♥ Saved" : "♡ Save recipe");
            saveButton.setAttribute("aria-pressed", String(!!saved));
        }
        updateSaveButton();
        saveButton.onclick = () => {
            $("cookbookMessage").textContent = "";

            toggleSavedRecipe(recipe);
            updateSaveButton();

            document.querySelectorAll(".card-save-feedback").forEach(element => {
                element.textContent = "";
            });

            card.querySelector(".card-save-feedback").textContent =
                $("cookbookMessage").textContent;
        };

        const copyButton = card.querySelector(".copy");

        if (copyButton) {
            copyButton.onclick = async () => {
                const text = plan.buy.map(item =>
                    `${item.name}: ${item.quantity} ${item.unit}`
                ).join("\n");

                try {
                    await navigator.clipboard.writeText(text);
                    copyButton.innerHTML = uiMarkup("✓ Copied to clipboard");
                } catch {
                    copyButton.innerHTML = uiMarkup("Clipboard unavailable");
                }
            };
        }

        $("results").appendChild(card);
    });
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

    $("cookingTitle").innerHTML =
        activePlan.dishes.map((dish, dishIdx) => localizedRecipeText(dish.name, activePlan.chineseDishes?.[dishIdx]?.name)).join(" + ");

    $("steps").innerHTML = recipeTranslationNote(activePlan);

    if (activePlan.buy.length) {

        $("steps").innerHTML += `
            <div class="shopping-delta">
                <strong>${uiMarkup("Missing ingredients check")}</strong>
                ${ingredientList(activePlan.buy)}
                <label class="purchase-confirmation">
                    <input type="checkbox" id="purchased">
                    <span>${uiMarkup("I picked up these extra quantities")}</span>
                </label>
            </div>
        `;
    }

    activePlan.dishes.forEach((dish, dishIdx) => {

        $("steps").innerHTML += `
            <div class="recipe-section cooking-recipe-section">
                <h3>${localizedRecipeText(dish.name, activePlan.chineseDishes?.[dishIdx]?.name)}</h3>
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
                        ${localizedRecipeText(step, activePlan.chineseDishes?.[dishIdx]?.steps?.[stepIdx], true)}
                        ${detectedMins
                    ? `<button type="button" class="step-timer-chip" data-mins="${detectedMins}">${uiMarkup("Set {n}m timer", { n: detectedMins })}</button>`
                    : ""}
                    </span>
                </label>
            `;
        });

        if ($("michelin").checked && dish.upgrade) {
            $("steps").innerHTML += `
                <div class="upgrade finishing-touch">
                    <strong>${uiMarkup("Chef’s finishing touch")}</strong>
                    <p>${localizedRecipeText(dish.upgrade, activePlan.chineseDishes?.[dishIdx]?.upgrade, true)}</p>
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
            uiFormat(remaining === 1 ? "Check off {n} remaining cooking step before completing." : "Check off {n} remaining cooking steps before completing.", { n: remaining });
        return;
    }

    if (activePlan.buy.length && !$("purchased").checked) {
        $("cookingMessage").textContent =
            uiText("Confirm above that you picked up the missing ingredients first.");
        return;
    }

    $("cookingMessage").textContent = "";

    let priorityWeightGrams = 0;

    for (const required of activePlan.need) {
        const item = pantry.find(ingredient =>
            canonicalIngredientName(ingredient.name) === canonicalIngredientName(required.name)
        );

        if (item && item.condition !== "exclude") {
            const previousQuantity = item.quantity;

            item.quantity = round(
                Math.max(0, item.quantity - required.quantity)
            );

            const consumed = previousQuantity - item.quantity;

            if (item.condition === "first" &&
                required.unit === item.unit) {

                if (item.unit === "g") {
                    priorityWeightGrams += consumed;
                } else if (item.unit === "kg") {
                    priorityWeightGrams += consumed * 1000;
                }
            }
        }
    }

    cookingHistory.unshift({
        name: activePlan.dishes.map(dish => dish.name).join(" + "),
        date: new Date().toISOString(),
        servings: Number($("people").value),
        priorityUses: activePlan.first.length,
        priorityWeightGrams: round(priorityWeightGrams),
        hadPriority: activePlan.utilization.length > 0,
        rescueScore: activePlan.rescueScore,
        noShopping: activePlan.buy.length === 0,
        utilization: activePlan.utilization,
        recipe: recipeSnapshot(activePlan, Number($("people").value))
    });

    refresh();

    $("pantryMessage").textContent =
        uiText("Meal logged — used quantities deducted from your pantry.");

    $("mealLogged").hidden = false;
    $("mealLogged").scrollIntoView({ behavior: "smooth" });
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
            uiText("Set the timer between 1 and 180 minutes.");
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
            $("timerDisplay").textContent = uiText("Time’s up!");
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
                canonicalIngredientName(item.name) === canonicalIngredientName(name))) {
                continue;
            }

            pantry.push({
                name: canonicalIngredientName(name),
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
                ? `Found ${detected.join(", ")} (${added} added). Review ingredient names, confirm quantities and units, and add any missing items.`
                : "No ingredients could be identified confidently. Try a clearer, closer photo or add ingredients manually.";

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
            <h3 class="validation-summary ${passed === tests.length ? "good" : "bad"}">
                ${passed}/${tests.length} guardrails passing
            </h3>

            ${tests.map(test => `
                <div class="test-row">
                    <strong class="validation-result ${test.passed ? "good" : "bad"}">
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

function redrawKitchen() {
    cancelIngredientRecognition();
    invalidate();
    renderPantry();
    updateMode();
    $("scan").disabled = false;
    $("scanStatus").textContent = "";
    $("photo").value = "";
    $("pantryMessage").textContent = "";
}

async function initialize() {

    populateIngredientSuggestions();
    load();
    renderPantry();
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

$("recipesNav").addEventListener("click", function () {
    this.href = plans.length > 0 ? "#results" : "#mealSetup";
});

document.addEventListener("michelinready:languagechange", () => {
    renderPantry();
    updateMode();
    document.querySelectorAll("[data-recipe-zh]").forEach(el => el.hidden = currentLanguage !== "zh");
    document.querySelectorAll("[data-recipe-en]").forEach(el => el.hidden = currentLanguage === "zh");
    $("generate").textContent = uiText(mealGeneration ? "Planning meals & verifying quantities..." : "Plan tonight’s meal →");
    $("apiUsage").textContent = uiFormat("Session requests: {n}", { n: totalRecipeRequests });
    if (document.querySelector(".timer-box")?.classList.contains("timer-done")) {
        $("timerDisplay").textContent = uiText("Time's up!");
    }
});

initialize();