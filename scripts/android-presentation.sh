#!/usr/bin/env bash
set -euo pipefail
source candidate/scripts/android-emulator.sh 35

(cd candidate && bash android/gradlew -p android --build-cache :app:assembleDebug :app:assembleDebugAndroidTest)
rm -f "$RUNNER_TEMP/release-smoke.jks"
keytool -genkeypair \
  -keystore "$RUNNER_TEMP/release-smoke.jks" \
  -storepass android -keypass android \
  -alias release -keyalg RSA -keysize 2048 -validity 1 \
  -dname "CN=Smoke"
(cd candidate && bash android/gradlew -p android --build-cache :app:assembleRelease \
  -PandroidKeystorePath="$RUNNER_TEMP/release-smoke.jks" \
  -PandroidKeystorePassword=android \
  -PandroidKeyAlias=release \
  -PandroidKeyPassword=android)
# Share the runner's disposable debug signing identity across this upgrade.
(cd legacy && bash android/gradlew -p android --build-cache :app:assembleDebug)

start_emulator

dump_release_crash() {
  local crash_log="$RUNNER_TEMP/release-crash.log"
  local mapping="candidate/android/app/build/outputs/mapping/release/mapping.txt"
  {
    echo "=== logcat -b crash ==="
    adb logcat -b crash -d -t 200 || true
    echo "=== logcat AndroidRuntime:E *:F ==="
    adb logcat -d -s AndroidRuntime:E '*:F' || true
  } > "$crash_log"
  echo "=== RAW RELEASE CRASH LOG ==="
  cat "$crash_log"
  if [[ -f "$mapping" ]]; then
    local retrace_bin=""
    if [[ -x "$ANDROID_HOME/cmdline-tools/latest/bin/retrace" ]]; then
      retrace_bin="$ANDROID_HOME/cmdline-tools/latest/bin/retrace"
    else
      retrace_bin="$(find "$ANDROID_HOME" -name retrace -type f 2>/dev/null | head -n 1 || true)"
    fi
    if [[ -n "$retrace_bin" ]]; then
      echo "=== RETRACED RELEASE CRASH LOG ($retrace_bin) ==="
      "$retrace_bin" "$mapping" "$crash_log" || true
    else
      echo "=== PYTHON FALLBACK MAPPING LOOKUP ==="
      python3 - "$mapping" "$crash_log" <<'PY' || true
import re, sys
mapping_path, log_path = sys.argv[1], sys.argv[2]
log_text = open(log_path, encoding="utf-8", errors="replace").read()
obf = set(re.findall(r'\bat\s+([a-zA-Z0-9_.$]+)\(', log_text))
obf |= set(re.findall(r'\bclass\s+([a-zA-Z0-9_.$]+)\b', log_text))
obf |= set(re.findall(r'\bL?([a-z]{1,4}\d*(?:\$[a-zA-Z0-9_]+)?)\b', log_text))
current = None
hits = []
with open(mapping_path, encoding="utf-8", errors="replace") as f:
    for raw in f:
        line = raw.rstrip("\n")
        if line and not line.startswith(" ") and " -> " in line:
            orig, mapped = line.split(" -> ", 1)
            mapped = mapped.rstrip(":")
            current = orig if mapped in obf or any(x.startswith(mapped + ".") for x in obf) else None
            if current:
                hits.append(f"{mapped} -> {orig}")
        elif current and " -> " in line:
            hits.append(f"  {current}: {line.strip()}")
print("\n".join(hits[:120]))
PY
    fi
  else
    echo "Mapping file not found at $mapping"
  fi
}

check_no_fatal_crash() {
  if adb logcat -b crash -d | grep -q "FATAL EXCEPTION"; then
    return 1
  fi
  return 0
}

