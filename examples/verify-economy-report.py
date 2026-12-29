#!/usr/bin/env python3
"""Independent arithmetic verifier for a complete economySweep example export."""
import json
import sys
from fractions import Fraction
from itertools import product
from pathlib import Path


def require(ok, message):
    if not ok:
        raise ValueError(message)


def scenario_result(scenario, changes, factor):
    # Model independently from the JS core: accumulate each day's money flows.
    costs = int(scenario["fixedDailyCost"])
    items = []
    for ltype, lines in (("service", scenario["services"]), ("good", scenario["goods"])):
        for line in lines:
            l = dict(line)
            for (target, field), value in changes.items():
                if target == l["id"]:
                    l[field] = str(value)
            items.append((ltype, l))
    costs = changes.get(("*", "fixedDailyCost"), costs)
    periods = [Fraction(f) for f in scenario["demandFactors"]]
    inventory = {l["id"]: int(l["initialStock"]) for t, l in items if t == "good"}
    initial_value = sum(inventory[l["id"]] * int(l["unitCost"]) for t, l in items if t == "good")
    cash = int(scenario["initialCash"])
    opening = cash + initial_value
    min_cash = cash
    sold = requested = profit = 0
    plan = []
    for t, l in items:
        d = l["demand"]
        base = max(Fraction(0), Fraction(d["unitsAtReference"]) +
                   (int(d["referencePrice"]) - int(l["price"])) * Fraction(d["sensitivity"]))
        demands = [int(base * period * factor) for period in periods]
        plan.append((t, l, int(l["price"]), int(l["unitCost"]), demands))
    for day in range(scenario["days"]):
        sales = 0
        outflows = costs
        expense = costs
        for t, l, price, unit_cost, demands in plan:
            wanted = demands[day % len(periods)]
            requested += wanted
            if t == "good":
                sku = l["id"]
                target = int(l["restockTarget"])
                refill = max(0, target - inventory[sku])
                inventory[sku] += refill
                outflows += refill * unit_cost
                quantity = min(wanted, inventory[sku])
                inventory[sku] -= quantity
            else:
                quantity = min(wanted, int(l["capacity"]))
                outflows += quantity * unit_cost
            sold += quantity
            sales += quantity * price
            expense += quantity * unit_cost
        min_cash = min(min_cash, cash - outflows)
        cash += sales - outflows
        profit += sales - expense
    final_value = sum(inventory[l["id"]] * int(l["unitCost"]) for t, l in items if t == "good")
    require(cash + final_value == opening + profit, "independent accounting identity")
    fill = Fraction(sold, requested) if requested else None
    return profit, cash, min_cash, sold, fill


def verify(path):
    report = json.loads(Path(path).read_text(encoding="utf-8"))
    request = report["request"]
    require(request["op"] == "economySweep", "not an economySweep export")
    x = request["args"][0]
    result = report["result"]
    require(x["includeCases"] and isinstance(result["cases"], list), "use --all export")
    axes, factors = x["axes"], [Fraction(f) for f in x["stressFactors"]]
    constraints = x["constraints"]
    ranked = []
    counts = {"cash": 0, "profit": 0, "soldUnits": 0, "fulfillment": 0}
    passed = profitable = funding = num = 0
    for num, values in enumerate(product(*(a["values"] for a in axes)), 1):
        row = result["cases"][num - 1]
        changes = {(a["id"], a["field"]): int(v) for a, v in zip(axes, values)}
        require(row["caseId"] == num, f"case id {num}")
        require(row["changes"] == [{"id": a["id"], "field": a["field"], "value": str(int(v))}
                                   for a, v in zip(axes, values)], f"changes {num}")
        outcomes = [scenario_result(x["scenario"], changes, f) for f in factors]
        require(len(row["stressResults"]) == len(outcomes), f"stress count {num}")
        failed = set()
        for factor, expected, actual in zip(factors, outcomes, row["stressResults"]):
            p, c, m, s, fill = expected
            want = dict(factor=str(factor), profit=str(p), cash=str(c), minimumCash=str(m),
                        totalSold=str(s), fulfillment=None if fill is None else str(fill))
            require(want == actual, f"stress mismatch {num}")
            if m < int(constraints["minCash"]):
                failed.add("cash")
            if p < int(constraints["minProfit"]):
                failed.add("profit")
            if s < int(constraints["minSoldUnits"]):
                failed.add("soldUnits")
            threshold = Fraction(constraints["minFulfillment"])
            if (fill is None and threshold > 0) or (fill is not None and fill < threshold):
                failed.add("fulfillment")
        worst = min(o[0] for o in outcomes)
        total = sum(o[0] for o in outcomes)
        min_cash = min(o[2] for o in outcomes)
        min_sold = min(o[3] for o in outcomes)
        min_fill = None if any(o[4] is None for o in outcomes) else str(min(o[4] for o in outcomes))
        require(row["worstProfit"] == str(worst) and row["meanProfit"] == str(Fraction(total, len(factors)))
                and row["worstCash"] == str(min_cash) and row["minimumSoldUnits"] == str(min_sold)
                and row["minimumFulfillment"] == min_fill and row["fundingRequired"] == str(max(0, -min_cash)),
                f"aggregate mismatch {num}")
        require(row["feasible"] == (not failed) and set(row["failedConstraints"]) == failed, f"constraints {num}")
        for f in failed:
            counts[f] += 1
        if not failed:
            passed += 1
            ranked.append((-worst, -total, num))
        profitable += worst > 0
        funding += min_cash < 0
    require(len(result["cases"]) == result["caseCount"] == num, "case count")
    require(result["simulationCount"] == num * len(factors), "simulation count")
    require((passed, profitable, funding, counts) ==
            (result["feasibleCount"], result["allProfitableCount"], result["needsFundingCount"],
             result["failedConstraintCounts"]), "counts")
    expected_top = [result["cases"][n - 1] for _, _, n in sorted(ranked)[:x["topLimit"]]]
    require(result["top"] == expected_top and result["best"] == (expected_top[0] if expected_top else None), "ranking")
    print(json.dumps({"verified": True, "caseCount": num, "simulationCount": num * len(factors),
                      "feasibleCount": passed, "bestCaseId": expected_top[0]["caseId"] if expected_top else None}))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: verify-economy-report.py economy-cases.json")
    verify(sys.argv[1])
