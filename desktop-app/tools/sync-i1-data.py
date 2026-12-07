#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v2.9.0: синхронизация данных I1-захватов (sync-i1-data).

Источник — src/core/i1-captures.ts из limeflash/warpgen-amnezia (MIT):
верифицированные захваты реального трафика + дефолтные валидные QUIC-маски.
Приёмник — resources/js/wsg/18-i1-library.js, блок с плейсхолдерами
@@CAP_<key>@@ / @@DEF_<n>@@. Скрипт извлекает строковые литералы из TS и
подставляет их в JS байт-в-байт, после чего ПЕРЕпроверяет: каждая подставленная
строка обязана встречаться в источнике посимвольно (а значения в JS и TS —
совпадать после чтения обоих файлов). Ручные правки данных запрещены: правим
только источник, затем повторный запуск.

Запуск:
  python3 desktop-app/tools/sync-i1-data.py /path/to/i1-captures.ts   # локальная копия
  python3 desktop-app/tools/sync-i1-data.py --download                # взять с GitHub raw
Без аргументов: пробует кэш рядом со скриптом (tools/.i1-captures.cache.ts),
иначе — скачать.
"""
import os, re, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
RES = os.path.join(HERE, "..", "resources")
LIB = os.path.join(RES, "js", "wsg", "18-i1-library.js")
CACHE = os.path.join(HERE, ".i1-captures.cache.ts")
URL = "https://raw.githubusercontent.com/limeflash/warpgen-amnezia/main/src/core/i1-captures.ts"

def read(p):
    with open(p, encoding="utf-8") as f:
        return f.read()

def get_source(argv):
    if len(argv) > 1 and argv[1] != "--download":
        return read(argv[1]), None
    if os.path.exists(CACHE):
        return read(CACHE), None
    print("  … скачиваю", URL)
    with urllib.request.urlopen(URL, timeout=30) as r:
        data = r.read().decode("utf-8")
    with open(CACHE, "w", encoding="utf-8") as f:
        f.write(data)
    return data, data

def main():
    src, _ = get_source(sys.argv)
    js_path = LIB
    js = read(js_path)

    # строковые литералы из TS: ключ -> "<b 0x…>" (внутри — только [0-9a-fx<>b ] и hex, кавычек нет)
    def ts_string(key):
        m = re.search(r'^\s*%s:\s*"([^"]+)",\s*$' % re.escape(key), src, re.M)
        if not m:
            sys.exit("  FAIL: в источнике не найден литерал %s" % key)
        return m.group(1)

    fails = 0
    jsbox = {"js": js}
    def put(ph, literal, where):
        nonlocal fails
        js = jsbox["js"]
        needle = '"%s"' % ph
        if needle not in js:
            print("  FAIL: плейсхолдер %s не найден в %s" % (ph, os.path.basename(js_path)))
            fails += 1
            return
        jsbox["js"] = js.replace(needle, '"%s"' % literal, 1)

    cap_keys = ["warpgen", "ya_ru_capture", "cloudflare_capture", "google_capture",
                "capture_195_85_59_162", "capture_87_245_197_142", "yandex", "dns_web_max_ru"]

    # идемпотентность: если плейсхолдеров уже нет — только сверяем данные с источником
    if '"@@CAP_warpgen@@"' not in js:
        js2 = read(js_path)
        for k in cap_keys:
            lit = ts_string(k)
            if js2.count('"%s"' % lit) != 1:
                sys.exit("  FAIL: маска %s не совпадает с источником (нужна ресинхронизация)" % k)
        arr = re.search(r'export const DEFAULT_I1_MASKS: string\[\] = \[(.*?)\];', src, re.S)
        items = re.findall(r'"([^"]+)"', arr.group(1))
        for i in range(2):
            if js2.count('"%s"' % items[i]) != 1:
                sys.exit("  FAIL: DEFAULT-маска %d не совпадает с источником" % i)
        print("  OK: данные уже синхронизированы, сверка байт-в-байт пройдена")
        return

    for k in cap_keys:
        put("@@CAP_%s@@" % k, ts_string(k), "CAPTURE_MASKS")
    for i in range(2):
        m = re.search(r'export const DEFAULT_I1_MASKS: string\[\] = \[(.*?)\];', src, re.S)
        if not m:
            sys.exit("  FAIL: в источнике не найден DEFAULT_I1_MASKS")
        items = re.findall(r'"([^"]+)"', m.group(1))
        if len(items) < 2:
            sys.exit("  FAIL: в DEFAULT_I1_MASKS меньше двух масок")
        put("@@DEF_%d@@" % i, items[i], "DEFAULT_I1_MASKS")

    # контроль: остаточных плейсхолдеров быть не должно (проверяем ПОСЛЕ замены)
    js = jsbox["js"]
    leftover = re.findall(r'@@(?:CAP|DEF)_[A-Za-z0-9_]+@@', js)
    if leftover:
        fails += 1
        print("  FAIL: остались плейсхолдеры: %s" % leftover)

    if fails:
        sys.exit(1)
    with open(js_path, "w", encoding="utf-8") as f:
        f.write(js)

    # финальная сверка: каждая подставленная строка обязана быть В ТОЧНОСТИ
    # взята из источника (посимвольно), а количество вхождений в JS — ровно 1
    js2 = read(js_path)
    for k in cap_keys:
        lit = ts_string(k)
        n = js2.count('"%s"' % lit)
        if n != 1:
            sys.exit("  FAIL: маска %s встречается в JS %d раз (ожидался 1)" % (k, n))
    items = re.findall(r'"([^"]+)"', re.search(r'export const DEFAULT_I1_MASKS: string\[\] = \[(.*?)\];', src, re.S).group(1))
    for i in range(2):
        if js2.count('"%s"' % items[i]) != 1:
            sys.exit("  FAIL: DEFAULT-маска %d не сверилась" % i)
    print("  OK: %d захватов + %d дефолтные маски синхронизированы байт-в-байт" % (len(cap_keys), 2))

if __name__ == "__main__":
    main()
