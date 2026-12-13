# Portable pricing checks

`pricing_checks.py` is a single-file Python version of the app's four Opportunity checks, for places where the web app can't run (for example, inside a company network where the data must not leave).

It reads a workbook in the layout of the **Pricing data template** (or a folder of CSV files, one per tab) and writes an Excel workbook with:

- **Summary**: trailing 12-month sales and margin, and every opportunity with its yearly gross-profit gain, linked to its own tab.
- **One tab per opportunity**: why it was flagged, what to do, and the accounts, vendors or SPAs behind it.
- **Data checks**: missing columns, unknown SKUs or customers, dropped lines, and which checks were skipped.

Nothing is sent anywhere. It reads the input file and writes the results next to it.

## Run it

Needs Python 3.9 or later with pandas and openpyxl:

```bash
pip install pandas openpyxl
```

```bash
python pricing_checks.py "Client data.xlsx"
```

Results go to `Client data - opportunities.xlsx`. Use `-o other-name.xlsx` to choose the name.

## Input

Tabs: **Invoice lines**, **Items** and **Customers** are required. **Reps**, **Vendors**, **Cost changes** and **SPAs** are optional. Each missing optional tab or column switches off part of the analysis, and the Data checks tab says what was skipped.

Column names don't need to match the template exactly. Common ERP names (Qty, Net price, Item number, Ship-to, Bill-to, …) are recognised. To add your own, put the name in `FIELDS` near the top of the script, in lower case with spaces and punctuation removed.

Without some recommended columns the script falls back:

| Missing | Fallback |
|---|---|
| List price on invoice lines | Today's list price from Items |
| Price source | Every line treated as a matrix price; expired SPAs matched by price (within 1%) |
| Override | Overridden when unit price differs from system price |
| Rep ID on invoice lines | The customer's rep |
| Size band | From 12-month sales: S below the median, M to the 80th percentile, L to the 95th, XL above |

## Settings

Thresholds (how far below peers to flag, the largest step, recoverable share of overrides…) are constants at the top of the script, with the same values as the web app.

## Kept in step with the app

On the generated sample data, the script gives the same 13 opportunities as the web app, with identical gains, margins, suggested changes and confidence (total $410,502). If you change a check in `src/lib/discovery/`, change it here too.
