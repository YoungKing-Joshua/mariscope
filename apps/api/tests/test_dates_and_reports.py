import pytest
from fastapi import HTTPException
import gfw, reports

def test_valid_range_passes():
    gfw.check("2026-09-12", "2026-12-11")

@pytest.mark.parametrize("s,e", [("2026-13-01", "2026-12-01"), ("2026-12-11", "2026-09-12"), ("2024-01-01", "2026-12-11"), ("abc", "2026-01-01")])
def test_bad_ranges_rejected(s, e):
    with pytest.raises(HTTPException) as x:
        gfw.check(s, e)
    assert x.value.status_code == 400

def test_previous_period_has_equal_length_and_no_overlap():
    ps, pe = reports.previous("2026-09-12", "2026-12-11")
    assert (ps, pe) == ("2026-06-13", "2026-09-11")

def test_previous_single_day():
    assert reports.previous("2026-12-11", "2026-12-11") == ("2026-12-10", "2026-12-10")

def test_rows_change_is_blank_when_previous_is_zero():
    base = {"fishing_hours": 10, "fishing_hours_by_gear": {}, "vessels_with_fishing_events": 1, "port_visits": 0, "offshore_anchorage_visits": 0,
            "flags": {"gap": 0, "loitering": 0, "encounter": 0, "edge": 0}, "unmatched_radar_detections": 0, "matched_radar_detections": 0}
    prev = {**base, "fishing_hours": 0}
    rows = dict((m, c) for m, a, b, c in reports.rows(base, prev))
    assert rows["Apparent fishing hours"] == ""
    assert dict((m, c) for m, a, b, c in reports.rows(base, {**base, "fishing_hours": 5}))["Apparent fishing hours"] == "+100%"

def test_csv_states_credit_and_limits():
    cur = {"period": ["a", "b"], **{k: 0 for k in ("fishing_hours", "vessels_with_fishing_events", "port_visits", "offshore_anchorage_visits", "unmatched_radar_detections", "matched_radar_detections")},
           "fishing_hours_by_gear": {}, "flags": {"gap": 0, "loitering": 0, "encounter": 0, "edge": 0}}
    out = reports.to_csv(cur, cur)
    assert "Global Fishing Watch" in out and "AIS misses most canoes" in out and "never accusations" in out
