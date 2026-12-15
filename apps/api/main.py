"""MARISCOPE API: proxies and caches Global Fishing Watch. The token never leaves the server."""
import datetime as dt
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import gfw
from gfw import B, EEZ, DS, cached, check, ok, request, events, hours

app = FastAPI(title="MARISCOPE API")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"], allow_methods=["GET"])

@app.get("/api/meta")
def meta():
    return {"data_end": gfw.data_end(), "lag_note": "GFW data lags ~72 hours; recent activity, not live tracking.",
            "credit": "Powered by Global Fishing Watch."}

def report(group_hi, start, end):
    p = {"spatial-resolution": "HIGH" if group_hi else "LOW", "temporal-resolution": "ENTIRE" if group_hi else "MONTHLY",
         "group-by": "GEARTYPE", "datasets[0]": DS["effort"], "date-range": f"{start},{end}", "format": "JSON"}
    if not group_hi:
        p["spatial-aggregation"] = "true"
    d = ok(request("POST", "/4wings/report", params=p, json={"region": {"dataset": EEZ["dataset"], "id": int(EEZ["id"])}}))
    entries = d.get("entries") or [{}]
    return next(iter(entries[0].values()), [])

def effort_cells(start, end):
    return cached(("effort", start, end), lambda: [{"lat": x["lat"], "lon": x["lon"], "gear": x["geartype"], "hours": round(x["hours"], 2)} for x in report(True, start, end)])

@app.get("/api/effort")
def effort(start: str, end: str):
    """Apparent fishing hours per 0.01 deg cell and gear. Real GFW data."""
    check(start, end)
    return {"cells": effort_cells(start, end)}

@app.get("/api/effort/monthly")
def effort_monthly(start: str, end: str):
    check(start, end)
    return {"rows": cached(("monthly", start, end), lambda: [{"month": x["date"], "gear": x["geartype"], "hours": round(x["hours"], 1)} for x in report(False, start, end)])}

@app.get("/api/vessels")
def vessels(start: str, end: str):
    """Vessels seen in fishing events: last event position per vessel (not live)."""
    check(start, end)
    def go():
        ev = events("fishing", start, end)
        by = {}
        for e in ev:
            v = e["vessel"]
            cur = by.get(v["id"])
            if not cur:
                cur = by[v["id"]] = {"id": v["id"], "name": v.get("name") or "Unnamed", "flag": v.get("flag"), "type": v.get("type"),
                                     "ssvid": v.get("ssvid"), "events": 0, "hours": 0.0, "last": ""}
            cur["events"] += 1
            cur["hours"] += hours(e)
            if e["end"] > cur["last"]:
                cur.update(last=e["end"], lat=e["position"]["lat"], lon=e["position"]["lon"],
                           shore_km=(e.get("distances") or {}).get("endDistanceFromShoreKm"))
        g = gfw.gear_of(by.keys())
        for v in by.values():
            v["hours"] = round(v["hours"], 1)
            v["gear"] = g.get(v["id"])
        return {"vessels": list(by.values()), "events_used": len(ev)}
    return cached(("vessels", start, end), go)

OFFSHORE = ("FIELD", "FPSO", "PLATFORM", "OFFSHORE")

def port_kind(name):
    n = (name or "").upper().strip()
    if not n or n == "GHANA" or any(w in n for w in OFFSHORE):
        return "offshore"
    return "port"

@app.get("/api/ports")
def ports(start: str, end: str):
    """Anchorages seen in port-visit events. Generic or oil-field names are marked offshore, not ports."""
    check(start, end)
    def go():
        p = {}
        for e in events("ports", start, end):
            pv = e.get("port_visit") or {}
            a = pv.get("intermediateAnchorage") or pv.get("startAnchorage") or {}
            if not a.get("id"):
                continue
            nm = a.get("name") or a.get("topDestination") or ""
            kind = port_kind(nm)
            label = nm.title() if kind == "port" else ("Offshore anchorage" + (f" ({nm.title()})" if nm and nm.upper() != "GHANA" else ""))
            x = p.setdefault(a["id"], {"name": label, "kind": kind, "lat": a.get("lat"), "lon": a.get("lon"), "visits": 0})
            x["visits"] += 1
        return {"ports": [v for v in p.values() if v["lat"] is not None]}
    return cached(("ports", start, end), go)

@app.get("/api/flags")
def flags_ep(start: str, end: str):
    """Watch flags: indicators to review, never accusations."""
    check(start, end)
    import flags as fl
    def go():
        fs = fl.build(start, end, effort_cells(start, end), ports(start, end)["ports"])
        return {"flags": fs, "mpa_extent": {"lat": fl.MPA_BOX["lat"], "lon": fl.MPA_BOX["lon"]},
                "mpa_note": "Published extent only (bounding box). No official GIS polygon found; the legal boundary is not drawn.",
                "moving_together": "Not available: needs vessel tracks, which this token cannot read."}
    return cached(("flags", start, end), go)

@app.get("/api/habitat")
def habitat_ep(start: str, end: str):
    """SST and chlorophyll habitat indicators (NOAA ERDDAP) plus a fishing-effort comparison. Not fish locations."""
    check(start, end)
    import habitat as hb
    h = hb.habitat(start, end)
    return {**h, "comparison": hb.compare(h, effort_cells(start, end))}
