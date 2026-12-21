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

let plans = [];

let activePlan = null;

let revision = 0;

let timer = null;

let totalRecipeRequests = 0;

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

    try {

        localStorage.setItem(
            storageKey,
            JSON.stringify({
                pantry,
                cookingHistory
            })
        );

    } catch {

        $("pantryMessage").textContent =
            "Local storage unavailable. Changes are temporary.";
    }
}

function load() {

    try {

        const data = JSON.parse(
            localStorage.getItem(storageKey)
        );

        if (!data) return;

        if (Array.isArray(data.pantry)) {

            pantry = data.pantry.filter(item =>

                item &&
                typeof item.name === "string" &&
                item.name.trim().length > 0 &&
                Number.isFinite(item.quantity) &&
                item.quantity >= 0 &&
                item.quantity <= 100000 &&
                units.includes(item.unit) &&
                ["normal", "first", "exclude"]
                    .includes(item.condition)
            );
        }

        if (Array.isArray(data.cookingHistory)) {

            cookingHistory = data.cookingHistory.filter(
                meal =>
                    meal &&
                    typeof meal.name === "string" &&
                    Number.isFinite(meal.rescueScore) &&
                    Number.isFinite(meal.priorityUses)
            );
        }

    } catch {

        pantry = [];

        cookingHistory = [];
    }
}

// =====================================================
// BACKEND API CONNECTION
// =====================================================

