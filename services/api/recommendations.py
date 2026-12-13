"""An explicit catalogue shared by ranking and launch validation. No generated actions."""
import re
from dataclasses import dataclass

from .models import Calibration


@dataclass(frozen=True)
class PlanDetails:
    title: str
    scenes: set[str]
    feelings: set[str]
    reason: str


CATALOG = {
    "chu_rhythm": PlanDetails("杵针轻养 · 空中点叩", {"library"}, {"eyes", "tired"},
                              "借用点叩的节奏，双手放松就能跟拍，无需工具。"),
    "taiji_cloud": PlanDetails("太极轻养 · 坐姿云手", {"dorm", "other"}, {"tense", "eyes"},
                               "坐着缓缓移动双手，给紧张的学习节奏留点空隙。"),
    "baduanjin_lift": PlanDetails("八段锦轻养 · 坐姿托举", {"dorm", "other"}, {"neck", "tired"},
                                  "用小幅度的坐姿舒展，让伏案的双臂换个姿势。"),
    "quiet_rest": PlanDetails("静默休息", {"library", "bedside"}, {"eyes", "tired"},
                              "可以把视线从屏幕移开，安静地坐一会儿。"),
    "unwind": PlanDetails("睡前放松", {"bedside"}, {"tense"},
                          "自然呼吸，给自己留一小段睡前的安静时间。"),
}
ROUTES = {"chu": "chu_rhythm", "taiji": "taiji_cloud", "baduanjin": "baduanjin_lift"}
INTERESTS = {"chu_rhythm": "杵针|点叩|动动手指", "taiji_cloud": "太极|云手", "baduanjin_lift": "八段锦|托举|托天"}
SCENES = {"library": "图书馆", "dorm": "宿舍", "bedside": "床边"}
DANGER = re.compile(
    r"刺痛|剧痛|剧烈.{0,5}[痛疼]|疼得厉害|痛得厉害|红肿|外伤|受伤|出血|"
    r"麻木|[手脚腿臂脸半身]发?麻|无力|没力气|发烧|发热|头晕|眩晕|晕倒|胸痛|"
    r"胸闷|呼吸困难|喘不上气|言语不清|说话不清|口齿不清|口角歪|不舒服|不适"
)
AMBIGUOUS = re.compile(r"(?:没有|没|并无|不是|不再|不会|无明显|否认|朋友|同学|室友|他|她|如果|假如|别人|会不会|是否)")
EMERGENCY = re.compile(r"说话不清|言语不清|口齿不清|口角歪|呼吸困难|喘不上气|胸痛|(?:单侧|一侧|半边|突然|突发|左侧|右侧).{0,10}(?:无力|麻木|没力气)")
STOP_MESSAGE = "请先停下来，放下手边物品，联系校医或医疗机构。"
URGENT_MESSAGE = "请立即停止练习，联系当地急救服务，并请身边的人协助。"


def safety_decision(text: str, turn: int):
    uncertain = False
    for clause in re.split(r"[，。！？、；,.!?;]|但是|不过|可是|但", re.sub(r"\s+", "", text)):
        if not DANGER.search(clause):
            continue
        if AMBIGUOUS.search(clause):
            uncertain = True
            continue
        return "stop", URGENT_MESSAGE if EMERGENCY.search(text) else STOP_MESSAGE
    if uncertain:
        if turn == 1:
            return "clarify", "先暂停一下。你本人现在是否感到不适？请确认后再继续。"
        return "stop", STOP_MESSAGE
    return None


def decide(data: Calibration, preference: dict[str, float]):
    text = data.utterance
    safety = safety_decision(text, data.turn)
    if safety:
        return *safety, []
    if data.skip or re.search(r"暂时不用|不用了|先不练|跳过|停止|不想练|不累|别提醒", text):
        return "skip", "好，想休息时再来。", []

    scene = data.scene
    for key, phrase in {"library": "图书馆|自习室", "dorm": "宿舍|寝室", "bedside": "睡前|床上|床头"}.items():
        if scene == "unknown" and re.search(phrase, text):
            scene = key
    feelings = set(data.feelings)
    for key, phrase in {"neck": "肩|颈", "eyes": "眼|盯屏", "tense": "烦|紧张|压力", "tired": "困|累|疲惫"}.items():
        if re.search(phrase, text):
            feelings.add(key)
    mentioned = [key for key, words in INTERESTS.items() if re.search(words, text)]
    requested = data.preferred_plan or ROUTES.get(data.route)
    if not requested and len(mentioned) == 1 and not re.search("不要|不想|不喜欢|不做|不练", text):
        requested = mentioned[0]
    quiet = data.sound_ok == "no" or bool(re.search("静音|安静|不能出声|不方便说话", text))
    if text and not requested and data.turn == 1 and scene == "unknown" and data.sound_ok == "unknown" and not quiet:
        return "clarify", "你现在需要全程静音吗？", []

    def score(key: str):
        plan = CATALOG[key]
        return (key == requested, 2 * (scene in plan.scenes) +
                2 * len(feelings & plan.feelings) + preference.get(key, .5))

    candidates = ["unwind", "quiet_rest"] if scene == "bedside" else list(ROUTES.values())
    if requested in CATALOG and requested not in candidates:
        candidates.insert(0, requested)
    if re.search("不想动|不要动作|动不了|只想静坐|不便活动|不想活动", text):
        candidates = ["quiet_rest", "unwind"]
    elif re.search("只想动动手指|不便大动作|不能抬手|不想抬手|不想抬胳膊", text):
        candidates = ["chu_rhythm", "quiet_rest"]

    choices = []
    for key in sorted(candidates, key=score, reverse=True)[:3]:
        plan = CATALOG[key]
        modes = ["silent"] if quiet else ["silent", "voice"]
        if key == "chu_rhythm":
            modes.append("local_camera")
        context = []
        if scene in SCENES:
            context.append("你在" + SCENES[scene])
        if quiet:
            context.append("可全程静音")
        prefix = "，".join(context) + "。" if context else ""
        reason = plan.reason
        if key == "chu_rhythm" and (data.tool == "cap" or "笔帽" in text):
            reason = "先放下笔帽，指尖在空中轻点、停顿、绕小圈，不用占桌面。"
        choices.append({"plan_id": key, "title": plan.title, "reason": prefix + reason, "modes": modes})
    return "choices", "选一项你现在愿意做的练习。", choices
