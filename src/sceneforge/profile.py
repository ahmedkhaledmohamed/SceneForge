"""Profiles: global, cross-project context.

A profile is a brand/workspace — its characters (recurring subjects with
identity refs), style defaults, and seed assets are available in every
project created under it:

    $SCENEFORGE_HOME (~/SceneForge)/
    └── <profile-slug>/
        ├── profile.json
        ├── refs/characters/pchar-1/ , refs/style/
        ├── seeds/
        ├── brainstorms/
        └── projects/<project-slug>/   (standard project dirs)

Profile characters use pchar-* ids; project scenes may reference them
directly. Style and defaults are COPIED into new projects (styles
diverge per post); only characters resolve live, because identity refs
keep improving and must propagate everywhere.
"""

import hashlib
import json
import os
import secrets
import stat
from dataclasses import asdict, dataclass, field
from pathlib import Path
from tempfile import NamedTemporaryFile

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from .context import Direction

from .project import Character, Project, now_iso

PROFILE_SCHEMA_VERSION = 4  # Older saves discard the shared visual memory library.

PROFILE_FILE = "profile.json"


def home_dir() -> Path:
    return Path(os.environ.get("SCENEFORGE_HOME", Path.home() / "SceneForge"))


@dataclass
class Seed:
    id: str
    kind: str  # image | clip | note
    file: str | None = None
    text: str | None = None
    tags: list[str] = field(default_factory=list)
    created_at: str = field(default_factory=now_iso)


def _library_id(prefix, items):
    candidate = f"{prefix}-{len(items) + 1}"
    if any(item.id == candidate for item in items):
        return f"{prefix}-{secrets.token_hex(8)}"
    return candidate


@dataclass
class Asset:
    id: str
    file: str
    tags: list[str] = field(default_factory=list)
    label: str = ""
    role: str = "garment"  # garment | style | background | prop | other
    url: str = ""
    created_at: str = field(default_factory=now_iso)
    projects_used: list[str] = field(default_factory=list)


@dataclass
class SavedPrompt:
    id: str
    text: str
    tags: list[str] = field(default_factory=list)
    model: str = ""
    created_at: str = field(default_factory=now_iso)
    times_used: int = 0


@dataclass
class ProfileStyle:
    anchor: str = ""
    mood: str = ""
    palette: str = ""
    lighting: str = ""
    suffix: str = ""
    reference_image: str | None = None


@dataclass
class ProfileDefaults:
    image_model: str = "muse-image-2"
    final_image_model: str = "nano-banana-3"
    video_model: str = "wan-3.0"
    aspect: str = "9:16"
    image_options: int = 2


@dataclass
class ProfileKeys:
    together: str = ""
    openrouter: str = ""
    runpod_api: str = ""
    runpod_endpoint: str = ""


def _hash_password(password: str, salt: str) -> str:
    return hashlib.pbkdf2_hmac(
        "sha256", password.encode(), salt.encode(), 100_000
    ).hex()


