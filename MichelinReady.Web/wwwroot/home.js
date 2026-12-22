let homeProviderState = { label: "providerConnecting", provider: "" };

function redrawHomeProvider() {
    const { label, provider } = homeProviderState;
    $("providerStatus").textContent = provider
        ? provider + " \u00b7 " + translate(label)
        : translate(label);
}

function redrawKitchen() {
    if ($("homePantryCount")) $("homePantryCount").textContent =
        translate("homePantryCountFmt").replace("{count}", pantry.length);
    if ($("homeSavedCount")) $("homeSavedCount").textContent =
        translate("homeSavedCountFmt").replace("{count}", savedRecipes.length);
    if ($("homeMealCount")) $("homeMealCount").textContent =
        translate("homeMealCountFmt").replace("{count}", cookingHistory.length);
}

document.addEventListener("michelinready:languagechange", () => {
    redrawKitchen();
    redrawHomeProvider();
});

async function initHome() {
    load();
    redrawKitchen();
    redrawHomeProvider();
    void accountSync.initialize();

    try {
        const status = await api("/api/status");
        const provider = status.provider === "adaption" ? "Adaption" : "Gemini";
        homeProviderState = {
            provider,
            label: status.configured ? "providerReady" : "providerMissing"
        };
        $("providerStatus").className = status.configured ? "good" : "bad";
    } catch {
        homeProviderState = { provider: "", label: "providerOffline" };
        $("providerStatus").className = "bad";
    }
    redrawHomeProvider();
}

initHome();
