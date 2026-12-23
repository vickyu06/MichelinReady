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
let confirmedIngredientNames = new Map();

let cookingHistory = [];
let savedRecipes = [];

const preferenceIds = ["mode", "people", "minutes", "mealOptions", "vegan", "menu", "michelin", "cuisine", "custom"];
const defaultPreferences = Object.freeze({
    mode: "Strict", people: "2", minutes: "60", mealOptions: "3",
    vegan: false, menu: false, michelin: false, cuisine: "Any", custom: ""
});
let rememberedPreferences = { ...defaultPreferences };
const allowedPreferences = {
    mode: ["Strict", "Flexible", "Discovery", "Rescue"],
    minutes: ["15", "30", "45", "60", "90", "120"],
    mealOptions: ["1", "2", "3"],
    cuisine: ["Any", "Malaysian", "Chinese", "Japanese", "Korean", "Indian", "Italian", "Thai", "French", "Western", "Fusion"]
};

// =====================================================
// HELPER FUNCTIONS
// =====================================================

function clean(value) {
    return value.trim().toLowerCase();
}


// Exact ingredient aliases mirrored by IngredientNames.cs; no API call or fuzzy guessing.
const ingredientAliases = ingredientCatalogue.aliases;
const ingredientChineseLabels = ingredientCatalogue.labels;

function canonicalIngredientName(value) {
    const key = clean(value.normalize("NFKC"));
    return Object.hasOwn(ingredientAliases, key) ? ingredientAliases[key] : key;
}

function populateIngredientSuggestions() {
    const list = $("ingredientSuggestions");
    if (!list) return;
    const fragment = document.createDocumentFragment();
    const entries = currentLanguage === "zh"
        ? Object.entries(ingredientAliases).filter(([alias]) => containsHan(alias))
        : Object.keys(ingredientChineseLabels).map(name => [name, name]);
    for (const [alias, canonical] of entries) {
        const option = document.createElement("option");
        option.value = alias;
        option.label = currentLanguage === "zh" ? canonical : ingredientChineseLabels[canonical];
        fragment.append(option);
    }
    list.replaceChildren(fragment);
}

function containsHan(value) {
    return /\p{Script=Han}/u.test(value);
}

