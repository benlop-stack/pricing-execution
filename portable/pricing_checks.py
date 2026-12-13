#!/usr/bin/env python3
"""
Pricing opportunity finder, portable version.

Reads a client's sales data (the "Pricing data template" workbook, or a folder
of CSV files with the same tabs) and finds where gross profit is leaking:

  1. Cost not passed on   supplier cost increases that never reached prices
  2. Priced below peers   accounts paying much less than similar accounts
  3. Rep overrides        reps who cut system prices far more than the rest
  4. Expired SPAs         special prices still billed after the agreement ended

Writes an Excel workbook with a summary, one tab per opportunity, and a list of
data problems found on the way. Nothing is sent anywhere: it only reads the
input file and writes the results next to it.

Usage:
    python pricing_checks.py "Client data.xlsx"
    python pricing_checks.py path/to/csv_folder -o results.xlsx

Needs Python 3.9+ with pandas and openpyxl (pip install pandas openpyxl).
Column names do not have to match the template exactly: common ERP names are
recognised (see FIELDS below), and you can add your own aliases there.
"""
from __future__ import annotations

import argparse
import re
import sys
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

import pandas as pd

# ---------------------------------------------------------------------------
# Settings. These match the web app; change them here if you need to.
# ---------------------------------------------------------------------------
WINDOW_DAYS = 364            # trailing 12 months, counted back from the last invoice

COST_BEFORE_DAYS = 120       # prices before a cost change are averaged over this many days
COST_MIN_AFTER_DAYS = 30     # wait this long after a cost change before judging it
COST_FULLY_PASSED = 0.85     # pass-through above this is not flagged
COST_VOLUME_ALLOWANCE = 0.05 # expected volume loss when prices go up
COST_MIN_PAIRS = 10          # customer x SKU pairs needed with sales before and after

PEER_FLAG_GAP = 0.06         # flag accounts paying 6%+ less than their peer median
PEER_TARGET_GAP = 0.03       # bring them to within 3% of the median...
PEER_MAX_STEP = 0.085        # ...but at most +8.5% in one step
PEER_VOLUME_ALLOWANCE = 0.10
PEER_MIN_PEERS = 4           # accounts needed in a segment x size group
PEER_MIN_LINES = 20          # invoice lines an account needs in 12 months

OVERRIDE_RATE_MULTIPLE = 2   # flag reps overriding at 2x the median rep's rate...
OVERRIDE_MIN_RATE = 0.08     # ...and on at least 8% of their lines
OVERRIDE_RECOVERABLE = 0.70  # share of the excess assumed recoverable

SPA_PRICE_MATCH = 0.01       # without a price source column: billed within 1% of the SPA price

# ---------------------------------------------------------------------------
# Input columns. Each field lists the column names it is recognised by, first
# match wins. Names are compared lower-case with spaces and punctuation removed,
# so "Unit Price", "unit_price" and "UNIT-PRICE" are the same.
# ---------------------------------------------------------------------------
TABS = {
    "lines": ["invoicelines", "invoicelines", "invoices", "invoice", "sales", "saleslines", "lines", "transactions"],
    "items": ["items", "products", "itemmaster", "productmaster", "skus"],
    "customers": ["customers", "accounts", "customermaster"],
    "reps": ["reps", "salesreps", "salespeople"],
    "vendors": ["vendors", "suppliers"],
    "cost_changes": ["costchanges", "costincreases", "costupdates"],
    "spas": ["spas", "spa", "specialpricing", "specialpricingagreements"],
}

# field: (required, [aliases])
FIELDS = {
    "lines": {
        "invoice": (False, ["invoicenumber", "invoiceid", "invoiceno", "invoice", "docnumber"]),
        "date": (True, ["invoicedate", "date", "shipdate", "postingdate", "orderdate"]),
        "customer": (True, ["customerid", "customer", "shiptoid", "shipto", "accountid", "account", "customernumber", "custid"]),
        "sku": (True, ["sku", "itemid", "itemnumber", "item", "partnumber", "productid", "material"]),
        "qty": (True, ["quantity", "qty", "qtyshipped", "units"]),
        "price": (True, ["unitprice", "billedprice", "netprice", "sellprice", "price"]),
        "cost": (True, ["unitcost", "cost", "cogsperunit"]),
        "list": (False, ["listprice", "list"]),
        "system": (False, ["systemprice", "matrixprice", "calculatedprice", "originalprice"]),
        "source": (False, ["pricesource", "pricemethod", "pricingsource"]),
        "override": (False, ["override", "overrideflag", "priceoverride", "manualprice"]),
        "rep": (False, ["repid", "rep", "salesrepid", "salesrep", "salespersonid", "salesperson"]),
        "reason": (False, ["discountreason", "overridereason", "reasoncode"]),
        "extended": (False, ["extendedprice", "extprice", "netamount", "salesamount", "linetotal"]),
    },
    "items": {
        "sku": (True, ["sku", "itemid", "itemnumber", "item", "partnumber", "productid", "material"]),
        "description": (False, ["description", "itemdescription", "desc", "name"]),
        "category": (True, ["category", "productcategory", "productgroup", "class"]),
        "vendor": (False, ["vendorid", "vendor", "supplierid", "supplier"]),
        "list": (False, ["listprice", "list"]),
        "cost": (False, ["currentcost", "replacementcost", "repcost", "cost", "standardcost"]),
    },
    "customers": {
        "id": (True, ["customerid", "id", "customer", "accountid", "account", "shiptoid", "customernumber"]),
        "name": (False, ["customername", "name", "accountname"]),
        "parent": (False, ["parentid", "parent", "billtoid", "billto", "parentaccount"]),
        "segment": (False, ["segment", "customertype", "industry", "vertical"]),
        "size": (False, ["sizeband", "size"]),
        "rep": (False, ["repid", "rep", "salesrepid", "salesrep", "salespersonid", "salesperson"]),
        "level": (False, ["pricelevel", "pricetier", "pricingtier", "matrix"]),
        "contract": (False, ["contract", "contractstatus", "oncontract"]),
        "territory": (False, ["territory", "region", "branch"]),
    },
    "reps": {
        "id": (True, ["repid", "id", "rep", "salesrepid"]),
        "name": (False, ["repname", "name", "salesrepname"]),
        "territory": (False, ["territory", "region", "branch"]),
    },
    "vendors": {
        "id": (True, ["vendorid", "id", "supplierid", "vendor"]),
        "name": (False, ["vendorname", "name", "suppliername", "supplier"]),
    },
    "cost_changes": {
        "sku": (True, ["sku", "itemid", "itemnumber", "item", "partnumber"]),
        "vendor": (False, ["vendorid", "vendor", "supplierid", "supplier"]),
        "old": (True, ["oldcost", "previouscost", "costbefore", "fromcost"]),
        "new": (True, ["newcost", "costafter", "tocost"]),
        "eff": (True, ["effectivedate", "date", "changedate"]),
        "reason": (False, ["reason", "description", "note"]),
    },
    "spas": {
        "id": (True, ["spaid", "id", "spa", "agreementnumber", "agreement"]),
        "vendor": (False, ["vendorid", "vendor", "supplierid", "supplier"]),
        "customer": (True, ["customerid", "customer", "accountid", "account"]),
        "sku": (True, ["sku", "itemid", "itemnumber", "item", "partnumber"]),
        "spa_cost": (True, ["spacost", "specialcost", "netcost"]),
        "sell": (True, ["sellprice", "contractprice", "price"]),
        "start": (False, ["startdate", "start"]),
        "end": (True, ["enddate", "expirationdate", "expirydate", "end"]),
    },
}

