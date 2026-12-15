"""Habitat indicators from public NOAA CoastWatch ERDDAP (no login): sea-surface temperature and chlorophyll.
These are environmental indicators, NOT fish locations."""
import io, json, os, time, datetime as dt
import httpx, numpy as np, pandas as pd
from fastapi import HTTPException
from gfw import cached

E = "https://coastwatch.pfeg.noaa.gov/erddap/griddap"
SST, CHL = "jplMURSST41", "nesdisVHNchlaWeekly"   # MUR SST daily 0.01 deg (JPL); VIIRS chlorophyll weekly (NOAA NESDIS, near-real-time)
LAT, LON, CELL = (1.6, 6.4), (-3.8, 1.8), 0.2

def last_time(ds):
    def go():
        r = httpx.get(f"{E}/{ds}.csv?time%5B(last)%5D", timeout=60, follow_redirects=True)
        return r.text.strip().splitlines()[-1][:10]
    return cached(("last", ds), go, 3600)

def pull(url):
    last = None
    for i in range(3):  # NOAA's public server is sometimes slow or returns 5xx
        try:
            r = httpx.get(url, timeout=240, follow_redirects=True)
            if r.status_code == 200:
                return pd.read_csv(io.StringIO(r.text), skiprows=[1])
            last = r.status_code
        except httpx.HTTPError as e:
            last = type(e).__name__
        time.sleep(3 * (i + 1))
    raise HTTPException(502, f"NOAA ERDDAP unavailable ({last})")

def window(start, end, ds, min_days=0):
    last = last_time(ds)
    e = min(end, last)
    s = start
    if s > e or (dt.date.fromisoformat(e) - dt.date.fromisoformat(s)).days < min_days:
        s = (dt.date.fromisoformat(e) - dt.timedelta(days=max(min_days, 28))).isoformat()
    return s, e

def grid(df, col):
    df = df.dropna(subset=[col]).copy()
    df["lat"] = (df["latitude"] / CELL).round() * CELL
    df["lon"] = (df["longitude"] / CELL).round() * CELL
    g = df.groupby(["lat", "lon"])[col].mean().reset_index()
    return {(round(r.lat, 2), round(r.lon, 2)): float(getattr(r, col)) for r in g.itertuples()}

DISK = os.path.join(os.path.dirname(__file__), ".cache")

def habitat(start, end):
    f = os.path.join(DISK, f"habitat_{start}_{end}.json")
    def go():
        if os.path.exists(f):
            return json.load(open(f, encoding="utf8"))
        out = fetch(start, end)
        os.makedirs(DISK, exist_ok=True)
        json.dump(out, open(f, "w", encoding="utf8"))
        return out
    return cached(("habitat", start, end), go, 3600)

def fetch(start, end):
    def go():
        s1, e1 = window(start, end, SST)
        s2, e2 = window(start, end, CHL, 7)
        sst = pull(f"{E}/{SST}.csv?analysed_sst%5B({s1}T09:00:00Z):10:({e1}T09:00:00Z)%5D%5B({LAT[0]}):10:({LAT[1]})%5D%5B({LON[0]}):10:({LON[1]})%5D")
        chl = pull(f"{E}/{CHL}.csv?chlor_a%5B({s2}T00:00:00Z):1:({e2}T23:59:59Z)%5D%5B(0.0)%5D%5B({LAT[1]}):4:({LAT[0]})%5D%5B({LON[0]}):4:({LON[1]})%5D")
        a, b = grid(sst, "analysed_sst"), grid(chl, "chlor_a")
        cells = []
        for k in sorted(set(a) | set(b)):
            cells.append({"lat": k[0], "lon": k[1], "sst": round(a[k], 2) if k in a else None, "chl": round(b[k], 3) if k in b else None})
        return {"cells": cells, "cell_deg": CELL,
                "sst": {"dataset": SST, "source": "NASA JPL MUR SST via NOAA CoastWatch ERDDAP", "period": [s1, e1], "unit": "°C"},
                "chl": {"dataset": CHL, "source": "NOAA NESDIS VIIRS chlorophyll-a (near-real-time) via CoastWatch ERDDAP", "period": [s2, e2], "unit": "mg m⁻³",
                        "note": "Clouds leave gaps; weekly composites."},
                "caveat": "Habitat indicators (temperature, chlorophyll). They do NOT show where fish are."}
    return go()

def compare(hab, cells):
    """Share of fishing effort vs share of sea area per SST / chlorophyll bin (0.2 deg cells)."""
    eff = {}
    for c in cells:
        k = (round(round(c["lat"] / CELL) * CELL, 2), round(round(c["lon"] / CELL) * CELL, 2))
        eff[k] = eff.get(k, 0) + c["hours"]
    out = {}
    for var, edges, labels in (("sst", [0, 25, 26, 27, 28, 29, 99], ["<25", "25-26", "26-27", "27-28", "28-29", "29+"]),
                               ("chl", [0, 0.1, 0.2, 0.4, 0.8, 99], ["<0.1", "0.1-0.2", "0.2-0.4", "0.4-0.8", "0.8+"])):
        area, hrs = np.zeros(len(labels)), np.zeros(len(labels))
        for h in hab["cells"]:
            v = h[var]
            if v is None:
                continue
            i = int(np.searchsorted(edges, v, side="right") - 1)
            area[i] += 1
            hrs[i] += eff.get((h["lat"], h["lon"]), 0)
        ta, th = area.sum() or 1, hrs.sum() or 1
        out[var] = [{"bin": labels[i], "area_pct": round(100 * area[i] / ta, 1), "effort_pct": round(100 * hrs[i] / th, 1)} for i in range(len(labels))]
    return out
