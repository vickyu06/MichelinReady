function redrawKitchen() {
    if ($("homePantryCount")) $("homePantryCount").textContent = `${pantry.length} on hand`;
    if ($("homeSavedCount")) $("homeSavedCount").textContent = `${savedRecipes.length} saved`;
    if ($("homeMealCount")) $("homeMealCount").textContent = `${cookingHistory.length} cooked`;
}

async function initHome() {
    load();
    redrawKitchen();
    void accountSync.initialize();

    try {
        const status = await api("/api/status");
        const provider = status.provider === "adaption" ? "Adaption" : "Gemini";
        if (status.configured) {
            $("providerStatus").textContent = `${provider} · Ready`;
            $("providerStatus").className = "good";
        } else {
            $("providerStatus").textContent = `${provider} · Key missing`;
            $("providerStatus").className = "bad";
        }
    } catch {
        $("providerStatus").textContent = "Offline";
        $("providerStatus").className = "bad";
    }
}

initHome();