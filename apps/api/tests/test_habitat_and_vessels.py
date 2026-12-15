import habitat as hb, main, gfw

def test_open_water_mask():
    assert hb.inside_eez([3.5], [-1.0])[0]          # open sea
    assert not hb.inside_eez([7.0], [-1.0])[0]       # inland Ghana
    assert not hb.inside_eez([7.2], [0.0])[0]        # Lake Volta

def test_refine_keeps_only_open_water_pieces():
    coarse = {"cells": [{"lat": 5.0, "lon": -1.6, "sst": 27.0, "chl": 0.3}, {"lat": 3.5, "lon": -1.0, "sst": 28.0, "chl": None}], "sst": {}, "chl": {}}
    out = hb.refine(coarse)
    assert out["cell_deg"] == 0.05 and 0 < len(out["cells"]) <= 32
    assert all(hb.inside_eez([c["lat"]], [c["lon"]])[0] for c in out["cells"])
    assert any(c["lat"] == 3.525 for c in out["cells"]) or any(abs(c["lat"] - 3.5) < 0.2 for c in out["cells"])

def test_compare_percentages_sum_to_100():
    hab = {"cells": [{"lat": 3.4, "lon": -1.0, "sst": 27.5, "chl": 0.5}, {"lat": 3.6, "lon": -1.0, "sst": 28.5, "chl": 0.15}]}
    r = hb.compare(hab, [{"lat": 3.41, "lon": -1.01, "hours": 8.0, "gear": "t"}])
    for v in ("sst", "chl"):
        assert round(sum(b["area_pct"] for b in r[v])) == 100 and round(sum(b["effort_pct"] for b in r[v])) == 100

def test_port_kind():
    assert main.port_kind("TEMA") == "port"
    for n in ("GHANA", "JUBILEE FIELD", "TEN FIELD", "", None):
        assert main.port_kind(n) == "offshore"

def test_vessels_keep_last_position_and_distance_to_shore(monkeypatch):
    def e(i, end, lat, shore):
        return {"id": i, "start": end.replace("T12", "T00"), "end": end, "position": {"lat": lat, "lon": -1.0}, "distances": {"endDistanceFromShoreKm": shore},
                "vessel": {"id": "v1", "name": "TEST", "ssvid": "1", "flag": "GHA", "type": "fishing"}}
    evs = [e("a", "2026-10-02T12:00:00Z", 4.0, 55), e("b", "2026-11-02T12:00:00Z", 4.5, 12), e("c", "2026-10-20T12:00:00Z", 4.2, 30)]
    monkeypatch.setattr(gfw, "events", lambda *a, **k: evs)
    monkeypatch.setattr(main.gfw, "gear_of", lambda ids: {i: "trawlers" for i in ids})
    monkeypatch.setattr(main, "events", lambda *a, **k: evs)
    v = main.vessels("2026-09-12", "2026-12-11")["vessels"][0]
    assert v["events"] == 3 and v["lat"] == 4.5 and v["shore_km"] == 12 and v["gear"] == "trawlers"
    assert v["hours"] == 36.0
