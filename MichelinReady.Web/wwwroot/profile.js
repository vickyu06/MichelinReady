function renderProfile() {
    const identity = accountSync.identity();
    const label = identity?.name || identity?.email || "Guest";
    $("profileAvatar").textContent = label.charAt(0).toUpperCase();
    $("profileTitle").textContent = identity ? label : translate("myKitchen");
    $("profileSubtitle").textContent = identity?.email || translate("plannerUi142");
    const preferences = readPreferences();
    const entries = [
        ["Cuisine", preferences.cuisine],
        ["Diet", preferences.vegan ? "Vegan" : "No vegan restriction"],
        ["Servings", preferences.people],
        ["Cooking time", preferences.minutes + " " + uiText("min")],
        ["Pantry rule", preferences.mode],
        ["Meal options", preferences.mealOptions],
        ["Menu", preferences.menu ? "Multi-dish" : "Single dish"],
        ["Chef technique", preferences.michelin ? "On" : "Off"]
    ];
    $("profilePreferences").innerHTML = entries.map(([label, value]) =>
        `<div><small>${escapeHtml(uiText(label))}</small><strong>${escapeHtml(uiText(value))}</strong></div>`).join("") +
        (preferences.custom ? `<div class="profile-notes"><small>${uiText("Kitchen notes")}</small><strong>${escapeHtml(preferences.custom)}</strong></div>` : "");
}

function redrawKitchen() {
    renderCookbook();
    renderImpact();
    renderProfile();
    $("cookbookMessage").textContent = "";
}

document.addEventListener("michelinready:languagechange", () => {
    renderProfile();
    renderImpact();
    renderCookbook();
});

load();
redrawKitchen();
void accountSync.initialize();
