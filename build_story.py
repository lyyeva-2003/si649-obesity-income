"""
build_story.py: builds python_story.html from export.csv
=========================================================

Run it from anywhere:
    python build_story.py                  (reads ../export.csv, writes python_story.html next to this file)
    python build_story.py PATH/TO/export.csv

How the work is split
---------------------
* Python (this file) does all the data work: it reads export.csv with pandas, filters and
  aggregates it, computes every number quoted in the story text, and writes one HTML file.
* JavaScript (story_assets/story.js) runs only in the browser: it draws the charts with D3,
  plays the scroll animations and handles clicks and sliders. A browser cannot run Python,
  so the interactive part has to be JS.

Everything the page needs (CSS, JS, the D3 / topojson libraries, map shapes and data) is pasted
into the output, so python_story.html works offline and can be opened by double-clicking.

Files used
----------
    story_assets/story.css                 page styles
    story_assets/story.js                  charts, animations, interaction
    story_assets/lib/d3.min.js             D3 v7 (ISC licence)
    story_assets/lib/topojson-client.min.js
    story_assets/lib/states-10m.json       US state shapes from the us-atlas package (US Census
                                           boundaries). This is the only data NOT from export.csv.
"""

import json
import math
import sys
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
ASSETS = HERE / "story_assets"
CSV_PATH = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parent / "export.csv"
OUT_PATH = HERE / "python_story.html"

# --------------------------------------------------------------------------------------------
# 1. Settings
# --------------------------------------------------------------------------------------------
INCOME_GROUPS = [                      # lowest -> highest; "Data not reported" is left out
    "Less than $15,000",
    "$15,000 - $24,999",
    "$25,000 - $34,999",
    "$35,000 - $49,999",
    "$50,000 - $74,999",
    "$75,000 or greater",
]
LOW, HIGH = 0, len(INCOME_GROUPS) - 1  # index of the lowest and highest income group
QUESTIONS = {                          # BRFSS question id -> short key used by the page
    "Q036": "obes",    # Percent of adults aged 18 years and older who have obesity
    "Q047": "inact",   # Percent of adults who engage in no leisure-time physical activity
    "Q019": "veg",     # Percent of adults who report consuming vegetables less than one time daily
    "Q018": "fruit",   # Percent of adults who report consuming fruit less than one time daily
}
TERRITORIES = {"Guam", "Puerto Rico", "Virgin Islands"}   # not on the map
NATIONAL_NAMES = {"National", "United States"}
FOCUS_STATE = "Michigan"               # state shown in the dot plot by default
HOLD_MS = 300                          # autoplay: milliseconds spent on each year

# --------------------------------------------------------------------------------------------
# 2. Load and filter export.csv
# --------------------------------------------------------------------------------------------
df = pd.read_csv(CSV_PATH, low_memory=False)
df.columns = [c.strip() for c in df.columns]           # one header has a trailing space
df = df[df["QuestionID"].isin(QUESTIONS) & df["Stratification1"].isin(INCOME_GROUPS)].copy()
df = df[~df["LocationDesc"].isin(TERRITORIES)]
df["place"] = df["LocationDesc"].where(~df["LocationDesc"].isin(NATIONAL_NAMES), "National")
df["gi"] = df["Stratification1"].map(INCOME_GROUPS.index)   # income group index 0..5
df["year"] = df["YearStart"].astype(int)
df["Sample_Size"] = pd.to_numeric(df["Sample_Size"].astype(str).str.replace(",", ""), errors="coerce")

YEARS = sorted(df["year"].unique())
FIRST, LAST = int(YEARS[0]), int(YEARS[-1])

obesity = df[df["QuestionID"] == "Q036"]
national = df[df["place"] == "National"]
states_df = obesity[obesity["place"] != "National"]
STATES = sorted(states_df["place"].unique())            # 50 states + District of Columbia


def value_table(frame, column):
    """place/year rows x 6 income-group columns of one CSV column."""
    rows = pd.MultiIndex.from_frame(frame[["place", "year"]].drop_duplicates()).sort_values()
    # keep place/years whose values are all blank (e.g. California 2025) so they show as "no data"
    return frame.pivot_table(index=["place", "year"], columns="gi", values=column, aggfunc="first").reindex(
        index=rows, columns=range(len(INCOME_GROUPS)))


est = value_table(obesity, "Data_Value")
lo_ci = value_table(obesity, "Low_Confidence_Limit")
hi_ci = value_table(obesity, "High_Confidence_Limit")

