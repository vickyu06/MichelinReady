using System.Text.RegularExpressions;

// These localized fields are display-only; the verified English dishes are never replaced.
internal sealed record DishTranslation(string Name, string Description, List<string> Steps, string Upgrade, string Pairing);
internal sealed record TranslationResponse(List<DishTranslation> Dishes);
internal sealed record TranslationRepairField(int Id, List<string> Segments);
internal sealed record TranslationRepairResponse(List<TranslationRepairField> Fields);
internal sealed record IndexedTranslationRepairResponse(Dictionary<string, Dictionary<string, string>> Fields);

internal static class RecipeTranslation
{
    private static readonly Regex Token = new(@"\[\[P\d+\]\]", RegexOptions.CultureInvariant);
    private static int TokenIndex(Match match) => int.Parse(match.Value.AsSpan(3, match.Value.Length - 5), System.Globalization.CultureInfo.InvariantCulture);
    private static readonly Regex Digits = new(@"\p{Nd}", RegexOptions.CultureInvariant);
    // Preserve numeric expressions and nearby units verbatim, including times, ranges and temperatures.
    private const string Numeric = @"\d+(?:[.,/]\d+)*(?:\s*[-–—]\s*\d+(?:[.,/]\d+)*)?(?:(?:\s*[- ]?\s*)(?:°\s*[CF]|degrees?(?:\s+[CF])?|minutes?|mins?|hours?|hrs?|seconds?|secs?|kg|mg|ml|g|l|tbsp|tsp|cups?|pieces?|cloves?|slices?|grams?|kilograms?|tablespoons?|teaspoons?|cm|mm|inch(?:es)?|centimeters?|centimetres?|millimeters?|millimetres?)(?![\p{L}\p{N}]))?";

