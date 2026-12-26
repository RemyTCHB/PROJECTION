"""One-time load file for the web app, made from the Projection sheet (read-only) with the old app's own reader.

    PYTHONPATH=. uv run python web/tools/sheet_to_load.py OUT.json

Keeps costs and revenues dated on or after the start date, and KPI rows with a Date or a Date Created on or after it.
Names and phones are never read; the GoHighLevel link is replaced by its one-way key. The file holds company data:
never commit it. Prints counts and totals only."""

from __future__ import annotations

import json
import sys
from datetime import timedelta

from projection.config import DEFAULT_SETTINGS, load_secrets
from projection.data.clean import links_by_row
from projection.data.keys import lead_key
from projection.data.parse import CellError, is_blank, rows_to_records, to_datetime, to_money, to_text
from projection.data.schema import COSTS_COLUMNS, KPIS_COLUMNS, REVENUES_COLUMNS


def day(v) -> str:
    d = to_datetime(v)
    if d is None:
        return ""
    d = (d + timedelta(microseconds=500_000)).replace(microsecond=0)
    return d.date().isoformat() if (d.hour, d.minute, d.second) == (0, 0, 0) else d.isoformat()


def convert(raw, start: str = "") -> tuple[dict, list[str]]:
    """Every readable row in the web app's shape, plus the rows left out and why (row numbers only)."""
    skipped: list[str] = []
    out: dict[str, list[dict]] = {"costs": [], "revenues": [], "kpis": []}
    for tab, columns, name in (("COSTS", COSTS_COLUMNS, "costs"), ("REVENUES", REVENUES_COLUMNS, "revenues")):
        for r in rows_to_records(tab, raw.values.get(tab, []), columns).records:
            texts = {f: to_text(r.get(f)) if f == "source" else to_text(r.get(f)).strip()
                     for f in columns if f not in ("date", "cost", "revenue")}
            amount = "cost" if name == "costs" else "revenue"
            if all(is_blank(t) for t in texts.values()) and is_blank(r.get(amount)):
                continue
            try:
                row = {"date": day(r.get("date")), **texts, amount: to_money(r.get(amount))}
            except CellError as e:
                skipped.append(f"{tab} row {r['sheet_row']}: {e}")
                continue
            if not row["date"] or (name == "costs" and is_blank(row["source"])):
                skipped.append(f"{tab} row {r['sheet_row']}: no date or source")
            elif row["date"] >= start:
                out[name].append(row)
    links = links_by_row(raw.values.get("KPIS_LINK", []))
    for r in rows_to_records("KPIs", raw.values.get("KPIs", []), KPIS_COLUMNS).records:
        try:
            row = {"date": day(r.get("date")), "created": day(r.get("created"))}
        except CellError as e:
            skipped.append(f"KPIs row {r['sheet_row']}: {e}")
            continue
        row |= {f: to_text(r.get(f)) if f == "source" else to_text(r.get(f)).strip()
                for f in KPIS_COLUMNS if f not in ("date", "created")}
        row["lk"] = lead_key(links.get(r["sheet_row"], ""))
        if max(row["date"], row["created"]) >= start:
            out["kpis"].append(row)
    return out, skipped


if __name__ == "__main__":
    from projection.sheets import fetch_raw

    start = DEFAULT_SETTINGS["start_date"]
    data, skipped = convert(fetch_raw(load_secrets()), start)
    blank = [r for r in data["costs"] if r["cost"] is None]  # counted as $0 today, so loaded as $0
    for r in blank:
        r["cost"] = 0
    print("blank costs loaded as $0:", ", ".join(f"{r['date'][:7]} {r['source']}" for r in blank) or "none")
    with open(sys.argv[1], "w") as f:
        json.dump({"kind": "projection-load", "start_date": start, **data}, f)
    print({k: len(v) for k, v in data.items()}, "skipped", len(skipped))
    print("costs total", round(sum(r["cost"] or 0 for r in data["costs"]), 2),
          "revenue total", round(sum(r["revenue"] or 0 for r in data["revenues"]), 2))
    print("\n".join(skipped[:20]))