# --------------------------------------------------------------------------------------------
# 3. Chart data handed to the browser
# --------------------------------------------------------------------------------------------
# P[place][year] = 6 x [estimate, ci_low, ci_high] (or null when missing)
P = {}
for (place, year), row in est.iterrows():
    cells = []
    for gi in range(len(INCOME_GROUPS)):
        v = row[gi]
        cells.append(None if pd.isna(v) else
                     [round(float(v), 1), round(float(lo_ci.loc[(place, year), gi]), 1),
                      round(float(hi_ci.loc[(place, year), gi]), 1)])
    P.setdefault(place, {})[int(year)] = cells

# F[year][measure] = 6 national values (or null when that measure was not surveyed that year)
F = {}
for year in YEARS:
    F[int(year)] = {}
    for qid, key in QUESTIONS.items():
        s = national[(national["year"] == year) & (national["QuestionID"] == qid)].set_index("gi")["Data_Value"]
        s = s.reindex(range(len(INCOME_GROUPS)))
        F[int(year)][key] = None if s.isna().all() else [None if pd.isna(v) else round(float(v), 1) for v in s]

# --------------------------------------------------------------------------------------------
# 4. Every number quoted in the text
# --------------------------------------------------------------------------------------------
def nat(key, year, gi):
    return F[year][key][gi]


# Part 1: the nation
nat_lo_first, nat_hi_first = nat("obes", FIRST, LOW), nat("obes", FIRST, HIGH)
nat_lo_last, nat_hi_last = nat("obes", LAST, LOW), nat("obes", LAST, HIGH)
rise = [nat("obes", LAST, g) - nat("obes", FIRST, g) for g in range(len(INCOME_GROUPS))]
assert all(r > 0 for r in rise), "text says obesity rose in every income group"
assert max(range(len(rise)), key=lambda g: rise[g]) == HIGH, "text says it rose fastest among the highest-income group"
assert all(nat("obes", FIRST, g) > nat("obes", FIRST, g + 1) for g in range(HIGH)), \
    "outro says obesity followed income in the first year"

# Part 2: state gaps (lowest minus highest income group)
def state_gaps(year):
    rows = []
    for st in STATES:
        if (st, year) not in est.index:
            continue
        a, b = est.loc[(st, year), LOW], est.loc[(st, year), HIGH]
        if pd.isna(a) or pd.isna(b):
            continue
        # standard errors recovered from the 95% CIs; "significant" = gap's 95% CI is above 0
        se = math.hypot((hi_ci.loc[(st, year), LOW] - lo_ci.loc[(st, year), LOW]) / 3.92,
                        (hi_ci.loc[(st, year), HIGH] - lo_ci.loc[(st, year), HIGH]) / 3.92)
        rows.append({"state": st, "gap": a - b, "sig": (a - b) - 1.96 * se > 0})
    return pd.DataFrame(rows)


gap_first, gap_last = state_gaps(FIRST), state_gaps(LAST)
n_low_more_first = int((gap_first["gap"] > 0).sum())
n_high_more_last = int((gap_last["gap"] < 0).sum())
median_first, median_last = gap_first["gap"].median(), gap_last["gap"].median()
sig_first, sig_last = int(gap_first["sig"].sum()), int(gap_last["sig"].sum())
missing_last = sorted(set(STATES) - set(gap_last["state"]))
focus_first = est.loc[(FOCUS_STATE, FIRST), LOW] - est.loc[(FOCUS_STATE, FIRST), HIGH]
focus_last = est.loc[(FOCUS_STATE, LAST), LOW] - est.loc[(FOCUS_STATE, LAST), HIGH]


# Part 3 heatmap: levels of one habit (rows) x groups of adults (columns), national.
# BRFSS reports each measure for one grouping at a time (income OR education OR age ...),
# so there is no income x education cross-tab; the page lets the reader switch the grouping.
raw = pd.read_csv(CSV_PATH, low_memory=False, usecols=lambda c: c.strip() in
                  {"YearStart", "LocationDesc", "QuestionID", "StratificationCategory1", "Stratification1", "Data_Value", "Sample_Size"})
