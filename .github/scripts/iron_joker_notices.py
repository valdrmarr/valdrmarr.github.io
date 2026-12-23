"""Manage the public Android feed from a manually dispatched GitHub Actions workflow."""
import base64
import binascii
import json
import os
import re
import subprocess
import sys
import unicodedata
from datetime import datetime, timedelta, timezone
from pathlib import Path

REPO = "valdrmarr/valdrmarr.github.io"
BRANCH = "iron-joker-notices"
FEED = "android.json"
WORKFLOW = REPO + "/.github/workflows/iron-joker-notices.yml@refs/heads/main"
MAX_BYTES = 48 * 1024
MAX_ITEMS = 20
MAX_CODE = 2147483647
UTC = timezone.utc
MSK = timezone(timedelta(hours=3))
UTC_FORMAT = "%Y-%m-%dT%H:%M:%SZ"
ID = re.compile(r"[a-z0-9][a-z0-9-]{0,47}")
SHA = re.compile(r"[0-9a-f]{40}")
PREFIXES = ("https://valdrmarr.github.io/iron-joker/",
            "https://github.com/valdrmarr/valdrmarr.github.io/releases/")
OPERATIONS = {"Опубликовать": "publish", "Снять с публикации": "withdraw",
              "Удалить истёкшие": "clear_expired", "publish": "publish",
              "withdraw": "withdraw", "remove": "withdraw", "clear_expired": "clear_expired"}
TYPES = {"Новость": "news", "Обновление": "update", "Технические работы": "maintenance",
         "Турнир": "tournament"}
FIELDS = {"id", "type", "title", "body", "minCode", "maxCode", "start", "end"}
INPUTS = {"operation", "id", "type", "title", "body", "versions", "start", "end", "label", "url"}
HISTORY_PREFIX = "Iron-Joker-Android-IDs-v1: "


class Refused(Exception):
    """Safe, fixed messages only. User-supplied strings never go to the Actions log."""


def require(condition, message):
    if not condition:
        raise Refused(message)


def unique_keys(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "JSON содержит повторяющиеся поля.")
        result[key] = value
    return result


def load_json(data):
    try:
        return json.loads(data.decode("utf-8"), object_pairs_hook=unique_keys)
    except (UnicodeError, ValueError, RecursionError) as exc:
        raise Refused("Невозможно прочитать JSON в UTF-8.") from exc


def valid_id(value):
    require(type(value) is str and ID.fullmatch(value),
            "Укажите ID из 1–48 строчных латинских букв, цифр и дефисов. Дефис в начале запрещён.")
    return value


def plain(value, limit, field):
    require(type(value) is str and value.strip() and value == value.strip()
            and len(value.encode("utf-16-le", "surrogatepass")) <= limit * 2,
            f"{field} требует от 1 до {limit} знаков без пробелов по краям.")
    require(not any(unicodedata.category(c).startswith("C")
                    or unicodedata.category(c) in ("Zl", "Zp") for c in value),
            f"{field} содержит скрытые символы или перенос строки.")
    require(not re.search(r"[<>`]|\*\*|~~|\]\s*[\[(]|&(#[0-9]+|#x[0-9a-f]+|[a-z]+);"
                          r"|^#{1,6}\s|(?:^|\s)([*_])\S[^\n]*?\2(?!\w)|://|\bwww\.", value, re.I),
            f"{field} содержит разметку или ссылку. Используйте обычный текст и отдельную кнопку.")
    return value


def validate_url(url):
    require(type(url) is str and len(url) <= 320, "Длина ссылки ограничена 320 знаками.")
    prefix = next((p for p in PREFIXES if url.startswith(p)), None)
    require(prefix is not None, "Кнопка может вести только на сайт игры или в её выпуски GitHub.")
    rest = url[len(prefix):]
    require(re.fullmatch(r"[A-Za-z0-9._~/-]*", rest) and not rest.startswith("/")
            and "//" not in rest and not set(rest.split("/")).intersection({".", ".."}),
            "Ссылка содержит запрещённый сегмент, параметры, кодирование или фрагмент.")


def timestamp(value, form=False):
    require(type(value) is str, "Дата должна быть строкой.")
    try:
        if form and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}", value):
            return datetime.strptime(value, "%Y-%m-%d %H:%M").replace(tzinfo=MSK).astimezone(UTC)
        if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z", value):
            return datetime.strptime(value, UTC_FORMAT).replace(tzinfo=UTC)
    except (ValueError, OverflowError):
        pass
    raise Refused("Проверьте дату и время. В форме используйте ГГГГ-ММ-ДД ЧЧ:ММ по Москве.")


