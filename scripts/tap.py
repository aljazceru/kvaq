#!/usr/bin/env python3
"""Tap a UI element by text label via adb + uiautomator. Usage: ./tap.py DEVICE 'text' [nth]"""
import sys, subprocess, re, html

dev = sys.argv[1]
needle = sys.argv[2]
nth = int(sys.argv[3]) if len(sys.argv) > 3 else 0

subprocess.run(['adb', '-s', dev, 'shell', 'uiautomator', 'dump', '/sdcard/t.xml'],
               capture_output=True)
xml = subprocess.run(['adb', '-s', dev, 'shell', 'cat', '/sdcard/t.xml'],
                     capture_output=True, text=True).stdout
xml = html.unescape(xml)

# match nodes carrying the needle as text
pat = re.compile(r'<node[^>]*?text="([^"]*{})[^"]*"[^>]*?bounds="(\[\d+,\d+\]\[\d+,\d+\])"'.format(re.escape(needle)))
matches = pat.findall(xml)
if not matches:
    print(f"NOT FOUND: '{needle}'")
    sys.exit(1)
_, b = matches[min(nth, len(matches)-1)]
nums = list(map(int, re.findall(r'\d+', b)))
cx, cy = (nums[0]+nums[2])//2, (nums[1]+nums[3])//2
print(f"tap {cx} {cy}  (matched '{matches[min(nth,len(matches)-1)][0][:40]}', {len(matches)} found)")
subprocess.run(['adb', '-s', dev, 'shell', 'input', 'tap', str(cx), str(cy)])