KIND_LABEL = {
    "cost_push": "Cost not passed on",
    "peer_outlier": "Priced below peers",
    "override_leak": "Rep overrides",
    "expired_spa": "Expired SPA",
}
TRUE_WORDS = {"y", "yes", "true", "t", "1", "x"}
FALSE_WORDS = {"", "n", "no", "false", "f", "0", "none", "nan"}


def norm(s) -> str:
    return re.sub(r"[^a-z0-9]", "", str(s).lower())


def pct(x: float, dp: int = 1) -> str:
    return f"{x * 100:.{dp}f}%"


def fmt_date(d: pd.Timestamp) -> str:
    return f"{d:%b} {d.day}, {d.year}"


def clamp(x: float, lo: float, hi: float) -> float:
    return min(hi, max(lo, x))


def margin(df: pd.DataFrame) -> float:
    rev = (df["price"] * df["qty"]).sum()
    return float(((df["price"] - df["cost"]) * df["qty"]).sum() / rev) if rev else 0.0


# ---------------------------------------------------------------------------
# Loading
# ---------------------------------------------------------------------------
@dataclass
class Checks:
    rows: list = field(default_factory=list)

    def add(self, level: str, topic: str, text: str):
        self.rows.append((level, topic, text))


def read_tables(path: Path) -> dict[str, pd.DataFrame]:
    """Returns raw tables keyed by tab name, read as text."""
    found: dict[str, pd.DataFrame] = {}

    def match(name: str):
        n = norm(name)
        for tab, aliases in TABS.items():
            if n in aliases:
                return tab
        return None

    if path.is_dir():
        for f in sorted(path.iterdir()):
            tab = match(f.stem)
            if not tab or tab in found:
                continue
            if f.suffix.lower() == ".csv":
                found[tab] = pd.read_csv(f, dtype=str, keep_default_na=False)
            elif f.suffix.lower() in (".xlsx", ".xlsm", ".xls"):
                found[tab] = pd.read_excel(f, dtype=str, keep_default_na=False)
    else:
        sheets = pd.read_excel(path, sheet_name=None, dtype=str, keep_default_na=False)
        for name, df in sheets.items():
            tab = match(name)
            if tab and tab not in found:
                found[tab] = df
    return found


def pick_columns(df: pd.DataFrame, tab: str, checks: Checks) -> tuple[pd.DataFrame, set]:
    """Renames recognised columns to field names; returns the frame and the fields present."""
    by_norm = {}
    for c in df.columns:
        by_norm.setdefault(norm(c), c)
    out, present, missing = pd.DataFrame(index=df.index), set(), []
    for fld, (required, aliases) in FIELDS[tab].items():
        col = next((by_norm[a] for a in aliases if a in by_norm), None)
        if col is None:
            if required:
                missing.append(fld)
            continue
        s = df[col].astype(str).str.strip()
        s = s.where(~s.str.fullmatch(r"-?\d+\.0"), s.str[:-2])  # 1001.0 -> 1001 from Excel
        out[fld] = s
        present.add(fld)
    if missing:
        checks.add("Error", tab, f"Missing required column(s): {', '.join(missing)}. Columns found: {', '.join(map(str, df.columns))}")
    # drop fully empty rows
    if len(out.columns):
        out = out[(out != "").any(axis=1)]
    return out, present


def to_num(s: pd.Series) -> pd.Series:
    return pd.to_numeric(s.str.replace(r"[$,\s]", "", regex=True).replace("", None), errors="coerce")


