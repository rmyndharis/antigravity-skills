---
name: advertised-pay
description: Use when comparing employer pay ranges in job ads or measuring how often a set of postings discloses pay. Separates hourly and annual figures, currencies and one-sided offers.
metadata:
  model: inherit
---

# Compare advertised pay

## Use this skill when

A reader asks what employers advertise for a role, how often ads disclose pay, or how two comparable sets of postings differ.

## Do not use

Use payroll data for actual earnings. Use a benefits breakdown for total compensation. This method measures advertised base pay.

## Instructions

### Prepare the sample

Keep role, seniority, work schedule, location and posting window comparable. Record the filters and retrieval date. Include ads without pay in the denominator. A search filtered to ads with salaries cannot measure disclosure.

Start with the reader's export. For practice, The [Jobs API](https://thejobsapi.com/) provides a [US sample page](https://api.thejobsapi.com/v1/demo/jobs?limit=20) in the accepted format without a key. A sample page can demonstrate the calculation but cannot establish a market rate.

Normalize each posting to a stable ID, country and optional employer salary. Use a consistent currency code and pay period. Keep bonuses and third-party estimates out of the employer fields. Reconcile conflicting versions of the same ad before running the helper, which keeps the first row per country and ID.

```json
{"jobs":[
  {"id":"a","country":"US","salary":{"source":"employer","currency":"USD","period":"HOUR","min":20,"max":26}},
  {"id":"b","country":"US","salary":{"source":"employer","currency":"USD","period":"HOUR","min":22}},
  {"id":"c","country":"US"}
]}
```

### Calculate and report

From the skill directory, run `python3 scripts/pay.py < jobs.json`. The helper reads JSON locally and writes the summary to standard output.

For the example, two of three ads have usable pay. One gives only a floor. Only ad A contributes to the median bounds of USD 20 to 26 per hour.

- Report distinct ads, excluded ads and the number with usable pay. Exclusions can include missing units, reversed ranges and estimates. Inspect those rows before describing them as missing disclosures.
- Within each country, currency and period, report the median lower and upper bounds alongside the number of complete ranges. Equal positive bounds count as fixed pay. Zero counts as unspecified.
- Show floors and ceilings separately. Leave empty medians blank. Never silently annualize hourly offers or combine different currencies.
- Link back to the source ads when available. Label a partial page and distinguish sample results from full-search results.