def utc(value):
    return value.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def validate_notice(n):
    require(type(n) is dict and set(n) in (FIELDS, FIELDS | {"action"}),
            "Неполный состав полей объявления или неизвестное поле.")
    valid_id(n["id"])
    require(n["type"] in TYPES.values(), "Неизвестный вид объявления.")
    plain(n["title"], 80, "Заголовок")
    plain(n["body"], 440, "Текст")
    require(type(n["minCode"]) is int and type(n["maxCode"]) is int
            and 1 <= n["minCode"] <= n["maxCode"] <= MAX_CODE, "Неверный диапазон кодов Android.")
    require(timestamp(n["start"]) < timestamp(n["end"]), "Окончание должно быть позже начала.")
    if "action" in n:
        a = n["action"]
        require(type(a) is dict and set(a) == {"label", "url"}, "Неверный состав полей кнопки.")
        plain(a["label"], 32, "Подпись кнопки")
        validate_url(a["url"])


def validate_feed(feed):
    require(type(feed) is dict and set(feed) == {"schema", "notices"}
            and type(feed["schema"]) is int and feed["schema"] == 1
            and type(feed["notices"]) is list, "Ожидалась лента объявлений версии 1.")
    items = feed["notices"]
    require(len(items) <= MAX_ITEMS, "В ленте уже 20 записей. Снимите ненужные или удалите истёкшие.")
    seen = set()
    for n in items:
        validate_notice(n)
        require(n["id"] not in seen, "В ленте повторяется ID.")
        seen.add(n["id"])


def decode_feed(data):
    require(len(data) <= MAX_BYTES, "Файл превышает 48 КиБ.")
    feed = load_json(data)
    validate_feed(feed)
    return feed


