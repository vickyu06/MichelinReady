using System.Text;

// Exact, curated ingredient aliases. Keep in sync with the browser dictionary in kitchen.js.
internal static class IngredientNames
{
    private static readonly Dictionary<string, string> Aliases = new(StringComparer.Ordinal)
    {
        ["\u9e21\u86cb"] = "egg",
        ["\u96de\u86cb"] = "egg",
        ["eggs"] = "egg",
        ["\u83e0\u83dc"] = "spinach",
        ["\u8611\u83c7"] = "mushroom",
        ["mushrooms"] = "mushroom",
        ["\u756a\u8304"] = "tomato",
        ["\u897f\u7ea2\u67ff"] = "tomato",
        ["\u897f\u7d05\u67ff"] = "tomato",
        ["tomatoes"] = "tomato",
        ["\u719f\u7c73\u996d"] = "cooked rice",
        ["\u719f\u7c73\u98ef"] = "cooked rice",
        ["\u7c73\u996d"] = "cooked rice",
        ["\u7c73\u98ef"] = "cooked rice",
        ["\u767d\u996d"] = "cooked rice",
        ["\u767d\u98ef"] = "cooked rice",
        ["\u751f\u7c73"] = "rice",
        ["\u5927\u7c73"] = "rice",
        ["\u5927\u849c"] = "garlic",
        ["\u849c\u5934"] = "garlic",
        ["\u849c\u982d"] = "garlic",
        ["\u98df\u7528\u6cb9"] = "cooking oil",
        ["\u76d0"] = "salt",
        ["\u9e7d"] = "salt",
        ["\u9ed1\u80e1\u6912"] = "black pepper",
        ["\u6c34"] = "water",
        ["\u7cd6"] = "sugar",
        ["\u9171\u6cb9"] = "soy sauce",
        ["\u91ac\u6cb9"] = "soy sauce",
        ["\u571f\u8c46"] = "potato",
        ["\u9a6c\u94c3\u85af"] = "potato",
        ["\u99ac\u9234\u85af"] = "potato",
        ["potatoes"] = "potato",
        ["\u80e1\u841d\u535c"] = "carrot",
        ["\u80e1\u863f\u8514"] = "carrot",
        ["carrots"] = "carrot",
        ["\u6d0b\u8471"] = "onion",
        ["\u6d0b\u8525"] = "onion",
        ["onions"] = "onion",
        ["\u5377\u5fc3\u83dc"] = "cabbage",
        ["\u5305\u83dc"] = "cabbage",
        ["\u9ad8\u4e3d\u83dc"] = "cabbage",
        ["\u9ad8\u9e97\u83dc"] = "cabbage",
        ["\u897f\u5170\u82b1"] = "broccoli",
        ["\u897f\u862d\u82b1"] = "broccoli",
        ["\u9ec4\u74dc"] = "cucumber",
        ["\u9ec3\u74dc"] = "cucumber",
        ["cucumbers"] = "cucumber",
        ["\u751f\u59dc"] = "ginger",
        ["\u751f\u8591"] = "ginger",
        ["\u59dc"] = "ginger",
        ["\u8591"] = "ginger",
        ["\u8c46\u8150"] = "tofu",
        ["\u9e21\u8089"] = "chicken",
        ["\u96de\u8089"] = "chicken",
        ["\u725b\u8089"] = "beef",
        ["\u732a\u8089"] = "pork",
        ["\u8c6c\u8089"] = "pork",
        ["\u725b\u5976"] = "milk",
        ["\u9ec4\u6cb9"] = "butter",
        ["\u9ec3\u6cb9"] = "butter",
        ["\u5976\u916a"] = "cheese",
        ["\u8d77\u53f8"] = "cheese",
        ["\u82b1\u751f"] = "peanut",
        ["peanuts"] = "peanut",
        ["\u82b1\u751f\u9171"] = "peanut butter",
        ["\u82b1\u751f\u91ac"] = "peanut butter",
        ["\u82b1\u751f\u6cb9"] = "peanut oil",
        ["\u829d\u9ebb\u6cb9"] = "sesame oil",
        ["\u6a44\u6984\u6cb9"] = "olive oil",
        ["\u6a44\u6b16\u6cb9"] = "olive oil",
        ["\u918b"] = "vinegar",
        ["\u9c7c\u9732"] = "fish sauce",
        ["\u9b5a\u9732"] = "fish sauce",
        ["\u869d\u6cb9"] = "oyster sauce",
        ["\u8814\u6cb9"] = "oyster sauce",
        ["\u8702\u871c"] = "honey",
        ["\u9178\u5976"] = "yogurt",
        ["\u512a\u683c"] = "yogurt",
        ["\u4f18\u683c"] = "yogurt",
        ["\u9762\u7c89"] = "flour",
        ["\u9eb5\u7c89"] = "flour",
        ["\u4e09\u6587\u9c7c"] = "salmon",
        ["\u4e09\u6587\u9b5a"] = "salmon",
        ["\u9c91\u9c7c"] = "salmon",
        ["\u9bad\u9b5a"] = "salmon",
        ["\u67e0\u6aac"] = "lemon",
        ["\u6ab8\u6aac"] = "lemon",
        ["lemons"] = "lemon",
    };

    public static string Canonical(string value)
    {
        var key = value.Trim().ToLowerInvariant();
        return Aliases.TryGetValue(key, out var canonical) ? canonical : key;
    }

    // Reject unknown Han names; do not ask an LLM to guess allergy-sensitive identities.
    public static bool ContainsHan(string value) =>
        value.EnumerateRunes().Any(rune => rune.Value is >= 0x3400 and <= 0x4DBF
            or >= 0x4E00 and <= 0x9FFF or >= 0xF900 and <= 0xFAFF
            or >= 0x20000 and <= 0x323AF or 0x3007);

    // First curated Chinese alias is the default display name. No AI guesses ingredient identities.
    public static string ChineseLabel(string canonical) =>
        Aliases.FirstOrDefault(pair => pair.Value == canonical && ContainsHan(pair.Key)).Key ?? canonical;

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