raw.columns = [c.strip() for c in raw.columns]
raw = raw[raw["LocationDesc"].isin(NATIONAL_NAMES)].copy()
raw["Stratification1"] = raw["Stratification1"].replace({"Some college or technical sch": "Some college or technical school"})
GROUPINGS = {   # key: (BRFSS category, [(value, label shown on the page)], menu name)
    "inc": ("Income", [(g, s) for g, s in zip(INCOME_GROUPS, ["< $15k", "$15–25k", "$25–35k", "$35–50k", "$50–75k", "$75k+"])], "Household income"),
    "edu": ("Education", [("Less than high school", "Less than|high school"), ("High school graduate", "High school|graduate"),
                          ("Some college or technical school", "Some college|or technical"), ("College graduate", "College|graduate")], "Education"),
    "age": ("Age (years)", [(a, a.replace(" - ", "–").replace(" or older", "+")) for a in
                            ["18 - 24", "25 - 34", "35 - 44", "45 - 54", "55 - 64", "65 or older"]], "Age"),
    "sex": ("Sex", [("Female", "Women"), ("Male", "Men")], "Sex"),
    "race": ("Race/Ethnicity", [("Hispanic", "Hispanic"), ("Non-Hispanic White", "White"), ("Non-Hispanic Black", "Black"),
                                ("Non-Hispanic Asian", "Asian"), ("NH American Indian/Alaska Native", "American Indian|/Alaska Native"),
                                ("NH Hawaiian/Pacific Islander", "Hawaiian|/Pacific Isl."), ("Non-Hispanic 2 or more races", "Two or|more races"),
                                ("Non-Hispanic Other", "Other")], "Race / ethnicity"),
}
# each category: rows as (label, formula over the BRFSS measures); for activity and weight the rows of one column add up to 100%
CATS = {
    "act":   ("Physical activity (aerobic minutes a week)", ["Q047", "Q043", "Q045"],
              [("No leisure-time activity", lambda q: q["Q047"]),
               ("Some, but under 150 min", lambda q: 100 - q["Q047"] - q["Q043"]),
               ("150 to 300 min", lambda q: q["Q043"] - q["Q045"]),
               ("More than 300 min", lambda q: q["Q045"])]),
    # one row only: "once a day or more" is just 100 minus this row and would add no information
    "veg":   ("Vegetables", ["Q019"], [("Vegetables less than once a day", lambda q: q["Q019"])]),
    "fruit": ("Fruit", ["Q018"], [("Fruit less than once a day", lambda q: q["Q018"])]),
    "wt":    ("Weight status", ["Q036", "Q037"],
              [("Obesity", lambda q: q["Q036"]), ("Overweight", lambda q: q["Q037"]),
               ("Neither", lambda q: 100 - q["Q036"] - q["Q037"])]),
}
cube = raw.dropna(subset=["Data_Value"]).set_index(["QuestionID", "StratificationCategory1", "Stratification1", "YearStart"])["Data_Value"]
HEAT = {"groupings": {k: {"name": v[2], "cols": [lab for _, lab in v[1]]} for k, v in GROUPINGS.items()},
        "cats": {}, "v": {}}
for ck, (cname, qids, rows) in CATS.items():
    years = sorted(int(y) for y in raw.loc[raw["QuestionID"] == qids[-1], "YearStart"].unique())
    HEAT["cats"][ck] = {"name": cname, "rows": [r for r, _ in rows], "years": years, "sums100": len(rows) > 1}
    HEAT["v"][ck] = {}
    for gk, (scat, cols, _) in GROUPINGS.items():
        HEAT["v"][ck][gk] = {}
        for y in years:
            grid = []
            for label, f in rows:
                line = []
                for val, _ in cols:
                    try:
                        q = {qid: float(cube[(qid, scat, val, y)]) for qid in qids}
                        x = f(q)
                        assert x > -0.05, f"negative share {ck} {gk} {val} {y} {label}"
                        line.append(round(max(x, 0.0), 1))
                    except KeyError:
                        line.append(None)
                grid.append(line)
            HEAT["v"][ck][gk][y] = grid
ACT_YEAR = HEAT["cats"]["act"]["years"][-1]
act = HEAT["v"]["act"]
none_lo, none_hi = act["inc"][ACT_YEAR][0][LOW], act["inc"][ACT_YEAR][0][HIGH]
p300_lo, p300_hi = act["inc"][ACT_YEAR][3][LOW], act["inc"][ACT_YEAR][3][HIGH]
none_lths, none_coll = act["edu"][ACT_YEAR][0][0], act["edu"][ACT_YEAR][0][3]
assert none_lo > none_hi and p300_lo < p300_hi and none_lths > none_coll

