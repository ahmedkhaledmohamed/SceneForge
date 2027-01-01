"""Project Templates — save/load round-trip, create from template, built-ins."""

import json

from fastapi.testclient import TestClient

from sceneforge.server import create_app
from sceneforge.server.api import BUILTIN_TEMPLATES

PROF = "test-brand"


def make_client(tmp_path):
    client = TestClient(create_app(tmp_path))
    r = client.post("/api/auth/signup", json={
        "email": "test@sceneforge.dev",
        "password": "test-password-123",
        "name": "Test User",
    })
    client.headers["Authorization"] = f"Bearer {r.json()['token']}"
    return client


def create_profile(client, name="Test Brand"):
    resp = client.post("/api/profiles", json={"name": name})
    assert resp.status_code == 201, resp.text
    return resp.json()["slug"]


def create_project(client, prof=PROF, name="Looks", concept="outfit posts"):
    resp = client.post(f"/api/profiles/{prof}/projects", json={
        "name": name, "concept": concept, "anchor": "soft light",
        "image_model": "fake-image", "video_model": "fake-video",
    })
    assert resp.status_code == 201, resp.text
    return resp.json()["slug"]


def test_builtin_templates_listed(tmp_path):
    """GET /templates returns creative and advertising built-ins."""
    client = make_client(tmp_path)
    prof = create_profile(client)
    resp = client.get(f"/api/profiles/{prof}/templates")
    assert resp.status_code == 200
    templates = resp.json()
    builtins = [t for t in templates if t["builtin"]]
    assert len(builtins) == 6
    names = {t["slug"] for t in builtins}
    assert names == {"product-lookbook", "day-in-the-life", "character-series",
                     "studio-ad-product", "studio-ad-local-business", "studio-ad-service"}
    assert {t["slug"] for t in builtins if t["category"] == "advertising"} == {
        "studio-ad-product", "studio-ad-local-business", "studio-ad-service"}
    for t in builtins:
        assert t["scenes"] > 0


