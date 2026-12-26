# ruff: noqa: E501
"""Expected answers from the Python engine, for web/tests/parity.test.js.

    PYTHONPATH=.:web/tools uv run python web/tests/parity_dump.py OUT.json          made-up fixture (committed)
    PYTHONPATH=.:web/tools uv run python web/tests/parity_dump.py OUT.json --live   the real sheet (never committed)
"""

from __future__ import annotations

import json
import math
import sys
from datetime import date

import pandas as pd
from sheet_to_load import convert

from projection import plan as pl
from projection.backtest import METRICS, backtest
from projection.config import DEFAULT_SETTINGS, load_secrets
from projection.data.load import build_dataset
from projection.metrics import roas
from projection.metrics.core import cost_complete_months, marketing_names
from projection.metrics.funnel import Filters, conversion_rates, stage_table
from projection.metrics.pacing import cost_pace, daily_pace
from projection.metrics.pta import leaderboard
from projection.metrics.quarter import quarter_view
from projection.model import QuarterProjection
from projection.periods import Month, month_range, period_of
from projection.planning import new_projection, quarter_options, reconcile, scale_projection
from projection.suggest.profit_target import fixed_parts, needed_contribution, plan_a, plan_b, source_economics

live = "--live" in sys.argv
if live:
    from projection.sheets import fetch_raw

    raw, settings, today = fetch_raw(load_secrets()), dict(DEFAULT_SETTINGS), date.today()
else:
    from tests.metrics_fixture import TODAY as today
    from tests.metrics_fixture import raw_sheet

    raw = raw_sheet()
    settings = DEFAULT_SETTINGS | {"active_sources": ["PPC A", "SEO B", "SELF GEN", "New D"],
                                   "non_marketing": ["ACQ Payroll"], "payroll": ["ACQ Payroll"]}
ds = build_dataset(raw, settings, today=today)
rows, _ = convert(raw)


def f(x):
    if x is None:
        return None
    x = float(x)
    return None if math.isnan(x) else x


def proj(p: QuarterProjection) -> dict:
    return {"marketing": [[c.source, c.p_cost] for c in p.marketing],
            "non_marketing": [[c.source, c.p_cost] for c in p.non_marketing],
            "revenue": [[r.block, r.source, r.exit, r.p_deals, r.p_avg] for r in p.revenue],
            "drivers": {k: [d.kind, d.value, d.typed, d.spend, d.deals, d.revenue] for k, d in p.drivers.items()}}


def state(p, bb) -> dict:
    rs = pl.source_rows(p, bb, settings)
    return {"p": proj(p), "rows": [[r.source, r.kind, f(r.spend), f(r.deals), f(r.revenue), f(r.unit.cpd), f(r.unit.avg),
                                    r.unit.cost, r.unit.leads, r.unit.deals, r.unit.revenue, r.unit.fallback]
                                   for r in rs],
            "totals": {k: v for k, v in pl.totals(p, rs).items() if k != "placed_revenue"}}


def roas_out(x):
    return {"spend": x.spend, "revenue": x.revenue, "roas": f(x.roas),
            "sources": [[s.source, s.deals, s.revenue, f(s.spend), f(s.roas)] for s in x.sources],
            "exits": [[s.source, s.exit, s.deals, s.revenue, f(s.spend), f(s.roas)] for s in x.exits]}


def edits(p, bb) -> list[dict]:
    """A fixed series of edits, recorded after each one."""
    out, src = [], next((r.source for r in pl.source_rows(p, bb, settings)
                         if r.kind == "marketing" and r.unit.cpd and r.unit.exits), None)

    def rec(op, *a):
        out.append({"op": op, "args": list(a), "after": state(p, bb)})

    if src:
        u = bb.units[src]
        for kind, v in (("spend", round(u.cpd * 7.4, 2)), ("revenue", round((u.avg or 0) * 5.6, 2)), ("deals", 11)):
            pl.set_driver(p, src, kind, v, bb, settings)
            rec("driver", src, kind, v)
        i = next(i for i, r in enumerate(p.revenue) if r.source == src)
        pl.edit_exit(p, i, bb, settings, deals=3, avg=12345.67)
        rec("exit", i, 3, 12345.67)
        pl.set_manual(p, src, bb, settings, spend=50000, deals=9, revenue=210000)
        rec("manual", src, 50000, 9, 210000)
        pl.split_by_mix(p, src, bb, settings)
        rec("mix", src)
    pl.set_driver(p, "Follow Up", "deals", 6, bb, settings)
    rec("driver", "Follow Up", "deals", 6)
    return out


