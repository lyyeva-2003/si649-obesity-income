/* story.js: browser-side code for python_story.html
 *
 * build_story.py (Python) does all data work and pastes these globals into the page
 * before this file runs:
 *   US   map shapes (us-atlas states topojson)
 *   P    P[place][year] = 6 x [percent, ci_low, ci_high] or null (obesity, lowest -> highest income)
 *   F    F[year] = {obes, inact, veg, fruit}: 6 national values or null (why chart)
 *   SHIFT SHIFT[year] = {share: 7 respondent shares, lo, hi, nr, comb obesity} (2021 chart)
 *   HEAT heatmap data: habit categories x groupings x year (Part 5)
 *   CFG  {first, last, focusState, holdMs}
 *
 * This file only draws charts, runs the scroll-triggered animations and handles clicks/sliders.
 * Sections: error box | shared helpers | TREND (Part 1) | MAP (Part 4) | WHY (Part 2) | SHIFT (Part 3) | HEAT (Part 5) | SCROLL
 */
function showError(err){
  console.error(err);
  const box = document.getElementById("figError");
  if (box){ box.style.display = "block"; box.textContent = "Sorry, this chart could not be drawn (" + (err && err.message ? err.message : err) + "). Please press F12, open the Console tab, and share the red error messages."; }
}
window.addEventListener("error", e => showError(e.error || e.message));