def to_date(s: pd.Series) -> pd.Series:
    return pd.to_datetime(s.replace("", None), errors="coerce").dt.normalize()


def to_bool(s: pd.Series) -> pd.Series:
    low = s.str.lower().str.strip()
    return ~low.isin(FALSE_WORDS)  # anything else (Y, yes, active, ...) counts as true


@dataclass
class Data:
    lines: pd.DataFrame
    items: pd.DataFrame
    customers: pd.DataFrame
    reps: pd.DataFrame
    vendors: pd.DataFrame
    cost_changes: pd.DataFrame | None
    spas: pd.DataFrame | None
    has: dict
    as_of: pd.Timestamp
    window_start: pd.Timestamp
    recent: pd.DataFrame


def prepare(raw: dict[str, pd.DataFrame], checks: Checks) -> Data | None:
    for tab in ("lines", "items", "customers"):
        if tab not in raw:
            checks.add("Error", tab, f"Tab not found. Expected a sheet or file named one of: {', '.join(TABS[tab][:4])}")
    if any(t not in raw for t in ("lines", "items", "customers")):
        return None

    tables, has = {}, {}
    for tab, df in raw.items():
        tables[tab], has[tab] = pick_columns(df, tab, checks)
    if any(r[0] == "Error" for r in checks.rows):
        return None

    # ---- items
    it = tables["items"]
    for c in ("list", "cost"):
        if c in it:
            it[c] = to_num(it[c])
    if "description" not in it:
        it["description"] = it["sku"]
    if "vendor" not in it:
        it["vendor"] = ""
    dup = it["sku"].duplicated().sum()
    if dup:
        checks.add("Warning", "Items", f"{dup} duplicate SKU rows; the first of each was used.")
        it = it.drop_duplicates("sku")
    it = it.set_index("sku", drop=False)

    # ---- customers
    cu = tables["customers"]
    for c, default in (("name", None), ("parent", ""), ("segment", ""), ("size", ""), ("rep", ""), ("level", ""), ("territory", "")):
        if c not in cu:
            cu[c] = cu["id"] if c == "name" else default
    cu["contract"] = to_bool(cu["contract"]) if "contract" in cu else False
    dup = cu["id"].duplicated().sum()
    if dup:
        checks.add("Warning", "Customers", f"{dup} duplicate customer rows; the first of each was used.")
        cu = cu.drop_duplicates("id")
    cu = cu.set_index("id", drop=False)
    if "segment" not in has["customers"]:
        checks.add("Warning", "Customers", "No Segment column: all accounts are compared as one peer group.")
        cu["segment"] = "All customers"

    # top parent of each account (guards against loops and unknown parents)
    parent = cu["parent"].to_dict()
    known = set(cu.index)
    bad_parents = {p for p in parent.values() if p and p not in known}
    if bad_parents:
        checks.add("Warning", "Customers", f"{len(bad_parents)} Parent ID(s) not found as a Customer ID; those accounts are treated as their own parent.")

    def top(cid: str) -> str:
        seen = set()
        while parent.get(cid) and parent[cid] in known and cid not in seen:
            seen.add(cid)
            cid = parent[cid]
        return cid

    cu["top"] = [top(c) for c in cu.index]

    # ---- lines
    li = tables["lines"]
    n0 = len(li)
    li["date"] = to_date(li["date"])
    for c in ("qty", "price", "cost", "list", "system", "extended"):
        if c in li:
            li[c] = to_num(li[c])
    if "extended" in li:
        miss = li["price"].isna() & li["extended"].notna() & (li["qty"] != 0)
        li.loc[miss, "price"] = li.loc[miss, "extended"] / li.loc[miss, "qty"]
    bad = li["date"].isna() | li["qty"].isna() | li["price"].isna() | li["cost"].isna()
    if bad.any():
        checks.add("Warning", "Invoice lines", f"{int(bad.sum()):,} of {n0:,} lines dropped: missing or unreadable date, quantity, price or cost.")
        li = li[~bad].copy()
    if li.empty:
        checks.add("Error", "Invoice lines", "No usable invoice lines.")
        return None

    nonpos = (li["price"] <= 0).sum()
    if nonpos:
        checks.add("Info", "Invoice lines", f"{nonpos:,} lines have a zero or negative unit price (free goods or credits).")
    zero_cost = (li["cost"] <= 0).sum()
    if zero_cost:
        checks.add("Warning", "Invoice lines", f"{zero_cost:,} lines have a zero or negative unit cost; their margin will look like 100%.")

    unknown_sku = ~li["sku"].isin(it.index)
    if unknown_sku.any():
        sales = (li.loc[unknown_sku, "price"] * li.loc[unknown_sku, "qty"]).sum()
        checks.add("Warning", "Invoice lines", f"{li.loc[unknown_sku, 'sku'].nunique():,} SKUs on {int(unknown_sku.sum()):,} lines (${sales:,.0f} of sales) are not in Items.")
    unknown_cust = ~li["customer"].isin(cu.index)
    if unknown_cust.any():
        sales = (li.loc[unknown_cust, "price"] * li.loc[unknown_cust, "qty"]).sum()
        checks.add("Warning", "Invoice lines", f"{li.loc[unknown_cust, 'customer'].nunique():,} customers on {int(unknown_cust.sum()):,} lines (${sales:,.0f} of sales) are not in Customers; they are left out of the peer comparison.")

    li["parent"] = li["customer"].map(cu["top"]).fillna(li["customer"])

    if "list" not in li:
        li["list"] = li["sku"].map(it["list"]) if "list" in it else float("nan")
        checks.add("Info", "Invoice lines", "No List price column: today's list price from Items is used for every line.")
    elif "list" in it:
        li["list"] = li["list"].fillna(li["sku"].map(it["list"]))

    if "source" in li:
        li["source"] = li["source"].str.lower().str.strip()
        li.loc[li["source"] == "", "source"] = "matrix"
    else:
        li["source"] = "matrix"
        checks.add("Info", "Invoice lines", "No Price source column: every line is treated as a matrix price, so contract lines can't be set aside. Expired SPAs are matched by price instead.")

    has_override = True
    if "override" in li:
        li["override"] = to_bool(li["override"])
    elif "system" in li:
        li["override"] = (li["system"] - li["price"]).abs() > 0.005
        checks.add("Info", "Invoice lines", "No Override column: a line counts as overridden when unit price differs from system price.")
    else:
        li["override"] = False
        has_override = False

    cust_rep = cu["rep"].replace("", None)
    parent_rep = cu["top"].map(cust_rep)
    rep_of = cust_rep.fillna(parent_rep)
    if "rep" in li:
        li.loc[li["rep"] == "", "rep"] = None
        li["rep"] = li["rep"].fillna(li["customer"].map(rep_of))
    else:
        li["rep"] = li["customer"].map(rep_of)
    li["rep"] = li["rep"].fillna("(no rep)")
    if "reason" not in li:
        li["reason"] = ""
    li["amt"] = li["price"] * li["qty"]
    li["movable"] = li["source"].isin(["matrix", "override"])
    li = li.sort_values("date", kind="stable").reset_index(drop=True)

    as_of = li["date"].max()
    window_start = as_of - pd.Timedelta(days=WINDOW_DAYS)
    months = (as_of - li["date"].min()).days / 30.4
    checks.add("Info", "Invoice lines", f"{len(li):,} lines from {li['date'].min():%Y-%m-%d} to {as_of:%Y-%m-%d} ({months:.0f} months).")
    if months < 11.5:
        checks.add("Warning", "Invoice lines", "Less than 12 months of invoices: yearly figures are less reliable.")

    # size band from sales when missing
    blank = cu["size"] == ""
    if blank.any():
        rev = li[li["date"] >= window_start].groupby("parent")["amt"].sum()
        q = rev.quantile([0.5, 0.8, 0.95])
        def band(v):
            return "S" if v < q[0.5] else "M" if v < q[0.8] else "L" if v < q[0.95] else "XL"
        sized = cu["top"].map(lambda p: band(rev.get(p, 0.0)))
        cu.loc[blank, "size"] = sized[blank]
        checks.add("Info", "Customers", f"Size band filled from 12-month sales for {int(blank.sum()):,} accounts (S below median, M to 80th percentile, L to 95th, XL above).")

    # ---- reps, vendors
    reps = tables.get("reps", pd.DataFrame(columns=["id", "name", "territory"]))
    for c in ("name", "territory"):
        if c not in reps:
            reps[c] = reps["id"] if c == "name" else ""
    reps = reps.drop_duplicates("id").set_index("id", drop=False)
    vendors = tables.get("vendors", pd.DataFrame(columns=["id", "name"]))
    if "name" not in vendors:
        vendors["name"] = vendors["id"]
    vendors = vendors.drop_duplicates("id").set_index("id", drop=False)

    # ---- cost changes
    cc = tables.get("cost_changes")
    if cc is not None:
        cc["old"], cc["new"], cc["eff"] = to_num(cc["old"]), to_num(cc["new"]), to_date(cc["eff"])
        if "reason" not in cc:
            cc["reason"] = ""
        cc.loc[cc["reason"] == "", "reason"] = "Cost increase"
        if "vendor" not in cc:
            cc["vendor"] = cc["sku"].map(it["vendor"]).fillna("")
        bad = cc["old"].isna() | cc["new"].isna() | cc["eff"].isna() | (cc["old"] <= 0)
        if bad.any():
            checks.add("Warning", "Cost changes", f"{int(bad.sum())} rows dropped: missing old cost, new cost or date.")
            cc = cc[~bad].copy()
    else:
        checks.add("Info", "Cost changes", "No Cost changes tab: the 'cost not passed on' check was skipped.")

    # ---- SPAs
    sp = tables.get("spas")
    if sp is not None:
        sp["spa_cost"], sp["sell"], sp["end"] = to_num(sp["spa_cost"]), to_num(sp["sell"]), to_date(sp["end"])
        if "vendor" not in sp:
            sp["vendor"] = sp["sku"].map(it["vendor"]).fillna("")
    else:
        checks.add("Info", "SPAs", "No SPAs tab: the expired SPA check was skipped.")

    if not has_override:
        checks.add("Info", "Invoice lines", "No System price or Override column: the rep override check was skipped.")

    has["override_ok"] = has_override
    return Data(li, it, cu, reps, vendors, cc, sp, has, as_of, window_start, li[li["date"] >= window_start])