# 2021 income-question change: share of national respondents in each income answer (obesity question)
ns = raw[(raw["QuestionID"] == "Q036") & (raw["StratificationCategory1"] == "Income")].copy()
ns["n"] = pd.to_numeric(ns["Sample_Size"].astype(str).str.replace(",", ""), errors="coerce")
share = ns.pivot_table(index="YearStart", columns="Stratification1", values="n", aggfunc="sum")
share = share.div(share.sum(axis=1), axis=0) * 100
s75_20, s75_21 = share.loc[2020, INCOME_GROUPS[HIGH]], share.loc[2021, INCOME_GROUPS[HIGH]]
snr_20, snr_21 = share.loc[2020, "Data not reported"], share.loc[2021, "Data not reported"]
assert s75_21 < s75_20 / 2 and snr_21 > snr_20 * 2, "data note says the $75k+ group shrank sharply in 2021"

# Why part 1: lowest vs highest income on obesity and three habits (national), plus state counts
def gap(key, year):
    return nat(key, year, LOW) - nat(key, year, HIGH)
PY = [y for y in YEARS if F[y]["veg"] is not None]           # fruit/vegetable survey years
P_FIRST = PY[0]
ob_gap = {y: gap("obes", y) for y in (FIRST, P_FIRST, LAST)}
in_gap = {y: gap("inact", y) for y in (FIRST, P_FIRST, LAST)}
fr_gap = {y: gap("fruit", y) for y in (P_FIRST, LAST)}
vg_gap = {y: gap("veg", y) for y in (P_FIRST, LAST)}
fr_hi0, fr_hi1 = nat("fruit", P_FIRST, HIGH), nat("fruit", LAST, HIGH)
vg_hi0, vg_hi1 = nat("veg", P_FIRST, HIGH), nat("veg", LAST, HIGH)
fr_lo_ch = nat("fruit", LAST, LOW) - nat("fruit", P_FIRST, LOW)
vg_lo_ch = nat("veg", LAST, LOW) - nat("veg", P_FIRST, LOW)
assert fr_hi1 - fr_hi0 > 2 * fr_lo_ch and vg_hi1 - vg_hi0 > 2 * vg_lo_ch, "text says diet worsened 2-3x faster for $75k+"
hi_states = df[(df["place"] != "National") & (df["gi"] == HIGH)].pivot_table(index="place", columns=["QuestionID", "year"], values="Data_Value")
def n_rose(qid):
    d = (hi_states[(qid, LAST)] - hi_states[(qid, P_FIRST)]).dropna()
    return int((d > 0).sum()), len(d)
fr_rose, vg_rose, in_rose = n_rose("Q018"), n_rose("Q019"), n_rose("Q047")

# Why part 2: the 2021 income-question change. Shares of national respondents and obesity rates;
# "$75k+ and not reported" is combined with sample-size weights to keep the same people over time.
ob_nat = raw[(raw["QuestionID"] == "Q036") & (raw["StratificationCategory1"] == "Income")].copy()
ob_nat["n"] = pd.to_numeric(ob_nat["Sample_Size"].astype(str).str.replace(",", ""), errors="coerce")
SHIFT = {}
for y in YEARS:
    r = ob_nat[ob_nat["YearStart"] == y].set_index("Stratification1")
    a, b = r.loc[INCOME_GROUPS[HIGH]], r.loc["Data not reported"]
    comb = (a["Data_Value"] * a["n"] + b["Data_Value"] * b["n"]) / (a["n"] + b["n"])
    SHIFT[int(y)] = {"share": [round(float(share.loc[y, g]), 1) for g in INCOME_GROUPS + ["Data not reported"]],
                     "lo": float(r.loc[INCOME_GROUPS[LOW], "Data_Value"]), "hi": float(a["Data_Value"]),
                     "nr": float(b["Data_Value"]), "comb": round(float(comb), 1)}
hi20, hi21 = SHIFT[2020]["hi"], SHIFT[2021]["hi"]
cb20, cb21, cbL = SHIFT[2020]["comb"], SHIFT[2021]["comb"], SHIFT[LAST]["comb"]
assert hi21 - hi20 > 2 * (cb21 - cb20), "text says the combined line has no 2021 jump"

