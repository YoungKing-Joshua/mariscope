import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("GFW_API_TOKEN", "test-token-not-real")

import pytest

@pytest.fixture(autouse=True)
def isolated_cache(tmp_path, monkeypatch):
    """Tests never read or write the real .cache or in-memory results."""
    import gfw
    monkeypatch.setattr(gfw, "DISK", str(tmp_path))
    gfw._cache.clear()
    yield
    gfw._cache.clear()
