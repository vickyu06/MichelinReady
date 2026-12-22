using System.Text.RegularExpressions;

// These localized fields are display-only; the verified English dishes are never replaced.
internal sealed record DishTranslation(string Name, string Description, List<string> Steps, string Upgrade, string Pairing);
internal sealed record TranslationResponse(List<DishTranslation> Dishes);

internal static class RecipeTranslation
{
    private static readonly Regex Token = new(@"\[\[P\d+\]\]", RegexOptions.CultureInvariant);
    private static readonly Regex Digits = new(@"\p{Nd}", RegexOptions.CultureInvariant);
    // Preserve numeric expressions and nearby units verbatim, including times, ranges and temperatures.
    private const string Numeric = @"\d+(?:[.,/]\d+)*(?:\s*[-–—]\s*\d+(?:[.,/]\d+)*)?(?:(?:\s*[- ]?\s*)(?:°\s*[CF]|degrees?(?:\s+[CF])?|minutes?|mins?|hours?|hrs?|seconds?|secs?|kg|mg|ml|g|l|tbsp|tsp|cups?|pieces?|cloves?|slices?|grams?|kilograms?|tablespoons?|teaspoons?)(?![\p{L}\p{N}]))?";

    internal sealed record Field(string Text, string[] Values, string[] Blocked)
    {
        public string? Restore(string? translated)
        {
            if (translated is null || translated.Length > 4000) return null;
            if (Text.Length == 0) return translated.Length == 0 ? "" : null;
            if (string.IsNullOrWhiteSpace(translated)) return null;
            var matches = Token.Matches(translated);
            if (matches.Count != Values.Length) return null;
            for (int i = 0; i < matches.Count; i++)
                if (matches[i].Value != $"[[P{i}]]") return null;

            string freeText = Token.Replace(translated, " ");
            if (Digits.IsMatch(freeText) || freeText.Contains("[[") || freeText.Contains("]]"))
                return null;
            if (IngredientNames.HasUnprotectedFoodMention(freeText, Blocked))
                return null;

            int index = 0;
            string restored = Token.Replace(translated, _ => Values[index++]);
            return IngredientNames.ContainsHan(restored) ? restored : null;
        }
    }

    internal sealed record PreparedDish(Field Name, Field Description, Field[] Steps, Field Upgrade, Field Pairing)
    {
        public DishTranslation Masked() =>
            new(Name.Text, Description.Text, Steps.Select(step => step.Text).ToList(), Upgrade.Text, Pairing.Text);

        public DishTranslation? Restore(DishTranslation? translation)
        {
            if (translation?.Steps is null || translation.Steps.Count != Steps.Length) return null;
            var name = Name.Restore(translation.Name);
            var description = Description.Restore(translation.Description);
            var upgrade = Upgrade.Restore(translation.Upgrade);
            var pairing = Pairing.Restore(translation.Pairing);
            var steps = Steps.Select((step, i) => step.Restore(translation.Steps[i])).ToList();
            if (name is null || description is null || upgrade is null || pairing is null ||
                steps.Any(step => step is null)) return null;
            return new DishTranslation(name, description, steps.Select(step => step!).ToList(), upgrade, pairing);
        }
    }

    internal static PreparedDish Prepare(AiDish dish, IEnumerable<string> exclusions)
    {
        var names = dish.Ingredients.SelectMany(item => new[] { item.Name, IngredientNames.Canonical(item.Name) })
            .Where(name => !string.IsNullOrWhiteSpace(name)).Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderByDescending(name => name.Length).ToArray();
        string ingredientPattern = names.Length == 0 ? "(?!)" :
            @"(?<![\p{L}\p{N}])(?:" + string.Join("|", names.Select(Regex.Escape)) +
            @")(?:s|es)?(?![\p{L}\p{N}])";
        var pattern = new Regex("(?<ingredient>" + ingredientPattern + ")|(?<number>" + Numeric + ")",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        var blocked = names.Concat(exclusions).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();

        Field Mask(string text)
        {
            var values = new List<string>();
            string masked = pattern.Replace(text, match =>
            {
                string id = $"[[P{values.Count}]]";
                string value = match.Value;
                if (match.Groups["ingredient"].Success)
                {
                    var canonical = IngredientNames.Canonical(value);
                    // An unlisted English plural can still match the listed ingredient.
                    var original = names.FirstOrDefault(n => string.Equals(n, value, StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(n + "s", value, StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(n + "es", value, StringComparison.OrdinalIgnoreCase));
                    if (original is not null) canonical = IngredientNames.Canonical(original);
                    value = IngredientNames.ChineseLabel(canonical);
                }
                values.Add(value);
                return id;
            });
            return new Field(masked, values.ToArray(), blocked);
        }

        return new PreparedDish(Mask(dish.Name), Mask(dish.Description), dish.Steps.Select(Mask).ToArray(),
            Mask(dish.Upgrade), Mask(dish.Pairing));
    }

    internal static List<DishTranslation>? Restore(PreparedDish[] prepared, TranslationResponse? response)
    {
        if (response?.Dishes is null || response.Dishes.Count != prepared.Length) return null;
        var restored = prepared.Select((dish, i) => dish.Restore(response.Dishes[i])).ToList();
        return restored.Any(dish => dish is null) ? null : restored.Select(dish => dish!).ToList();
    }
}