(function(){
if (typeof d3 === "undefined" || typeof topojson === "undefined") { showError(new Error("chart library did not load")); return; }
// CFG comes from Python (build_story.py): first/last survey year, default state, ms per year
const FIRST = CFG.first, LAST = CFG.last, HOLD = CFG.holdMs;
const YEARS = d3.range(FIRST, LAST + 1);
const GROUPS = ["< $15k","$15–25k","$25–35k","$35–50k","$50–75k","$75k+"];
const GROUPS_LONG = ["Less than $15,000","$15,000–$24,999","$25,000–$34,999","$35,000–$49,999","$50,000–$74,999","$75,000 or more"];
const GC = ["#a63603","#e6550d","#fd8d3c","#6baed6","#3182bd","#08519c"];   // lowest = dark orange, highest = dark blue
const ORANGE = "#d9541e", BLUE = "#1f5fae", GRAY = "#d3d3d3", MID = "#ece7de";
const tip = d3.select("#tip");
function showTip(html, e){ tip.html(html).style("opacity",1); moveTip(e); }
function moveTip(e){ const w = tip.node().offsetWidth; let x = e.clientX + 14; if (x + w > innerWidth - 8) x = e.clientX - w - 14; tip.style("left", x + "px").style("top", (e.clientY + 14) + "px"); }
function hideTip(){ tip.style("opacity",0); }
const val = (place, yr, gi) => { const r = (P[place]||{})[yr]; return r && r[gi] ? r[gi][0] : null; };

/* =========================== TREND (Part 1) =========================== */
const T = {W:900, top:{t:14,h:330}, bot:{t:412,h:130}, l:52, r:86};
const tsvg = d3.select("#trendSvg");
const tx = d3.scaleLinear().domain([FIRST - 0.4, LAST + 0.4]).range([T.l, T.W - T.r]);
const ty = d3.scaleLinear().range([T.top.t + T.top.h, T.top.t]);
const by = d3.scaleLinear().range([T.bot.t + T.bot.h, T.bot.t]);
const gGridT = tsvg.append("g").attr("class","grid");
const gAxT = tsvg.append("g").attr("class","axis").attr("transform",`translate(0,${T.top.t+T.top.h})`);
const gAyT = tsvg.append("g").attr("class","axis").attr("transform",`translate(${T.l},0)`);
tsvg.append("text").attr("x",T.l-40).attr("y",T.top.t+6).attr("font-size",12).attr("fill","#555").text("%");
const gLines = tsvg.append("g"), gHits = tsvg.append("g"), gPts = tsvg.append("g"), gEnd = tsvg.append("g"), gAnno = tsvg.append("g");
const gBot = tsvg.append("g").style("transition","opacity .5s");
const gBars = gBot.append("g"), gAyB = gBot.append("g").attr("class","axis").attr("transform",`translate(${T.l},0)`);
const gAxB = gBot.append("g").attr("class","axis").attr("transform",`translate(0,${T.bot.t+T.bot.h})`);
const barZero = gBot.append("line").attr("x1",T.l).attr("x2",T.W-T.r).attr("stroke","#333");
const barTitle = gBot.append("text").attr("x",T.l).attr("y",T.bot.t-14).attr("font-size",14).attr("font-weight",700).attr("fill","#121212");
const barHint = gBot.append("text").attr("x",(T.l+T.W-T.r)/2).attr("y",T.bot.t+T.bot.h/2).attr("text-anchor","middle").attr("font-size",14).attr("fill","#666");
const line = d3.line().defined(d => d.v != null).x(d => tx(d.y)).y(d => ty(d.v)).curve(d3.curveMonotoneX);

let trendPlace = "National", picked = [], trendInteractive = false, entranceDone = false;
const sel = d3.select("#trendState");
sel.selectAll("option").data(["National"].concat(Object.keys(P).filter(k => k !== "National").sort())).join("option").text(d => d);
sel.on("change", function(){ trendPlace = this.value; drawTrend(false); drawBars(true); if (annoOn) anno75(true); });

const tl = d3.select("#trendLegend");
const items = tl.selectAll("span.item").data(GROUPS).join("span").attr("class","item")
  .html((d,i) => `<span class="sw" style="background:${GC[i]}"></span>${d}`)
  .on("click", (e,d) => { if (trendInteractive) togglePick(GROUPS.indexOf(d)); });

function series(gi){ return YEARS.map(y => ({y, v: val(trendPlace, y, gi), gi})); }
function trendDomain(){
  const vs = []; GROUPS.forEach((g,gi) => YEARS.forEach(y => { const r=(P[trendPlace]||{})[y]; if (r && r[gi]) vs.push(r[gi][0]); }));
  return [Math.floor(d3.min(vs) - 1), Math.ceil(d3.max(vs) + 1)];
}
function colorFor(gi){ return picked.length === 0 ? GC[gi] : (picked.includes(gi) ? GC[gi] : GRAY); }

function drawAxesTrend(){
  ty.domain(trendDomain());
  gAxT.call(d3.axisBottom(tx).tickValues(d3.range(FIRST, LAST + 1, 2)).tickFormat(d3.format("d")).tickSizeOuter(0));
  gAyT.transition().duration(500).call(d3.axisLeft(ty).ticks(6).tickSizeOuter(0));
  gGridT.attr("transform",`translate(${T.l},0)`).transition().duration(500).call(d3.axisLeft(ty).ticks(6).tickSize(-(T.W-T.r-T.l)).tickFormat(""));
}

function drawTrend(entrance){
  drawAxesTrend();
  const data = GROUPS.map((g,gi) => ({gi, pts: series(gi)}));
  const paths = gLines.selectAll("path").data(data, d => d.gi).join("path").attr("fill","none")
      .attr("stroke-linecap","round");
  const hits = gHits.selectAll("path").data(data, d => d.gi).join("path").attr("fill","none")
      .attr("stroke","transparent").attr("stroke-width",14).style("cursor", trendInteractive ? "pointer" : "default")
      .attr("d", d => line(d.pts))
      .on("click", (e,d) => { if (trendInteractive) togglePick(d.gi); });
  const pts = gPts.selectAll("g.grp").data(data, d => d.gi).join("g").attr("class","grp")
      .selectAll("circle").data(d => d.pts.filter(p => p.v != null), p => p.y).join("circle").attr("cx", p => tx(p.y));
  pts.on("mouseenter", (e,p) => { const r = P[trendPlace][p.y][p.gi];
        showTip(`<b>${trendPlace}, ${p.y}</b><br>${GROUPS_LONG[p.gi]}<br>Obesity: <b>${r[0].toFixed(1)}%</b><br>95% CI: ${r[1].toFixed(1)}–${r[2].toFixed(1)}`, e); })
     .on("mousemove", moveTip).on("mouseleave", hideTip);
  if (entrance){
    // points pop in year by year, then the lines draw through them
    const step = 110;
    pts.interrupt().attr("cy", p => ty(p.v)).attr("r", 0).attr("fill", p => GC[p.gi])
       .transition().delay(p => (p.y - FIRST) * step).duration(450).ease(d3.easeBackOut.overshoot(3)).attr("r", 4);
    paths.interrupt().attr("d", d => line(d.pts)).attr("stroke", d => GC[d.gi]).attr("stroke-width", 2.4)
      .each(function(){ const L = this.getTotalLength(); d3.select(this).attr("stroke-dasharray", `${L} ${L}`).attr("stroke-dashoffset", L); })
      .transition().delay(300).duration(14 * step + 300).ease(d3.easeLinear).attr("stroke-dashoffset", 0)
      .on("end", function(){ d3.select(this).attr("stroke-dasharray", null); });
    gEnd.selectAll("text").attr("opacity",0);
    setTimeout(() => endLabels(true), 15 * step + 500);
    entranceDone = true;
  } else {
    paths.interrupt().attr("stroke-dasharray", null).transition().duration(600)
      .attr("d", d => line(d.pts)).attr("stroke", d => colorFor(d.gi)).attr("stroke-width", d => picked.includes(d.gi) ? 3.4 : 2.2);
    pts.interrupt().transition().duration(600).attr("cy", p => ty(p.v)).attr("r", p => picked.length && !picked.includes(p.gi) ? 2.5 : 4)
      .attr("fill", p => colorFor(p.gi));
    endLabels(false);
  }
  gLines.selectAll("path").filter(d => picked.includes(d.gi)).raise();
  items.classed("dim", (d,i) => picked.length > 0 && !picked.includes(i));
}
function endLabels(fade){
  const data = GROUPS.map((g,gi) => { const s = series(gi).filter(p => p.v != null); return {gi, last: s[s.length-1]}; })
                     .filter(d => d.last && (picked.length === 0 || picked.includes(d.gi)));
  // simple vertical de-overlap
  data.sort((a,b) => ty(a.last.v) - ty(b.last.v)); let prev = -1e9;
  data.forEach(d => { d.yy = Math.max(ty(d.last.v), prev + 14); prev = d.yy; });
  gEnd.selectAll("text").data(data, d => d.gi).join(
      en => en.append("text").attr("opacity", 0),
      up => up, ex => ex.transition().duration(300).attr("opacity",0).remove())
    .attr("font-size",12).attr("font-weight",700).attr("x", d => tx(d.last.y) + 8)
    .transition().duration(fade ? 500 : 500).attr("y", d => d.yy + 4).attr("fill", d => GC[d.gi]).attr("opacity",1).text(d => GROUPS[d.gi]);
}
function gapSeries(){
  if (picked.length !== 2) return [];
  const [a, b] = picked.slice().sort((x,y) => x - y);     // a = lower income
  return YEARS.map(y => { const va = val(trendPlace,y,a), vb = val(trendPlace,y,b);
    return (va==null || vb==null) ? null : {y, a, b, va, vb, g: +(va - vb).toFixed(1)}; }).filter(Boolean);
}
function drawBars(animate){
  const data = gapSeries();
  gBot.style("opacity", data.length || trendInteractive ? 1 : 0);
  const ext = d3.extent(data.map(d => d.g).concat([0]));
  by.domain([Math.min(0, ext[0]), Math.max(0.5, ext[1])]).nice();
  gAyB.transition().duration(500).call(d3.axisLeft(by).ticks(4).tickSizeOuter(0));
  gAxB.call(d3.axisBottom(tx).tickValues(d3.range(FIRST, LAST + 1, 2)).tickFormat(d3.format("d")).tickSizeOuter(0));
  barZero.transition().duration(500).attr("y1", by(0)).attr("y2", by(0));
  const bw = 26;
  const bars = gBars.selectAll("rect").data(data, d => d.y).join(
      en => en.append("rect").attr("x", d => tx(d.y) - bw/2).attr("width", bw).attr("y", by(0)).attr("height", 0),
      up => up, ex => ex.transition().duration(300).attr("y", by(0)).attr("height", 0).remove());
  bars.on("mouseenter", (e,d) => showTip(`<b>${trendPlace}, ${d.y}</b><br>${GROUPS_LONG[d.a]}: ${d.va.toFixed(1)}%<br>${GROUPS_LONG[d.b]}: ${d.vb.toFixed(1)}%<br>Gap: <b>${d.g>0?"+":""}${d.g.toFixed(1)} pts</b>`, e))
      .on("mousemove", moveTip).on("mouseleave", hideTip);
  bars.transition().delay((d,i) => animate ? i * 45 : 0).duration(animate ? 500 : 400).ease(d3.easeCubicOut)
      .attr("y", d => by(Math.max(0, d.g))).attr("height", d => Math.abs(by(d.g) - by(0)))
      .attr("fill", d => d.g >= 0 ? ORANGE : BLUE);
  if (data.length){
    barTitle.text(`Gap: ${GROUPS[data[0].a]} minus ${GROUPS[data[0].b]} (percentage points). Orange = lower-income group more obese`);
    barHint.text("");
  } else {
    barTitle.text("Gap between two income groups (percentage points)");
    barHint.text(trendInteractive ? "Click two lines above to see the gap between them" : "");
  }
}
var togglePick = function(gi){
  if (picked.includes(gi)) picked = picked.filter(x => x !== gi);
  else { picked.push(gi); if (picked.length > 2) picked.shift(); }
  drawTrend(false); drawBars(true); updateTrendHint();
};
function updateTrendHint(){
  d3.select("#trendHint").text(picked.length === 2 ? "Click another line to swap, or a selected line to unselect." : `Pick ${2 - picked.length} more line${picked.length === 1 ? "" : "s"}.`);
}
let annoOn = false;
function anno75(on){
  // notes on the $75k+ rise; recomputed from the selected place (national or a state)
  gAnno.selectAll("*").remove(); annoOn = on;
  if (!on) return;
  const s5 = series(5).filter(p => p.v != null), s0 = series(0).filter(p => p.v != null);
  if (s5.length < 2 || s0.length < 2) return;
  const a = s5[0], z = s5[s5.length-1], a0 = s0[0], z0 = s0[s0.length-1];
  const g = gAnno.append("g").attr("opacity",0);
  g.append("path").attr("d", `M${tx(a.y)},${ty(a.v)} L${tx(z.y)},${ty(a.v)}`).attr("stroke", BLUE).attr("stroke-dasharray","3 4").attr("fill","none");
  const ax = tx(z.y - 0.55);
  g.append("line").attr("x1", ax).attr("x2", ax).attr("y1", ty(a.v)).attr("y2", ty(z.v)+8)
    .attr("stroke", BLUE).attr("stroke-width",2).attr("marker-end","url(#arrB)");
  g.append("text").attr("x", ax + 8).attr("y", (ty(a.v)+ty(z.v))/2).attr("fill", BLUE).attr("font-size",14).attr("font-weight",700)
    .text(`${z.v >= a.v ? "+" : ""}${(z.v-a.v).toFixed(1)} pts`);
  g.append("text").attr("x", tx(2018)).attr("y", ty(a.v) + 18).attr("fill", BLUE).attr("font-size",12).attr("text-anchor","middle")
    .text(`$75k+ in ${a.y}: ${a.v.toFixed(1)}%`);
  // keep the low-income label clear of the $75k+ end label
  const yLo = Math.abs((ty(z0.v) - 14) - ty(z.v)) < 16 ? ty(z0.v) + 20 : ty(z0.v) - 14;
  g.append("text").attr("x", tx(z0.y)+8).attr("y", yLo).attr("fill", GC[0]).attr("font-size",13).attr("font-weight",700)
    .text(`${z0.v >= a0.v ? "+" : ""}${(z0.v-a0.v).toFixed(1)} pts`);
  g.transition().duration(600).attr("opacity",1);
  // pulse the $75k+ line
  gLines.selectAll("path").filter(d => d.gi === 5).raise().transition("pulse").duration(300).attr("stroke-width",6).transition().duration(500).attr("stroke-width",3.6);
}
tsvg.append("defs").html(`<marker id="arrB" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${BLUE}"/></marker>`);

let timers = [];
function later(fn, ms){ timers.push(setTimeout(fn, ms)); }
function clearTimers(){ timers.forEach(clearTimeout); timers = []; }
function setTrendInteractive(on){
  trendInteractive = on;
  d3.select("#trendCtl").classed("hidden", !on);
  gHits.selectAll("path").style("cursor", on ? "pointer" : "default");
  items.style("cursor", on ? "pointer" : "default");
  d3.select("#trendSub").text(on ? "Percent of adults. Click any two lines to compare them." : "U.S. adults, percent");
  if (on) updateTrendHint();
}
function trendEnter(){
  if (!entranceDone){
    // 1) points pop in year by year and the lines draw  2) highlight <$15k vs $75k+ and grow the gap bars  3) note the $75k+ rise
    picked = []; setTrendInteractive(false); anno75(false);
    drawTrend(true); drawBars(false);
    later(() => { picked = [0,5]; drawTrend(false); drawBars(true); }, 2500);
    later(() => anno75(true), 3500);
    later(() => setTrendInteractive(true), 3700);
  } else {
    if (picked.length !== 2) picked = [0,5];
    drawTrend(false); drawBars(false); setTrendInteractive(true);
  }
}
const _toggle = togglePick;
togglePick = function(gi){ anno75(false); _toggle(gi); };

/* =========================== MAP (Parts 2 and 3) =========================== */
const msvg = d3.select("#mapSvg");
msvg.append("defs").html(`<pattern id="nodata" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)"><rect width="6" height="6" fill="#fff"/><line x1="0" y1="0" x2="0" y2="6" stroke="#a8a69e" stroke-width="2.2"/></pattern>`);
const feats = topojson.feature(US, US.objects.states).features.filter(f => P[f.properties.name]);
const proj = d3.geoAlbersUsa().fitExtent([[10,10],[880,490]], {type:"FeatureCollection", features: feats});
const gpath = d3.geoPath(proj);
const yearLabel = msvg.append("text").attr("class","yearbig").attr("x", 890).attr("y", 470).attr("text-anchor","end");
const states = msvg.append("g").selectAll("path").data(feats).join("path").attr("d", gpath)
  .attr("stroke","#fff").attr("stroke-width",0.8).attr("fill", MID);
const gapColor = d3.scaleDiverging([-15,0,15], t => t < .5 ? d3.interpolateRgb("#2166ac", MID)(t*2) : d3.interpolateRgb(MID, "#d9541e")((t-.5)*2)).clamp(true);
let mapMode = "gap", mapYear = FIRST, selState = null, mapInteractive = false;

function gapOf(st, yr){ const a = val(st,yr,0), b = val(st,yr,5); return (a==null||b==null) ? null : a - b; }
function ranking(st, yr){ const r = (P[st]||{})[yr]; if (!r) return null;
  return r.map((x,gi) => x ? {gi, v:x[0]} : null).filter(Boolean).sort((a,b) => b.v - a.v); }
function fillFor(d){
  const st = d.properties.name;
  if (mapMode === "gap"){ const g = gapOf(st, mapYear); return g == null ? "url(#nodata)" : gapColor(g); }
  const rk = ranking(st, mapYear); return rk && rk.length ? GC[rk[0].gi] : "url(#nodata)";
}
function paintMap(dur){
  yearLabel.text(mapYear);
  states.each(function(d){
    const f = fillFor(d), el = d3.select(this), cur = String(this.getAttribute("fill"));
    if (f.startsWith("url")) el.interrupt().attr("fill", f);
    else { if (cur.startsWith("url")) el.attr("fill", "#fff"); el.transition().duration(dur).attr("fill", f); }
  });
  states.attr("stroke", d => d.properties.name === selState && mapMode === "gap" ? "#121212" : "#fff")
        .attr("stroke-width", d => d.properties.name === selState && mapMode === "gap" ? 2.2 : 0.8);
  states.filter(d => d.properties.name === selState).raise();
  d3.select("#mapYear").property("value", mapYear); d3.select("#mapYearOut").text(mapYear);
  if (mapMode === "gap"){
    const vals = feats.map(f => gapOf(f.properties.name, mapYear)).filter(v => v != null);
    const med = d3.median(vals), lo = vals.filter(v => v > 0).length, hi = vals.filter(v => v < 0).length;
    d3.select("#mapSub").text(`${mapYear}: median state gap ${med.toFixed(1)} pts · low-income more obese in ${lo} of ${vals.length} states · high-income more obese in ${hi}`);
  } else {
    const counts = GROUPS.map(() => 0); let n = 0;
    feats.forEach(f => { const rk = ranking(f.properties.name, mapYear); if (rk && rk.length){ counts[rk[0].gi]++; n++; } });
    d3.select("#mapSub").text(`${mapYear}: most obese group in ${n} states · ` + GROUPS.map((g,i) => `${g}: ${counts[i]}`).join(" · "));
  }
  drawDots(dur);
}
function mapLegend(){
  const lg = d3.select("#mapLegend").html("");
  if (mapMode === "gap"){
    d3.select("#mapTitle").text("How much more obese are low-income adults? (under $15k minus $75k+)");
    lg.append("span").text("High-income more obese");
    const s = lg.append("svg").attr("width",210).attr("height",12);
    d3.range(21).forEach(i => s.append("rect").attr("x", i*10).attr("width",10).attr("height",12).attr("fill", gapColor(-15 + i*1.5)));
    lg.append("span").text("Low-income more obese");
    lg.append("span").style("color","#777").text("(−15 to +15 pts)");
  } else {
    d3.select("#mapTitle").text("Which income group has the highest obesity rate?");
    GROUPS.forEach((g,i) => lg.append("span").html(`<span class="sq" style="background:${GC[i]}"></span>${g}`));
  }
  lg.append("span").html(`<svg width="12" height="12" style="vertical-align:-2px;margin-right:4px"><rect width="12" height="12" fill="url(#nodata)" stroke="#a8a69e" stroke-width=".8"/></svg>No data`);
}
states.on("mouseenter", (e,d) => {
    const st = d.properties.name;
    if (mapMode === "gap"){
      const a = val(st,mapYear,0), b = val(st,mapYear,5), g = gapOf(st,mapYear);
      showTip(g == null ? `<b>${st}, ${mapYear}</b><br>No data` :
        `<b>${st}, ${mapYear}</b><br>Under $15k: ${a.toFixed(1)}%<br>$75k+: ${b.toFixed(1)}%<br>Gap: <b>${g>0?"+":""}${g.toFixed(1)} pts</b>` + (mapInteractive ? `<br><span style="color:#666">Click for all six groups</span>` : ""), e);
    } else {
      const rk = ranking(st, mapYear);
      if (!rk || !rk.length) return showTip(`<b>${st}, ${mapYear}</b><br>No data`, e);
      const lead = rk.length > 1 ? rk[0].v - rk[1].v : 0;
      showTip(`<b>${st}, ${mapYear}</b><br>` + rk.map((r,k) => `<div class="r${k===0?" top":""}"><span>${k+1}. <span style="color:${GC[r.gi]}">■</span> ${GROUPS[r.gi]}</span><span>${r.v.toFixed(1)}%</span></div>`).join("") +
        `<div style="color:#777;margin-top:3px">Lead over 2nd: ${lead.toFixed(1)} pts</div>`, e);
    }
  }).on("mousemove", moveTip).on("mouseleave", hideTip)
  .on("click", (e,d) => { if (mapInteractive && mapMode === "gap"){ selState = d.properties.name; paintMap(300); } });
d3.select("#mapYear").on("input", function(){ stopPlay(); mapYear = +this.value; paintMap(350); });

// dot plot under the map
const D = {W:900, l:150, r:30, t:6, b:34, H:215};
const dsvg = d3.select("#dotSvg");
const dx = d3.scaleLinear().range([D.l, D.W - D.r]);
const dy = d3.scaleBand().domain(GROUPS_LONG).range([D.t, D.H - D.b]).padding(.3);
const gDx = dsvg.append("g").attr("class","axis").attr("transform",`translate(0,${D.H-D.b})`);
const gDy = dsvg.append("g").attr("class","axis").attr("transform",`translate(${D.l},0)`);
dsvg.append("text").attr("x",(D.l+D.W-D.r)/2).attr("y",D.H-3).attr("text-anchor","middle").attr("font-size",12).attr("fill","#555").text("Adults with obesity (%)");
const gDots = dsvg.append("g");
function drawDots(dur){
  const show = mapMode === "gap" && selState;
  d3.select("#dotWrap").style("opacity", show ? 1 : 0);
  if (!selState) return;
  const S = P[selState], rows = S[mapYear];
  const all = Object.values(S).flat().filter(Boolean);
  dx.domain([Math.floor(d3.min(all, r => r[1])) - 1, Math.ceil(d3.max(all, r => r[2])) + 1]);
  gDx.call(d3.axisBottom(dx).ticks(8).tickSizeOuter(0));
  gDy.call(d3.axisLeft(dy).tickSize(0).tickPadding(8)).selectAll("text").attr("font-size",12).attr("fill","#222");
  d3.select("#dotTitle").text(`${selState}, ${mapYear}: obesity by income group` + (rows ? "" : " (no data)"));
  const data = GROUPS_LONG.map((g,i) => ({g, i, v: rows ? rows[i] : null}));
  const yc = d => dy(d.g) + dy.bandwidth()/2;
  const row = gDots.selectAll("g.row").data(data, d => d.g).join(en => { const e = en.append("g").attr("class","row");
      e.append("line").attr("class","ci").attr("stroke","#121212").attr("stroke-width",1.5);
      e.append("line").attr("class","c1").attr("stroke","#121212").attr("stroke-width",1.5);
      e.append("line").attr("class","c2").attr("stroke","#121212").attr("stroke-width",1.5);
      e.append("circle").attr("r",5.5).attr("fill","#fff").attr("stroke","#121212").attr("stroke-width",1.8); return e; });
  row.style("display", d => d.v ? null : "none");
  const t = dsvg.transition().duration(dur);
  row.select("line.ci").attr("y1", yc).attr("y2", yc).transition(t).attr("x1", d => d.v ? dx(d.v[1]) : 0).attr("x2", d => d.v ? dx(d.v[2]) : 0);
  row.select("line.c1").attr("y1", d => yc(d)-5).attr("y2", d => yc(d)+5).transition(t).attr("x1", d => d.v ? dx(d.v[1]) : 0).attr("x2", d => d.v ? dx(d.v[1]) : 0);
  row.select("line.c2").attr("y1", d => yc(d)-5).attr("y2", d => yc(d)+5).transition(t).attr("x1", d => d.v ? dx(d.v[2]) : 0).attr("x2", d => d.v ? dx(d.v[2]) : 0);
  row.select("circle").attr("cy", yc).transition(t).attr("cx", d => d.v ? dx(d.v[0]) : 0);
  row.on("mouseenter", (e,d) => d.v && showTip(`<b>${selState}, ${mapYear}</b><br>${d.g}: <b>${d.v[0].toFixed(1)}%</b><br>95% CI ${d.v[1].toFixed(1)}–${d.v[2].toFixed(1)}`, e))
     .on("mousemove", moveTip).on("mouseleave", hideTip);
}

let mapSec = "gap";
function playYears(){
  // FIRST -> LAST, holding HOLD ms on each year; slider and label follow
  clearTimers();
  if (mapSec === "gap" && !selState) selState = CFG.focusState;
  mapYear = FIRST; paintMap(250);
  d3.select("#mapReplay").text("Playing\u2026").property("disabled", true);
  for (let y = FIRST + 1; y <= LAST; y++) later(() => { mapYear = y; paintMap(250); }, (y - FIRST) * HOLD);
  later(finishPlay, (LAST - FIRST) * HOLD + HOLD);
}
function finishPlay(){
  d3.select("#mapReplay").text("\u21bb Replay").property("disabled", false);
  if (mapSec === "gap" && !selState){ selState = CFG.focusState; paintMap(500); }
}
function stopPlay(){ clearTimers(); finishPlay(); }
function mapEnter(sec){
  mapSec = sec;
  const newMode = sec === "gap" ? "gap" : "top";
  const modeChanged = newMode !== mapMode; mapMode = newMode;
  if (modeChanged) mapLegend();
  mapInteractive = true; d3.select("#mapCtl").classed("hidden", false);
  states.style("cursor", mapMode === "gap" ? "pointer" : "default");
  if (sec === "gap" && !selState) selState = CFG.focusState;
  mapYear = FIRST; paintMap(modeChanged ? 600 : 400);
  later(playYears, 700);
}
d3.select("#mapReplay").on("click", () => playYears());
mapLegend();

/* =========================== WHY: lowest vs highest income, 2x2 small multiples =========================== */
const wsvg = d3.select("#whySvg");
const WP = [{k:"obes", name:"Obesity"}, {k:"inact", name:"No leisure-time activity"},
            {k:"fruit", name:"Fruit less than once a day"}, {k:"veg", name:"Vegetables less than once a day"}];
const WD = {W:900, H:600, cw:415, ch:230, gx:60, gy:70, l:42, t:46};
const wy = d3.scaleLinear().domain([10, 50]).range([WD.ch, 0]);
const wx = d3.scaleLinear().domain([FIRST, LAST]).range([0, WD.cw - 70]);
const wline = d3.line().x(p => wx(p.y)).y(p => wy(p.v)).curve(d3.curveMonotoneX);
const wPanels = wsvg.selectAll("g.wp").data(WP).join("g").attr("class","wp")
  .attr("transform", (d,i) => `translate(${WD.l + (i%2)*(WD.cw + WD.gx)},${WD.t + Math.floor(i/2)*(WD.ch + WD.gy)})`);
wPanels.append("text").attr("y", -12).attr("font-size",15).attr("font-weight",700).attr("fill","#121212").text(d => d.name);
wPanels.append("g").attr("class","grid").call(d3.axisLeft(wy).tickValues([10,20,30,40,50]).tickSize(-(WD.cw - 70)).tickFormat(""));
wPanels.append("g").attr("class","axis").call(d3.axisLeft(wy).tickValues([10,30,50]).tickFormat(d => d + "%").tickSizeOuter(0));
wPanels.append("g").attr("class","axis").attr("transform",`translate(0,${WD.ch})`).call(d3.axisBottom(wx).tickValues([FIRST, 2017, 2021, LAST]).tickFormat(d3.format("d")).tickSizeOuter(0));
const wSeries = d => [LOW_GI, HIGH_GI].map(gi => ({gi, k: d.k, pts: YEARS.map(y => ({y, v: F[y][d.k] ? F[y][d.k][gi] : null})).filter(p => p.v != null)}));
var LOW_GI = 0, HIGH_GI = 5;
wPanels.each(function(d){
  const g = d3.select(this), ser = wSeries(d);
  const sg = g.selectAll("g.ws").data(ser).join("g").attr("class","ws");
  sg.append("path").attr("fill","none").attr("stroke", s => GC[s.gi]).attr("stroke-width",3).attr("d", s => wline(s.pts));
  sg.selectAll("circle").data(s => s.pts.map(p => ({...p, gi: s.gi}))).join("circle").attr("cx", p => wx(p.y)).attr("cy", p => wy(p.v)).attr("r",3.2).attr("fill", p => GC[p.gi])
    .on("mouseenter", (e,p) => showTip(`<b>${GROUPS_LONG[p.gi]}, ${p.y}</b><br>${d.name}: <b>${p.v.toFixed(1)}%</b>`, e)).on("mousemove", moveTip).on("mouseleave", hideTip);
  sg.each(function(s){ const a = s.pts[0], z = s.pts[s.pts.length-1], el = d3.select(this), below = s.gi === 5 ? 15 : -8;
    el.append("text").attr("x", wx(a.y) - 4).attr("y", wy(a.v) + (s.gi === 5 && d.k !== "inact" ? 15 : -8)).attr("text-anchor", a.y === FIRST ? "start" : "end")
      .attr("font-size",11.5).attr("font-weight",700).attr("fill", GC[s.gi]).text(a.v.toFixed(1));
    el.append("text").attr("x", wx(z.y) + 7).attr("y", wy(z.v) + 4).attr("font-size",11.5).attr("font-weight",700).attr("fill", GC[s.gi]).text(z.v.toFixed(1)); });
});
let whyDone = false;
function whyEnter(){
  if (whyDone) return; whyDone = true;
  wsvg.selectAll("g.ws path").each(function(){ const L = this.getTotalLength(); d3.select(this).attr("stroke-dasharray", `${L} ${L}`).attr("stroke-dashoffset", L); })
    .transition().duration(1400).ease(d3.easeCubicInOut).attr("stroke-dashoffset", 0).on("end", function(){ d3.select(this).attr("stroke-dasharray", null); });
  wsvg.selectAll("g.ws circle, g.ws text").attr("opacity",0).transition().delay(900).duration(500).attr("opacity",1);
}

/* =========================== SHIFT: the 2021 income-question change =========================== */
const ssvg = d3.select("#shiftSvg");
const SD = {l:44, r:150, W:900, top:{t:40, h:250}, bot:{t:370, h:230}};
const SY = Object.keys(SHIFT).map(Number);
const sx = d3.scaleBand().domain(SY).range([SD.l, SD.W - SD.r]).padding(0.18);
const sxc = y => sx(y) + sx.bandwidth()/2;
const sy = d3.scaleLinear().domain([0, 100]).range([SD.top.t + SD.top.h, SD.top.t]);
// three segments: all groups under $75k merged (index 0), $75k+ (5), not reported (6)
const SCOL = {0:"#dcd8d0", 5:GC[5], 6:"#8c8c8c"};
const SNAMES = {0:"Under $75,000 (all other groups)", 5:"$75,000 or more", 6:"Income not reported"};
ssvg.append("text").attr("x", SD.l).attr("y", SD.top.t - 18).attr("font-size",14).attr("font-weight",700).attr("fill","#121212").text("Who is in each income group: share of respondents");
const stack = SY.map(y => { const sh = SHIFT[y].share, under = d3.sum(sh.slice(0, 5));
  return [{y, i:0, v:under, y0:0, y1:under}, {y, i:5, v:sh[5], y0:under, y1:under + sh[5]}, {y, i:6, v:sh[6], y0:under + sh[5], y1:under + sh[5] + sh[6]}]; }).flat();
ssvg.append("g").selectAll("rect").data(stack).join("rect").attr("x", d => sx(d.y)).attr("width", sx.bandwidth())
  .attr("y", d => sy(d.y1)).attr("height", d => sy(d.y0) - sy(d.y1)).attr("fill", d => SCOL[d.i]).attr("stroke","#fff").attr("stroke-width",0.6)
  .on("mouseenter", (e,d) => showTip(`<b>${d.y}</b><br>${SNAMES[d.i]}: <b>${d.v.toFixed(1)}%</b> of respondents`, e)).on("mousemove", moveTip).on("mouseleave", hideTip);
ssvg.append("g").selectAll("text").data(stack.filter(d => d.i !== 0 && [FIRST, 2020, 2021, LAST].includes(d.y))).join("text")
  .attr("x", d => sxc(d.y)).attr("y", d => sy((d.y0 + d.y1)/2) + 4).attr("text-anchor","middle").attr("font-size",11).attr("font-weight",700).attr("fill","#fff").text(d => Math.round(d.v) + "%");
ssvg.append("g").attr("class","axis").attr("transform",`translate(${SD.l},0)`).call(d3.axisLeft(sy).ticks(4).tickFormat(d => d + "%").tickSizeOuter(0));
const lastStack = stack.filter(d => d.y === LAST);
ssvg.append("g").selectAll("text").data(lastStack).join("text").attr("x", SD.W - SD.r + 8).attr("y", d => sy((d.y0 + d.y1)/2) + 4)
  .attr("font-size",12).attr("font-weight",700).attr("fill", d => d.i === 5 ? GC[5] : "#666")
  .text(d => d.i === 0 ? "Under $75,000" : SNAMES[d.i]);
// bottom: obesity rates
const oy = d3.scaleLinear().domain([20, 40]).range([SD.bot.t + SD.bot.h, SD.bot.t]);
ssvg.append("text").attr("x", SD.l).attr("y", SD.bot.t - 22).attr("font-size",14).attr("font-weight",700).attr("fill","#121212").text("Obesity rate (%)");
ssvg.append("g").attr("class","grid").attr("transform",`translate(${SD.l},0)`).call(d3.axisLeft(oy).ticks(4).tickSize(-(SD.W - SD.l - SD.r)).tickFormat(""));
ssvg.append("g").attr("class","axis").attr("transform",`translate(${SD.l},0)`).call(d3.axisLeft(oy).ticks(4).tickSizeOuter(0));
ssvg.append("g").attr("class","axis").attr("transform",`translate(0,${SD.bot.t + SD.bot.h})`).call(d3.axisBottom(sx).tickValues(SY.filter(y => y % 2 === 1)).tickSizeOuter(0));
ssvg.append("g").attr("class","axis").attr("transform",`translate(0,${SD.top.t + SD.top.h})`).call(d3.axisBottom(sx).tickValues(SY.filter(y => y % 2 === 1)).tickSizeOuter(0));
const OL = [{k:"lo", name:"Under $15,000", c:GC[0], w:2.4},
            {k:"hi", name:"$75,000+ (official group)", c:GC[5], w:3},
            {k:"nr", name:"Income not reported", c:"#8c8c8c", w:2},
            {k:"comb", name:"$75,000+ and not reported, combined", c:GC[5], w:2.4, dash:"6 4"}];
const oline = k => d3.line().x(y => sxc(y)).y(y => oy(SHIFT[y][k])).curve(d3.curveMonotoneX)(SY);
ssvg.append("g").selectAll("path").data(OL).join("path").attr("fill","none").attr("stroke", d => d.c).attr("stroke-width", d => d.w).attr("stroke-dasharray", d => d.dash || null).attr("d", d => oline(d.k));
ssvg.append("g").selectAll("circle").data(OL.flatMap(d => SY.map(y => ({...d, y, v: SHIFT[y][d.k]})))).join("circle")
  .attr("cx", d => sxc(d.y)).attr("cy", d => oy(d.v)).attr("r", 2.6).attr("fill", d => d.dash ? "#fff" : d.c).attr("stroke", d => d.c)
  .on("mouseenter", (e,d) => showTip(`<b>${d.y}</b><br>${d.name}: <b>${d.v.toFixed(1)}%</b>`, e)).on("mousemove", moveTip).on("mouseleave", hideTip);
const oEnd = OL.map(d => ({...d, v: SHIFT[LAST][d.k]})).sort((a,b) => oy(a.v) - oy(b.v)); let oPrev = -1e9;
oEnd.forEach(d => { d.yy = Math.max(oy(d.v), oPrev + 15); oPrev = d.yy; });
ssvg.append("g").selectAll("text").data(oEnd).join("text").attr("x", SD.W - SD.r + 8).attr("y", d => d.yy + 4).attr("font-size",11.5).attr("font-weight",700).attr("fill", d => d.k === "nr" ? "#666" : d.c)
  .text(d => `${d.v.toFixed(1)} ${d.k === "comb" ? "combined" : d.k === "hi" ? "$75k+" : d.k === "nr" ? "not reported" : "< $15k"}`);
const bx = (sx(2020) + sx.bandwidth() + sx(2021)) / 2;
[[SD.top.t - 6, SD.top.t + SD.top.h], [SD.bot.t, SD.bot.t + SD.bot.h]].forEach(([y1, y2]) =>
  ssvg.append("line").attr("x1", bx).attr("x2", bx).attr("y1", y1).attr("y2", y2).attr("stroke","#333").attr("stroke-dasharray","4 4"));
const sLegend = ssvg.append("g").attr("transform",`translate(${SD.l},${SD.bot.t - 8})`);
let lx = 140; OL.forEach(d => { const g = sLegend.append("g").attr("transform",`translate(${lx},0)`);
  g.append("line").attr("x1",0).attr("x2",22).attr("y1",-4).attr("y2",-4).attr("stroke", d.c).attr("stroke-width", d.w).attr("stroke-dasharray", d.dash || null);
  const t = g.append("text").attr("x",27).attr("y",0).attr("font-size",11).attr("fill","#333").text(d.name); lx += 34 + d.name.length * 5.6; });
function shiftEnter(){}

/* =========================== HEAT (Part 3): habit level x group of adults =========================== */
// HEAT (from Python): groupings[g] = {name, cols}, cats[c] = {name, rows, years}, v[c][g][year] = rows x cols percents
const qsvg = d3.select("#heatSvg");
const Q = {W:900, l:230, t:52, rowH:64, pad:3};
// orange-red ramp; a tight 10-50% domain makes differences visible
const heatColor = d3.scaleSequential(d3.interpolateRgbBasis(["#fff5eb","#fdbe85","#f0692b","#b8360a","#5e1702"])).domain([10, 50]).clamp(true);
qsvg.append("defs").html('<pattern id="nodataHeat" patternUnits="userSpaceOnUse" width="8" height="8" patternTransform="rotate(45)"><rect width="8" height="8" fill="#f4f4f4"/><line x1="0" y1="0" x2="0" y2="8" stroke="#e0e0e0" stroke-width="2"/></pattern>');
const gHead = qsvg.append("g"), gRowLab = qsvg.append("g"), gCells = qsvg.append("g");
let heatCat = "act", heatGrp = "inc", heatYear = HEAT.cats.act.years[HEAT.cats.act.years.length - 1];
d3.select("#heatCat").selectAll("option").data(Object.keys(HEAT.cats)).join("option").attr("value", d => d).text(d => HEAT.cats[d].name);
d3.select("#heatGrp").selectAll("option").data(Object.keys(HEAT.groupings)).join("option").attr("value", d => d).text(d => HEAT.groupings[d].name);
(function(){   // color legend
  const lg = d3.select("#heatLegend"); lg.append("span").text("Share of the group:");
  const s = lg.append("svg").attr("width", 230).attr("height", 24);
  d3.range(40).forEach(i => s.append("rect").attr("x", i*5.5).attr("width", 5.5).attr("height", 12).attr("fill", heatColor(10 + i)));
  [10,20,30,40,50].forEach(v => s.append("text").attr("x", (v - 10) * 5.5).attr("y", 23).attr("font-size",10).attr("fill","#555").attr("text-anchor", v === 10 ? "start" : v === 50 ? "end" : "middle").text(v === 10 ? "≤10%" : v === 50 ? "≥50%" : v + "%"));
  lg.append("span").html('<svg width="14" height="12" style="vertical-align:-2px;margin-right:4px"><rect width="14" height="12" fill="url(#nodataHeat)" stroke="#ccc"/></svg>No data');
})();
function heatYears(){ return HEAT.cats[heatCat].years; }
function drawHeat(dur){
  const cat = HEAT.cats[heatCat], grp = HEAT.groupings[heatGrp], grid = HEAT.v[heatCat][heatGrp][heatYear];
  const nC = grp.cols.length, colW = (Q.W - Q.l - 6) / nC, H = Q.t + cat.rows.length * Q.rowH + 6;
  qsvg.attr("viewBox", `0 0 ${Q.W} ${H}`);
  d3.select("#heatTitle").text(`${cat.name}, by ${grp.name.toLowerCase()}`);
  d3.select("#heatSub").text(`U.S. adults, ${heatYear}. ` + (cat.sums100 ? "Each column adds up to 100%." : "Each cell is the share of the group with this habit."));
  const ys = heatYears(), idx = ys.indexOf(heatYear);
  d3.select("#heatYear").attr("max", ys.length - 1).property("value", idx); d3.select("#heatYearOut").text(heatYear);
  // column headers (labels may hold "|" for a line break); income columns keep the story's income colors
  gHead.selectAll("text").data(grp.cols, (d,i) => heatGrp + i).join("text").attr("text-anchor","middle").attr("font-size",12.5).attr("font-weight",700)
    .attr("x", (d,i) => Q.l + i*colW + colW/2).attr("fill", (d,i) => heatGrp === "inc" ? GC[i] : "#333")
    .each(function(d){ const parts = d.split("|"), el = d3.select(this).text(null);
      parts.forEach((t,k) => el.append("tspan").attr("x", el.attr("x")).attr("y", Q.t - 10 - (parts.length - 1 - k) * 14).text(t)); });
  gRowLab.selectAll("text").data(cat.rows, d => heatCat + d).join("text").attr("x", Q.l - 12).attr("y", (d,r) => Q.t + r*Q.rowH + Q.rowH/2 + 4)
    .attr("text-anchor","end").attr("font-size",13).attr("font-weight",600).attr("fill","#222").text(d => d);
  const cells = [];
  cat.rows.forEach((rn, r) => grp.cols.forEach((cn, c) => cells.push({r, c, rn, cn, v: grid[r][c]})));
  const g = gCells.selectAll("g.cell").data(cells, d => `${heatCat}-${heatGrp}-${d.r}-${d.c}`).join(en => {
      const e = en.append("g").attr("class","cell");
      e.append("rect").attr("fill","#fff"); e.append("text").attr("text-anchor","middle").attr("font-size",14).attr("font-weight",700); return e; })
    .attr("transform", d => `translate(${Q.l + d.c*colW},${Q.t + d.r*Q.rowH})`);
  g.select("rect").attr("x", Q.pad/2).attr("y", Q.pad/2).attr("width", colW - Q.pad).attr("height", Q.rowH - Q.pad)
    .each(function(d){ const el = d3.select(this);
      if (d.v == null) el.interrupt().attr("fill","url(#nodataHeat)");
      else { if (String(el.attr("fill")).startsWith("url")) el.attr("fill","#fff"); el.transition().duration(dur).attr("fill", heatColor(d.v)); } });
  g.select("text").attr("x", colW/2).attr("y", Q.rowH/2 + 5).text(d => d.v == null ? "" : Math.round(d.v) + "%").attr("fill", d => d.v != null && d.v > 32 ? "#fff" : "#222");
  g.on("mouseenter", (e,d) => showTip(`<b>${d.cn.replace("|"," ")}, ${heatYear}</b><br>${cat.name}<br>${d.rn}: <b>${d.v == null ? "no data" : d.v.toFixed(1) + "%"}</b>`, e))
   .on("mousemove", moveTip).on("mouseleave", hideTip);
}
function playHeat(){
  clearTimers();
  const ys = heatYears(); heatYear = ys[0]; drawHeat(200);
  d3.select("#heatReplay").text("Playing…").property("disabled", true);
  ys.slice(1).forEach((y,i) => later(() => { heatYear = y; drawHeat(300); }, (i + 1) * HOLD * 2));
  later(finishHeat, ys.length * HOLD * 2);
}
function finishHeat(){ d3.select("#heatReplay").text("↻ Replay").property("disabled", false); }
function heatEnter(){ later(playHeat, 500); }
function lastYear(){ const ys = heatYears(); return ys[ys.length - 1]; }
d3.select("#heatYear").on("input", function(){ clearTimers(); finishHeat(); heatYear = heatYears()[+this.value]; drawHeat(300); });
d3.select("#heatCat").on("change", function(){ clearTimers(); finishHeat(); heatCat = this.value; if (!heatYears().includes(heatYear)) heatYear = lastYear(); drawHeat(300); });
d3.select("#heatGrp").on("change", function(){ clearTimers(); finishHeat(); heatGrp = this.value; drawHeat(300); });
d3.select("#heatReplay").on("click", () => playHeat());
drawHeat(0);

/* =========================== SCROLL =========================== */
let current = null;
function activate(el){
  const sec = el.dataset.sec, step = +el.dataset.step, key = sec + step;
  if (key === current) return; current = key;
  document.querySelectorAll(".step").forEach(s => s.classList.toggle("active", s === el));
  const trendOn = sec === "trend", heatOn = sec === "bars", whyOn = sec === "why", shiftOn = sec === "shift";
  d3.select("#pTrend").classed("on", trendOn); d3.select("#pHeat").classed("on", heatOn);
  d3.select("#pWhy").classed("on", whyOn); d3.select("#pShift").classed("on", shiftOn);
  d3.select("#pMap").classed("on", !trendOn && !heatOn && !whyOn && !shiftOn);
  hideTip();
  clearTimers(); finishHeat(); d3.select("#mapReplay").text("\u21bb Replay").property("disabled", false);
  if (trendOn) trendEnter(); else if (heatOn) heatEnter(); else if (whyOn) whyEnter(); else if (shiftOn) shiftEnter(); else mapEnter(sec);
}
// Pick the step whose middle is closest to the middle of the window.
// (A scroll listener works everywhere, including inside embedded viewers.)
const stepEls = Array.from(document.querySelectorAll(".step"));
function onScroll(){
  const mid = window.innerHeight / 2;
  // wait until the story section has scrolled into view, so the entrance animation is seen
  if (stepEls[0].getBoundingClientRect().top > window.innerHeight * 0.75) return;
  let best = stepEls[0], bestD = Infinity;
  stepEls.forEach(el => { const r = el.getBoundingClientRect(); const d = Math.abs((r.top + r.bottom) / 2 - mid); if (d < bestD){ bestD = d; best = el; } });
  try { activate(best); } catch (err) { showError(err); }
}
let ticking = false;
window.addEventListener("scroll", () => { if (!ticking){ ticking = true; requestAnimationFrame(() => { ticking = false; onScroll(); }); } }, {passive:true});
window.addEventListener("resize", onScroll);
onScroll();
// expose for testing
window.__story = {activate, state: () => ({current, picked, mapYear, mapMode, selState, heatYear})};
})();
