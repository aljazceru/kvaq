#!/usr/bin/env bash
# All-in-one: hold the gateway alive while connecting KvaqDemo and recording scene 3.
# Everything runs in one process tree so the gateway survives for the whole recording.
# (no set -e — adb/tap steps are best-effort; we want to reach the recording even if
# a UI tap misses)
set +e
DEV=5A011JEBF06589
APP=/home/lio/g/qvac-hackathon/kvaq/app
SDK=/home/lio/g/qvac-hackathon/contextvm-sdk

echo "[1/7] start Bitcoin Market Price gateway (single instance)…"
KEY=$(cat "$SDK/demo/.gateway-key")
GWLOG=/home/lio/g/qvac-hackathon/kvaqgw.log
: > "$GWLOG"
# Run gateway as a child of THIS script; trap ensures cleanup on exit.
env GATEWAY_PRIVATE_KEY="$KEY" bun "$SDK/demo/kvaq-demo-gateway.ts" >> "$GWLOG" 2>&1 &
GW=$!
trap "kill $GW 2>/dev/null || true" EXIT
for i in $(seq 1 20); do sleep 2; grep -q "is UP" "$GWLOG" && { echo "      gateway UP (pid $GW)"; break; }; done

echo "[2/7] launch app + restore 4B…"
adb -s $DEV shell settings put system screen_off_timeout 600000
adb -s $DEV shell am force-stop io.kvaq.app; adb -s $DEV logcat -c
adb -s $DEV shell monkey -p io.kvaq.app -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
for i in $(seq 1 20); do sleep 4; adb -s $DEV logcat -d 2>/dev/null | grep -q "1bb50ebb6094cf81 loaded" && { echo "      4B ready"; break; }; done

echo "[3/7] reconnect KvaqDemo (scroll to Nostr, tap Connect)…"
sleep 2
python3 "$APP/scripts/tap.py" $DEV Settings; sleep 2
for s in 1 2 3 4 5 6; do adb -s $DEV shell input swipe 540 1800 540 600 300; sleep 0.3; done
adb -s $DEV logcat -c
# KvaqDemo Connect button is at ~(885, 963) when visible
adb -s $DEV shell input tap 885 963
for i in $(seq 1 20); do sleep 3; adb -s $DEV logcat -d 2>/dev/null | grep -q "Connected to KvaqDemo" && { echo "      KvaqDemo CONNECTED"; break; }; echo "      [$((i*3))s]…"; done

echo "[4/7] open fresh chat…"
adb -s $DEV shell input tap 99 218; sleep 1
adb -s $DEV shell input tap 214 2278; sleep 1
adb -s $DEV shell input tap 540 2278; sleep 2

echo "[5/7] record scene 3…"
adb -s $DEV shell screenrecord --bit-rate 8000000 --time-limit 300 /sdcard/scene3.mp4 &
sleep 2
adb -s $DEV shell input tap 540 2117; sleep 1
adb -s $DEV shell input text "What%sis%sthe%scurrent%sprice%sof%sBitcoin"; sleep 1
adb -s $DEV logcat -c
adb -s $DEV shell input tap 990 1276
ANS=""; BADGE=""
for i in $(seq 1 50); do
  sleep 5
  adb -s $DEV shell uiautomator dump /sdcard/r.xml >/dev/null 2>&1
  T=$(adb -s $DEV shell cat /sdcard/r.xml 2>/dev/null)
  H=$(echo "$T" | grep -oE 'text="[^"]*trading[^"]*"' | head -1)
  if [ -n "$H" ]; then
    ANS="$H"
    BADGE=$(echo "$T" | grep -oE '🔗[^<"]*bitcoin_price[^<"]*' | head -1)
    echo "      [$((i*5))s] ANSWER: $H"
    echo "      [$((i*5))s] BADGE: ${BADGE:-(none found)}"
    sleep 9
    break
  fi
  [ $((i % 4)) -eq 0 ] && echo "      [$((i*5))s] thinking…"
done
adb -s $DEV shell pkill -2 screenrecord 2>/dev/null; sleep 2

echo "[6/7] pull recording…"
adb -s $DEV pull /sdcard/scene3.mp4 "$APP/videos/raw-scene3.mp4" 2>&1 | tail -1
echo "duration: $(ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "$APP/videos/raw-scene3.mp4" 2>/dev/null)s"

echo "[7/7] done. ANSWER=$ANS  BADGE=$BADGE"
adb -s $DEV shell settings put system screen_off_timeout 30000