# Part 4: other risk factors, national
inact_lo, inact_hi = nat("inact", LAST, LOW), nat("inact", LAST, HIGH)
veg_lo, veg_hi = nat("veg", LAST, LOW), nat("veg", LAST, HIGH)
fruit_lo, fruit_hi = nat("fruit", LAST, LOW), nat("fruit", LAST, HIGH)
inact_gap_first = nat("inact", FIRST, LOW) - nat("inact", FIRST, HIGH)
inact_gap_last = inact_lo - inact_hi
produce_years = HEAT["cats"]["veg"]["years"]
aero_years = HEAT["cats"]["act"]["years"]

# Data notes: lowest-income sample size (median across states, obesity question)
def median_n(year):
    return obesity[(obesity["place"] != "National") & (obesity["year"] == year) & (obesity["gi"] == LOW)][
        "Sample_Size"].median()


n_first, n_last = median_n(FIRST), median_n(LAST)


# --------------------------------------------------------------------------------------------
# 5. Small helpers for writing numbers as words
# --------------------------------------------------------------------------------------------
WORDS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen".split()


def r0(x):      # whole number, halves rounded up (Python's round() rounds 0.5 to even)
    return int(math.floor(x + 0.5))


def r1(x):      # one decimal, written the same way JavaScript's toFixed(1) shows it on the map
    return f"{x:.1f}"


def approx(x):  # 9.5 -> "almost 10", 5.1 -> "5"
    x = round(x, 1)                # 32.3 - 22.8 is 9.4999... in floating point, so tidy it first
    n = r0(x)
    return f"almost {n}" if round(n - x, 1) >= 0.2 else str(n)


def nearest10(x):
    return int(math.floor(x / 10 + 0.5)) * 10


def and_list(items):
    items = [str(i) for i in items]
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


n_states = len(STATES)
all_states_phrase = ("all 50 states and D.C." if n_states == 51 and n_low_more_first == 51
                     else f"{n_low_more_first} of {n_states} states")
every_state = "every state" if n_low_more_first == len(gap_first) else f"{n_low_more_first} states"
n_years = LAST - FIRST + 1

