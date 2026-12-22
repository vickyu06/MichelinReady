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
const ingredientAliases = {
  "\u9e21\u86cb": "egg",
  "\u96de\u86cb": "egg",
  "eggs": "egg",
  "\u83e0\u83dc": "spinach",
  "\u8611\u83c7": "mushroom",
  "mushrooms": "mushroom",
  "\u756a\u8304": "tomato",
  "\u897f\u7ea2\u67ff": "tomato",
  "\u897f\u7d05\u67ff": "tomato",
  "tomatoes": "tomato",
  "\u719f\u7c73\u996d": "cooked rice",
  "\u719f\u7c73\u98ef": "cooked rice",
  "\u7c73\u996d": "cooked rice",
  "\u7c73\u98ef": "cooked rice",
  "\u767d\u996d": "cooked rice",
  "\u767d\u98ef": "cooked rice",
  "\u751f\u7c73": "rice",
  "\u5927\u7c73": "rice",
  "\u5927\u849c": "garlic",
  "\u849c\u5934": "garlic",
  "\u849c\u982d": "garlic",
  "\u98df\u7528\u6cb9": "cooking oil",
  "\u76d0": "salt",
  "\u9e7d": "salt",
  "\u9ed1\u80e1\u6912": "black pepper",
  "\u6c34": "water",
  "\u7cd6": "sugar",
  "\u9171\u6cb9": "soy sauce",
  "\u91ac\u6cb9": "soy sauce",
  "\u571f\u8c46": "potato",
  "\u9a6c\u94c3\u85af": "potato",
  "\u99ac\u9234\u85af": "potato",
  "potatoes": "potato",
  "\u80e1\u841d\u535c": "carrot",
  "\u80e1\u863f\u8514": "carrot",
  "carrots": "carrot",
  "\u6d0b\u8471": "onion",
  "\u6d0b\u8525": "onion",
  "onions": "onion",
  "\u5377\u5fc3\u83dc": "cabbage",
  "\u5305\u83dc": "cabbage",
  "\u9ad8\u4e3d\u83dc": "cabbage",
  "\u9ad8\u9e97\u83dc": "cabbage",
  "\u897f\u5170\u82b1": "broccoli",
  "\u897f\u862d\u82b1": "broccoli",
  "\u9ec4\u74dc": "cucumber",
  "\u9ec3\u74dc": "cucumber",
  "cucumbers": "cucumber",
  "\u751f\u59dc": "ginger",
  "\u751f\u8591": "ginger",
  "\u59dc": "ginger",
  "\u8591": "ginger",
  "\u8c46\u8150": "tofu",
  "\u9e21\u8089": "chicken",
  "\u96de\u8089": "chicken",
  "\u725b\u8089": "beef",
  "\u732a\u8089": "pork",
  "\u8c6c\u8089": "pork",
  "\u725b\u5976": "milk",
  "\u9ec4\u6cb9": "butter",
  "\u9ec3\u6cb9": "butter",
  "\u5976\u916a": "cheese",
  "\u8d77\u53f8": "cheese",
  "\u82b1\u751f": "peanut",
  "peanuts": "peanut",
  "\u82b1\u751f\u9171": "peanut butter",
  "\u82b1\u751f\u91ac": "peanut butter",
  "\u82b1\u751f\u6cb9": "peanut oil",
  "\u829d\u9ebb\u6cb9": "sesame oil",
  "\u6a44\u6984\u6cb9": "olive oil",
  "\u6a44\u6b16\u6cb9": "olive oil",
  "\u918b": "vinegar",
  "\u9c7c\u9732": "fish sauce",
  "\u9b5a\u9732": "fish sauce",
  "\u869d\u6cb9": "oyster sauce",
  "\u8814\u6cb9": "oyster sauce",
  "\u8702\u871c": "honey",
  "\u9178\u5976": "yogurt",
  "\u512a\u683c": "yogurt",
  "\u4f18\u683c": "yogurt",
  "\u9762\u7c89": "flour",
  "\u9eb5\u7c89": "flour",
  "\u4e09\u6587\u9c7c": "salmon",
  "\u4e09\u6587\u9b5a": "salmon",
  "\u9c91\u9c7c": "salmon",
  "\u9bad\u9b5a": "salmon",
  "\u67e0\u6aac": "lemon",
  "\u6ab8\u6aac": "lemon",
  "lemons": "lemon"
};
const ingredientChineseLabels = {
  "egg": "\u9e21\u86cb",
  "spinach": "\u83e0\u83dc",
  "mushroom": "\u8611\u83c7",
  "tomato": "\u756a\u8304",
  "cooked rice": "\u719f\u7c73\u996d",
  "rice": "\u751f\u7c73",
  "garlic": "\u5927\u849c",
  "cooking oil": "\u98df\u7528\u6cb9",
  "salt": "\u76d0",
  "black pepper": "\u9ed1\u80e1\u6912",
  "water": "\u6c34",
  "sugar": "\u7cd6",
  "soy sauce": "\u9171\u6cb9",
  "potato": "\u571f\u8c46",
  "carrot": "\u80e1\u841d\u535c",
  "onion": "\u6d0b\u8471",
  "cabbage": "\u5377\u5fc3\u83dc",
  "broccoli": "\u897f\u5170\u82b1",
  "cucumber": "\u9ec4\u74dc",
  "ginger": "\u751f\u59dc",
  "tofu": "\u8c46\u8150",
  "chicken": "\u9e21\u8089",
  "beef": "\u725b\u8089",
  "pork": "\u732a\u8089",
  "milk": "\u725b\u5976",
  "butter": "\u9ec4\u6cb9",
  "cheese": "\u5976\u916a",
  "peanut": "\u82b1\u751f",
  "peanut butter": "\u82b1\u751f\u9171",
  "peanut oil": "\u82b1\u751f\u6cb9",
  "sesame oil": "\u829d\u9ebb\u6cb9",
  "olive oil": "\u6a44\u6984\u6cb9",
  "vinegar": "\u918b",
  "fish sauce": "\u9c7c\u9732",
  "oyster sauce": "\u869d\u6cb9",
  "honey": "\u8702\u871c",
  "yogurt": "\u9178\u5976",
  "flour": "\u9762\u7c89",
  "salmon": "\u4e09\u6587\u9c7c",
  "lemon": "\u67e0\u6aac"
};

function canonicalIngredientName(value) {
    const key = clean(value);
    return Object.hasOwn(ingredientAliases, key) ? ingredientAliases[key] : key;
}

function containsHan(value) {
    return /\p{Script=Han}/u.test(value);
}

function ingredientDisplayName(value) {
    const canonical = canonicalIngredientName(value);
    return currentLanguage === "zh" && Object.hasOwn(ingredientChineseLabels, canonical)
        ? ingredientChineseLabels[canonical] : value;
}

function ingredientNameMarkup(value) {
    return `<span data-ingredient-name="${escapeHtml(value)}">${escapeHtml(ingredientDisplayName(value))}</span>`;
}

document.addEventListener("michelinready:languagechange", () => {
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
    return values;
}

function applyPreferences(values = {}) {
    rememberedPreferences = { ...defaultPreferences };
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