@dataclass
class Profile:
    name: str
    style: ProfileStyle = field(default_factory=ProfileStyle)
    defaults: ProfileDefaults = field(default_factory=ProfileDefaults)
    characters: list[Character] = field(default_factory=list)
    seeds: list[Seed] = field(default_factory=list)
    saved_prompts: list[SavedPrompt] = field(default_factory=list)
    assets: list[Asset] = field(default_factory=list)
    keys: ProfileKeys = field(default_factory=ProfileKeys, repr=False)
    provider_revision: str = ""
    text_provider: str = "together"
    text_model: str = ""
    owner_id: str = ""
    shared_with: list[str] = field(default_factory=list)
    provider_users: list[str] = field(default_factory=list)
    password_hash: str = ""
    password_salt: str = ""
    schema_version: int = PROFILE_SCHEMA_VERSION
    visual_memory: list[dict] = field(default_factory=list)
    root: Path = field(default=Path("."), compare=False)
    direction: Direction = field(default_factory=Direction)
    next_character_number: int = 1
    budget_usd: float = 0.0
    deleted_spend_usd: float = 0.0

    @property
    def has_password(self) -> bool:
        return bool(self.password_hash)

    def set_password(self, password: str) -> None:
        self.password_salt = secrets.token_hex(16)
        self.password_hash = _hash_password(password, self.password_salt)

    def check_password(self, password: str) -> bool:
        if not self.password_hash:
            return True
        return _hash_password(password, self.password_salt) == self.password_hash

    @property
    def path(self) -> Path:
        return self.root / PROFILE_FILE

    @property
    def projects_dir(self) -> Path:
        return self.root / "projects"

    @property
    def seeds_dir(self) -> Path:
        return self.root / "seeds"

    @property
    def assets_dir(self) -> Path:
        return self.root / "assets"

    def character_refs_dir(self, character: Character) -> Path:
        return self.root / "refs" / "characters" / character.id

    def add_character(self, name: str, description: str = "",
                      main: bool = False) -> Character:
        number = self.next_character_number
        used = {item.id for item in self.characters}
        while f"pchar-{number}" in used or (self.root / "refs" / "characters" / f"pchar-{number}").exists():
            number += 1
        self.next_character_number = number + 1
        character = Character(id=f"pchar-{number}", name=name, description=description, main=main)
        if main:
            for other in self.characters:
                other.main = False
        if not self.characters:
            character.main = True
        self.characters.append(character)
        return character

    def find_character(self, character_id: str) -> Character:
        for character in self.characters:
            if character.id == character_id:
                return character
        valid = ", ".join(c.id for c in self.characters) or "(none)"
        raise KeyError(f"No profile character '{character_id}'. Characters: {valid}")

    @property
    def main_character(self) -> Character | None:
        for character in self.characters:
            if character.main:
                return character
        return self.characters[0] if self.characters else None

    def add_prompt(self, text: str, tags: list[str] | None = None,
                   model: str = "") -> SavedPrompt:
        prompt = SavedPrompt(
            id=_library_id("prompt", self.saved_prompts),
            text=text, tags=tags or [], model=model,
        )
        self.saved_prompts.append(prompt)
        return prompt

    def find_prompt(self, prompt_id: str) -> SavedPrompt:
        for prompt in self.saved_prompts:
            if prompt.id == prompt_id:
                return prompt
        valid = ", ".join(p.id for p in self.saved_prompts) or "(none)"
        raise KeyError(f"No prompt '{prompt_id}'. Prompts: {valid}")

    def add_asset(self, file: str, label: str = "", role: str = "garment",
                  tags: list[str] | None = None, url: str = "") -> Asset:
        asset = Asset(
            id=_library_id("asset", self.assets),
            file=file, label=label, role=role,
            tags=tags or [], url=url,
        )
        self.assets.append(asset)
        return asset

    def find_asset(self, asset_id: str) -> Asset:
        for asset in self.assets:
            if asset.id == asset_id:
                return asset
        valid = ", ".join(a.id for a in self.assets) or "(none)"
        raise KeyError(f"No asset '{asset_id}'. Assets: {valid}")

    def add_seed(self, kind: str, *, file: str | None = None,
                 text: str | None = None, tags: list[str] | None = None) -> Seed:
        seed = Seed(id=f"seed-{len(self.seeds) + 1}", kind=kind,
                    file=file, text=text, tags=tags or [])
        self.seeds.append(seed)
        return seed

    def save(self) -> None:
        data = asdict(self)
        data.pop("root")
        write_profile(self.root, data)

    @classmethod
    def load(cls, root: Path) -> "Profile":
        data = read_profile(root)
        # Older profiles allocated IDs by list length and can have gaps.
        numbers = [item["id"].removeprefix("pchar-") for item in data.get("characters", [])]
        next_number = max((int(n) for n in numbers if n.isdecimal()), default=0) + 1
        return cls(
            next_character_number=max(next_number, data.get("next_character_number", 1)),
            name=data["name"],
            visual_memory=data.get("visual_memory", []),
            budget_usd=data.get("budget_usd", 0.0),
            deleted_spend_usd=data.get("deleted_spend_usd", 0.0),
            direction=Direction(**data.get("direction", {})),
            style=ProfileStyle(**data.get("style", {})),
            defaults=ProfileDefaults(**data.get("defaults", {})),
            characters=[Character(**c) for c in data.get("characters", [])],
            seeds=[Seed(**s) for s in data.get("seeds", [])],
            saved_prompts=[SavedPrompt(**p) for p in data.get("saved_prompts", [])],
            assets=[Asset(**a) for a in data.get("assets", [])],
            keys=ProfileKeys(**data.get("keys", {})),
            provider_revision=data.get("provider_revision", ""),
            text_provider=data.get("text_provider", "together"),
            text_model=data.get("text_model", ""),
            owner_id=data.get("owner_id", ""),
            shared_with=data.get("shared_with", []),
            provider_users=data.get("provider_users", []),
            password_hash=data.get("password_hash", ""),
            password_salt=data.get("password_salt", ""),
            schema_version=PROFILE_SCHEMA_VERSION,
            root=root,
        )


CREDENTIAL_ENV = "SCENEFORGE_CREDENTIAL_KEY"
LOCAL_KEY = ".sceneforge-key"


def deployment_key() -> bytes:
    value = os.environ.get(CREDENTIAL_ENV, "")
    if len(value) != 64 or any(char not in "0123456789abcdefABCDEF" for char in value):
        raise RuntimeError(f"Set {CREDENTIAL_ENV} to a persistent 32-byte hex secret.")
    return bytes.fromhex(value)