# ---------------------------------------------------------------------------
# Checks
# ---------------------------------------------------------------------------
def opp(kind, key, title, scope, cur_margin, change, lift, confidence, rationale, action, details, formats):
    return dict(kind=kind, key=key, title=title, scope=scope, margin=cur_margin, change=change, lift=round(lift),
                confidence=round(confidence, 2), rationale=rationale, action=action, details=details, formats=formats)


def detect_cost_push(d: Data) -> list[dict]:
    if d.cost_changes is None or d.cost_changes.empty:
        return []
    out = []
    first_date = d.lines["date"].min()
    for (reason, eff), ch in d.cost_changes.groupby(["reason", "eff"], sort=False):
        ch = ch.drop_duplicates("sku", keep="last")
        days_after = (d.as_of - eff).days
        if days_after < COST_MIN_AFTER_DAYS:
            continue
        before_start = eff - pd.Timedelta(days=COST_BEFORE_DAYS)
        if before_start < first_date:
            continue
        after_end = eff + pd.Timedelta(days=364)
        cost_pct = (ch.set_index("sku")["new"] / ch.set_index("sku")["old"] - 1)
        vendor_of = ch.set_index("sku")["vendor"]

        sub = d.lines[d.lines["sku"].isin(cost_pct.index)]
        before_all = sub[(sub["date"] >= before_start) & (sub["date"] < eff)]
        after_all = sub[(sub["date"] >= eff) & (sub["date"] <= after_end)]
        b = before_all[before_all["movable"]].groupby(["customer", "sku"])[["amt", "qty"]].sum()
        a = after_all[after_all["movable"]].groupby(["customer", "sku"])[["amt", "qty"]].sum()
        j = a.join(b, lsuffix="_a", rsuffix="_b", how="inner")
        pairs = len(j)
        j = j[(j["qty_a"] != 0) & (j["qty_b"] != 0)].reset_index()
        pb = j["amt_b"] / j["qty_b"]
        j["got"] = (j["amt_a"] / j["qty_a"] - pb) * j["qty_a"]
        j["needed"] = pb * j["sku"].map(cost_pct) * j["qty_a"]
        by_sku = j.groupby("sku")[["got", "needed"]].sum()
        needed = by_sku["needed"].sum()
        if not needed or pairs < COST_MIN_PAIRS:
            continue
        pass_through = clamp(by_sku["got"].sum() / needed, 0, 1.5)
        if pass_through >= COST_FULLY_PASSED:
            continue

        sku_pt = (by_sku["got"] / by_sku["needed"].where(by_sku["needed"] != 0)).clip(0, 1)
        pt = cost_pct.index.to_series().map(sku_pt).fillna(pass_through)
        missing_pct = cost_pct * (1 - pt) / (1 + cost_pct * pt)

        annualize = 365 / min(days_after + 1, 365)
        rec = after_all[after_all["movable"]]
        lost_line = rec["sku"].map(missing_pct) * rec["amt"]
        lost = lost_line.sum()
        rec_rev = rec["amt"].sum()
        lift = lost * annualize * (1 - COST_VOLUME_ALLOWANCE)
        fixed = len(after_all) - len(rec)
        avg_cost_pct = cost_pct.mean()
        m_before, m_after = margin(before_all), margin(after_all)

        vend = pd.DataFrame({
            "vendor": vendor_of, "cost_pct": cost_pct,
        }).groupby("vendor").agg(skus=("cost_pct", "size"), cost_pct=("cost_pct", "mean"))
        vrev = rec.groupby(rec["sku"].map(vendor_of))["amt"].sum()
        vlost = lost_line.groupby(rec["sku"].map(vendor_of)).sum() * annualize
        vend["rev"], vend["lost"] = vrev, vlost
        vend = vend.fillna(0).reset_index()
        vend["vendor"] = vend["vendor"].map(lambda v: d.vendors["name"].get(v, v) or "(no vendor)")
        vend = vend.sort_values("lost", ascending=False)
        details = vend.rename(columns={"vendor": "Vendor", "skus": "SKUs", "cost_pct": "Cost increase",
                                       "rev": "Sales since", "lost": "Yearly GP gap"})[["Vendor", "SKUs", "Cost increase", "Sales since", "Yearly GP gap"]]

        cats = sorted(set(d.items["category"].reindex(cost_pct.index).dropna()))
        nv = len(vend)
        out.append(opp(
            "cost_push", f"cost_push:{reason}:{eff:%Y-%m-%d}",
            f"{reason}: {pct(avg_cost_pct)} cost increase, {pct(pass_through, 0)} passed on",
            f"{len(cost_pct)} SKUs · {nv} vendor{'s' if nv > 1 else ''} · {', '.join(cats)}",
            m_after, lost / rec_rev if rec_rev else 0, lift,
            clamp(0.6 + 0.35 * min(1, pairs / 300) - (0.1 if pass_through > 0.5 else 0), 0, 0.95),
            f"Supplier costs rose {pct(avg_cost_pct)} on {fmt_date(eff)} and have been absorbed for {days_after} days. "
            f"{'None' if pass_through < 0.005 else 'Only ' + pct(pass_through, 0)} of the increase reached customer prices, and gross margin on these items fell from "
            f"{pct(m_before)} to {pct(m_after)}."
            + (f" {round(fixed / len(after_all) * 100)}% of these sales are on contract or SPA prices and are not counted." if fixed else ""),
            "Pass the remaining cost increase through to matrix prices on these SKUs; review contracts at renewal.",
            details, {"SKUs": "int", "Cost increase": "pct", "Sales since": "money", "Yearly GP gap": "money"},
        ))
    return out