    // Only render units from already-validated protected numeric tokens. Never
    // convert a numeric value, infer a missing amount, or change the English plan.
    private static string ChineseQuantity(string value)
    {
        var match = Regex.Match(value, @"^(?<amount>\d+(?:[.,/]\d+)*(?:\s*[-–—]\s*\d+(?:[.,/]\d+)*)?)\s*-?\s*(?<unit>[a-z]+)$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        if (!match.Success) return value;
        string? unit = match.Groups["unit"].Value.ToLowerInvariant() switch
        {
            "g" or "gram" or "grams" => "克",
            "kg" or "kilogram" or "kilograms" => "千克",
            "mg" => "毫克", "ml" => "毫升", "l" => "升",
            "cm" or "centimeter" or "centimeters" or "centimetre" or "centimetres" => "厘米",
            "mm" or "millimeter" or "millimeters" or "millimetre" or "millimetres" => "毫米",
            "inch" or "inches" => "英寸",
            "tbsp" or "tablespoon" or "tablespoons" => "汤匙",
            "tsp" or "teaspoon" or "teaspoons" => "茶匙",
            "minute" or "minutes" or "min" or "mins" => "分钟",
            "second" or "seconds" or "sec" or "secs" => "秒",
            "hour" or "hours" or "hr" or "hrs" => "小时",
            "cup" or "cups" => "杯", "clove" or "cloves" => "瓣",
            "piece" or "pieces" => "个", "slice" or "slices" => "片",
            _ => null
        };
        return unit is null ? value : match.Groups["amount"].Value + unit;
    }

    // Repair only exact, source-confirmed ordinary prose that the model left in
    // English. Never guess an ingredient, amount, or cooking action here.
    private static readonly (string English, string Chinese)[] ProseLeaks =
    [ ("infused with", "融入"), ("firmly", "用力") ];

    private static string NormalizeLeakedProse(string translated, string source)
    {
        foreach (var (english, chinese) in ProseLeaks)
        {
            string pattern = @"(?<![A-Za-z])" + Regex.Escape(english) + @"(?![A-Za-z])";
            var options = RegexOptions.IgnoreCase | RegexOptions.CultureInvariant;
            int sourceCount = Regex.Matches(source, pattern, options).Count;
            int translatedCount = Regex.Matches(translated, pattern, options).Count;
            if (sourceCount > 0 && sourceCount == translatedCount)
                translated = Regex.Replace(translated, pattern, chinese, options);
        }
        return translated;
    }

    internal sealed record Field(string Text, string[] Values, string[] Blocked, string OriginalText, bool AllowNarrativeReorder = false)
    {
        public string? Restore(string? translated) => Restore(translated, out _);

        public string? Restore(string? translated, out string reason)
        {
            reason = "";
            if (translated is null || translated.Length > 4000) { reason = "missing or oversized field"; return null; }
            if (Text.Length == 0)
            {
                if (translated.Length == 0) return "";
                reason = "nonempty translation of an empty field";
                return null;
            }
            if (string.IsNullOrWhiteSpace(translated)) { reason = "empty field"; return null; }
            translated = NormalizeLeakedProse(translated, OriginalText);
            var matches = Token.Matches(translated);
            if (matches.Count != Values.Length) { reason = "protected token count mismatch"; return null; }
            // Names, descriptions and flavor notes without quantities can use
            // natural Chinese word order, but every protected identity must appear exactly once.
            bool orderRequired = !AllowNarrativeReorder || Values.Any(value => Digits.IsMatch(value));
            var expected = Enumerable.Range(0, Values.Length).Select(i => $"[[P{i}]]").ToArray();
            var actual = matches.Select(match => match.Value).ToArray();
            if (orderRequired ? !actual.SequenceEqual(expected) : !actual.Order().SequenceEqual(expected.Order()))
            { reason = "protected token order or identity mismatch"; return null; }

            string freeText = Token.Replace(translated, " ");
            if (Digits.IsMatch(freeText) || freeText.Contains("[[") || freeText.Contains("]]"))
            { reason = "unprotected number or malformed token"; return null; }
            var unprotected = IngredientNames.FindUnprotectedFoodMention(freeText, Blocked);
            if (unprotected is not null)
            { reason = $"unprotected food mention ({unprotected})"; return null; }

            // Check prose before restoring trusted values (which can include
            // English custom ingredient names and units such as °C).
            if (Regex.IsMatch(freeText, @"[A-Za-z\u00C0-\u024F]"))
            { reason = "untranslated English prose"; return null; }

            string restored = Token.Replace(translated, match => Values[TokenIndex(match)]);
            if (!IngredientNames.ContainsHan(restored)) { reason = "no Chinese text"; return null; }
            return restored;
        }

        internal string? RestoreForDisplay(string? translated, out string reason)
        {
            // Validation always runs on the original protected strings first.
            var verified = Restore(translated, out reason);
            if (verified is null || translated is null || translated.Length == 0) return verified;
            translated = NormalizeLeakedProse(translated, OriginalText);
            var matches = Token.Matches(translated);
            int index = 0;
            string display = Token.Replace(translated, match =>
            {
                int position = index++;
                int i = TokenIndex(match);
                string value = ChineseQuantity(Values[i]);
                // Bare quantities immediately before counted eggs or tomatoes
                // receive the Chinese classifier, unless prose already supplies one.
                if (position + 1 < matches.Count && Regex.IsMatch(Values[i], @"^\d+(?:[.,/]\d+)*$") &&
                    Values[TokenIndex(matches[position + 1])] is "鸡蛋" or "番茄" &&
                    string.IsNullOrWhiteSpace(translated[(match.Index + match.Length)..matches[position + 1].Index]))
                    value += "个";
                return value;
            });
            // Remove only whitespace between Chinese characters and between a Han
            // character and a number; retain Latin-text and unknown-unit spacing.
            display = Regex.Replace(display, @"(?<=[\p{IsCJKUnifiedIdeographs}])\s+(?=[\p{IsCJKUnifiedIdeographs}\d])|(?<=\d)\s+(?=[\p{IsCJKUnifiedIdeographs}])", "");
            return display.Replace("蛋白凝固至蛋白凝固", "直至蛋白凝固")
                .Replace("蛋白凝固凝固", "蛋白凝固")
                .Replace("低温浸煮煮", "低温浸煮");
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
        // Protect source-authorized shorthand and cooking vocabulary as well as
        // literal ingredient names. The restored Chinese text is deterministic;
        // the model cannot add these phrases by inventing a new placeholder.
        var sourceTerms = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var name in names)
        {
            string canonical = IngredientNames.Canonical(name);
            string label = IngredientNames.ChineseLabel(canonical);
            foreach (var alias in IngredientNames.EnglishAliases(canonical).Append(name).Append(canonical))
            {
                sourceTerms.TryAdd(alias, label);
                sourceTerms.TryAdd(alias + "s", label);
                sourceTerms.TryAdd(alias + "es", label);
            }
        }
        var canonicalNames = dish.Ingredients.Select(item => IngredientNames.Canonical(item.Name)).ToHashSet();
        void Protect(string english, string chinese) => sourceTerms.TryAdd(english, chinese);
        if (canonicalNames.Contains("cooked rice") && !canonicalNames.Contains("rice"))
            Protect("rice", "米饭");
        if (canonicalNames.Contains("rice") || canonicalNames.Contains("cooked rice"))
        {
            Protect("fried rice", "炒饭");
            Protect("rice galette", "米饭饼"); Protect("rice galettes", "米饭饼");
            Protect("rice patty", "米饭饼"); Protect("rice patties", "米饭饼");
            Protect("rice cake", "米饭饼"); Protect("rice cakes", "米饭饼");
        }
        if (canonicalNames.Contains("cooking oil"))
            Protect("oil", "油");
        // Culinary shorthand is display-only and does not alter pantry identity.
        // Resolve a broad term to a specific listed ingredient only when unambiguous.
        // Never infer a cut from stock, sauce, or another unrelated ingredient.
        void ProtectUniqueShorthand(string shorthand, params string[] members)
        {
            if (canonicalNames.Contains(shorthand)) return;
            var present = members.Where(canonicalNames.Contains).Distinct().ToArray();
            if (present.Length != 1) return;
            string label = IngredientNames.ChineseLabel(present[0]);
            Protect(shorthand, label);
            Protect(shorthand + "s", label);
        }
        ProtectUniqueShorthand("chicken", "chicken breast", "chicken thigh", "chicken drumstick", "chicken wing", "chicken leg", "chicken liver");
        ProtectUniqueShorthand("pork", "pork belly", "pork loin", "pork mince", "pork ribs", "pork liver");
        ProtectUniqueShorthand("beef", "beef mince", "beef brisket", "beef steak");
        ProtectUniqueShorthand("duck", "duck breast");
        ProtectUniqueShorthand("melon", "bitter melon", "winter melon", "watermelon");
        ProtectUniqueShorthand("mushroom", "shiitake mushroom", "button mushroom", "enoki mushroom", "oyster mushroom", "king oyster mushroom", "shimeji mushroom", "wood ear mushroom", "lion's mane mushroom", "dried shiitake mushroom");
        ProtectUniqueShorthand("oil", "olive oil", "sesame oil", "peanut oil", "vegetable oil", "canola oil", "coconut oil", "sunflower oil", "corn oil", "palm oil", "soybean oil", "rice bran oil", "chili oil");
        ProtectUniqueShorthand("pepper", "black pepper", "ground black pepper", "white pepper", "bell pepper", "red bell pepper", "green bell pepper", "green pepper", "chili pepper", "red chili pepper", "green chili pepper");
        // Capture the ingredient vocabulary before adding technique phrases.
        var quantityTerms = sourceTerms.Keys.ToArray();
        if (canonicalNames.Contains("egg"))
        {
            Protect("poached egg", "水波蛋"); Protect("poached eggs", "水波蛋");
            Protect("egg white", "蛋白"); Protect("egg whites", "蛋白");
            Protect("whites are set", "蛋白凝固");
            Protect("poached egg yolk", "水波蛋的蛋黄"); Protect("poached egg yolks", "水波蛋的蛋黄");
            Protect("egg yolk", "蛋黄"); Protect("egg yolks", "蛋黄");
            Protect("yolk", "蛋黄"); Protect("yolks", "蛋黄");
            Protect("egg curds", "鸡蛋碎"); Protect("curds of egg", "鸡蛋碎");
            Protect("scrambled eggs", "炒鸡蛋"); Protect("scrambled egg", "炒鸡蛋");
        }
        Protect("poach", "低温浸煮"); Protect("poached", "低温浸煮的");
        Protect("poaching", "低温浸煮");
        Protect("moisture", "水分"); Protect("water content", "含水量");
        Protect("creamy", "柔滑");
        Protect("saltiness", "咸味"); Protect("sweetness", "甜味");
        Protect("confit", "油封"); Protect("oil-free", "无油"); Protect("without oil", "不用油");
        Protect("cuts through the fat", "化解油腻感"); Protect("cut through the fat", "化解油腻感");
        Protect("oiliness", "油腻感"); Protect("greasy", "油腻");
        Protect("creaminess", "柔滑口感"); Protect("richness", "浓郁口感");
        Protect("maillard reaction", "美拉德反应");
        // The Chinese name of caramelization contains the character 糖, but the
        // source cooking technique does not instruct the user to add sugar.
        // Restore it only when the English source actually contains that term.
        Protect("caramelized", "焦糖化"); Protect("caramelised", "焦糖化");
        Protect("caramelize", "使其焦糖化"); Protect("caramelise", "使其焦糖化");
        Protect("caramelizing", "进行焦糖化"); Protect("caramelising", "进行焦糖化");
        Protect("caramelization", "焦糖化"); Protect("caramelisation", "焦糖化");

        string ingredientPattern = sourceTerms.Count == 0 ? "(?!)" :
            @"(?<![\p{L}\p{N}])(?:" + string.Join("|", sourceTerms.Keys.OrderByDescending(term => term.Length).Select(Regex.Escape)) +
            @")(?![\p{L}\p{N}])";
        string quantityIngredientPattern = quantityTerms.Length == 0 ? "(?!)" :
            @"(?<![\p{L}\p{N}])(?:" + string.Join("|", quantityTerms.OrderByDescending(term => term.Length).Select(Regex.Escape)) + @")(?![\p{L}\p{N}])";
        // Explicit English "amount of ingredient" is one protected unit. This
        // prevents an otherwise valid repair separating 0.5 tsp from its salt.
        var pattern = new Regex("(?<compound>(?<amount>" + Numeric + @")\s+of\s+(?<food>" + quantityIngredientPattern + "))|(?<ingredient>" + ingredientPattern + ")|(?<number>" + Numeric + ")",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        var blocked = names.Concat(exclusions).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();

        Field Mask(string text, bool allowNarrativeReorder = false)
        {
            var values = new List<string>();
            string masked = pattern.Replace(text, match =>
            {
                string id = $"[[P{values.Count}]]";
                string value = match.Value;
                if (match.Groups["compound"].Success)
                {
                    value = ChineseQuantity(match.Groups["amount"].Value) + sourceTerms[match.Groups["food"].Value];
                }
                else if (match.Groups["ingredient"].Success)
                {
                    value = sourceTerms[value];
                }
                values.Add(value);
                return id;
            });
            return new Field(masked, values.ToArray(), blocked, text, allowNarrativeReorder);
        }

        return new PreparedDish(Mask(dish.Name, true), Mask(dish.Description, true), dish.Steps.Select(step => Mask(step)).ToArray(),
            Mask(dish.Upgrade), Mask(dish.Pairing, true));
    }

    // Partial display translations never contain rejected text. Empty strings tell the
    // browser to use the original English field. A mismatched dish/step structure is
    // rejected as a whole, since we cannot reliably align fields in that response.
    internal sealed record DisplayResult(List<DishTranslation>? Dishes, int AcceptedFields,
        int TotalFields, List<string> Rejections);

    internal static DisplayResult RestoreDisplay(PreparedDish[] prepared, TranslationResponse? response)
    {
        var rejections = new List<string>();
        int accepted = 0, total = 0;
        if (response?.Dishes is null || response.Dishes.Count != prepared.Length)
            return new(null, 0, 0, ["dish count mismatch"]);
        for (int i = 0; i < prepared.Length; i++)
            if (response.Dishes[i]?.Steps is null || response.Dishes[i].Steps.Count != prepared[i].Steps.Length)
                return new(null, 0, 0, [$"dish {i + 1}: step count mismatch"]);

        var dishes = new List<DishTranslation>();
        for (int i = 0; i < prepared.Length; i++)
        {
            var original = prepared[i];
            var translated = response.Dishes[i];
            string Check(Field field, string? value, string label)
            {
                var restored = field.RestoreForDisplay(value, out var reason);
                if (field.Text.Length > 0) total++;
                if (restored is null)
                {
                    rejections.Add($"dish {i + 1} {label}: {reason}");
                    return "";
                }
                if (field.Text.Length > 0) accepted++;
                return restored;
            }
            dishes.Add(new DishTranslation(
                Check(original.Name, translated.Name, "name"),
                Check(original.Description, translated.Description, "description"),
                original.Steps.Select((step, j) => Check(step, translated.Steps[j], $"step {j + 1}")).ToList(),
                Check(original.Upgrade, translated.Upgrade, "technique"),
                Check(original.Pairing, translated.Pairing, "pairing")));
        }
        return new(accepted > 0 ? dishes : null, accepted, total, rejections);
    }

    // A bounded second attempt translates only the rejected text between protected
    // tokens. The server, not the model, inserts the tokens in original order.
    internal sealed record RepairTarget(int Id, int DishIndex, string Kind, int StepIndex, Field Source, string Reason)
    {
        public string[] Segments => Token.Split(Source.Text);
    }

    internal static List<RepairTarget> FindRepairTargets(PreparedDish[] prepared, TranslationResponse? response)
    {
        var targets = new List<RepairTarget>();
        if (response?.Dishes is null || response.Dishes.Count != prepared.Length) return targets;
        for (int i = 0; i < prepared.Length; i++)
            if (response.Dishes[i]?.Steps is null || response.Dishes[i].Steps.Count != prepared[i].Steps.Length)
                return [];
        for (int i = 0; i < prepared.Length; i++)
        {
            var source = prepared[i];
            var translated = response.Dishes[i];
            void Check(Field field, string? value, string kind, int stepIndex = -1)
            {
                if (field.Restore(value, out var reason) is null)
                    targets.Add(new(targets.Count + 1, i, kind, stepIndex, field, reason));
            }
            Check(source.Name, translated.Name, "name");
            Check(source.Description, translated.Description, "description");
            for (int j = 0; j < source.Steps.Length; j++) Check(source.Steps[j], translated.Steps[j], "step", j);
            Check(source.Upgrade, translated.Upgrade, "upgrade");
            Check(source.Pairing, translated.Pairing, "pairing");
        }
        return targets;
    }

    // Source-matched cooking templates are an optional local fallback, not a
    // general translator. The entire clause must match, with the same token roles.
    internal static TranslationResponse ApplyKnownSteps(PreparedDish[] prepared, TranslationResponse original)
    {
        var targets = FindRepairTargets(prepared, original);
        var fields = new List<TranslationRepairField>();
        foreach (var target in targets)
        {
            if (target.Kind != "step") continue;
            var f = target.Source;
            if (f.Values.Length != 10 || f.Values[1] != "水" || f.Values[3] != "盐" ||
                f.Values[4] != "低温浸煮" || f.Values[6] != "鸡蛋" || f.Values[8] != "蛋白凝固" || f.Values[9] != "蛋黄") continue;
            const string pattern = @"^Simmer (?:the )?\[\[P0\]\] \[\[P1\]\] with \[\[P2\]\] \[\[P3\]\] in a deep pan, then gently \[\[P4\]\] (?:the )?\[\[P5\]\] \[\[P6\]\] for \[\[P7\]\] until \[\[P8\]\] but \[\[P9\]\] remain runny; remove and set aside\.$";
            if (!Regex.IsMatch(f.Text, pattern, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)) continue;
            const string chinese = "在深锅中将[[P0]][[P1]]与[[P2]][[P3]]加热至微沸，然后轻轻[[P4]][[P5]]个[[P6]]，持续[[P7]]，直至[[P8]]但[[P9]]仍呈流心状态；取出备用。";
            if (f.Restore(chinese) is not null) fields.Add(new(target.Id, Token.Split(chinese).ToList()));
        }
        if (fields.Count == 0) return original;
        return ApplyRepairs(original, targets.Where(t => fields.Any(f => f.Id == t.Id)).ToList(), new(fields));
    }

    // The provider now returns named slots instead of an ambiguous list of strings.
    // Missing or unknown slots cannot shift words onto the wrong tokens.
    internal static TranslationResponse ApplyIndexedRepairs(TranslationResponse original,
        IReadOnlyList<RepairTarget> targets, Dictionary<string, Dictionary<string, string>>? fields,
        List<string> diagnostics)
    {
        var validTargets = new List<RepairTarget>();
        var validFields = new List<TranslationRepairField>();
        foreach (var target in targets)
        {
            string label = $"dish {target.DishIndex + 1} {target.Kind}{(target.Kind == "step" ? $" {target.StepIndex + 1}" : "")}";
            if (fields is null || !fields.TryGetValue($"f{target.Id}", out var slots) || slots is null)
            { diagnostics.Add($"{label}: missing repair field"); continue; }
            var expected = Enumerable.Range(0, target.Source.Values.Length + 1).Select(i => $"s{i}").ToArray();
            if (slots.Count != expected.Length || expected.Any(key => !slots.ContainsKey(key)))
            { diagnostics.Add($"{label}: repair slot count or identity mismatch (expected {expected.Length}, received {slots.Count})"); continue; }
            var parts = expected.Select(key => slots[key]).ToList();
            if (parts.Any(part => part is null || part.Length > 4000 || part.Contains("[[") || part.Contains("]]")))
            { diagnostics.Add($"{label}: invalid repair segment"); continue; }
            var candidate = string.Concat(parts.Select((part, i) => i == 0 ? part : $"[[P{i - 1}]]{part}"));
            if (target.Source.Restore(candidate, out var reason) is null)
            { diagnostics.Add($"{label}: {reason}"); continue; }
            validTargets.Add(target);
            validFields.Add(new(target.Id, parts));
        }
        return validTargets.Count == 0 ? original : ApplyRepairs(original, validTargets, new(validFields));
    }

    internal static TranslationResponse ApplyRepairs(TranslationResponse original,
        IReadOnlyList<RepairTarget> targets, TranslationRepairResponse? repair)
    {
        if (repair?.Fields is null || repair.Fields.Count != targets.Count ||
            repair.Fields.Any(item => item is null) ||
            !repair.Fields.Select(item => item.Id).Order().SequenceEqual(targets.Select(target => target.Id).Order()))
            return original;
        var dishes = original.Dishes.Select(dish => dish with { Steps = [..dish.Steps] }).ToList();
        var repaired = repair.Fields.ToDictionary(item => item.Id);
        foreach (var target in targets)
        {
            var parts = repaired[target.Id].Segments;
            if (parts is null || parts.Count != target.Source.Values.Length + 1 ||
                parts.Any(part => part is null || part.Length > 4000 || part.Contains("[[") || part.Contains("]]"))) continue;
            var text = new System.Text.StringBuilder(parts[0]);
            for (int i = 1; i < parts.Count; i++) text.Append($"[[P{i - 1}]]").Append(parts[i]);
            string candidate = text.ToString();
            // Same field guard as the first pass, including food and numeric checks.
            if (target.Source.Restore(candidate) is null) continue;
            var dish = dishes[target.DishIndex];
            switch (target.Kind)
            {
                case "name": dish = dish with { Name = candidate }; break;
                case "description": dish = dish with { Description = candidate }; break;
                case "step": dish.Steps[target.StepIndex] = candidate; break;
                case "upgrade": dish = dish with { Upgrade = candidate }; break;
                case "pairing": dish = dish with { Pairing = candidate }; break;
            }
            dishes[target.DishIndex] = dish;
        }
        return new TranslationResponse(dishes);
    }

    internal static List<DishTranslation>? Restore(PreparedDish[] prepared, TranslationResponse? response)
    {
        if (response?.Dishes is null || response.Dishes.Count != prepared.Length) return null;
        var restored = prepared.Select((dish, i) => dish.Restore(response.Dishes[i])).ToList();
        return restored.Any(dish => dish is null) ? null : restored.Select(dish => dish!).ToList();
    }
}
