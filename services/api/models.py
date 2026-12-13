from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator, model_validator

Plan = Literal["chu_rhythm", "taiji_cloud", "baduanjin_lift", "quiet_rest", "unwind", "palm_break"]
Mode = Literal["silent", "voice", "local_camera", "shared_video"]


class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, allow_inf_nan=False)


class NewDevice(Payload):
    name: str = Field(min_length=1, max_length=80)
    type: Literal["pc_web", "mobile_web", "android"]
    profile_mode: Literal["real", "demo"]


class Password(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    password: str = Field(min_length=8, max_length=128, repr=False)

    @field_validator("password", check_fields=False)
    @classmethod
    def nonblank(cls, password: str):
        if not password.strip():
            raise ValueError("密码不能为空")
        return password


class Credentials(Password):
    username: str = Field(pattern=r"^[a-zA-Z0-9_\u4e00-\u9fff]{3,32}$")

    @field_validator("username")
    @classmethod
    def normalize(cls, value: str):
        return value.lower()


class Login(Credentials):
    confirm_switch: bool = False


class ChangePassword(Password):
    new_password: str = Field(min_length=8, max_length=128, repr=False)

    @field_validator("new_password")
    @classmethod
    def nonblank_new(cls, value: str):
        return cls.nonblank(value)


class Redeem(Payload):
    token: str = Field(min_length=1, max_length=256)
    confirm_switch: Literal[True]


class Observation(Payload):
    kind: Literal["sleep_min", "heart_avg", "steps", "focus_min"]
    value: float = Field(ge=0)
    unit: Literal["min", "bpm", "count"]
    start: AwareDatetime
    end: AwareDatetime
    source: Literal["health_connect", "pc_timer", "self_report", "simulated"]
    origin: str = Field(min_length=1, max_length=150)
    source_key: str = Field(min_length=1, max_length=180)
    recording_method: Literal["device", "manual", "unknown"] = "unknown"
    quality_note: str = Field(default="", max_length=240)

    @model_validator(mode="after")
    def verify_record(self):
        units = {"sleep_min": "min", "heart_avg": "bpm", "steps": "count", "focus_min": "min"}
        if units[self.kind] != self.unit or self.start > self.end:
            raise ValueError("指标单位或时间范围无效")
        if self.source == "pc_timer" and self.kind != "focus_min":
            raise ValueError("专注计时只能写专注时长")
        return self


class RecordEdit(Payload):
    id: str = Field(min_length=1, max_length=64)
    value: float = Field(ge=0)


class RecordDeletion(Payload):
    ids: list[str] = Field(min_length=1, max_length=500)


class Calibration(Payload):
    feelings: list[Literal["neck", "eyes", "tired", "tense"]] = Field(max_length=4)
    scene: Literal["library", "dorm", "bedside", "other", "unknown"]
    tool: Literal["none", "cap", "knuckle", "palm", "wooden_tool", "unknown"]
    sound_ok: Literal["yes", "no", "unknown"]
    turn: Literal[1, 2]
    utterance: str = Field(default="", max_length=500)
    skip: bool = False
    route: Literal["chu", "taiji", "baduanjin", "any"] = "any"
    space: Literal["seat", "standing", "unknown"] = "unknown"
    preferred_plan: Plan | None = None


class NewSession(Payload):
    recommendation_id: str = Field(min_length=1, max_length=128)
    plan_id: Plan
    mode: Mode


class Command(Payload):
    action: Literal["start", "pause", "resume", "handoff", "finish", "stop", "risk_stop", "heartbeat"]
    expected_revision: int = Field(ge=0)
    target_device_id: str | None = None
    elapsed_ms: int | None = Field(default=None, ge=0, le=180000)

    @model_validator(mode="after")
    def check_parameters(self):
        if self.action == "handoff" and not self.target_device_id:
            raise ValueError("需要指定接续设备")
        if self.action == "heartbeat" and self.elapsed_ms is None:
            raise ValueError("需要提供当前练习时长")
        return self


class Feedback(Payload):
    rating: Literal["better", "neutral", "no_change", "skipped"]


class RtcRequest(Payload):
    audio_consent: bool
    video_consent: bool


class Prefs(Payload):
    language: Literal["zh-CN", "zh-TW"] = "zh-CN"
    guidance: Literal["voice", "silent"] = "silent"
    voice_volume: int = Field(default=80, ge=1, le=100)
    dnd_enabled: bool = False
    dnd_start: str = Field(default="22:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    dnd_end: str = Field(default="07:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    timezone: str = "Asia/Shanghai"
    haptics: bool = False
    culture_cards: bool = True

    @field_validator("timezone")
    @classmethod
    def valid_timezone(cls, name: str):
        try:
            ZoneInfo(name)
        except (ValueError, ZoneInfoNotFoundError):
            raise ValueError("未知时区") from None
        return name