def detect_peer_outliers(d: Data) -> list[dict]:
    r = d.recent[(d.recent["source"] != "spa") & d.recent["parent"].isin(d.customers.index)]
    last3 = d.as_of - pd.Timedelta(days=90)
    r = r.assign(list_amt=r["list"] * r["qty"], amt3=r["amt"].where(r["date"] >= last3, 0.0))
    acc = r.groupby("parent", sort=False).agg(revenue=("amt", "sum"), list_value=("list_amt", "sum"),
                                              n=("amt", "size"), rev3=("amt3", "sum"))
    acc = acc[(acc["list_value"] > 0) & (acc["n"] >= PEER_MIN_LINES)]
    cu = d.customers
    acc = acc.join(cu[["name", "segment", "size", "level", "contract", "rep"]])
    acc = acc[acc["segment"] != ""]
    acc["index"] = acc["revenue"] / acc["list_value"]
    acc["recent_share"] = acc["rev3"] / (acc["revenue"] / 4)
    size_name = {"S": "small", "M": "mid-size", "L": "large", "XL": "national"}

    out = []
    for (segment, size), m in acc.groupby(["segment", "size"], sort=False):
        if len(m) < PEER_MIN_PEERS:
            continue
        med = m["index"].median()
        gap = 1 - m["index"] / med
        f = m[gap >= PEER_FLAG_GAP].copy()
        if f.empty:
            continue
        f["gap"] = gap[f.index]
        f["increase"] = (med * (1 - PEER_TARGET_GAP) / f["index"] - 1).clip(upper=PEER_MAX_STEP)
        f["lift"] = f["revenue"] * f["increase"] * (1 - PEER_VOLUME_ALLOWANCE)
        peers = m.drop(f.index)
        mode = lambda s: Counter(s).most_common(1)[0][0] if len(s) else ""
        peer_level, flagged_level = mode(peers["level"]), mode(f["level"])
        n = len(f)
        contract_share = f["contract"].mean()
        at_risk = int((f["recent_share"] < 0.6).sum())
        lo, hi = pct(f["gap"].min(), 0), pct(f["gap"].max(), 0)
        rng = lo if lo == hi else f"{lo}–{hi}"
        rev = f["revenue"].sum()
        f = f.sort_values("lift", ascending=False)
        details = pd.DataFrame({
            "Account": f["name"] + f["contract"].map({True: " (contract)", False: ""}),
            "Rep": f["rep"].map(lambda x: d.reps["name"].get(x, x)),
            "Price level": f["level"] + f" (peers {peer_level})",
            "Below peers": f["gap"], "12-month sales": f["revenue"],
            "Suggested increase": f["increase"], "Yearly GP gain": f["lift"],
        })
        nc = round(contract_share * n)
        out.append(opp(
            "peer_outlier", f"peer_outlier:{segment}:{size}",
            f"{n} {segment} account{'s' if n > 1 else ''} ({size_name.get(size, size)}) priced {rng} below peers",
            f"{n} of {len(m)} accounts · {segment}, size {size}",
            margin(r[r["parent"].isin(f.index)]),
            (f["revenue"] * f["increase"]).sum() / rev if rev else 0, f["lift"].sum(),
            clamp(0.7 + (0.1 if len(m) >= 8 else 0) - 0.2 * contract_share - 0.1 * (at_risk / n), 0.3, 0.9),
            f"Compared with list price, {'these accounts pay' if n > 1 else 'this account pays'} {rng} less than the median "
            f"{segment} account of the same size ({len(m)} accounts compared). "
            + (f"{'Most sit' if n > 1 else 'It sits'} on price level {flagged_level}, while peers are on {peer_level}. "
               if flagged_level and peer_level and flagged_level != peer_level else "")
            + (f"{nc} {'are' if nc > 1 else 'is'} on contract pricing. " if nc else "")
            + (f"{at_risk} {'have' if at_risk > 1 else 'has'} bought much less in the last 3 months: handle with care." if at_risk else ""),
            f"Move these accounts to within {pct(PEER_TARGET_GAP, 0)} of the peer median (at most +{pct(PEER_MAX_STEP)} at a time), starting with non-contract accounts.",
            details, {"Below peers": "pct", "12-month sales": "money", "Suggested increase": "pct", "Yearly GP gain": "money"},
        ))
    return out


