"""Benchmark a running MichelinReady server without exposing its API key."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import sys
import time
from urllib.request import Request, urlopen

PANTRY = [
    ("spinach", 150, "g", "first"),
    ("mushroom", 200, "g", "first"),
    ("tomato", 2, "pieces", "first"),
    ("cooked rice", 400, "g", "normal"),
    ("egg", 3, "pieces", "normal"),
    ("garlic", 4, "cloves", "normal"),
    ("cooking oil", 3, "tbsp", "normal"),
    ("salt", 2, "tsp", "normal"),
    ("black pepper", 1, "tsp", "normal"),
    ("water", 500, "ml", "normal"),
    ("peanut", 0, "g", "exclude"),
]
SAMPLE = {
    "ingredients": [
        {"name": name, "quantity": amount, "unit": unit, "condition": condition}
        for name, amount, unit, condition in PANTRY
    ],
    "people": 2,
    "minutes": 45,
    "mode": "Rescue",
    "vegan": False,
    "menu": False,
    "michelin": True,
    "cuisine": "Any",
    "custom": "",
}


def request(base, path, payload=None):
    req = Request(base + path,
                  data=None if payload is None else json.dumps(payload).encode(),
                  headers={"Content-Type": "application/json"})
    with urlopen(req, timeout=310) as response:
        return json.load(response)


def check_plan(plan, preferences):
    """Independent checks of the returned, server-validated plan."""
    dishes = plan["dishes"]
    assert len(dishes) == (2 if preferences["menu"] else 1), "Wrong number of dishes"
    assert plan["minutes"] <= preferences["minutes"], "Exceeded cooking time"
    assert all(3 <= len(dish["steps"]) <= 7 and all(dish["steps"]) for dish in dishes), "Missing steps"
    if preferences["mode"] in ("Strict", "Rescue"):
        assert not plan["buy"], "Unexpected shopping list"
    if preferences["mode"] == "Rescue":
        assert plan["first"], "No priority ingredient used"
    assert all("peanut" not in ingredient["name"].lower()
               for dish in dishes for ingredient in dish["ingredients"]), "Excluded ingredient"
    if preferences["vegan"]:
        assert all("egg" not in ingredient["name"].lower()
                   for dish in dishes for ingredient in dish["ingredients"]), "Egg in vegan recipe"


def run_option(base, label, preferences, details):
    start = time.monotonic()
    result = request(base, "/api/plan", preferences)
    seconds = time.monotonic() - start
    plans = result["plans"]
    report = result["report"]
    for plan in plans:
        check_plan(plan, preferences)
        if preferences.get("language") == "zh":
            translated = plan.get("chineseDishes")
            if not translated:
                print("  Chinese translation unavailable (English plan preserved)", flush=True)
            else:
                print("  Chinese translation: " + ("partial" if plan.get("chineseTranslationPartial") else "complete"), flush=True)
                assert len(translated) == len(plan["dishes"]), "Translation dish count mismatch"
                for original, localized in zip(plan["dishes"], translated):
                    assert len(localized["steps"]) == len(original["steps"]), "Translation step count mismatch"
                    if details:
                        print(f"  中文菜名: {localized['name'] or '[English fallback]'}", flush=True)
                        print(f"  中文简介: {localized['description'] or '[English fallback]'}", flush=True)
                        print(f"  中文风味: {localized['pairing'] or ('[English fallback]' if original['pairing'] else '[Not supplied]')}", flush=True)
                        print(f"  中文技巧: {localized['upgrade'] or ('[English fallback]' if original['upgrade'] else '[Not supplied]')}", flush=True)
                        for step in localized["steps"]:
                            print(f"    - {step or '[English fallback]'}", flush=True)
    names = [" + ".join(d["name"] for d in plan["dishes"]) for plan in plans]
    print(f"{label}: {seconds:.1f}s | passed={len(plans)} | "
          f"attempts={report['aiCalls']} | rejected={report['rejectedDrafts']} | "
          f"{'; '.join(names) or 'no verified recipe'}", flush=True)
    if report.get("warning"):
        print(f"  Warning: {report['warning']}", flush=True)
    for entry in report["trace"]:
        if entry["status"] != "Accepted":
            print(f"  {entry['status']}: {entry['message']}", flush=True)
    if details:
        for plan in plans:
            for dish in plan["dishes"]:
                print(f"  {dish['name']} — {dish['description']}", flush=True)
                print(f"  Ingredients: {', '.join(str(i['quantity']) + i['unit'] + ' ' + i['name'] for i in dish['ingredients'])}", flush=True)
                for step in dish["steps"]:
                    print(f"    - {step}", flush=True)
                print(f"  Pairing: {dish['pairing']} | Technique: {dish['upgrade']}", flush=True)
    if preferences.get("language") == "zh" and (not plans or any(not plan.get("chineseDishes") or plan.get("chineseTranslationPartial") for plan in plans)):
        raise RuntimeError("Chinese translation is not complete; inspect the trace above.")
    return seconds, names


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://localhost:5236")
    parser.add_argument("--options", type=int, choices=(1, 2, 3), default=3, help="Number of initial rescue options to test")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--menu-only", action="store_true", help="Only test the two-dish rescue menu")
    mode.add_argument("--vegan-only", action="store_true", help="Only test the strict vegan recipe")
    mode.add_argument("--extended", action="store_true", help="Also test vegan and multi-dish modes; consumes additional credits")
    parser.add_argument("--pantry", choices=("sample", "cabbage", "regional", "dragon-chives"), default="sample", help="Use the original benchmark, cabbage/egg/rice, regional Chinese pantry names, or Qing Long Cai")
    parser.add_argument("--chinese", action="store_true", help="Request and check the display-only Chinese translation")
    parser.add_argument("--details", action="store_true", help="Print recipe content for human quality review")
    args = parser.parse_args()
    base = args.url.rstrip("/")
    status = request(base, "/api/status")
    if not status["configured"]:
        sys.exit("AI service not configured. Start the application with its saved server key.")
    lab = request(base, "/api/lab")
    passed = sum(case["passed"] for case in lab)
    print(f"Model: {status['model']} | Validation lab: {passed}/{len(lab)} passed", flush=True)
    if passed != len(lab):
        sys.exit("Deterministic validation failed. Stop before deployment.")
    sample = dict(SAMPLE)
    if args.pantry != "sample":
        entries = [("卷心菜", 100, "g", "first"), ("鸡蛋", 2, "pieces", "normal"), ("米饭", 300, "g", "normal"), ("食盐", 0.5, "tsp", "normal")] if args.pantry == "cabbage" else [("苦瓜", 150, "g", "first"), ("羊角豆", 150, "g", "first"), ("鸡胸肉", 200, "g", "normal"), ("蒜头", 3, "cloves", "normal"), ("食用油", 2, "tbsp", "normal"), ("盐", 1, "tsp", "normal"), ("熟米饭", 300, "g", "normal")]
        if args.pantry == "dragon-chives":
            entries = [("青龙菜", 150, "g", "first"), ("鸡蛋", 2, "pieces", "normal"),
                       ("熟米饭", 300, "g", "normal"), ("蒜头", 3, "cloves", "normal"),
                       ("食用油", 2, "tbsp", "normal"), ("盐", 1, "tsp", "normal")]
        sample["ingredients"] = [{"name": name, "quantity": amount, "unit": unit, "condition": condition} for name, amount, unit, condition in entries + [("花生", 0, "g", "exclude")]]
        sample["michelin"] = False
        if args.vegan_only or args.menu_only or args.extended:
            parser.error("Custom --pantry cases are intended for the independent rescue recipe tests")
    cases = [(f"Rescue option {i}", {**sample, "optionId": i}) for i in range(1, args.options + 1)]
    vegan = ("Strict vegan", {**SAMPLE, "mode": "Strict", "vegan": True, "optionId": 1})
    menu = ("Two-dish rescue menu", {**SAMPLE, "menu": True, "optionId": 2})
    batches = [[menu]] if args.menu_only else [[vegan]] if args.vegan_only else [cases]
    if args.extended:
        batches.append([vegan, menu])
    if args.chinese:
        batches = [[(label, {**preferences, "language": "zh"}) for label, preferences in batch] for batch in batches]
    results = []
    for batch in batches:
        print(f"Testing {len(batch)} independent AI requests in parallel...", flush=True)
        with ThreadPoolExecutor(max_workers=3) as pool:
            futures = {pool.submit(run_option, base, label, preferences, args.details): label
                       for label, preferences in batch}
            for future in as_completed(futures):
                try:
                    results.append(future.result())
                except Exception as exc:
                    print(f"{futures[future]}: FAILED: {exc}", flush=True)
    if not results:
        sys.exit("No successful benchmark responses.")
    accepted = sum(bool(names) for _, names in results)
    total = sum(len(batch) for batch in batches)
    print(f"Summary: {accepted}/{total} requests returned verified recipes | "
          f"average completed request {sum(t for t, _ in results)/len(results):.1f}s", flush=True)
    if accepted != total:
        sys.exit("Some options did not pass. Inspect the trace before deployment.")


if __name__ == "__main__":
    main()