// User-confirmed aliases are private kitchen preferences, not global catalogue data.
function validChineseIngredientInput(value) {
    return typeof value === "string" && value.length > 0 && value.length <= 80 &&
        containsHan(value) && /^[\p{L}\p{M}\p{Nd} ’'-]+$/u.test(value);
}

function confirmedEnglishName(value) {
    if (typeof value !== "string" || value.length > 80 || containsHan(value)) return "";
    const name = canonicalIngredientName(value);
    return name.length <= 80 && /^[a-z\u00c0-\u024f][a-z\u00c0-\u024f0-9 ’'-]*$/.test(name) &&
        name.split(/ +/).length <= 8 &&
        !["unknown", "ingredient", "food", "vegetable", "meat", "sauce", "seasoning", "powder", "seafood", "fish", "fruit", "not sure", "n/a"].includes(name)
        ? name : "";
}

function rememberIngredientName(chinese, english) {
    chinese = clean(chinese.normalize("NFKC"));
    if (!validChineseIngredientInput(chinese) || !containsHan(canonicalIngredientName(chinese)) || !confirmedEnglishName(english)) return;
    confirmedIngredientNames.delete(chinese);
    confirmedIngredientNames.set(chinese, confirmedEnglishName(english));
    // Supabase preferences JSON has an existing 8 KiB limit; reserve room for
    // meal settings and notes rather than requiring a database migration.
    while (confirmedIngredientNames.size > 100 ||
        new TextEncoder().encode(JSON.stringify([...confirmedIngredientNames])).length > 3000)
        confirmedIngredientNames.delete(confirmedIngredientNames.keys().next().value);
}

function ingredientDisplayName(value) {
    const canonical = canonicalIngredientName(value);
    if (currentLanguage !== "zh") return value;
    if (Object.hasOwn(ingredientChineseLabels, canonical)) return ingredientChineseLabels[canonical];
    for (const [chinese, english] of confirmedIngredientNames) {
        if (canonicalIngredientName(english) === canonical) return chinese;
    }
    return value;
}

function ingredientNameMarkup(value) {
    return `<span data-ingredient-name="${escapeHtml(value)}">${escapeHtml(ingredientDisplayName(value))}</span>`;
}

document.addEventListener("michelinready:languagechange", () => {
    populateIngredientSuggestions();
    document.querySelectorAll("[data-ingredient-name]").forEach(el => {
        el.textContent = ingredientDisplayName(el.dataset.ingredientName);
    });
});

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

        const message = $("pantryMessage") || $("cookbookMessage");
        if (message) message.textContent = "Local storage unavailable. Changes are temporary.";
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
    const values = { ...rememberedPreferences };
    for (const id of preferenceIds) {
        const element = $(id);
        if (element) values[id] = element.type === "checkbox" ? element.checked : element.value;
    }
    if (confirmedIngredientNames.size) values.confirmedIngredientNames = [...confirmedIngredientNames];
    return values;
}

function applyPreferences(values = {}) {
    rememberedPreferences = { ...defaultPreferences };
    confirmedIngredientNames = new Map();
    if (Array.isArray(values?.confirmedIngredientNames)) {
        for (const entry of values.confirmedIngredientNames.slice(-100)) {
            if (Array.isArray(entry) && entry.length === 2 && typeof entry[0] === "string") rememberIngredientName(entry[0], entry[1]);
        }
    }
    for (const id of preferenceIds) {
        const value = values?.[id];
        const fallback = defaultPreferences[id];
        let valid = fallback;
        if (typeof fallback === "boolean") {
            valid = typeof value === "boolean" ? value : fallback;
        } else if (allowedPreferences[id]) {
            valid = allowedPreferences[id].includes(value) ? value : fallback;
        } else if (id === "people") {
            const count = Number(value);
            valid = Number.isInteger(count) && count >= 1 && count <= 8 ? String(count) : fallback;
        } else {
            valid = typeof value === "string" ? value.slice(0, 500) : fallback;
        }
        rememberedPreferences[id] = valid;
        const element = $(id);
        if (element) {
            if (element.type === "checkbox") element.checked = valid;
            else element.value = valid;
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
// PERSONAL COOKBOOK — read-only historical recipe copies
// =====================================================

function recipeSnapshot(plan, servings) {
    return {
        servings,
        minutes: plan.minutes,
        dishes: plan.dishes.map(dish => ({
            name: dish.name,
            description: dish.description,
            ingredients: dish.ingredients.map(({ name, quantity, unit }) => ({ name, quantity, unit })),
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
        $("cookbookMessage").textContent = uiText("Recipe removed from your cookbook.");
    } else {
        // Keep enough headroom for the server's one-megabyte cookbook limit.
        const entry = { id: crypto.randomUUID(), date: new Date().toISOString(), recipe };
        const updated = [entry, ...savedRecipes];
        if (new TextEncoder().encode(JSON.stringify(updated)).length > 800000) {
            $("cookbookMessage").textContent = uiText("Cookbook is full. Remove a saved recipe before adding another.");
            $("cookbookMessage").scrollIntoView({ behavior: "smooth" });
            return;
        }
        savedRecipes = updated;
        $("cookbookMessage").textContent = uiText("Recipe added to your cookbook.");
    }
    save();
    renderCookbook();
    if (typeof renderProfile === "function") renderProfile();
}

function recipeDetails(recipe) {
    return `<details class="saved-recipe-details">
        <summary>${uiText("View recipe")} · ${escapeHtml(recipe.minutes)} ${uiText("min")} · ${escapeHtml(recipe.servings)} ${uiText("servings")}</summary>
        ${recipe.dishes.map(dish => `<div class="saved-dish">
            <h3>${escapeHtml(dish.name)}</h3>
            <p>${escapeHtml(dish.description)}</p>
            <h4>${uiText("Ingredients")}</h4>
            <ul class="cookbook-ingredients">${dish.ingredients.map(item =>
        `<li>
    <span class="ing-name">${escapeHtml(ingredientDisplayName(item.name))}</span>
    <span class="ing-qty">
        ${escapeHtml(item.quantity)} ${escapeHtml(item.unit)}
    </span>
</li>`).join("")}</ul>
            <h4>${uiText("Method")}</h4>
            <ol>${dish.steps.map(step => `<li>${escapeHtml(step)}</li>`).join("")}</ol>
            ${dish.pairing ? `
    <div class="flavor-note">
        <strong>${uiText("Flavor & balance")}</strong>
        <p>${escapeHtml(dish.pairing)}</p>
    </div>
` : ""}
            ${dish.upgrade ? `
    <div class="upgrade">
        <strong>${uiText("Chef's technique")}</strong>
        <p>${escapeHtml(dish.upgrade)}</p>
    </div>
` : ""}
        </div>`).join("")}
    </details>`;
}

let cookbookVisible = 8;
let historyVisible = 10;

function renderCookbook() {
    const container = $("savedRecipeList");
    if (!container) return;

    const query = clean($("cookbookSearch")?.value || "");
    const filter = $("cookbookFilter")?.value || "all";
    const sort = $("cookbookSort")?.value || "newest";

    let list = [...savedRecipes];

    if (query) {
        list = list.filter(entry =>
            entry.recipe.dishes.some(dish =>
                clean(dish.name).includes(query) ||
                dish.ingredients.some(i => clean(i.name).includes(query))
            )
        );
    }

    if (filter === "quick") list = list.filter(e => e.recipe.minutes <= 30);
    if (filter === "single") list = list.filter(e => e.recipe.dishes.length === 1);
    if (filter === "multi") list = list.filter(e => e.recipe.dishes.length > 1);

    if (sort === "fastest") list.sort((a, b) => a.recipe.minutes - b.recipe.minutes);
    if (sort === "servings") list.sort((a, b) => a.recipe.servings - b.recipe.servings);

    $("savedRecipeCount").textContent =
        list.length === savedRecipes.length
            ? uiFormat("{n} saved", { n: savedRecipes.length })
            : uiFormat("{n} of {total} shown", { n: list.length, total: savedRecipes.length });

    container.innerHTML = "";
    const moreBtn = $("cookbookMore");

    if (!list.length) {
        container.innerHTML = `<p class="muted">${savedRecipes.length
            ? uiText("No saved recipes match your search or filter.")
            : uiText("No saved recipes yet. Generate a meal and select Save recipe to start your collection.")}</p>`;
        if (moreBtn) moreBtn.hidden = true;
        return;
    }

    const slice = list.slice(0, cookbookVisible);
    for (const entry of slice) {
        const card = document.createElement("article");
        card.className = "saved-recipe-card";
        card.innerHTML = `<div class="heading-row"><strong>${escapeHtml(entry.recipe.dishes.map(dish => dish.name).join(" + "))}</strong>
            <button type="button" class="secondary remove-saved">${uiText("Remove")}</button></div>
            <p class="muted">${uiText("Saved")} ${escapeHtml(new Date(entry.date).toLocaleDateString())} · ${entry.recipe.minutes} ${uiText("min")} · ${entry.recipe.servings} ${uiText("servings")}</p>
            ${recipeDetails(entry.recipe)}`;
        card.querySelector(".remove-saved").onclick = () => toggleSavedRecipe(entry.recipe);
        container.appendChild(card);
    }

    if (moreBtn) {
        moreBtn.hidden = list.length <= cookbookVisible;
        moreBtn.onclick = () => {
            cookbookVisible += 8;
            renderCookbook();
        };
    }
}

// =====================================================
// IMPACT DASHBOARD
// =====================================================

function renderImpact() {
    if (!$("impact")) return;

    const mealCount = cookingHistory.length;

    const measuredMeals = cookingHistory.filter(meal =>
        Number.isFinite(meal.priorityWeightGrams) &&
        meal.priorityWeightGrams >= 0
    );

    const totalRescuedGrams = measuredMeals.reduce(
        (total, meal) => total + meal.priorityWeightGrams,
        0
    );

    $("rescuedWeight").textContent = measuredMeals.length
        ? `${(totalRescuedGrams / 1000).toFixed(3)} kg`
        : "—";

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
            ? uiText("Tracked across finished cooking sessions. Rescue rate reflects the average share of 'Use soon' perishables cooked per meal.")
            : uiText("Finish cooking a recipe to start logging rescued perishables and zero-trip dinners.");

    const hQuery = clean($("historySearch")?.value || "");
    const hFilter = $("historyFilter")?.value || "all";

    let historySlice = [...cookingHistory];
    if (hQuery) {
        historySlice = historySlice.filter(meal => clean(meal.name).includes(hQuery));
    }
    if (hFilter === "rescued") historySlice = historySlice.filter(meal => meal.hadPriority);
    if (hFilter === "noshop") historySlice = historySlice.filter(meal => meal.noShopping);

    const visibleHistory = historySlice.slice(0, historyVisible);

    $("historyList").innerHTML = visibleHistory.length
        ? visibleHistory.map(meal => `
            <div class="history-row">
                <strong>${escapeHtml(meal.name)}</strong>
                <p class="muted">
                    ${new Date(meal.date).toLocaleDateString()}
                    · ${escapeHtml(meal.servings)} ${uiText("servings")}
                    · ${meal.noShopping ? uiText("Zero extra shopping") : uiText("Used shopping delta")}
                </p>
                ${validRecipeSnapshot(meal.recipe) ? recipeDetails(meal.recipe) : ""}
                ${meal.hadPriority ? `
                    <p class="good">
                        ${escapeHtml(meal.rescueScore)}% ${uiText("perishable rescue rate")}
                    </p>
                ` : ""}
            </div>
        `).join("")
        : `<p class="muted">${cookingHistory.length ? uiText("No meals match your search or filter.") : uiText("No cooked meals logged yet.")}</p>`;

    const historyMoreBtn = $("historyMore");
    if (historyMoreBtn) {
        historyMoreBtn.hidden = historySlice.length <= historyVisible;
        historyMoreBtn.onclick = () => {
            historyVisible += 10;
            renderImpact();
        };
    }
}

if ($("resetHistory")) $("resetHistory").onclick = () => {
    if (!cookingHistory.length) return;
    if (!window.confirm("Clear your cooking history and impact statistics?")) return;
    cookingHistory = [];
    save();
    renderImpact();
    if (typeof renderProfile === "function") renderProfile();
};

["cookbookSearch", "cookbookFilter", "cookbookSort"].forEach(id => {
    const el = $(id);
    if (el) el.addEventListener("input", () => {
        cookbookVisible = 8;
        renderCookbook();
    });
});

["historySearch", "historyFilter"].forEach(id => {
    const el = $(id);
    if (el) el.addEventListener("input", () => {
        historyVisible = 10;
        renderImpact();
    });
});

