"""Chinese audio-only coach. Start with python -m services.coach.worker start."""
import asyncio
from bisect import bisect_right
import json
import os
from pathlib import Path
import re
import time

from livekit import agents
from livekit.agents import room_io
from livekit.plugins import openai, silero

from services.api.recommendations import safety_decision


CATALOG = json.loads(Path(__file__).with_name("cues.json").read_text(encoding="utf-8"))
STAGES = CATALOG["stages"]
LESSONS = CATALOG["lessons"]
server = agents.AgentServer(num_idle_processes=1)


def command_for(text: str) -> str | None:
    text = re.sub(r"\s+", "", text)
    # Even partial risk transcripts preempt practice. Further guidance is local.
    if safety_decision(text, 1) or re.search(r"疼|痛|发麻|难受", text):
        return "risk_stop"
    if re.search(r"停|结束|别练了|不练了|挂断", text):
        return "stop"
    return None


def cue_for(plan: str, elapsed: float) -> str:
    if not 0 <= elapsed < 180:
        return ""
    stage = bisect_right(STAGES, elapsed) - 1
    title, detail = LESSONS[plan][stage]
    return f"{title}。{detail}"


async def accept_practice(request: agents.JobRequest):
    if not request.room.name.startswith("chuease-"):
        await request.reject()
        return
    await request.accept(identity="chuease-coach", name="杵韵轻养语音陪练")


@server.rtc_session(on_request=accept_practice)
async def coach(ctx: agents.JobContext):
    await ctx.connect(auto_subscribe=agents.AutoSubscribe.AUDIO_ONLY)
    participant = await asyncio.wait_for(ctx.wait_for_participant(), timeout=25)
    metadata = json.loads(participant.metadata or "{}")
    plan = metadata.get("plan_id")
    if metadata.get("mode") != "voice" or plan not in LESSONS:
        ctx.shutdown(reason="Unavailable practice")
        return

    progress = metadata["elapsed_ms"] / 1000 + max(0, time.time() - metadata["issued_at"])
    started = time.monotonic() - progress
    session = agents.AgentSession(
        vad=silero.VAD.load(),
        stt=openai.STT(
            language="zh",
            model=os.getenv("ASR_MODEL", "gpt-4o-mini-transcribe"),
            use_realtime=True,
        ),
        tts=openai.TTS(
            model=os.getenv("TTS_MODEL", "gpt-4o-mini-tts"),
            voice=os.getenv("TTS_VOICE", "coral"),
            instructions="请用普通话慢速、自然地朗读。",
        ),
    )
    ended = asyncio.Event()
    command: str | None = None

    @session.on("close")
    def on_close(_):
        ended.set()

    @session.on("user_input_transcribed")
    def on_transcript(event: agents.UserInputTranscribedEvent):
        nonlocal command
        if ended.is_set():
            return
        command = command_for(event.transcript)
        if command:
            ended.set()
            session.interrupt(force=True)
            return
        if event.is_final and event.transcript.strip():
            elapsed = time.monotonic() - started
            if elapsed >= 180:
                return
            if re.search(r"多久|多少秒|几分钟", event.transcript):
                response = f"还剩大约{max(1, round(180 - elapsed))}秒。"
            elif re.search(r"重复|怎么做|再说|哪一步", event.transcript):
                response = cue_for(plan, elapsed)
            else:
                response = "按自己的节奏就好。可以说再说一遍、还剩多久，或者结束。"
            session.say(response, add_to_chat_ctx=False)

    await session.start(
        room=ctx.room,
        agent=agents.Agent(instructions="只播报项目脚本和预设回复。"),
        room_options=room_io.RoomOptions(
            participant_identity=participant.identity,
            video_input=False,
            text_input=False,
            text_output=False,
        ),
        record=False,
    )
    try:
        while not ended.is_set():
            elapsed = time.monotonic() - started
            if elapsed >= 180:
                # Let the browser's finish command win over its disconnection
                # handler if the room clock reaches 180 s a little earlier.
                try:
                    await asyncio.wait_for(ended.wait(), timeout=5)
                except asyncio.TimeoutError:
                    pass
                break
            next_index = bisect_right(STAGES, elapsed)
            boundary = STAGES[next_index] if next_index < len(STAGES) else 180
            # Connect mid-step without replaying prior instructions or bunching two cues.
            if boundary - elapsed > 6:
                session.say(cue_for(plan, elapsed), add_to_chat_ctx=False)
            try:
                await asyncio.wait_for(ended.wait(), timeout=boundary - elapsed)
            except asyncio.TimeoutError:
                continue
        if command:
            await ctx.room.local_participant.publish_data(
                command, reliable=True, topic="chuease.control",
                destination_identities=[participant.identity],
            )
    finally:
        await session.aclose()
        ctx.shutdown(reason="Practice audio closed")


if __name__ == "__main__":
    agents.cli.run_app(server)