def test_save_and_load_template_round_trip(tmp_path):
    """Save a project as template, verify it appears in the list."""
    client = make_client(tmp_path)
    prof = create_profile(client)
    slug = create_project(client, prof)

    # add some scenes
    for desc in ["hero shot", "detail close-up", "flat lay"]:
        r = client.post(f"/api/profiles/{prof}/projects/{slug}/scenes",
                        json={"description": desc})
        assert r.status_code == 201

    # save as template
    resp = client.post(
        f"/api/profiles/{prof}/projects/{slug}/save-as-template",
        json={"name": "My Lookbook"},
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["name"] == "My Lookbook"
    assert data["scenes"] == 3
    tpl_slug = data["slug"]

    # verify it shows in list
    templates = client.get(f"/api/profiles/{prof}/templates").json()
    user_templates = [t for t in templates if not t["builtin"]]
    assert len(user_templates) == 1
    assert user_templates[0]["slug"] == tpl_slug
    assert user_templates[0]["scenes"] == 3

    # verify the JSON file on disk has the right structure
    tpl_path = tmp_path / prof / "templates" / f"{tpl_slug}.json"
    assert tpl_path.is_file()
    tpl = json.loads(tpl_path.read_text())
    assert tpl["name"] == "My Lookbook"
    assert tpl["concept"] == "outfit posts"
    assert len(tpl["scenes"]) == 3
    # no generated media in template
    for scene in tpl["scenes"]:
        assert "images" not in scene
        assert "refs" not in scene
        assert "clips" not in scene


def test_create_project_from_builtin_template(tmp_path):
    """Create a project from a built-in template."""
    client = make_client(tmp_path)
    prof = create_profile(client)

    resp = client.post(f"/api/profiles/{prof}/projects/from-template", json={
        "template": "character-series",
        "name": "My Character Post",
    })
    assert resp.status_code == 201
    project = resp.json()
    assert project["name"] == "My Character Post"
    expected_scenes = len(BUILTIN_TEMPLATES["character-series"]["scenes"])
    assert len(project["scenes"]) == expected_scenes
    # scenes should have descriptions from the template
    assert "Portrait" in project["scenes"][0]["description"]


def test_create_project_from_saved_template(tmp_path):
    """Save as template, then create a new project from it."""
    client = make_client(tmp_path)
    prof = create_profile(client)
    slug = create_project(client, prof, name="Original")

    client.post(f"/api/profiles/{prof}/projects/{slug}/scenes",
                json={"description": "scene one", "pose": "standing"})
    client.post(f"/api/profiles/{prof}/projects/{slug}/scenes",
                json={"description": "scene two"})

    # save as template
    save_resp = client.post(
        f"/api/profiles/{prof}/projects/{slug}/save-as-template",
        json={"name": "Saved Template"},
    )
    assert save_resp.status_code == 201
    tpl_slug = save_resp.json()["slug"]

    # create from it
    resp = client.post(f"/api/profiles/{prof}/projects/from-template", json={
        "template": tpl_slug,
        "name": "From Saved",
    })
    assert resp.status_code == 201
    project = resp.json()
    assert project["name"] == "From Saved"
    assert len(project["scenes"]) == 2
    assert project["scenes"][0]["description"] == "scene one"
    assert project["scenes"][0]["pose"] == "standing"


def test_delete_template(tmp_path):
    """Delete a saved template."""
    client = make_client(tmp_path)
    prof = create_profile(client)
    slug = create_project(client, prof)

    client.post(f"/api/profiles/{prof}/projects/{slug}/scenes",
                json={"description": "test scene"})
    save_resp = client.post(
        f"/api/profiles/{prof}/projects/{slug}/save-as-template",
        json={"name": "Temp Template"},
    )
    tpl_slug = save_resp.json()["slug"]

    # delete it
    resp = client.delete(f"/api/profiles/{prof}/templates/{tpl_slug}")
    assert resp.status_code == 200
    assert resp.json()["deleted"] == tpl_slug

    # verify gone from list
    templates = client.get(f"/api/profiles/{prof}/templates").json()
    user_templates = [t for t in templates if not t["builtin"]]
    assert len(user_templates) == 0


def test_cannot_delete_builtin_template(tmp_path):
    """Built-in templates cannot be deleted."""
    client = make_client(tmp_path)
    prof = create_profile(client)
    resp = client.delete(f"/api/profiles/{prof}/templates/product-lookbook")
    assert resp.status_code == 400
    assert "built-in" in resp.json()["error"]["message"].lower()


def test_cannot_overwrite_builtin_template(tmp_path):
    """Saving a template with a built-in name is rejected."""
    client = make_client(tmp_path)
    prof = create_profile(client)
    slug = create_project(client, prof)
    client.post(f"/api/profiles/{prof}/projects/{slug}/scenes",
                json={"description": "test"})
    resp = client.post(
        f"/api/profiles/{prof}/projects/{slug}/save-as-template",
        json={"name": "Product lookbook"},
    )
    assert resp.status_code == 400
    assert "built-in" in resp.json()["error"]["message"].lower()


def test_create_from_nonexistent_template(tmp_path):
    """Creating from a template that doesn't exist returns 404."""
    client = make_client(tmp_path)
    prof = create_profile(client)
    resp = client.post(f"/api/profiles/{prof}/projects/from-template", json={
        "template": "does-not-exist",
        "name": "Test",
    })
    assert resp.status_code == 404


def test_save_template_requires_name(tmp_path):
    """Saving a template without a name is rejected."""
    client = make_client(tmp_path)
    prof = create_profile(client)
    slug = create_project(client, prof)
    resp = client.post(
        f"/api/profiles/{prof}/projects/{slug}/save-as-template",
        json={"name": ""},
    )
    assert resp.status_code == 400


def test_advertising_starters_remain_editable_and_zero_spend(tmp_path):
    client = make_client(tmp_path)
    prof = create_profile(client)
    client.patch(f"/api/profiles/{prof}", json={
        "anchor": "QA brand visual anchor", "image_model": "fake-image", "video_model": "fake-video",
        "direction": {"text": "QA approved brand only", "details": {"audience": "QA audience"}},
    }).raise_for_status()
    for key in ("studio-ad-product", "studio-ad-local-business", "studio-ad-service"):
        result = client.post(f"/api/profiles/{prof}/projects/from-template", json={
            "template": key, "name": key, "concept": "My opening, movement and closing script",
        })
        assert result.status_code == 201, result.text
        project = result.json()
        assert project["concept"] == "My opening, movement and closing script"
        assert project["style"]["anchor"] == "QA brand visual anchor"
        assert project["profile_direction"]["text"] == "QA approved brand only"
        assert project["settings"]["image_model"] == "fake-image"
        assert project["settings"]["video_model"] == "fake-video"
        assert project["settings"]["aspect"] == "9:16"
        assert len(project["scenes"]) == 3
        assert not project["clips"] and not project["sequence"] and project["job"] is None
        assert project["spent_usd"] == 0
        assert all(not scene["images"] and not scene["clips"] for scene in project["scenes"])
        base = f"/api/profiles/{prof}/projects/{project['slug']}"
        client.patch(base + "/scenes/" + project["scenes"][0]["id"],
                     json={"description": "My independently directed opening frame"}).raise_for_status()
        client.post(base + "/scenes", json={"description": "My independent extra shot"}).raise_for_status()
        edited = client.get(base).json()
        assert edited["scenes"][0]["description"] == "My independently directed opening frame"
        assert len(edited["scenes"]) == 4
        assert edited["spent_usd"] == 0

    # Manual projects remain blank when the user chooses to build their own shots.
    manual = client.post(f"/api/profiles/{prof}/projects", json={
        "name": "Manual script", "concept": "My free-form script", "first_scene": False,
    }).json()
    assert manual["concept"] == "My free-form script" and not manual["scenes"]
    assert client.get(f"/api/profiles/{prof}/cost-history").json()["total_usd"] == 0


def test_template_brief_validation_does_not_create_project(tmp_path):
    client = make_client(tmp_path)
    prof = create_profile(client)
    for invalid in ({"not": "a script"}, "x" * 4001):
        result = client.post(f"/api/profiles/{prof}/projects/from-template", json={
            "template": "studio-ad-product", "name": "Invalid brief", "concept": invalid,
        })
        assert result.status_code == 400
    assert client.get(f"/api/profiles/{prof}/projects").json() == []
