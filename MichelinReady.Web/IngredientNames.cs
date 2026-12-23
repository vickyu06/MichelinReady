using System.Text;

// Exact, curated ingredient aliases. Keep in sync with the browser dictionary in kitchen.js.
internal static class IngredientNames
{
    private sealed record Catalogue(Dictionary<string, string> Aliases, Dictionary<string, string> Labels);
    private static readonly Catalogue Data = ReadCatalogue();
    private static Dictionary<string, string> Aliases => Data.Aliases;

    private static Catalogue ReadCatalogue()
    {
        using var stream = typeof(IngredientNames).Assembly.GetManifestResourceStream("MichelinReady.IngredientCatalogue")
            ?? throw new InvalidOperationException("Shared ingredient catalogue is missing.");
        using var reader = new StreamReader(stream);
        string contents = reader.ReadToEnd();
        const string marker = "const ingredientCatalogue = ";
        int start = contents.IndexOf(marker, StringComparison.Ordinal);
        if (start < 0 || !contents.TrimEnd().EndsWith(';')) throw new InvalidOperationException("Invalid ingredient catalogue.");
        return System.Text.Json.JsonSerializer.Deserialize<Catalogue>(contents[(start + marker.Length)..].TrimEnd()[..^1],
            new System.Text.Json.JsonSerializerOptions { PropertyNameCaseInsensitive = true })
            ?? throw new InvalidOperationException("Invalid ingredient catalogue data.");
    }

    internal static int AliasCount => Aliases.Count;
    internal static int IngredientCount => Data.Labels.Count;

    public static string Canonical(string value)
    {
        var key = value.Trim().Normalize(NormalizationForm.FormKC).ToLowerInvariant();
        return Aliases.TryGetValue(key, out var canonical) ? canonical : key;
    }

    // A recognition request is a short ingredient label, never a free-form prompt.
    internal static bool IsChineseRecognitionInput(string? value) =>
        value is { Length: > 0 and <= 80 } && ContainsHan(value) &&
        System.Text.RegularExpressions.Regex.IsMatch(value, @"^[\p{L}\p{M}\p{Nd} '’-]+$");

    // English suggestions are untrusted until a user confirms them. Reject lists,
    // prose punctuation, non-Latin scripts, quantities-only and generic answers.
    internal static string? NormalizeEnglishSuggestion(string? value)
    {
        if (string.IsNullOrWhiteSpace(value) || value.Length > 80 || ContainsHan(value)) return null;
        string name = Canonical(value);
        if (name.Length > 80 || !System.Text.RegularExpressions.Regex.IsMatch(name,
            @"^[a-z\u00C0-\u024F][a-z\u00C0-\u024F0-9 '’-]*$") ||
            name.Split(' ', StringSplitOptions.RemoveEmptyEntries).Length > 8 ||
            name is "unknown" or "ingredient" or "food" or "vegetable" or "meat" or "sauce" or "seasoning" or "powder" or "seafood" or "fish" or "fruit" or "not sure" or "n/a") return null;
        return name;
    }

    // Reject unknown Han names; do not ask an LLM to guess allergy-sensitive identities.
    public static bool ContainsHan(string value) =>
        value.EnumerateRunes().Any(rune => rune.Value is >= 0x3400 and <= 0x4DBF
            or >= 0x4E00 and <= 0x9FFF or >= 0xF900 and <= 0xFAFF
            or >= 0x20000 and <= 0x323AF or 0x3007);

    // First curated Chinese alias is the default display name. No AI guesses ingredient identities.
    public static string ChineseLabel(string canonical) =>
        Data.Labels.TryGetValue(canonical, out var label) ? label : canonical;

    internal static IEnumerable<string> EnglishAliases(string canonical) =>
        Aliases.Where(pair => pair.Value == canonical && !ContainsHan(pair.Key)).Select(pair => pair.Key);

    // Protected placeholders are removed before this screening. It is conservative and not a complete
    // multilingual ingredient or allergy detector; the English original remains the reference.
    public static bool HasUnprotectedFoodMention(string text, IEnumerable<string> extraNames) =>
        FindUnprotectedFoodMention(text, extraNames) is not null;

    internal static string? FindUnprotectedFoodMention(string text, IEnumerable<string> extraNames)
    {
        var terms = Aliases.Keys.Concat(Aliases.Values)
            .Concat(new[] { "chicken", "beef", "pork", "lamb", "fish", "shrimp", "prawn", "tuna",
                "duck", "turkey", "bacon", "cream", "gelatin", "lard", "ghee",
                "\u867e", "\u8766", "\u9c7c", "\u9b5a", "\u7f8a\u8089", "\u9e2d\u8089", "\u9d28\u8089",
                "\u575a\u679c", "\u5805\u679c", "\u674f\u4ec1", "\u8170\u679c", "\u6838\u6843", "\u829d\u9ebb",
                "\u725b\u6cb9", "\u9c9c\u5976\u6cb9", "\u9bae\u5976\u6cb9" })
            .Distinct(StringComparer.OrdinalIgnoreCase);
        bool Matches(string term) => !string.IsNullOrWhiteSpace(term) && (ContainsHan(term)
            ? text.Contains(term, StringComparison.Ordinal)
            : System.Text.RegularExpressions.Regex.IsMatch(text,
                @"(?<![\p{L}\p{N}])" + System.Text.RegularExpressions.Regex.Escape(term) +
                @"(?:s|es)?(?![\p{L}\p{N}])",
                System.Text.RegularExpressions.RegexOptions.IgnoreCase |
                System.Text.RegularExpressions.RegexOptions.CultureInvariant));
        // Only report curated terms, never echo custom pantry entries into the logs.
        var known = terms.OrderByDescending(term => term.Length).FirstOrDefault(Matches);
        return known ?? (extraNames.Any(Matches) ? "custom ingredient" : null);
    }

    public static bool TryNormalizePantry(PlanRequest request, out PlanRequest normalized, out string error)
    {
        normalized = request with
        {
            Ingredients = request.Ingredients.Select(item =>
                item with { Name = Canonical(item.Name) }).ToList()
        };
        if (normalized.Ingredients.Any(item => ContainsHan(item.Name)))
        {
            error = "Check unsupported Chinese ingredient names in your pantry before planning.";
            return false;
        }
        if (normalized.Ingredients.GroupBy(item => item.Name).Any(group => group.Count() > 1))
        {
            error = "Some pantry items have the same ingredient identity. Combine or rename them before planning.";
            return false;
        }
        error = "";
        return true;
    }
}