# --------------------------------------------------------------------------------------------
# 6. Page text (all numbers come from section 4)
# --------------------------------------------------------------------------------------------
BODY = f"""
<header class="intro">
  <div class="kicker">Income &amp; Health in the U.S., {FIRST}–{LAST}</div>
  <h1>Low-Income Americans Were Once Clearly the Most Obese. Today the Gap Has Nearly Closed.</h1>
  <p class="dek">We all know obesity is tied to exercise, diet and everyday health habits. But what about income?</p>
  <p class="dek">In {FIRST}, the lowest-income adults had a higher obesity rate than the highest-income adults in {every_state}. {WORDS[n_years].capitalize()} years of CDC survey data show that gap shrinking, but not because low-income adults got healthier. Everyone else caught up.</p>
  <div class="byline">SI 649 Narrative Visualization Project · Data: CDC Behavioral Risk Factor Surveillance System</div>
  <div class="scroll-cue">Scroll to begin<span>↓</span></div>
</header>

<section class="scrolly">
  <div class="steps">
    <div class="step" data-sec="trend" data-step="0"><div class="card">
      <div class="label">1 · The nation</div>
      <h2>Across the nation: the gap shrank because higher-income adults caught up</h2>
      <p>From {FIRST} to {LAST}, obesity rose in all {WORDS[len(INCOME_GROUPS)]} income groups. Adults earning <span class="o">under $15,000</span> started {approx(nat_lo_first - nat_hi_first)} points above those earning <span class="b">$75,000 or more</span> ({r1(nat_lo_first)}% vs. {r1(nat_hi_first)}%). By {LAST} the difference was under {math.ceil(nat_lo_last - nat_hi_last)} points ({r1(nat_lo_last)}% vs. {r1(nat_hi_last)}%). The lowest-income group rose {approx(rise[LOW])} points, while the highest-income group rose {approx(rise[HIGH])}.</p>
      <p><span class="hint">Click any two income groups to compare their gap over time. Use the menu to switch to a state.</span></p>
    </div></div>
    <div class="step" data-sec="gap" data-step="0"><div class="card">
      <div class="label">2 · The states</div>
      <h2>State by state: low-income adults are no longer clearly more obese</h2>
      <p>In {FIRST}, the lowest-income adults were more obese than the highest-income adults in {all_states_phrase}, by a median of {r1(median_first)} points, and the difference was statistically significant in {sig_first} of them. By {LAST} the median gap was {r1(median_last)} points and significant in only {sig_last} states. In {n_high_more_last} states, the highest-income group had the higher rate. In {FOCUS_STATE}, the gap fell from {r1(focus_first)} points to {r1(focus_last)}.</p>
      <p><span class="hint">Drag the slider to change the year. Click a state to see all six income groups.</span></p>
    </div></div>
    <div class="step" data-sec="why" data-step="0"><div class="card">
      <div class="label">3 · Why · Habits</div>
      <h2>First clue: the highest earners' diets slipped the most</h2>
      <p>Put the <span class="o">lowest</span> and <span class="b">highest</span> income groups side by side. The obesity gap went from {r1(ob_gap[FIRST])} points in {FIRST} to {r1(ob_gap[LAST])} in {LAST}. The exercise gap did not close: it grew from {r1(in_gap[FIRST])} to {r1(in_gap[LAST])} points.</p>
      <p>Diet tells a different story. Among adults earning $75,000 or more, the share eating fruit less than once a day rose from {r1(fr_hi0)}% to {r1(fr_hi1)}% (+{r1(fr_hi1 - fr_hi0)}), and for vegetables from {r1(vg_hi0)}% to {r1(vg_hi1)}% (+{r1(vg_hi1 - vg_hi0)}). That is about {r0((fr_hi1 - fr_hi0) / fr_lo_ch)} times and {r0((vg_hi1 - vg_hi0) / vg_lo_ch)} times the rise in the lowest-income group (+{r1(fr_lo_ch)} and +{r1(vg_lo_ch)}). The fruit gap shrank from {r1(fr_gap[P_FIRST])} to {r1(fr_gap[LAST])} points, much like the obesity gap.</p>
      <p>It happened almost everywhere. From {P_FIRST} to {LAST}, low fruit intake among the highest earners rose in {fr_rose[0]} of {fr_rose[1]} states and low vegetable intake in {vg_rose[0]} of {vg_rose[1]}, while inactivity rose in only {in_rose[0]} of {in_rose[1]}.</p>
      <p>This shows that diet and obesity changed together, not that one caused the other.</p>
    </div></div>
    <div class="step" data-sec="shift" data-step="0"><div class="card">
      <div class="label">4 · Why · The data</div>
      <h2>Second clue: in 2021, the income groups changed</h2>
      <p>In 2021 the survey began asking about incomes above $100,000. In this dataset the $75,000+ group then shrank from {r1(s75_20)}% of respondents to {r1(s75_21)}%, while "income not reported" grew from {r1(snr_20)}% to {r1(snr_21)}%. The shares match the new $100,000+ answers moving into "not reported", so from 2021 on the $75,000+ group mostly covers $75,000 to $99,999.</p>
      <p>That same year, obesity in the $75,000+ group jumped from {r1(hi20)}% to {r1(hi21)}%. Put the two groups back together and the jump almost disappears: {r1(cb20)}% in 2020, {r1(cb21)}% in 2021 and {r1(cbL)}% in {LAST}.</p>
      <p>So part of the sudden rise, and part of the closing gap, comes from who is counted as "high income", not only from how people live.</p>
    </div></div>
    <div class="step" data-sec="bars" data-step="0"><div class="card">
      <div class="label">5 · Groups and habits</div>
      <h2>The groups people belong to are linked to their habits</h2>
      <p>Income, education, age, sex and race or ethnicity are all linked to everyday habits. Pick a habit and a way to group adults: each column is one group and each row a level of the habit. Darker cells hold a larger share of the group.</p>
      <p>In {ACT_YEAR}, {r0(none_lo)}% of adults earning under $15,000 got no leisure-time exercise and {r0(p300_lo)}% got more than 300 minutes a week. Among adults earning $75,000 or more, those shares were {r0(none_hi)}% and {r0(p300_hi)}%. The exercise gap has grown, from {r0(inact_gap_first)} points in {FIRST} to {r0(inact_gap_last)} in {LAST}.</p>
      <p>Diet follows income less sharply. In {LAST}, {r0(veg_lo)}% of the lowest-income adults ate vegetables less than once a day, versus {r0(veg_hi)}% of the highest. For fruit the gap is small ({r0(fruit_lo)}% vs. {r0(fruit_hi)}%).</p>
      <p>Switch the grouping to education and the same staircase appears: {r0(none_lths)}% of adults without a high school diploma got no exercise in {ACT_YEAR}, versus {r0(none_coll)}% of college graduates.</p>
      <p>These are associations. They do not prove that income, education or any other group causes these habits, or that these habits alone explain who has obesity.</p>
      <p><span class="hint">Use the two menus to choose a habit and a grouping, and drag the slider to change the year. For activity and weight, each column adds up to 100%. Fruit and vegetables were surveyed only in {and_list(produce_years)}; exercise minutes only in {and_list(aero_years)}.</span></p>
    </div></div>
  </div>

  <div class="figure"><div class="figwrap">
    <div id="figError" style="display:none;position:absolute;top:40%;left:0;right:0;padding:16px;border:1px solid #e0b4a0;background:#fff7f2;color:#8a3a12;font:14px/1.5 var(--sans);z-index:5"></div>
    <!-- trend panel (Part 1) -->
    <div class="panel" id="pTrend">
      <div class="ptitle">Adults with obesity, by household income</div>
      <div class="psub" id="trendSub">U.S. adults, percent</div>
      <div class="legend" id="trendLegend"></div>
      <svg id="trendSvg" viewBox="0 0 900 572" style="width:100%;max-height:70vh"></svg>
      <div class="controls hidden" id="trendCtl">
        <label>Place <select id="trendState"></select></label>
        <span id="trendHint" style="color:#777"></span>
      </div>
    </div>
    <!-- why panel: lowest vs highest income, four measures -->
    <div class="panel" id="pWhy">
      <div class="ptitle">Lowest vs. highest income, year by year</div>
      <div class="legend"><span><span class="sw" style="background:#a63603"></span>Under $15,000</span><span><span class="sw" style="background:#08519c"></span>$75,000 or more</span>
        <span style="color:#777">Fruit and vegetables were surveyed only in {and_list(PY)}.</span></div>
      <svg id="whySvg" viewBox="0 0 900 600" style="width:100%;max-height:80vh"></svg>
    </div>
    <!-- shift panel: the 2021 income-question change -->
    <div class="panel" id="pShift">
      <div class="ptitle">In 2021, the income groups changed</div>
      <div class="psub">U.S. survey respondents; the dashed line marks the 2021 change to the income question</div>
      <svg id="shiftSvg" viewBox="0 0 900 640" style="width:100%;max-height:82vh"></svg>
    </div>
    <!-- map panel (Part 4) -->
    <div class="panel" id="pMap">
      <div class="ptitle" id="mapTitle"></div>
      <div class="psub" id="mapSub"></div>
      <div class="legend" id="mapLegend"></div>
      <svg id="mapSvg" viewBox="0 0 900 500" style="width:100%;max-height:52vh"></svg>
      <div class="controls hidden" id="mapCtl">
        <label>Year <input type="range" id="mapYear" min="{FIRST}" max="{LAST}" step="1" value="{FIRST}"></label>
        <b id="mapYearOut">{FIRST}</b>
        <button id="mapReplay" type="button">&#8635; Replay</button>
      </div>
      <div id="dotWrap" style="opacity:0;transition:opacity .5s">
        <div class="ptitle" id="dotTitle" style="font-size:15px"></div>
        <div class="legend" style="font-size:12px;color:#666">
          <span><svg width="12" height="12" style="vertical-align:-2px"><circle cx="6" cy="6" r="4.5" fill="#fff" stroke="#121212" stroke-width="1.6"/></svg> estimate</span>
          <span><svg width="24" height="12" style="vertical-align:-2px"><path d="M1 2v8M1 6h22M23 2v8" stroke="#121212" stroke-width="1.4" fill="none"/></svg> 95% confidence interval</span>
        </div>
        <svg id="dotSvg" viewBox="0 0 900 215" style="width:100%;max-height:24vh"></svg>
      </div>
    </div>
    <!-- heatmap panel (Part 3) -->
    <div class="panel" id="pHeat">
      <div class="ptitle" id="heatTitle"></div>
      <div class="psub" id="heatSub"></div>
      <div class="controls" id="heatPick">
        <label>Habit <select id="heatCat"></select></label>
        <label>Group adults by <select id="heatGrp"></select></label>
      </div>
      <div class="legend" id="heatLegend"></div>
      <svg id="heatSvg" viewBox="0 0 900 360" style="width:100%;max-height:56vh"></svg>
      <div class="controls" id="heatCtl">
        <label>Year <input type="range" id="heatYear" min="0" max="1" step="1" value="0"></label>
        <b id="heatYearOut"></b>
        <button id="heatReplay" type="button">&#8635; Replay</button>
      </div>
    </div>
  </div></div>
</section>

<footer class="outro">
  <h2>The gap closed for the wrong reason</h2>
  <p>{WORDS[n_years].capitalize()} years ago, obesity in America followed income: the less a household earned, the more likely its adults were to have obesity. That pattern has largely faded, both nationally and in most states.</p>
  <p>But this is not a success story. Obesity rose in every income group, and fastest among higher-income adults. The poorest are no longer clearly the most obese because almost everyone else caught up. Income still matters for health, though: lower-income adults remain far less likely to exercise and less likely to eat vegetables every day.</p>
  <div class="notes">
    <b>About the data</b>
    <ul>
      <li>Source: CDC Behavioral Risk Factor Surveillance System (BRFSS), Nutrition, Physical Activity, and Obesity data, {FIRST}–{LAST}. Obesity = body mass index of 30 or higher, self-reported.</li>
      <li>Income is nominal household income and is not adjusted for inflation, so "$75,000+" covers a broader share of households in {LAST} than in {FIRST}.</li>
      <li>Samples are smaller in recent years, especially for the lowest-income group (state median about {nearest10(n_first)} respondents in {FIRST} vs. about {nearest10(n_last)} in {LAST}). Some state differences fall within the margin of error.</li>
      <li>In 2021 BRFSS began asking about household incomes above $100,000. In this dataset the $75,000+ group's share of respondents fell from {r1(s75_20)}% in 2020 to {r1(s75_21)}% in 2021, while "income not reported" rose from {r1(snr_20)}% to {r1(snr_21)}%. This suggests that from 2021 on the $75,000+ group mostly covers $75,000 to $99,999, so part of the narrowing gap after 2020 may come from this change.</li>
    </ul>
  </div>
</footer>

<div id="tip"></div>
"""

