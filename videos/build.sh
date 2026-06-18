#!/usr/bin/env bash
# Build the Kvaq product showcase. Normalizes all clips to 30fps (raw are 60fps),
# trims scene 3 dead air, burns in captions, concatenates + closing card.
set -e
cd "$(dirname "$0")"
V=videos
FONT=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf
# common caption style (bottom, white on translucent dark band)
CB="drawtext=fontfile=$FONT:fontcolor=white:fontsize=44:x=(w-text_w)/2:y=h-220:box=1:boxcolor=black@0.55:boxborderw=24"

echo "[1/5] trim scene3 dead air (0-13s + 114s+ -> ~37s), 30fps..."
ffmpeg -y -i $V/raw-scene3.mp4 -t 13 -an -vf fps=30 -c:v libx264 -preset fast -crf 23 /tmp/s3a.mp4 2>/dev/null
ffmpeg -y -ss 114 -i $V/raw-scene3.mp4 -an -vf fps=30 -c:v libx264 -preset fast -crf 23 /tmp/s3b.mp4 2>/dev/null
printf "file '/tmp/s3a.mp4'\nfile '/tmp/s3b.mp4'\n" > /tmp/s3list.txt
ffmpeg -y -f concat -safe 0 -i /tmp/s3list.txt -c copy /tmp/s3trim.mp4 2>/dev/null

echo "[2/5] caption each scene @30fps..."
ffmpeg -y -i $V/raw-scene1.mp4 -an -vf "fps=30,$CB:text='On-device LLM - 100% private - no cloud'" -c:v libx264 -preset fast -crf 23 /tmp/c1.mp4 2>/dev/null
ffmpeg -y -i $V/raw-scene2.mp4 -an -vf "fps=30,$CB:text='Nostr MCP servers - end-to-end encrypted (NIP-44)'" -c:v libx264 -preset fast -crf 23 /tmp/c2.mp4 2>/dev/null
ffmpeg -y -i /tmp/s3trim.mp4 -an -vf "$CB:text='On-device model -> encrypted Nostr tool call -> live answer'" -c:v libx264 -preset fast -crf 23 /tmp/c3.mp4 2>/dev/null

echo "[3/5] closing card (4s @30fps)..."
ffmpeg -y -f lavfi -i color=c=0x0b0d12:s=1080x2424:d=4:r=30 -vf "\
drawtext=fontfile=$FONT:text='Kvaq':fontcolor=white:fontsize=96:x=(w-text_w)/2:y=(h-text_h)/2-90,\
drawtext=fontfile=$FONT:text='Private AI on your phone.':fontcolor=0x9aa4b2:fontsize=44:x=(w-text_w)/2:y=h/2,\
drawtext=fontfile=$FONT:text='Local models + Nostr tools.':fontcolor=0x9aa4b2:fontsize=44:x=(w-text_w)/2:y=h/2+70" \
 -c:v libx264 -preset fast -crf 23 /tmp/card.mp4 2>/dev/null

echo "[4/5] final concat (re-encode for safety)..."
printf "file '/tmp/c1.mp4'\nfile '/tmp/c2.mp4'\nfile '/tmp/c3.mp4'\nfile '/tmp/card.mp4'\n" > /tmp/final.txt
ffmpeg -y -f concat -safe 0 -i /tmp/final.txt -c:v libx264 -preset fast -crf 23 -pix_fmt yuv420p $V/kvaq-showcase.mp4 2>/dev/null

echo "[5/5] done"
echo "duration: $(ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 $V/kvaq-showcase.mp4)s"
ls -la $V/kvaq-showcase.mp4