async function loadPrivacyContact() {
    try {
        const response = await fetch("/api/privacy-contact");
        if (!response.ok) return;
        const { email } = await response.json();
        if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
        const link = document.getElementById("privacyContact");
        link.textContent = email;
        link.href = "mailto:" + email;
        link.hidden = false;
        document.getElementById("privacyContactFallback").hidden = true;
    } catch {
        // Keep the rest of the policy readable even if the contact endpoint is unavailable.
    }
}
void loadPrivacyContact();