verify_release_apk() {
  local mock_pid=""
  local release_apk="candidate/android/app/build/outputs/apk/release/app-release.apk"
  local xml_local="$RUNNER_TEMP/release-launch.xml"
  local ok=1

  adb uninstall "$app" 2>/dev/null || true
  adb logcat -c || true
  adb install -r "$release_apk"
  adb shell am start -W -n "$app/.MainActivity"

  local launched=0
  for attempt in {1..15}; do
    sleep 2
    if ! check_no_fatal_crash || [[ -z "$(adb shell pidof "$app" 2>/dev/null | tr -d '\r')" ]]; then
      echo "Release APK crashed or exited on fresh launch (attempt $attempt)"
      dump_release_crash
      return 1
    fi
    if adb shell uiautomator dump /sdcard/release-launch.xml >/dev/null 2>&1 &&
      adb exec-out cat /sdcard/release-launch.xml > "$xml_local"; then
      if grep -Fq "连接密钥" "$xml_local" || grep -Fq "Connect" "$xml_local"; then
        echo "Release APK fresh launch rendered onboarding (attempt $attempt)"
        launched=1
        break
      fi
      if grep -Fq "android:id/aerr_close" "$xml_local" || grep -Fq "android:id/aerr_wait" "$xml_local"; then
        echo "Dismissing system ANR dialog (attempt $attempt)"
        python3 - "$xml_local" <<'PY' || true
import re, subprocess, sys, xml.etree.ElementTree as ET
root = ET.parse(sys.argv[1]).getroot()
for target_id in ("android:id/aerr_wait", "android:id/aerr_close"):
    for node in root.iter("node"):
        if node.attrib.get("resource-id") == target_id:
            m = re.match(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]', node.attrib.get("bounds", ""))
            if m:
                x1, y1, x2, y2 = map(int, m.groups())
                subprocess.run(["adb", "shell", "input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2)], check=False)
                sys.exit(0)
PY
        adb shell am start -W -n "$app/.MainActivity" >/dev/null 2>&1 || true
      fi
    fi
  done
  if [[ "$launched" -ne 1 ]]; then
    echo "Release APK fresh launch did not render onboarding within timeout"
    cat "$xml_local" 2>/dev/null || true
    dump_release_crash
    return 1
  fi

  # Connected-Hub smoke check on the release APK (exercises Retrofit, HubApi,
  # kotlinx.serialization, EncryptedSharedPreferences/Tink, Hilt ViewModels,
  # and Mochi Overview/Accounts/Management screens).
  cat > "$RUNNER_TEMP/mock_hub.py" <<'PY'
import json
from http.server import BaseHTTPRequestHandler, HTTPServer

STATS = {
    "staleAfterMs": 60000,
    "updatedAt": "2027-01-02T00:00:00Z",
    "today": {"totalTokens": 1234, "cost": 0.12},
    "devices": [],
    "clients": {},
    "models": {},
    "limits": [],
}
EMPTY_OBJS = {
    "/api/health": {"ok": True},
    "/api/capabilities": {"version": 1},
    "/api/stats": STATS,
    "/api/stats/summary": STATS,
    "/api/accounts": {"accounts": []},
    "/api/account-directory": {"accounts": []},
    "/api/history": {"days": []},
    "/api/rates": {"base": "USD", "rates": {"USD": 1.0, "CNY": 7.2}},
    "/api/devices": {"devices": []},
}

class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass
    def _send(self, code, body, ctype="application/json"):
        data = body.encode("utf-8") if isinstance(body, str) else json.dumps(body).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)
    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/api/stats/stream":
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            try:
                self.wfile.write(b": ok\n\n")
                self.wfile.flush()
            except Exception:
                pass
            return
        if path in EMPTY_OBJS:
            self._send(200, EMPTY_OBJS[path])
        else:
            self._send(200, {})
    def do_POST(self):
        length = int(self.headers.get("Content-Length") or "0")
        if length:
            self.rfile.read(length)
        path = self.path.split("?", 1)[0]
        if path == "/api/auth/login":
            self._send(404, {"error": "not found"})
        else:
            self._send(200, {"ok": True})

HTTPServer(("127.0.0.1", 18765), Handler).serve_forever()
PY
  python3 "$RUNNER_TEMP/mock_hub.py" &
  mock_pid=$!
  adb reverse tcp:18765 tcp:18765

  cleanup_mock() {
    if [[ -n "$mock_pid" ]]; then
      kill "$mock_pid" 2>/dev/null || true
      wait "$mock_pid" 2>/dev/null || true
    fi
    adb reverse --remove tcp:18765 2>/dev/null || true
  }

  local step_ok=0
  if python3 - "$xml_local" <<'PY'
import re, subprocess, sys, time, xml.etree.ElementTree as ET

def parse_bounds(bounds):
    m = re.match(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]', bounds or '')
    if not m:
        return None
    x1, y1, x2, y2 = map(int, m.groups())
    return (x1 + x2) // 2, (y1 + y2) // 2

def tap(pt):
    subprocess.run(["adb", "shell", "input", "tap", str(pt[0]), str(pt[1])], check=True)

def dump_root(path):
    subprocess.run(["adb", "shell", "uiautomator", "dump", "/sdcard/release-step.xml"], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    data = subprocess.check_output(["adb", "exec-out", "cat", "/sdcard/release-step.xml"])
    open(path, "wb").write(data)
    return ET.fromstring(data)

def find_node(root, predicate):
    for node in root.iter("node"):
        if predicate(node):
            pt = parse_bounds(node.attrib.get("bounds"))
            if pt:
                return node, pt
    return None, None

def all_nodes(root, predicate):
    out = []
    for node in root.iter("node"):
        if predicate(node):
            pt = parse_bounds(node.attrib.get("bounds"))
            if pt:
                out.append((node, pt))
    return out

xml_path = sys.argv[1]
root = ET.parse(xml_path).getroot()
edits = all_nodes(root, lambda n: n.attrib.get("class") == "android.widget.EditText")
print(f"Found {len(edits)} EditText nodes")
if len(edits) < 2:
    sys.exit("Could not find URL and Secret EditText nodes")

# Sort top-to-bottom: URL first, Secret second.
edits.sort(key=lambda item: item[1][1])
url_pt = edits[0][1]
secret_pt = edits[1][1]

tap(url_pt)
time.sleep(0.5)
subprocess.run(["adb", "shell", "input", "text", "http://127.0.0.1:18765"], check=True)
time.sleep(0.5)

tap(secret_pt)
time.sleep(0.5)
subprocess.run(["adb", "shell", "input", "text", "smoke-secret"], check=True)
time.sleep(0.5)
subprocess.run(["adb", "shell", "input", "keyevent", "4"], check=True)
time.sleep(0.5)

root = dump_root(xml_path)
http_node, http_pt = find_node(root, lambda n: "允许远程 HTTP" in (n.attrib.get("text", "") + n.attrib.get("content-desc", "")))
if http_pt:
    row_y = http_pt[1]
    toggles = all_nodes(
        root,
        lambda n: (n.attrib.get("checkable") == "true" or n.attrib.get("clickable") == "true")
        and parse_bounds(n.attrib.get("bounds")) is not None
        and abs(parse_bounds(n.attrib.get("bounds"))[1] - row_y) <= 80,
    )
    checkable = [item for item in toggles if item[0].attrib.get("checkable") == "true"]
    if checkable:
        target_pt = checkable[0][1]
    elif toggles:
        target_pt = toggles[-1][1]
    else:
        target_pt = http_pt
    print(f"Tapping 允许远程 HTTP control at {target_pt}")
    tap(target_pt)
    time.sleep(0.5)
    root = dump_root(xml_path)

_, save_pt = find_node(root, lambda n: n.attrib.get("text") == "保存" or n.attrib.get("content-desc") == "保存")
if not save_pt:
    print("Latest UI XML:\n" + open(xml_path, encoding="utf-8", errors="replace").read()[:4000])
    sys.exit("Could not find 保存 button")
tap(save_pt)
print("Tapped 保存; waiting for 总览...")

overview_seen = False
for i in range(10):
    time.sleep(1.5)
    pid = subprocess.run(["adb", "shell", "pidof", "com.igng.tokenmonitor.android"], capture_output=True, text=True).stdout.strip()
    crash = subprocess.run(["adb", "logcat", "-b", "crash", "-d"], capture_output=True, text=True).stdout
    if not pid or "FATAL EXCEPTION" in crash:
        sys.exit(f"App crashed after saving Hub connection (attempt {i + 1})")
    try:
        root = dump_root(xml_path)
        hit, _ = find_node(root, lambda n: n.attrib.get("text") == "总览" or n.attrib.get("content-desc") == "总览")
        if hit is not None:
            overview_seen = True
            print(f"Rendered 总览 (attempt {i + 1})")
            break
    except Exception:
        pass

if not overview_seen:
    print("Latest UI XML:\n" + open(xml_path, encoding="utf-8", errors="replace").read()[:4000])
    sys.exit("Did not observe 总览 after saving Hub connection")

for tab_label in ("账户", "管理"):
    root = dump_root(xml_path)
    _, tab_pt = find_node(root, lambda n: n.attrib.get("text") == tab_label or n.attrib.get("content-desc") == tab_label)
    if tab_pt:
        print(f"Tapping tab {tab_label} at {tab_pt}")
        tap(tab_pt)
        time.sleep(2.0)
        pid = subprocess.run(["adb", "shell", "pidof", "com.igng.tokenmonitor.android"], capture_output=True, text=True).stdout.strip()
        crash = subprocess.run(["adb", "logcat", "-b", "crash", "-d"], capture_output=True, text=True).stdout
        if not pid or "FATAL EXCEPTION" in crash:
            sys.exit(f"App crashed on tab {tab_label}")
    else:
        print(f"Tab {tab_label} not found in XML")

print("Release APK connected-Hub smoke passed")
PY
  then
    if check_no_fatal_crash && [[ -n "$(adb shell pidof "$app" 2>/dev/null | tr -d '\r')" ]]; then
      step_ok=1
    fi
  fi

  if [[ "$step_ok" -ne 1 ]]; then
    echo "Release APK connected-Hub smoke FAILED"
    dump_release_crash
    cleanup_mock
    return 1
  fi

  cleanup_mock
  adb uninstall "$app" 2>/dev/null || true
  ok=0
  return "$ok"
}

verify_release_apk || exit 1

result=0
install_build candidate
instrument MochiWorkspaceTest || result=1

capture_mochi() {
  local scenario="$1"
  instrument MochiDisplayTest || return 1
  mkdir -p "$RUNNER_TEMP/mochi/$scenario"
  for frame in {Light,Dark}-{overview,trends,accounts,settings}.png; do
    adb exec-out run-as "$app" cat "files/mochi-frames/$frame" > "$RUNNER_TEMP/mochi/$scenario/$frame" || return 1
    test -s "$RUNNER_TEMP/mochi/$scenario/$frame" || return 1
  done
}
capture_mochi phone || result=1
adb shell wm size 2200x1600
adb shell wm density 320
capture_mochi tablet || result=1
adb shell wm size reset
adb shell wm density reset
adb shell settings put system font_scale 2.0
capture_mochi large-text || result=1
adb shell settings put system font_scale 1.0

# Exercise an actual Package Manager update from the pre-Mochi tag. Preserve
# unrelated user preferences while ignoring any legacy component_style entry.
for style in unset m3e coui17 miuix unknown; do
  adb uninstall "$app.test"
  adb uninstall "$app"
  adb install -t legacy/android/app/build/outputs/apk/debug/app-debug.apk
  adb shell run-as "$app" mkdir -p shared_prefs
  entry=''
  if [[ "$style" != unset ]]; then entry="<string name=\"component_style\">$style</string>"; fi
  printf '<map><string name="theme_seed">teal</string>%s</map>' "$entry" |
    adb shell -T "run-as $app sh -c 'cat > shared_prefs/token_monitor_prefs.xml'"
  install_build candidate
  instrument "LegacyUpgradeTest#$style" || result=1
done
exit "$result"
