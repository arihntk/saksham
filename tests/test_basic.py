"""Basic tests for Saksham backend."""

import pytest
from fastapi.testclient import TestClient

from saksham.config import settings
from saksham.main import app


@pytest.fixture
def client():
    return TestClient(app)


def test_health(client):
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert "supported_languages" in data


def test_languages(client):
    response = client.get("/languages")
    assert response.status_code == 200
    assert "hi" in response.json()


def test_settings_paths():
    settings.ensure_dirs()
    assert settings.uploads_dir.exists()
    assert settings.outputs_dir.exists()