def encode_feed(feed):
    validate_feed(feed)
    data = (json.dumps(feed, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
    require(len(data) <= MAX_BYTES, "Лента превысит 48 КиБ. Сократите текст или уберите старые записи.")
    return data


def publish_input(inputs, now):
    versions = inputs.get("versions") or "7011"
    match = re.fullmatch(r"([1-9][0-9]{0,9})(?:-([1-9][0-9]{0,9}))?", versions)
    require(match, "Напишите код сборки, например 7011, или диапазон, например 7011-7015.")
    start = timestamp(inputs["start"], True) if inputs.get("start") else now
    try:
        end = timestamp(inputs["end"], True) if inputs.get("end") else start + timedelta(days=7)
    except OverflowError as exc:
        raise Refused("Некорректная дата окончания.") from exc
    require(end > now, "Дата окончания уже прошла.")
    kind = inputs.get("type", "news")
    n = {"id": valid_id(inputs.get("id")), "type": TYPES.get(kind, kind),
         "title": inputs.get("title"), "body": inputs.get("body"),
         "minCode": int(match[1]), "maxCode": int(match[2] or match[1]),
         "start": utc(start), "end": utc(end)}
    if inputs.get("label") or inputs.get("url"):
        require(inputs.get("label") and inputs.get("url"), "Для кнопки нужны и подпись, и ссылка.")
        n["action"] = {"label": inputs["label"], "url": inputs["url"]}
    validate_notice(n)
    return n


def github(path, payload=None):
    # Fixed repository. Send JSON over stdin without a shell, command-line form data or debug output.
    method = "GET" if payload is None else "PUT"
    require(payload is None or path == "contents/" + FEED, "Запись вне файла ленты запрещена.")
    cmd = ["gh", "api", "--hostname", "github.com", "--method", method,
           "repos/" + REPO + "/" + path]
    data = None
    if payload is not None:
        cmd += ["--input", "-"]
        data = json.dumps(payload).encode()
    try:
        result = subprocess.run(cmd, input=data, capture_output=True, timeout=35, check=False)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise Refused("Нет ответа GitHub. Сверьте текущую версию android.json перед повтором.") from exc
    require(result.returncode == 0,
            "GitHub отклонил запрос. Проверьте права, ветку, android.json и параллельные изменения.")
    return load_json(result.stdout)


def authorize(env, api):
    require(env.get("GITHUB_REPOSITORY") == REPO and env.get("GITHUB_REF") == "refs/heads/main"
            and env.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
            and env.get("GITHUB_WORKFLOW_REF") == WORKFLOW and env.get("GITHUB_RUN_ATTEMPT") == "1",
            "Запустите новое действие вручную из main. Повтор старого запуска запрещён.")
    actor = env.get("GITHUB_ACTOR", "")
    require(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9-]{0,38}", actor)
            and env.get("GITHUB_TRIGGERING_ACTOR") == actor, "Не удалось подтвердить автора запуска.")
    if actor.lower() != REPO.split("/")[0]:
        info = api("collaborators/" + actor + "/permission")
        require(type(info) is dict and info.get("permission") == "admin",
                "Для управления объявлениями нужны права владельца или администратора репозитория.")


def head(api):
    result = api("git/ref/heads/" + BRANCH)
    obj = result["object"]
    require(result["ref"] == "refs/heads/" + BRANCH and obj["type"] == "commit"
            and SHA.fullmatch(obj["sha"]), "Не удалось определить коммит ветки объявлений.")
    return obj["sha"]


def read_feed(api, commit):
    result = api("contents/" + FEED + "?ref=" + commit)
    require(result["type"] == "file" and result["path"] == FEED and result["encoding"] == "base64"
            and SHA.fullmatch(result["sha"]) and 0 < result["size"] <= MAX_BYTES,
            "Проверьте файл android.json в ветке объявлений.")
    try:
        raw = base64.b64decode(result["content"].replace("\n", ""), validate=True)
    except (ValueError, binascii.Error) as exc:
        raise Refused("Некорректное содержимое android.json.") from exc
    require(len(raw) == result["size"], "GitHub вернул неполное содержимое android.json.")
    return decode_feed(raw), result["sha"], raw


def reject_used_id(api, commit, candidate):
    # The commit records IDs before and after this edit, including removals.
    # For manual or older commits, check the actual historic file instead.
    seen = set()
    page = 1
    while True:
        changes = api(f"commits?sha={commit}&path={FEED}&per_page=100&page={page}")
        require(type(changes) is list and (page > 1 or changes), "Не удалось проверить историю ID.")
        for change in changes:
            rev = change["sha"]
            require(SHA.fullmatch(rev) and rev not in seen, "Неполная история изменений android.json.")
            seen.add(rev)
            last = change["commit"]["message"].splitlines()[-1:]
            if last and last[0].startswith(HISTORY_PREFIX):
                ids = last[0][len(HISTORY_PREFIX):].split(",")
                for item in ids:
                    valid_id(item)
            else:
                old, _, _ = read_feed(api, rev)
                ids = [n["id"] for n in old["notices"]]
            require(candidate not in ids, "Этот ID уже использовали. Назначьте новый, даже для исправления.")
        if len(changes) < 100:
            return
        page += 1


def write_feed(api, commit, file_sha, feed, op, prior):
    raw = encode_feed(feed)
    ids = sorted(prior | {n["id"] for n in feed["notices"]})
    message = "Android notices · " + op + "\n\n" + HISTORY_PREFIX + ",".join(ids)
    require(head(api) == commit, "Во время проверки ветка изменилась. Запустите действие заново.")
    result = api("contents/" + FEED, {"branch": BRANCH, "sha": file_sha, "message": message,
                                    "content": base64.b64encode(raw).decode("ascii")})
    new = result["commit"]["sha"]
    require(SHA.fullmatch(new) and result["content"]["path"] == FEED, "Неожиданный результат записи.")
    _, actual_sha, actual_bytes = read_feed(api, new)
    require(actual_bytes == raw and actual_sha == result["content"]["sha"] and head(api) == new,
            "Запись не удалось подтвердить. Проверьте ветку объявлений перед повтором.")
    return new


def manage(env, inputs, *, api=github, now=None):
    authorize(env, api)
    require(type(inputs) is dict and set(inputs) <= INPUTS and all(type(x) is str for x in inputs.values()),
            "Неизвестные поля формы.")
    op = OPERATIONS.get(inputs.get("operation"))
    require(op, "Неизвестное действие.")
    now = (now or datetime.now(UTC)).astimezone(UTC).replace(microsecond=0)
    commit = head(api)
    feed, file_sha, _ = read_feed(api, commit)
    items = feed["notices"]
    prior = {n["id"] for n in items}
    if op == "publish":
        notice = publish_input(inputs, now)
        require(notice["id"] not in prior, "Уже опубликовано объявление с этим ID. Используйте новый.")
        require(len(items) < MAX_ITEMS, "В ленте уже 20 записей. Сначала снимите ненужные или удалите истёкшие.")
        reject_used_id(api, commit, notice["id"])
        feed["notices"] = [notice, *items]
        summary = (f"Добавлено `{notice['id']}` для сборок {notice['minCode']}–{notice['maxCode']}. "
                   f"Показ с {notice['start']} до {notice['end']} по UTC.")
    elif op == "withdraw":
        target = valid_id(inputs.get("id"))
        require(target in prior, "Такого ID в ленте нет. Проверьте android.json.")
        feed["notices"] = [n for n in items if n["id"] != target]
        summary = f"Снято объявление `{target}`."
    else:
        require(not inputs.get("id"), "Чтобы очистить все истёкшие записи, оставьте поле ID пустым.")
        feed["notices"] = [n for n in items if timestamp(n["end"]) > now]
        count = len(items) - len(feed["notices"])
        if not count:
            return "Истёкших объявлений нет. Файл не изменён."
        summary = f"Удалено истёкших объявлений — {count}."
    new = write_feed(api, commit, file_sha, feed, op, prior)
    return summary + f" В ленте {len(feed['notices'])} из 20. [Проверить запись](https://github.com/{REPO}/blob/{new}/{FEED})"


def main():
    try:
        event = load_json(Path(os.environ["GITHUB_EVENT_PATH"]).read_bytes())
        summary = manage(os.environ, event["inputs"])
        print(summary)
        if os.environ.get("GITHUB_STEP_SUMMARY"):
            with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f:
                print("### Объявления Android\n\n" + summary, file=f)
    except Refused as exc:
        print("::error::" + str(exc), file=sys.stderr)
        return 1
    except (OSError, ValueError, TypeError, KeyError, AttributeError, OverflowError, IndexError):
        print("::error::Получены неполные данные. Проверьте android.json и историю ветки перед повтором.",
              file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
