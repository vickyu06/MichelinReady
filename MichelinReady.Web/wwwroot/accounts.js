// Optional Supabase account sync. Guests continue using the existing localStorage key.
const accountSync = (() => {
    let client = null;
    let user = null;
    let generation = 0;
    let ready = false;
    let version = null;
    let dirty = false;
    let conflict = false;
    let pending = null;
    let timer = null;
    let switching = false;
    const table = "kitchen_state";
    let statusMessage = "";

    function status(message, retry = false) {
        $("accountStatusBar").hidden = !message;
        statusMessage = message;
        $("accountStatus").textContent = uiText(message);
        $("accountRetry").hidden = !retry;
    }

    document.addEventListener("michelinready:languagechange", () => {
        $("accountStatus").textContent = uiText(statusMessage);
        if (user && !user.email) $("accountName").textContent = uiText("My kitchen");
    });

    function busy(value) {
        switching = value;
        document.querySelector("main").inert = value;
        $("accountSignIn").disabled = value;
        $("accountSignOut").disabled = value;
    }

    function redraw() {
        redrawKitchen();
    }

    async function transition(next) {
        const nextId = next?.id ?? null;
        if (nextId === (user?.id ?? null)) return;
        const epoch = ++generation;
        clearTimeout(timer);
        user = next;
        ready = false;
        version = null;
        dirty = false;
        conflict = false;
        pending = null;
        busy(true);
        // Clear previous account's kitchen immediately, not after the network call.
        resetKitchenState();
        redraw();
        $("accountName").hidden = !next;
        $("accountName").textContent = next?.email || uiText("My kitchen");
        $("accountSignIn").hidden = !!next;
        $("accountSignOut").hidden = !next;
        if (!next) {
            load();
            redraw();
            busy(false);
            status("Guest mode · saved on this browser");
            return;
        }
        status("Loading your kitchen…");
        await readCloud(epoch);
    }

    async function readCloud(epoch) {
        if (!user || epoch !== generation) return;
        busy(true);
        try {
            const { data, error } = await client.from(table)
                .select("pantry,cooking_history,saved_recipes,preferences,version")
                .eq("user_id", user.id).maybeSingle();
            if (epoch !== generation) return;
            if (error) throw error;
            if (data) {
                applyKitchenState({ pantry: data.pantry, cookingHistory: data.cooking_history, savedRecipes: data.saved_recipes, preferences: data.preferences });
                version = data.version;
            } else {
                // Import is explicit so shared-browser guest history is never silently copied.
                load();
                if ((pantry.length || cookingHistory.length || savedRecipes.length ||
                    JSON.stringify(readPreferences()) !== JSON.stringify(defaultPreferences)) &&
                    !window.confirm(uiText("Copy this browser's guest pantry, cooking log, recipes and preferences into your new account?"))) {
                    resetKitchenState();
                }
                version = null;
            }
            ready = true;
            redraw();
            status("Signed in · kitchen synced");
            if (!data) changed();
        } catch {
            if (epoch !== generation) return;
            status("Could not load your kitchen. Retry before making changes.", true);
            // Keep the kitchen locked until loading succeeds. Sign out remains possible.
            document.querySelector("main").inert = true;
        } finally {
            if (epoch === generation) {
                switching = false;
                $("accountSignOut").disabled = false;
                if (ready) busy(false);
            }
        }
    }

    function changed() {
        if (!user || !ready) return;
        dirty = true;
        status(conflict ? "Another device changed your kitchen. Sign out and back in to reload; unsaved changes will be lost." : "Saving your kitchen…");
        if (conflict) return;
        clearTimeout(timer);
        timer = setTimeout(() => void flush(), 350);
    }

    async function flush() {
        clearTimeout(timer);
        if (pending) {
            await pending;
            if (dirty && !conflict) return flush();
            return !dirty;
        }
        if (!dirty || !ready || !user || conflict) return !dirty;
        const epoch = generation;
        const id = user.id;
        const nextVersion = (version ?? 0) + 1;
        const row = {
            pantry: JSON.parse(JSON.stringify(pantry)),
            cooking_history: JSON.parse(JSON.stringify(cookingHistory)),
            saved_recipes: JSON.parse(JSON.stringify(savedRecipes)),
            preferences: readPreferences(),
            version: nextVersion,
            updated_at: new Date().toISOString()
        };
        dirty = false;
        const operation = (async () => {
            try {
                const query = version === null
                    ? client.from(table).insert({ ...row, user_id: id })
                    : client.from(table).update(row).eq("user_id", id).eq("version", version);
                const { data, error } = await query.select("version").maybeSingle();
                if (epoch !== generation) return;
                if (error?.code === "23505" || (!error && !data)) {
                    conflict = true;
                    throw new Error("Conflict");
                }
                if (error) throw error;
                version = data.version;
                if (!dirty) status("Signed in · kitchen synced");
            } catch {
                if (epoch !== generation) return;
                dirty = true;
                status(conflict
                    ? "Another device changed your kitchen. Sign out and back in to reload; unsaved changes will be lost."
                    : "Cloud save failed. Your changes are still on this page. Retry before leaving.", !conflict);
            }
        })();
        pending = operation;
        await operation;
        if (pending === operation) pending = null;
        return epoch === generation && !dirty;
    }

    async function signOut() {
        if (switching) return;
        busy(true);
        try {
            const saved = await flush();
            if (!saved && !window.confirm(uiText("Some kitchen changes have not synced. Sign out and discard these unsaved changes?"))) return;
            const { error } = await client.auth.signOut({ scope: "local" });
            if (error) throw error;
            await transition(null);
        } catch {
            status("Sign out failed. Please try again.");
        } finally {
            busy(false);
            if (user && !ready) document.querySelector("main").inert = true;
        }
    }

    async function initialize(loadSdk = () => import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/+esm")) {
        try {
            const config = await api("/api/account-config");
            if (!config.configured) return;
            // Load only when accounts are configured, so guest-only deployments work without Supabase.
            const { createClient } = await loadSdk();
            client = createClient(config.url, config.publishableKey, {
                auth: { flowType: "pkce", detectSessionInUrl: true }
            });
            $("accountSignIn").hidden = false;
            $("accountSignIn").onclick = async () => {
                $("accountSignIn").disabled = true;
                try {
                    const { error } = await client.auth.signInWithOAuth({
                        provider: "google",
                        options: { redirectTo: window.location.origin + "/" }
                    });
                    if (error) throw error;
                } catch {
                    status("Google sign-in is unavailable. Continue as a guest or try again.");
                    $("accountSignIn").disabled = false;
                }
            };
            $("accountSignOut").onclick = signOut;
            $("accountRetry").onclick = () => {
                if (!ready && user) void readCloud(generation);
                else void flush();
            };
            status("Guest mode · saved on this browser");
            // Do not await Supabase operations inside its auth event callback.
            client.auth.onAuthStateChange((_event, session) => {
                setTimeout(() => void transition(session?.user ?? null), 0);
            });
        } catch {
            status("Account service unavailable · guest mode still works");
        }
    }

    document.addEventListener("click", async event => {
        const link = event.target.closest?.("a[data-kitchen-nav]");
        if (!link || event.defaultPrevented || event.button !== 0 ||
            event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
            !user || (!dirty && !pending)) return;
        const destination = new URL(link.href, window.location.href);
        if (destination.origin !== window.location.origin ||
            (destination.pathname === window.location.pathname && destination.hash)) return;
        event.preventDefault();
        if (switching) return;
        busy(true);
        try {
            if (await flush()) window.location.assign(destination.href);
            else status("Could not finish syncing. Retry saving before opening the other page.", !conflict);
        } finally {
            busy(false);
            if (user && !ready) document.querySelector("main").inert = true;
        }
    });

    // Re-read shared state when restoring a page from the browser's back/forward cache.
    window.addEventListener("pageshow", event => {
        if (event.persisted && !dirty && !pending) window.location.reload();
    });

    window.addEventListener("beforeunload", event => {
        if (user && (dirty || pending)) {
            event.preventDefault();
            event.returnValue = "";
        }
    });

    return { initialize, changed, ownsState: () => !!user, epoch: () => generation,
        identity: () => user ? { email: user.email || "", name: user.user_metadata?.full_name || user.user_metadata?.name || "" } : null };
})();