async function api(url, body) {

    let response;

    try {

        response = await fetch(
            url,
            body === undefined
                ? {}
                : {
                    method: "POST",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify(body)
                }
        );

    } catch {

        throw new Error(
            "Cannot connect to the backend. " +
            "Check whether dotnet run is running."
        );
    }

    const text = await response.text();

    let data;

    try {

        data = text ? JSON.parse(text) : null;

    } catch {

        throw new Error(
            `Unexpected server response (${response.status}). ` +
            "Check the VS Code terminal."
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
                "This ingredient already uses another unit. " +
                "Edit the existing card.";

            return false;
        }

        if (!confirm(
            `${name} already exists. Combine quantities?`
        )) {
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

    } else {

        if (pantry.length >= 60) {

            $("pantryMessage").textContent =
                "Maximum 60 ingredients.";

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

                <h3>🧺 Your pantry is empty</h3>

                <p>
                    Add an ingredient or scan a photograph.
                </p>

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

            <button class="remove"
                    aria-label="Remove ingredient">
                ×
            </button>

            <strong>
                ${escapeHtml(item.name)}
            </strong>

            <button class="edit-name" type="button">
                Edit name
            </button>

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

                    <option
                        value="${unit}"
                        ${unit === item.unit
                ? "selected"
                : ""}>

                        ${unit}

                    </option>

                `).join("")}

            </select>

            <select class="condition"
                    aria-label="Ingredient condition">

                <option value="normal">
                    Normal
                </option>

                <option value="first">
                    🌱 Use first
                </option>

                <option value="exclude">
                    Exclude
                </option>

            </select>
        `;

        card.querySelector(".condition").value =
            item.condition;

        // Edit ingredient name

        card.querySelector(".edit-name").onclick = () => {

            const entered = prompt(
                "Correct the ingredient name:",
                item.name
            );

            if (entered === null) return;

            const newName = clean(entered);

            if (!newName || newName.length > 80) {

                alert("Enter a valid ingredient name.");

                return;
            }

            const duplicate = pantry.some(
                (other, otherIndex) =>
                    otherIndex !== index &&
                    clean(other.name) === newName
            );

            if (duplicate) {

                alert(
                    "This ingredient already exists. " +
                    "Combine the quantities manually."
                );

                return;
            }

            item.name = newName;

            refresh();
        };

        // Remove ingredient

        card.querySelector(".remove").onclick = () => {

            pantry.splice(index, 1);

            refresh();
        };

        // Change quantity

        card.querySelector(".qty").oninput = event => {

            item.quantity = Number(event.target.value);

            save();

            invalidate();
        };

        // Change measurement unit

        card.querySelector(".unit").onchange = event => {

            item.unit = event.target.value;

            save();

            invalidate();
        };

        // Change ingredient condition

        card.querySelector(".condition")
            .onchange = event => {

                item.condition = event.target.value;

                refresh();
            };

        $("ingredients").appendChild(card);
    });
}

// =====================================================
// DEMONSTRATION PANTRY
// =====================================================

$("demo").onclick = () => {

    if (pantry.length &&
        !confirm("Replace the current pantry with demo data?")) {

        return;
    }

    pantry = [

        {
            name: "spinach",
            quantity: 150,
            unit: "g",
            condition: "first"
        },

        {
            name: "mushroom",
            quantity: 200,
            unit: "g",
            condition: "first"
        },

        {
            name: "tomato",
            quantity: 2,
            unit: "pieces",
            condition: "first"
        },

        {
            name: "cooked rice",
            quantity: 400,
            unit: "g",
            condition: "normal"
        },

        {
            name: "egg",
            quantity: 3,
            unit: "pieces",
            condition: "normal"
        },

        {
            name: "garlic",
            quantity: 4,
            unit: "cloves",
            condition: "normal"
        },

        {
            name: "cooking oil",
            quantity: 3,
            unit: "tbsp",
            condition: "normal"
        },

        {
            name: "salt",
            quantity: 2,
            unit: "tsp",
            condition: "normal"
        },

        {
            name: "black pepper",
            quantity: 1,
            unit: "tsp",
            condition: "normal"
        },

        {
            name: "water",
            quantity: 500,
            unit: "ml",
            condition: "normal"
        }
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
        "Demo pantry loaded. Three priority ingredients.";
};

$("clear").onclick = () => {

    if (pantry.length &&
        !confirm("Clear your pantry?")) {

        return;
    }

    pantry = [];

    refresh();

    $("scanStatus").textContent = "";

    $("pantryMessage").textContent = "";
};

// =====================================================
// MODE DESCRIPTIONS
// =====================================================

function updateMode() {

    const descriptions = {

        Strict:
            "Use only confirmed pantry ingredients. " +
            "No additional shopping is permitted.",

        Flexible:
            "Allow up to two missing ingredient types, " +
            "including insufficient quantities.",

        Discovery:
            "Explore creative recipes with additional " +
            "ingredients and a calculated shopping list.",

        Rescue:
            "🌱 Prioritize ingredients marked Use first. " +
            "Recipes are ranked by the percentage of " +
            "priority ingredients used. No extra shopping."
    };

    $("modeInfo").textContent =
        descriptions[$("mode").value];
}

[
    "mode",
    "people",
    "minutes",
    "vegan",
    "menu",
    "michelin",
    "cuisine",
    "custom"
].forEach(id => {

    $(id).addEventListener("input", () => {

        invalidate();

        updateMode();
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
            "Please enter at least one available ingredient.";

        return;
    }

    if (pantry.some(item =>
        !Number.isFinite(item.quantity) ||
        item.quantity < 0 ||
        item.quantity > 100000 ||
        item.quantity !== round(item.quantity))) {

        $("status").textContent =
            "Check your ingredient quantities.";

        return;
    }

    if ($("mode").value === "Rescue" &&
        !pantry.some(item =>
            item.quantity > 0 &&
            item.condition === "first")) {

        $("status").textContent =
            "Mark at least one ingredient as Use first.";

        return;
    }

    const people = Number($("people").value);

    if (!Number.isInteger(people) ||
        people < 1 ||
        people > 8) {

        $("status").textContent =
            "Select between 1 and 8 servings.";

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

    $("generate").disabled = true;

    $("generate").textContent =
        "Your AI chef is working...";

    $("results").innerHTML = `

        <div class="loading">

            <div class="spinner"></div>

            <h2>Creating your meal</h2>

            <p class="muted">

                Generating recipes and checking quantities.
                Invalid recipes may be revised automatically.

            </p>

        </div>
    `;

    try {

        const data = await api(
            "/api/plan",
            request
        );

        totalRecipeRequests += data.report.aiCalls;

        $("apiUsage").textContent =
            "Recipe generation requests this session: " +
            totalRecipeRequests;

        if (currentRevision !== revision) return;

        plans = data.plans;

        renderReport(data.report);

        renderResults();

        $("status").textContent =
            data.report.warning ||
            `${plans.length} validated recommendations.`;

        $("report").scrollIntoView({
            behavior: "smooth"
        });

    } catch (error) {

        if (currentRevision !== revision) return;

        $("results").innerHTML = "";

        $("status").textContent = error.message;

    } finally {

        $("generate").disabled = false;

        $("generate").textContent =
            "Confirm & Cook →";
    }
}

// =====================================================
// AI TRANSPARENCY REPORT
// =====================================================

function renderReport(report) {

    $("report").hidden = false;

    const values = [

        ["🧠", report.aiCalls, "AI requests"],

        ["🔍", report.rejectedDrafts, "Rejected drafts"],

        ["🛠️", report.repaired, "Corrected recipes"],

        ["✅", report.accepted, "Validated recipes"]
    ];

    $("reportStats").innerHTML =
        values.map(([icon, value, label]) => `

            <div class="stat">

                <span>${icon}</span>

                <strong>${value}</strong>

                <small>${label}</small>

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

                        Attempt ${entry.attempt}

                        ${entry.id
                    ? ` · Recipe ${entry.id}`
                    : ""}

                        · ${escapeHtml(entry.status)}

                    </strong>

                    <p>

                        ${escapeHtml(entry.message)}

                    </p>

                </div>
            `;

        }).join("");
}

// =====================================================
// DISPLAY INGREDIENT LISTS
// =====================================================

function ingredientList(items) {

    return `

        <ul>

            ${items.map(item => `

                <li>

                    ${escapeHtml(item.quantity)}
                    ${escapeHtml(item.unit)}
                    ${escapeHtml(item.name)}

                </li>

            `).join("")}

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

            <strong>

                🌱 ${plan.rescueScore}%
                priority ingredient utilization

            </strong>

            <p>
                Estimated use if you complete this meal.
            </p>

            ${plan.utilization.map(item => `

                <div>

                    <small>

                        ${escapeHtml(item.name)}

                        · ${item.used} /
                        ${item.available}

                        ${escapeHtml(item.unit)}

                        (${item.percentage}%)

                    </small>

                    <div class="progress">

                        <div style="width:${item.percentage}%">
                        </div>

                    </div>

                </div>

            `).join("")}

        </div>
    `;
}

// =====================================================
// DISPLAY RECIPES
// =====================================================

function renderResults() {

    if (!plans.length) {

        $("results").innerHTML = `

            <div class="panel">

                <h2>No validated recipes available</h2>

                <p>
                    Review the AI report above.
                    Try adding ingredients, increasing your
                    cooking time or changing the mode.
                </p>

                <button id="retry" class="secondary">
                    Generate again
                </button>

            </div>
        `;

        $("retry").onclick = generate;

        return;
    }

    $("results").innerHTML = `

        <p class="eyebrow">STEP 03</p>

        <h2>Recommended for your kitchen</h2>
    `;

    plans.forEach((plan, index) => {

        const card = document.createElement("article");

        card.className = "recipe-card";

        const details = plan.dishes.map(dish => `

            <div class="recipe-section">

                <h3>${escapeHtml(dish.name)}</h3>

                <span class="badge">

                    ${escapeHtml(dish.difficulty)}

                </span>

                <p>
                    ${escapeHtml(dish.description)}
                </p>

                <h4>Ingredients</h4>

                ${ingredientList(dish.ingredients)}

                <div class="flavor">

                    <strong>Why these flavors work</strong>

                    <p>
                        ${escapeHtml(dish.pairing)}
                    </p>

                </div>

                ${$("michelin").checked ? `

                    <div class="upgrade">

                        <strong>✨ Michelin Mode</strong>

                        <p>
                            ${escapeHtml(dish.upgrade)}
                        </p>

                    </div>

                ` : ""}

                <details>

                    <summary>
                        Preview cooking instructions
                    </summary>

                    <ol>

                        ${dish.steps.map(step =>
            `<li>${escapeHtml(step)}</li>`
        ).join("")}

                    </ol>

                </details>

            </div>

        `).join("");

        card.innerHTML = `

            <div class="heading-row">

                <span class="badge">

                    ${plan.match}% ingredient type match

                </span>

                ${index === 0
                ? `<strong class="good">
                           ★ Highest ranked
                       </strong>`
                : ""
            }

            </div>

            <p class="muted">

                ⏱ ${plan.minutes} minutes

                · 👥 ${Number($("people").value)} servings

                · 🍽️ ${plan.dishes.length} dish(es)

            </p>

            <div class="info-box">

                <strong>Why we recommend this</strong>

                <p>${escapeHtml(plan.explanation)}</p>

            </div>

            ${utilizationHtml(plan)}

            ${details}

            <div class="recipe-section">

                <h4>Total ingredients required</h4>

                ${ingredientList(plan.need)}

            </div>

            ${plan.buy.length ? `

                <div class="upgrade">

                    <strong>🛒 Additional ingredients</strong>

                    ${ingredientList(plan.buy)}

                    <button class="secondary copy">
                        Copy shopping list
                    </button>

                </div>

            ` : `

                <p class="good">
                    ✓ All required quantities are available.
                </p>

            `}

            <button class="primary start">

                ${plan.buy.length
                ? "Review shopping requirements"
                : "Start cooking →"
            }

            </button>
        `;

        card.querySelector(".start").onclick =
            () => startCooking(index);

        const copyButton = card.querySelector(".copy");

        if (copyButton) {

            copyButton.onclick = async () => {

                const text = plan.buy.map(item =>

                    `${item.name}: ` +
                    `${item.quantity} ${item.unit}`

                ).join("\n");

                try {

                    await navigator.clipboard.writeText(text);

                    copyButton.textContent =
                        "✓ Shopping list copied";

                } catch {

                    prompt(
                        "Copy your shopping list:",
                        text
                    );
                }
            };
        }

        $("results").appendChild(card);
    });

    const again = document.createElement("button");

    again.textContent = "↻ Generate new recipes";

    again.className = "secondary";

    again.onclick = generate;

    $("results").appendChild(again);
}

// =====================================================
// COOKING ASSISTANT
// =====================================================

function startCooking(index) {

    stopTimer();

    activePlan = plans[index];

    $("cooking").hidden = false;

    $("cookingTitle").textContent =
        activePlan.dishes
            .map(dish => dish.name)
            .join(" + ");

    $("steps").innerHTML = "";

    if (activePlan.buy.length) {

        $("steps").innerHTML += `

            <div class="upgrade">

                <h3>Shopping required</h3>

                ${ingredientList(activePlan.buy)}

                <label>

                    <input type="checkbox"
                           id="purchased">

                    I have obtained the missing
                    quantities listed above.

                </label>

            </div>
        `;
    }

    activePlan.dishes.forEach(dish => {

        $("steps").innerHTML += `

            <h3>${escapeHtml(dish.name)}</h3>

            ${ingredientList(dish.ingredients)}
        `;

        dish.steps.forEach((step, index) => {

            $("steps").innerHTML += `

                <label class="step">

                    <input type="checkbox"
                           class="cook-check">

                    <span>
                        ${index + 1}.
                        ${escapeHtml(step)}
                    </span>

                </label>
            `;
        });

        if ($("michelin").checked) {

            $("steps").innerHTML += `

                <div class="upgrade">

                    <strong>✨ Finishing touch</strong>

                    <p>${escapeHtml(dish.upgrade)}</p>

                </div>
            `;
        }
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

    const checks = [
        ...document.querySelectorAll(".cook-check")
    ];

    if (!checks.length ||
        !checks.every(check => check.checked)) {

        alert("Please complete every cooking step.");

        return;
    }

    if (activePlan.buy.length &&
        !$("purchased").checked) {

        alert(
            "Please confirm you obtained the missing ingredients."
        );

        return;
    }

    if (!confirm(
        "Complete this meal and deduct the used ingredients?"
    )) {

        return;
    }

    // Purchased shortages are treated as exactly
    // the additional quantities required by the recipe.

    for (const required of activePlan.need) {

        const item = pantry.find(ingredient =>
            clean(ingredient.name) === clean(required.name)
        );

        if (item && item.condition !== "exclude") {

            item.quantity = round(
                Math.max(
                    0,
                    item.quantity - required.quantity
                )
            );
        }
    }

    // Save the completed meal

    cookingHistory.unshift({

        name: activePlan.dishes
            .map(dish => dish.name)
            .join(" + "),

        date: new Date().toISOString(),

        servings: Number($("people").value),

        priorityUses: activePlan.first.length,

        hadPriority:
            activePlan.utilization.length > 0,

        rescueScore: activePlan.rescueScore,

        noShopping: activePlan.buy.length === 0,

        utilization: activePlan.utilization
    });

    refresh();

    $("pantryMessage").textContent =
        "Meal completed. Pantry and dashboard updated.";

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

        (total, meal) =>
            total + meal.priorityUses,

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

            (total, meal) =>
                total + meal.rescueScore,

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

            ? "Calculated from completed cooking sessions. " +
            "Priority utilization measures the average " +
            "share of marked ingredients used per meal."

            : "Complete your first meal to begin tracking " +
            "your pantry usage.";

    $("historyList").innerHTML = cookingHistory.length

        ? cookingHistory.map(meal => `

            <div class="history-row">

                <strong>
                    ${escapeHtml(meal.name)}
                </strong>

                <p class="muted">

                    ${new Date(meal.date).toLocaleDateString()}

                    · ${escapeHtml(meal.servings)} servings

                    · ${meal.noShopping
                ? "No additional shopping"
                : "Additional shopping"
            }

                </p>

                ${meal.hadPriority ? `

                    <p class="good">

                        🌱 ${escapeHtml(meal.rescueScore)}%
                        priority utilization

                    </p>

                ` : ""}

            </div>

        `).join("")

        : "<p>No completed meals yet.</p>";
}

$("resetHistory").onclick = () => {

    if (!confirm(
        "Delete your local cooking history?"
    )) {

        return;
    }

    cookingHistory = [];

    save();

    renderImpact();
};

// =====================================================
// KITCHEN TIMER
// =====================================================

function stopTimer() {

    clearInterval(timer);

    timer = null;

    $("timerDisplay").textContent = "00:00";
}

$("startTimer").onclick = () => {

    const minutes = Number($("timerMinutes").value);

    if (!Number.isInteger(minutes) ||
        minutes < 1 ||
        minutes > 180) {

        alert("Enter between 1 and 180 minutes.");

        return;
    }

    stopTimer();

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

            alert("Your kitchen timer has finished!");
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

    const file = $("photo").files[0];

    if (!file) {

        $("scanStatus").textContent =
            "Please select an ingredient photograph.";

        return;
    }

    if (!["image/jpeg", "image/png"].includes(file.type)
        || file.size > 4 * 1024 * 1024) {

        $("scanStatus").textContent =
            "Upload a JPG or PNG under 4 MB.";

        return;
    }

    $("scan").disabled = true;

    $("scanStatus").textContent =
        "AI is identifying your ingredients...";

    try {

        const image = await readImage(file);

        const detected = await api("/api/scan", {
            image
        });

        let added = 0;

        for (const name of detected) {

            if (pantry.length >= 60) break;

            if (pantry.some(item =>
                clean(item.name) === clean(name))) {

                continue;
            }

            pantry.push({

                name: clean(name),

                quantity: 0,

                unit: "pieces",

                condition: "normal"
            });

            added++;
        }

        refresh();

        $("scanStatus").textContent =
            detected.length

                ? `Detected: ${detected.join(", ")}. ` +
                `${added} new ingredients added. ` +
                "Review names, units and quantities."

                : "No ingredients recognized.";

    } catch (error) {

        $("scanStatus").textContent =
            error.message;

    } finally {

        $("scan").disabled = false;
    }
};

// =====================================================
// VALIDATION LABORATORY
// =====================================================

$("runTests").onclick = async () => {

    $("runTests").disabled = true;

    $("testResults").textContent =
        "Running backend validation tests...";

    try {

        const tests = await api("/api/lab");

        const passed = tests.filter(
            test => test.passed
        ).length;

        $("testResults").innerHTML = `

            <h3 class="${passed === tests.length
                ? "good"
                : "bad"}">

                ${passed}/${tests.length}
                validation tests passed

            </h3>

            ${tests.map(test => `

                <div class="test-row">

                    <strong class="${test.passed
                        ? "good"
                        : "bad"}">

                        ${test.passed ? "✓" : "✗"}

                        ${escapeHtml(test.name)}

                    </strong>

                    <p class="muted">

                        ${escapeHtml(test.explanation)}

                    </p>

                </div>

            `).join("")}
        `;

    } catch (error) {

        $("testResults").textContent =
            error.message;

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

    updateMode();

    try {

        const status = await api("/api/status");

        if (!status.configured) {

            $("status").textContent =
                "OpenAI API key is missing. " +
                "You can still run the validation laboratory.";
        }

    } catch (error) {

        $("status").textContent =
            error.message;
    }
}

// =====================================================
// INITIALIZE APPLICATION
// =====================================================

async function initialize() {

    load();

    renderPantry();

    renderImpact();

    updateMode();

    try {

        const status = await api("/api/status");

        const providerName =
            status.provider === "adaption"
                ? "Adaption"
                : "Google Gemini";

        $("modelStatus").textContent =
            `Model: ${status.model}`;

        if (status.configured) {

            $("providerStatus").textContent =
                `✓ ${providerName} configured`;

            $("providerStatus").className = "good";

        } else {

            $("providerStatus").textContent =
                `${providerName} API key missing`;

            $("providerStatus").className = "bad";

            $("status").textContent =
                "Configure your AI API key. " +
                "The validation laboratory remains available.";
        }

    } catch (error) {

        $("providerStatus").textContent =
            "Backend unavailable";

        $("providerStatus").className = "bad";

        $("status").textContent =
            error.message;
    }
}

initialize();