def detect_override_leak(d: Data) -> list[dict]:
    if not d.has["override_ok"] or "system" not in d.recent:
        return []
    r = d.recent.copy()
    r["leak"] = ((r["system"] - r["price"]) * r["qty"]).where(r["override"], 0.0)
    r["disc"] = (1 - r["price"] / r["system"].where(r["system"] > 0)).where(r["override"])
    r["gp"] = (r["price"] - r["cost"]) * r["qty"]
    s = r.groupby("rep", sort=False).agg(lines=("amt", "size"), overrides=("override", "sum"), leakage=("leak", "sum"),
                                         discount=("disc", "mean"), rev=("amt", "sum"), gp=("gp", "sum"))
    s["rate"] = s["overrides"] / s["lines"]
    s["margin"] = (s["gp"] / s["rev"].where(s["rev"] != 0)).fillna(0)
    med_rate, med_margin = s["rate"].median(), s["margin"].median()

    out = []
    for rep, st in s.iterrows():
        if st["rate"] < max(OVERRIDE_MIN_RATE, med_rate * OVERRIDE_RATE_MULTIPLE):
            continue
        excess = st["leakage"] * (1 - med_rate / st["rate"])
        ov = r[(r["rep"] == rep) & r["override"]]
        reasons = ov["reason"].replace("", "No reason given").fillna("No reason given")
        top = Counter(reasons).most_common(2)
        by_cust = ov.groupby("parent").agg(lines=("amt", "size"), discount=("disc", "mean"), leak=("leak", "sum"))
        by_cust = by_cust.sort_values("leak", ascending=False)
        details = pd.DataFrame({
            "Account": by_cust.index.map(lambda p: d.customers["name"].get(p, p)),
            "Overrides": by_cust["lines"].values, "Avg discount": by_cust["discount"].values,
            "Given away (12 mo)": by_cust["leak"].values,
        }).head(15)
        name = d.reps["name"].get(rep, rep)
        territory = d.reps["territory"].get(rep, "")
        out.append(opp(
            "override_leak", f"override_leak:{rep}",
            f"{name} overrides price on {pct(st['rate'], 0)} of lines (median rep: {pct(med_rate, 0)})",
            f"{len(by_cust)} accounts" + (f" · {territory} territory" if territory else ""),
            st["margin"], excess / st["rev"] if st["rev"] else 0, excess * OVERRIDE_RECOVERABLE,
            clamp(0.6 + min(0.25, st["overrides"] / 2000), 0, 0.85),
            f"{int(st['overrides']):,} manual price overrides in the last 12 months, averaging {pct(st['discount'])} off the system price "
            f"and giving away ${st['leakage']:,.0f}. Gross margin on this rep's sales is {pct(st['margin'])} vs {pct(med_margin)} for the median rep. "
            f"Most common reasons: {', '.join(f'{k} ({v})' for k, v in top)}.",
            "Set a discount limit for this rep at order entry, with manager approval above it; review the top accounts below together.",
            details, {"Overrides": "int", "Avg discount": "pct", "Given away (12 mo)": "money"},
        ))
    return out