quarters = []
for period in quarter_options(ds.start, ds.today):
    for lb in ("last_quarter", "last_2_quarters", "all"):
        base = new_projection(period.key, settings)
        base.lookback = lb
        fresh = [("prefill", pl.prefill)] + ([("actuals", pl.prefill_actuals)] if period.end < ds.today else [])
        for name, make in fresh:
            p = make(ds, period, settings, base)
            bb = pl.backbone(ds, p, period)
            v = quarter_view(ds, p, period, settings)
            rs = pl.source_rows(p, bb, settings)
            rec = reconcile(ds, v)
            rp = daily_pace(period, ds.today, v.p_revenue, v.a_revenue)
            cp = cost_pace(period, v.cost_months, v.p_cost, v.a_cost)
            needed = needed_contribution(400000, *fixed_parts(p))
            econ = source_economics(ds, p, bb.months, settings)
            q = {"quarter": period.key, "lookback": lb, "start": name, "base": [m.key for m in bb.months],
                 "state": state(p, bb),
                 "view": {"cost_months": [m.key for m in v.cost_months],
                          "costs": {c.source.lower(): [c.p_cost, c.a_cost] for c in v.costs},
                          "revenue": [[r.block, r.source, r.exit, r.kind, r.p_deals, r.p_revenue, r.a_deals, r.a_revenue]
                                      for r in v.revenue],
                          "a_profit": v.a_profit, "a_pct": f(v.a_pct), "p_pct": f(v.p_pct)},
                 "reconcile": [rec.ok, rec.sheet_cost, rec.sheet_revenue, rec.sheet_deals],
                 "pace": [rp.expected_to_date, rp.forecast, cp.expected_to_date, cp.forecast],
                 "p_roas": roas_out(roas.projected(p, rs)),
                 "a_roas": roas_out(roas.actual(ds, p, v.cost_months, settings)) if v.cost_months else None,
                 "plans": [[needed, f(x.k), x.shortfall, [[y.source, y.deals, y.budget, y.contribution, y.over_cap]
                                                         for y in x.lines]]
                           for x in (plan_a(needed, econ), plan_b(needed, econ))]}
            third = quarter_view(ds, scale_projection(p, 1 / 3), period_of(period.months[0], "month"), settings)
            q["month"] = [third.a_revenue, third.a_cost, sum(c.p_cost for c in third.costs)]
            if lb == "last_quarter":
                q["edits"] = edits(p, bb)
            quarters.append(q)

all_months = month_range(Month.of(ds.start), Month.of(ds.today))
sources = sorted(marketing_names(ds, settings))
top_rep = ds.kpis["acq"].replace("", pd.NA).dropna().value_counts().index[0]
spans = [all_months[-1:], all_months[-4:-1], all_months]
funnels = []
for months in spans:
    for flt, tag in ((Filters(), None), (Filters(sources=(sources[0],)), ["source", sources[0]]),
                     (Filters(rep_col="acq", rep=top_rep), ["acq", top_rep])):
        for method in ("period", "cohort"):
            t = stage_table(ds, months, settings, flt, method)
            c = conversion_rates(ds, months, flt, method)
            funnels.append({"months": [m.key for m in months], "filter": tag, "method": method,
                            "rows": [[r["stage"], int(r["count"]), *(f(r[k]) for k in (
                                "from_previous", "from_lead", "revenue_per", "cost_per", "profit_per", "all_in_cost_per",
                                "all_in_profit_per"))] for _, r in t.iterrows()],
                            "rates": [[r["from"], r["to"], f(r["rate"])] for _, r in c.iterrows()]})
boards = [{"months": [m.key for m in months], "dim": dim, "conv": conv,
           "rows": {rep: [f(x) for x in row] for rep, row in leaderboard(ds, months, dim, None, conv).iterrows()}}
          for months in spans[:2] for dim in ("ACQ", "FUS") for conv in ("period", "cohort")]
tests = []
for period in quarter_options(ds.start, ds.today):
    if period.end < ds.today:
        for lb in ("last_quarter", "last_2_quarters", "all"):
            for act in (False, True):
                b = backtest(ds, period, settings, lb, act)
                tests.append({"quarter": period.key, "lookback": lb, "actual": act,
                              "rows": [[r.source, *(f(getattr(r, f"pred_{m}")) for m in METRICS),
                                        *(getattr(r, f"actual_{m}") for m in METRICS)] for r in b.rows],
                              "mape": [f(b.mape(m)) for m in METRICS]})
out = {"today": ds.today.isoformat(), "settings": settings, "raw": rows,
       "complete": [m.key for m in cost_complete_months(ds)],
       "counts": {"costs": len(ds.costs), "revenues": len(ds.revenues), "kpis": len(ds.kpis), "leads": len(ds.leads)},
       "issues": {i.code: i.count for i in ds.issues}, "quarters": quarters, "funnels": funnels, "boards": boards,
       "backtests": tests}
with open(sys.argv[1], "w") as fh:
    json.dump(out, fh, separators=(",", ":"), default=lambda v: v.item())  # numpy scalars
print("quarters", len(quarters), "funnels", len(funnels), "boards", len(boards), "backtests", len(tests))
