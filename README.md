# The Shrinking Income Gap in American Obesity

SI 649 (Information Visualization) final project: an article with integrated interactive
visualizations about how adult obesity differs across income groups in the United States,
2011–2025.

**Live article:** https://lyyeva-2003.github.io/si649-obesity-income/

## Files

| File | What it is |
|---|---|
| `index.html` | The published article (same as `python_story.html`). Self-contained: data, CSS, JS and D3 are inlined, so it also works offline. |
| `python_story.html` | Output of `build_story.py`. |
| `build_story.py` | Python script that reads the data, does all filtering and aggregation with pandas, and writes the HTML. |
| `story_assets/story.css`, `story_assets/story.js` | Page styles and the D3 chart code that runs in the browser. |
| `story_assets/lib/` | D3 v7, topojson-client and us-atlas state shapes, with their licences. |
| `export.csv` | Raw data export (see below). |

## Rebuild

```bash
pip install pandas
python build_story.py export.csv
cp python_story.html index.html
```

## Data

Centers for Disease Control and Prevention (CDC), *Nutrition, Physical Activity, and Obesity –
Behavioral Risk Factor Surveillance System* (BRFSS), via data.cdc.gov.
US state boundaries come from the us-atlas package (US Census Bureau cartographic boundaries).
