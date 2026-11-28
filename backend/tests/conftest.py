import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import create_app

from .fakes import FakeLLM


@pytest.fixture
def fake_llm():
    return FakeLLM()


@pytest.fixture
def client(fake_llm, monkeypatch):
    monkeypatch.setenv("HR_ACCESS_CODE", "")
    get_settings.cache_clear()
    app = create_app()
    with TestClient(app) as c:
        app.state.llm = fake_llm
        yield c
    get_settings.cache_clear()