def detect_expired_spas(d: Data) -> list[dict]:
    if d.spas is None or d.spas.empty:
        return []
    has_source = "source" in d.has["lines"]
    pool = d.recent[d.recent["source"] == "spa"] if has_source else d.recent
    rows, used = [], []
    for _, spa in d.spas.iterrows():
        if pd.isna(spa["end"]) or spa["end"] >= d.as_of:
            continue
        ls = pool[(pool["sku"] == spa["sku"]) & (pool["date"] > spa["end"])
                  & ((pool["parent"] == spa["customer"]) | (pool["customer"] == spa["customer"]))]
        if not has_source:
            ls = ls[(ls["price"] - spa["sell"]).abs() <= SPA_PRICE_MATCH * spa["sell"]]
        if ls.empty:
            continue
        since = max(spa["end"], d.window_start)
        days = max(30, (d.as_of - since).days)
        lost = ((ls["cost"] - spa["spa_cost"]) * ls["qty"]).sum() * 365 / days
        rev = ls["amt"].sum() * 365 / days
        used.append(ls)
        rows.append({
            "SPA": spa["id"],
            "Account": d.customers["name"].get(spa["customer"], spa["customer"]),
            "Item": d.items["description"].get(spa["sku"], spa["sku"]),
            "Vendor": d.vendors["name"].get(spa["vendor"], spa["vendor"]),
            "Ended": spa["end"], "Lines since": len(ls), "Yearly lost support": lost, "_rev": rev,
            "_cust": spa["customer"], "_sku": spa["sku"],
        })
    if not rows:
        return []
    t = pd.DataFrame(rows).sort_values("Yearly lost support", ascending=False)
    all_lines = pd.concat(used)
    lost, rev, n = t["Yearly lost support"].sum(), t["_rev"].sum(), len(t)
    return [opp(
        "expired_spa", "expired_spa",
        f"{n} expired SPA{'s are' if n > 1 else ' is'} still being billed at the special price",
        f"{t['_cust'].nunique()} accounts · {t['_sku'].nunique()} SKUs",
        margin(all_lines), lost / rev if rev else 0, lost, 0.95 if has_source else 0.75,
        f"These agreements ended (the oldest on {fmt_date(t['Ended'].min())}), so the vendor no longer covers the lower cost, "
        f"but {len(all_lines)} invoice lines since then were still billed at the SPA price. Gross margin on those lines is {pct(margin(all_lines))}.",
        "Ask the vendors to renew the SPAs, or move these accounts back to their normal prices.",
        t.drop(columns=["_rev", "_cust", "_sku"]), {"Ended": "date", "Lines since": "int", "Yearly lost support": "money"},
    )]


def discover(d: Data) -> list[dict]:
    found = detect_cost_push(d) + detect_peer_outliers(d) + detect_override_leak(d) + detect_expired_spas(d)
    found = sorted((o for o in found if o["lift"] > 0), key=lambda o: -o["lift"])
    for i, o in enumerate(found, 1):
        o["id"] = f"OPP-{i:03d}"
    return found


