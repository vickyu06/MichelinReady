function renderProfile() {
    const identity = accountSync.identity();
    const label = identity?.name || identity?.email || "Guest";
    $("profileAvatar").textContent = label.charAt(0).toUpperCase();
    $("profileTitle").textContent = identity ? label : "My kitchen";
    $("profileSubtitle").textContent = identity?.email || "Guest cookbook · saved on this browser";
    const preferences = readPreferences();
    const entries = [
        ["Cuisine", preferences.cuisine],
        ["Diet", preferences.vegan ? "Vegan" : "No vegan restriction"],
        ["Servings", preferences.people],
        ["Cooking time", preferences.minutes + " min"],
        ["Pantry rule", preferences.mode],
        ["Meal options", preferences.mealOptions],
        ["Menu", preferences.menu ? "Multi-dish" : "Single dish"],
        ["Chef technique", preferences.michelin ? "On" : "Off"]
    ];
    $("profilePreferences").innerHTML = entries.map(([label, value]) =>
        `<div><small>${escapeHtml(label)}</small><strong>${escapeHtml(value)}</strong></div>`).join("") +
        (preferences.custom ? `<div class="profile-notes"><small>Kitchen notes</small><strong>${escapeHtml(preferences.custom)}</strong></div>` : "");
}

function redrawKitchen() {
    renderCookbook();
    renderImpact();
    renderProfile();
    $("cookbookMessage").textContent = "";
}

load();
redrawKitchen();
void accountSync.initialize();
