import re
import flags, gfw

START, END = "2026-09-12", "2026-12-11"

def ev(kind, vtype="fishing", start="2026-10-01T00:00:00Z", end="2026-10-05T00:00:00Z", **extra):
    e = {"id": f"{kind}{start}{vtype}", "start": start, "end": end, "type": kind, "position": {"lat": 4.0, "lon": -1.0},
         "distances": {"startDistanceFromShoreKm": 80}, "vessel": {"id": "v1", "name": "TEST ONE", "ssvid": "1", "flag": "GHA", "type": vtype}}
    e.update(extra)
    return e

def test_clip_hours_clips_to_window():
    old = ev("loitering", start="2018-01-01T00:00:00Z", end="2026-12-31T00:00:00Z")
    assert flags.clip_hours(old, START, END) == pytest.approx(((__import__("datetime").date(2026, 12, 11) - __import__("datetime").date(2026, 9, 12)).days + 1) * 24, abs=1)
    assert flags.clip_hours(ev("loitering", start="2020-01-01T00:00:00Z", end="2020-01-02T00:00:00Z"), START, END) == 0

import pytest

def test_edge_distance_zero_on_a_maritime_limit_and_large_in_the_middle():
    x1, y1, x2, y2 = flags.edge_segments()[0]
    assert flags.edge_km((y1 + y2) / 2, (x1 + x2) / 2) < 1
    assert flags.edge_km(3.2, -1.0) > 20

def test_build_rules(monkeypatch):
    data = {
        "gaps": [ev("gap", gap={"durationHours": "100", "intentionalDisabling": True, "offPosition": {"lat": 4.1, "lon": -1.1}}),
                 ev("gap", vtype="gear", gap={"durationHours": "100"}),                       # buoy record: ignored
                 ev("gap", start="2026-10-02T00:00:00Z", gap={"durationHours": "5"}),          # too short: ignored
                 ev("gap", start="2026-10-03T00:00:00Z", gap={"durationHours": "20000"})],     # implausibly long: ignored
        "loitering": [ev("loitering", loitering={"averageSpeedKnots": 1.0}),
                      ev("loitering", vtype="other_non_fishing", loitering={"averageSpeedKnots": 1.0}),  # not a moving type
                      ev("loitering", start="2026-10-10T00:00:00Z", end="2026-10-10T05:00:00Z", loitering={"averageSpeedKnots": 1.0}),  # < 24 h
                      ev("loitering", start="2026-10-20T00:00:00Z", end="2026-10-25T00:00:00Z", loitering={"averageSpeedKnots": 0.0})],  # static platform
        "encounters": [ev("encounter", encounter={"vessel": {"name": "OTHER", "type": "carrier"}}, id="abc.1") | {"id": "abc.1"},
                       ev("encounter", encounter={"vessel": {"name": "TEST ONE", "type": "fishing"}}) | {"id": "abc.2"}],
    }
    monkeypatch.setattr(gfw, "events", lambda kind, s, e, **k: data[kind])
    cells = [{"lat": 4.7, "lon": -2.0, "gear": "trawlers", "hours": 12.0}]  # inside the MPA extent box
    ports = [{"name": "Tema", "kind": "port", "lat": 5.6, "lon": 0.0, "visits": 10}]
    out = flags.build(START, END, cells, ports)
    kinds = [f["kind"] for f in out]
    assert kinds.count("gap") == 1 and kinds.count("loitering") == 1
    assert kinds.count("encounter") == 1            # the two records are one meeting
    assert "mpa" in kinds and "port" in kinds

def test_wording_is_never_accusatory(monkeypatch):
    data = {"gaps": [ev("gap", gap={"durationHours": "100", "intentionalDisabling": True})],
            "loitering": [ev("loitering", loitering={"averageSpeedKnots": 1.0})], "encounters": [ev("encounter", encounter={"vessel": {}}) | {"id": "z.1"}]}
    monkeypatch.setattr(gfw, "events", lambda kind, s, e, **k: data[kind])
    out = flags.build(START, END, [{"lat": 4.7, "lon": -2.0, "gear": "t", "hours": 50}], [])
    text = " ".join(f["title"] + " " + f["detail"] for f in out).lower()
    for bad in ("illegal", "violat", "suspicious", "guilty", "poach", "crime", "smuggl", "iuu"):
        assert bad not in text
    assert all("review" in f["detail"].lower() or f["kind"] in ("port",) for f in out)

def test_mpa_box_is_the_published_extent():
    la, lo = flags.MPA_BOX["lat"], flags.MPA_BOX["lon"]
    assert la[0] == pytest.approx(4.6386, abs=1e-3) and la[1] == pytest.approx(4.8567, abs=1e-3)
    assert lo[0] == pytest.approx(-2.3134, abs=1e-3) and lo[1] == pytest.approx(-1.7970, abs=1e-3)