def _local_key(home: Path, *, create: bool) -> bytes:
    path = home / LOCAL_KEY
    if create and not path.exists():
        # Losing a local key must not silently strand credentials under two keys.
        for profile in home.glob(f"*/{PROFILE_FILE}"):
            if (json.loads(profile.read_text()).get("encrypted_keys") or "").startswith("local:"):
                if not path.exists():
                    raise RuntimeError(f"Restore the missing {LOCAL_KEY} before saving provider keys.")
                break
        # Publish a complete key once, even when two profiles save concurrently.
        with NamedTemporaryFile(dir=home, delete=False) as stream:
            tmp = Path(stream.name)
            try:
                stream.write(secrets.token_bytes(32))
                stream.flush()
                os.fsync(stream.fileno())
                try:
                    path.hardlink_to(tmp)
                except FileExistsError:
                    pass
            finally:
                tmp.unlink(missing_ok=True)
    try:
        with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
            info = os.fstat(stream.fileno())
            if stat.S_ISREG(info.st_mode) and not info.st_mode & 0o077 and info.st_uid == os.geteuid():
                key = stream.read(33)
                if len(key) == 32:
                    return key
    except OSError:
        pass
    raise RuntimeError(f"Restore the original private {LOCAL_KEY} file with permissions 0600.")


def _credential_context(root: Path, data: dict) -> bytes:
    return json.dumps(["sceneforge-v1", root.resolve().name, data.get("owner_id", ""),
                       data.get("provider_revision", "")]).encode()


def read_profile(root: Path) -> dict:
    data = json.loads((root / PROFILE_FILE).read_text())
    version = data.get("schema_version", 0)
    if version > PROFILE_SCHEMA_VERSION:
        raise ValueError(f"profile.json schema v{version} is newer than this tool")
    if version < 3:
        if "encrypted_keys" in data:
            raise RuntimeError("Encrypted credentials require profile schema 3.")
        return data
    if "keys" in data or "encrypted_keys" not in data:
        raise RuntimeError("Invalid provider credential record.")
    sealed = data["encrypted_keys"]
    if sealed is not None:
        try:
            source, encoded = sealed.split(":", 1)
            if source not in ("local", "deployment"):
                raise ValueError
            key = deployment_key() if source == "deployment" else _local_key(root.resolve().parent, create=False)
            raw = bytes.fromhex(encoded)
            clear = AESGCM(key).decrypt(raw[:12], raw[12:], _credential_context(root, data))
            data["keys"] = json.loads(clear)
        except (InvalidTag, ValueError, AttributeError):
            raise RuntimeError("Cannot unlock provider settings. Check the original key and profile.") from None
    return data


def write_profile(root: Path, data: dict) -> None:
    data = dict(data)
    keys = data.pop("keys", {})
    data["schema_version"] = PROFILE_SCHEMA_VERSION
    data["encrypted_keys"] = None
    if any(keys.values()):
        source = "deployment" if CREDENTIAL_ENV in os.environ else "local"
        key = deployment_key() if source == "deployment" else _local_key(root.resolve().parent, create=True)
        nonce = secrets.token_bytes(12)
        sealed = AESGCM(key).encrypt(nonce, json.dumps(keys).encode(), _credential_context(root, data))
        data["encrypted_keys"] = source + ":" + (nonce + sealed).hex()
    with NamedTemporaryFile("w", dir=root, delete=False) as stream:
        tmp = Path(stream.name)
        try:
            json.dump(data, stream, indent=2)
            stream.write("\n")
            stream.flush()
            os.fsync(stream.fileno())
            os.replace(tmp, root / PROFILE_FILE)
        finally:
            tmp.unlink(missing_ok=True)


def create_profile(name: str, home: Path | None = None, *, owner_id: str = "") -> Profile:
    from .util import slugify

    base = home or home_dir()
    root = base / slugify(name)
    if (root / PROFILE_FILE).exists():
        raise FileExistsError(f"Profile already exists at {root}")
    profile = Profile(name=name, root=root, owner_id=owner_id)
    (root / "projects").mkdir(parents=True)
    (root / "seeds").mkdir()
    (root / "assets").mkdir()
    (root / "brainstorms").mkdir()
    profile.save()
    return profile


def find_profile_root(start: Path) -> Path | None:
    current = start.resolve()
    for candidate in [current, *current.parents]:
        if (candidate / PROFILE_FILE).is_file():
            return candidate
    return None


def profile_for_project(project: Project) -> "Profile | None":
    root = find_profile_root(project.root)
    return Profile.load(root) if root else None


def resolve_character(project: Project, profile: "Profile | None",
                      character_id: str) -> tuple[Character, Path]:
    """pchar-* resolves against the profile (refs are profile-relative),
    char-* against the project. Returns (character, base dir)."""
    if character_id.startswith("pchar-"):
        if profile is None:
            raise KeyError(
                f"Scene references profile character '{character_id}' but the "
                "project is not inside a profile"
            )
        return profile.find_character(character_id), profile.root
    return project.find_character(character_id), project.root