# --------------------------------------------------------------------------------------------
# 7. Assemble the page
# --------------------------------------------------------------------------------------------
def read(name):
    return (ASSETS / name).read_text(encoding="utf-8")


def js_json(obj):
    """JSON that is safe to paste inside a <script> tag."""
    return json.dumps(obj, separators=(",", ":")).replace("</", "<\\/")


CFG = {"first": FIRST, "last": LAST, "focusState": FOCUS_STATE, "holdMs": HOLD_MS}

html = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>The Shrinking Income Gap in American Obesity</title>
<style>
{read("story.css")}
</style>
</head>
<body>
{BODY}
<script>{read("lib/d3.min.js")}</script>
<script>{read("lib/topojson-client.min.js")}</script>
<script>
const US = {read("lib/states-10m.json").strip()};
const P = {js_json(P)};
const CFG = {js_json(CFG)};
const F = {js_json(F)};
const SHIFT = {js_json(SHIFT)};
const HEAT = {js_json(HEAT)};
</script>
<script>
{read("story.js")}
</script>
</body>
</html>
"""
OUT_PATH.write_text(html, encoding="utf-8")

# --------------------------------------------------------------------------------------------
# 8. Print the numbers so they are easy to check
# --------------------------------------------------------------------------------------------
print(f"wrote {OUT_PATH.name} ({len(html.encode('utf-8')):,} bytes) from {CSV_PATH.name}")
print(f"  years {FIRST}-{LAST}, {n_states} states incl. D.C.")
print(f"  national <$15k {nat_lo_first} -> {nat_lo_last}, $75k+ {nat_hi_first} -> {nat_hi_last}")
print(f"  state gap median {r1(median_first)} -> {r1(median_last)}, significant {sig_first} -> {sig_last}, "
      f"high-income more obese in {n_high_more_last} states ({LAST})")
print(f"  {FOCUS_STATE} gap {r1(focus_first)} -> {r1(focus_last)}")
print(f"  heatmap: activity {ACT_YEAR} none {none_lo}/{none_hi}, 300+ {p300_lo}/{p300_hi}; edu none {none_lths}/{none_coll}; "
      f"$75k+ share {r1(s75_20)}->{r1(s75_21)}, not reported {r1(snr_20)}->{r1(snr_21)}")
print(f"  {LAST} inactivity {inact_lo}/{inact_hi}, vegetables {veg_lo}/{veg_hi}, fruit {fruit_lo}/{fruit_hi}; "
      f"inactivity gap {r0(inact_gap_first)} -> {r0(inact_gap_last)}")
print(f"  lowest-income sample median {n_first} -> {n_last}; missing in {LAST}: {missing_last}")