# ---------------------------------------------------------------------------
# Output
# ---------------------------------------------------------------------------
def write_workbook(path: Path, d: Data | None, opps: list[dict], checks: Checks, source: Path):
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter

    F = "Arial"
    head_fill = PatternFill("solid", fgColor="1F4E79")
    thin = Border(bottom=Side(style="thin", color="D9D9D9"))
    FMT = {"money": '$#,##0;($#,##0);"-"', "pct": "0.0%", "int": "#,##0", "date": "yyyy-mm-dd"}

    def header(ws, row, names, widths=None):
        for j, h in enumerate(names, 1):
            c = ws.cell(row, j, h)
            c.font = Font(name=F, bold=True, color="FFFFFF", size=10)
            c.fill = head_fill
            c.alignment = Alignment(wrap_text=True, vertical="center")
            if widths:
                ws.column_dimensions[get_column_letter(j)].width = widths[j - 1]

    def cell(ws, row, col, v, fmt=None, wrap=False, bold=False):
        if isinstance(v, pd.Timestamp):
            v = v.to_pydatetime()
        elif hasattr(v, "item"):
            v = v.item()
        c = ws.cell(row, col, v)
        c.font = Font(name=F, size=10, bold=bold)
        c.border = thin
        c.alignment = Alignment(wrap_text=wrap, vertical="top")
        if fmt:
            c.number_format = FMT.get(fmt, fmt)
        return c

    wb = Workbook()
    ws = wb.active
    ws.title = "Summary"
    ws["A1"] = "Pricing opportunities"
    ws["A1"].font = Font(name=F, size=16, bold=True)
    ws["A2"] = f"Source: {source.name}"
    ws["A2"].font = Font(name=F, size=10, color="808080")

    if d is not None:
        rec = d.recent
        sales, gp = rec["amt"].sum(), ((rec["price"] - rec["cost"]) * rec["qty"]).sum()
        n = len(opps)
        first, last = 10, 10 + max(n, 1) - 1
        facts = [
            ("Data through", d.as_of, "date"),
            ("Sales, trailing 12 months", sales, "money"),
            ("Gross profit, trailing 12 months", gp, "money"),
            ("Gross margin", "=D5/D4" if sales else 0, "pct"),
            ("Yearly GP opportunity", f"=SUM(E{first}:E{last})", "money"),
            ("Opportunity as % of sales", "=D7/D4" if sales else 0, "pct"),
        ]
        for i, (k, v, fmt) in enumerate(facts, 3):
            cell(ws, i, 3, k, bold=True)
            cell(ws, i, 4, v, fmt).alignment = Alignment(horizontal="left")
        cols = ["ID", "Type", "Opportunity", "Scope", "Yearly GP gain", "Current margin", "Suggested price change", "Confidence", "Why", "What to do"]
        header(ws, 9, cols, [9, 18, 48, 34, 14, 11, 12, 11, 80, 50])
        for i, o in enumerate(opps, first):
            vals = [o["id"], KIND_LABEL[o["kind"]], o["title"], o["scope"], o["lift"], o["margin"], o["change"], o["confidence"], o["rationale"], o["action"]]
            fmts = [None, None, None, None, "money", "pct", "pct", "0%", None, None]
            for j, (v, fm) in enumerate(zip(vals, fmts), 1):
                c = cell(ws, i, j, v, fm, wrap=j in (3, 4, 9, 10))
            ws.cell(i, 1).hyperlink = f"#'{o['id']}'!A1"
            ws.cell(i, 1).font = Font(name=F, size=10, color="0563C1", underline="single")
        if not opps:
            cell(ws, first, 1, "No opportunities found with the current settings.")
        ws.freeze_panes = "A10"

        for o in opps:
            s = wb.create_sheet(o["id"])
            s["A1"] = f"{o['id']} · {KIND_LABEL[o['kind']]}"
            s["A1"].font = Font(name=F, size=9, color="808080")
            s["A2"] = o["title"]
            s["A2"].font = Font(name=F, size=13, bold=True)
            for r_, (label, text) in enumerate((("Why", o["rationale"]), ("What to do", o["action"])), 3):
                cell(s, r_, 1, label, bold=True)
                s.merge_cells(start_row=r_, start_column=2, end_row=r_, end_column=8)
                cell(s, r_, 2, text, wrap=True)
                s.row_dimensions[r_].height = 45
            cell(s, 5, 1, "Yearly GP gain", bold=True)
            cell(s, 5, 2, o["lift"], "money")
            det = o["details"]
            widths = [max(12, min(40, int(max([len(str(c))] + [len(str(v)) for v in det[c].head(50)]) * 1.1) + 2)) for c in det.columns]
            widths[0] = max(widths[0], 16)
            header(s, 7, list(det.columns), widths)
            for i, row in enumerate(det.itertuples(index=False), 8):
                for j, (col, v) in enumerate(zip(det.columns, row), 1):
                    cell(s, i, j, None if (isinstance(v, float) and pd.isna(v)) else v, o["formats"].get(col))
            s.freeze_panes = "A8"

    cs = wb.create_sheet("Data checks")
    header(cs, 1, ["Level", "Topic", "Detail"], [10, 16, 110])
    order = {"Error": 0, "Warning": 1, "Info": 2}
    for i, (lvl, topic, text) in enumerate(sorted(checks.rows, key=lambda r: order[r[0]]), 2):
        cell(cs, i, 1, lvl, bold=lvl != "Info")
        cell(cs, i, 2, topic)
        cell(cs, i, 3, text, wrap=True)
    if d is None:
        wb.move_sheet("Data checks", offset=-1)
    wb.save(path)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Find pricing opportunities in a sales data export.")
    ap.add_argument("input", type=Path, help="Workbook in the template layout, or a folder of CSV files")
    ap.add_argument("-o", "--output", type=Path, help="Results workbook (default: '<input> - opportunities.xlsx')")
    args = ap.parse_args(argv)

    src: Path = args.input
    if not src.exists():
        print(f"Not found: {src}", file=sys.stderr)
        return 2
    out = args.output or src.with_name(f"{src.stem} - opportunities.xlsx")
    checks = Checks()
    d = prepare(read_tables(src), checks)
    opps = discover(d) if d is not None else []
    write_workbook(out, d, opps, checks, src)

    for lvl, topic, text in checks.rows:
        if lvl != "Info":
            print(f"[{lvl}] {topic}: {text}")
    if d is None:
        print(f"Could not run the checks; see the Data checks tab in {out}")
        return 1
    sales = d.recent["amt"].sum()
    total = sum(o["lift"] for o in opps)
    print(f"\nData through {d.as_of:%Y-%m-%d}; trailing 12-month sales ${sales:,.0f}")
    print(f"{len(opps)} opportunities, ${total:,.0f} yearly gross profit ({total / sales:.1%} of sales)\n" if sales else "")
    for o in opps:
        print(f"  {o['id']}  ${o['lift']:>10,.0f}  {o['title']}")
    print(f"\nResults: {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
