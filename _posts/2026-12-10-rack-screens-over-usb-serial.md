---
layout: post
title: "Rack status screens over USB serial: no WiFi, and they outlive the cluster"
categories: [homelab, esp32]
---

I put two €12.50 "Cheap Yellow Display" boards into a 2U panel in my homelab rack. One shows
the cluster: node temperatures, CPU, memory, pods, alerts, GitOps sync. The other shows the
house: power now, solar, energy today.

There is a lot of material about CYD dashboards already. Almost all of it uses WiFi, often
with ESPHome or a small HTTP client on the board. Mine uses no WiFi. The data arrives over
the same USB cable that powers the board. This post explains why, and lists the four traps
that cost me the most time. Two of them fail silently, and one of them is repeated in nearly
every guide.

<figure>
  <img src="/files/rack-screens/panel.jpg" width="1600" height="1071" loading="lazy" style="height:auto"
       alt="A grey 3D-printed 2U panel in a 10-inch rack holds two small screens. The left one shows today's grid import, export, solar, cost and CO2 intensity. The right one shows three cluster nodes with temperature, CPU and memory, above a 30-minute temperature chart.">
  <figcaption>The panel in the rack. Left: the house. Right: the cluster. The panel is
  <a href="https://makerworld.com/en/models/2739908-2u-10-rack-panel-for-dual-cyd">2U 10" Rack Panel for Dual CYD</a>
  by <a href="https://makerworld.com/en/@463n7">463n7</a>, and the rack is
  <a href="https://makerworld.com/en/collections/5813742-lab-rax">Lab Rax</a> by
  <a href="https://makerworld.com/en/@mklements">mklements</a>, both on MakerWorld.</figcaption>
</figure>

## The design I deleted

My first design was the obvious one:

- a small service in the Kubernetes cluster that queries Prometheus and serves a compact JSON
  document,
- WiFi code and a `secrets.h` on each ESP32,
- the board polls the service every few seconds.

I wrote it down in full, and then I deleted all of it. Two problems killed it.

**The screen went dark at the worst moment.** The data source lived inside the cluster. When
the cluster breaks, the service breaks, and the panel goes blank. That is exactly the moment
when I want to look at the panel.

**The network got in the way.** My IoT devices live on their own VLAN, and that VLAN cannot
reach the server network. Prometheus is reachable only over my VPN. An ESP32 cannot join that
VPN. So the design needed a hole in the firewall or a NodePort just for two small screens.

## The design I built

I already had an old Raspberry Pi 3 in the rack with no job. It is deliberately **not** a
cluster node. It is on the VPN, it has its own power supply, and its four USB ports were
empty.

The micro-USB port on a CYD carries power **and** data through a CH340 USB-serial chip. One
cable does both jobs. So the Pi does the work:

<figure class="rs-fig">
<svg viewBox="0 0 440 504" role="img" aria-labelledby="rs-t rs-d" style="display:block;width:100%;max-width:460px;margin:0 auto;font-family:var(--sans)">
<title id="rs-t">Data path from Prometheus to the two screens</title>
<desc id="rs-d">Prometheus runs in the k3s cluster. A Raspberry Pi 3 outside the cluster queries it over the VPN every 5 seconds and writes JSON lines over USB to two CYD boards. A dashed path from the boards straight to the cluster marks the WiFi design, which was deleted.</desc>
<defs>
<marker id="rs-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" style="fill:var(--accent)"/></marker>
</defs>
<path d="M60 390 H30 V62 H60" style="fill:none;stroke:var(--red);stroke-width:1.5;stroke-dasharray:5 5"/>
<circle cx="30" cy="226" r="10" style="fill:var(--bg);stroke:var(--red);stroke-width:1.5"/>
<path d="M25 221 L35 231 M35 221 L25 231" style="stroke:var(--red);stroke-width:2;stroke-linecap:round"/>
<rect x="60" y="16" width="360" height="92" rx="10" style="fill:var(--bg-2);stroke:var(--border)"/>
<text x="80" y="42" style="fill:var(--fg);font-size:14px;font-weight:600">k3s cluster · 3× Raspberry Pi 5</text>
<text x="80" y="61" style="fill:var(--fg-dim);font-size:12px">can go down, and the screen must show that</text>
<rect x="80" y="72" width="120" height="26" rx="13" style="fill:var(--bg-3);stroke:var(--border)"/>
<text x="140" y="89" text-anchor="middle" style="fill:var(--fg);font-size:12px;font-family:var(--mono)">Prometheus</text>
<line x1="240" y1="108" x2="240" y2="164" marker-end="url(#rs-arrow)" style="stroke:var(--accent);stroke-width:2"/>
<text x="254" y="132" style="fill:var(--fg);font-size:12px">PromQL over the VPN</text>
<text x="254" y="148" style="fill:var(--fg-dim);font-size:12px">full snapshot every 5 s</text>
<rect x="60" y="168" width="360" height="92" rx="10" style="fill:var(--bg-2);stroke:var(--accent);stroke-width:2"/>
<text x="80" y="194" style="fill:var(--fg);font-size:14px;font-weight:600">Raspberry Pi 3 · outside the cluster</text>
<text x="80" y="214" style="fill:var(--fg-dim);font-size:12px"><tspan style="font-family:var(--mono)">feeder.py</tspan> under systemd</text>
<text x="80" y="232" style="fill:var(--fg-dim);font-size:12px">opens each serial port once and holds it</text>
<line x1="145" y1="260" x2="145" y2="344" marker-end="url(#rs-arrow)" style="stroke:var(--accent);stroke-width:2"/>
<line x1="335" y1="260" x2="335" y2="344" marker-end="url(#rs-arrow)" style="stroke:var(--accent);stroke-width:2"/>
<text x="240" y="298" text-anchor="middle" style="fill:var(--fg);font-size:12px">USB cable</text>
<text x="240" y="314" text-anchor="middle" style="fill:var(--fg-dim);font-size:12px">5 V power + JSON lines</text>
<rect x="60" y="348" width="170" height="84" rx="10" style="fill:var(--bg-2);stroke:var(--border)"/>
<text x="76" y="374" style="fill:var(--fg);font-size:13px;font-weight:600">CYD · <tspan style="font-family:var(--mono);font-weight:400">/dev/cyd-a</tspan></text>
<text x="76" y="394" style="fill:var(--fg-dim);font-size:12px">cluster screens</text>
<text x="76" y="412" style="fill:var(--fg-dim);font-size:12px">no WiFi, no secrets</text>
<rect x="250" y="348" width="170" height="84" rx="10" style="fill:var(--bg-2);stroke:var(--border)"/>
<text x="266" y="374" style="fill:var(--fg);font-size:13px;font-weight:600">CYD · <tspan style="font-family:var(--mono);font-weight:400">/dev/cyd-b</tspan></text>
<text x="266" y="394" style="fill:var(--fg-dim);font-size:12px">house screens</text>
<text x="266" y="412" style="fill:var(--fg-dim);font-size:12px">no WiFi, no secrets</text>
<line x1="60" y1="464" x2="96" y2="464" style="stroke:var(--accent);stroke-width:2"/>
<text x="106" y="468" style="fill:var(--fg-dim);font-size:12px">the live data path</text>
<line x1="60" y1="488" x2="96" y2="488" style="stroke:var(--red);stroke-width:1.5;stroke-dasharray:5 5"/>
<text x="106" y="492" style="fill:var(--fg-dim);font-size:12px">the WiFi design I deleted: board → cluster</text>
</svg>
<figcaption>The feeder lives outside the thing it watches. The boards only read lines from
<code>Serial</code>.</figcaption>
</figure>

This removed a long list of things:

| Gone | Why it existed |
|---|---|
| The service in the cluster, its Dockerfile, CI and deploy | The ESP32 could not reach Prometheus. The Pi can. |
| All WiFi code and `secrets.h` on the boards | No radio is used. |
| The firewall exception for the IoT VLAN | No radio is used. |
| An HTTP client and JSON polling on the board | The board reads lines from `Serial`. |

No secret ever reaches the device, so there is nothing to leak from it.

And the main benefit: **the panel outlives the cluster.** The feeder runs on a machine outside
the cluster. When the cluster is down, the cluster screen still draws, and it shows the
failure.

It also took no mains socket. The Pi already had one, and two boards draw an estimated
300-400 mA from its USB ports.

## The protocol: full snapshots, and silence is the alarm

The feeder sends one JSON object per line, every 5 seconds. Each line is a **full snapshot**,
never a delta:

```json
{"v":1,"t":"infra",
 "nodes":[{"temp":45.8,"cpu":6,"mem":31,"pods":23}, ...],
 "cluster":{"nr":3,"nt":3,"pr":76,"pp":0,"pf":0,"dn":0,"af":0,"sync":true},
 "bl":100}
```

Three rules keep both ends simple:

1. **A lost line costs nothing.** The next one is complete. The board drops partial lines,
   boot garbage, unparsable JSON, lines over 511 bytes and lines with the wrong version, and
   it says nothing about them.
2. **Silence is the failure signal.** The board stamps each line that it applies and shows
   the age of the data. The status strip shows a warning at 15 seconds and a critical alarm at 60 seconds. The
   feeder never invents data: if Prometheus fails, it skips the push and lets the age speak.
3. **Policy lives in the feeder.** The `bl` field is the backlight level. The feeder sends 0
   at night and 100 during the day. A new night window is a service restart, not a reflash.

The wire carries only values. The node names and colors live in the firmware, so the infra
line is about 230 bytes.

## Trap 1: "two USB ports means ST7789" is wrong

The CYD comes in revisions. Nearly every guide gives the same rule: the original board has
one micro-USB port and an ILI9341 controller, and the newer board with two ports (micro-USB
and USB-C) has an ST7789.

All three of my boards have two ports. All three are ILI9341.

That cost me an afternoon, because **an ST7789 init on an ILI9341 fails silently.** The panel
ignores every command and stays in its power-on white with the backlight lit. Nothing crashes
and the boot log is clean. It looks exactly like dead hardware.

Do not count USB ports. Ask the panel. Register `0xD3` ("read ID4") on an ILI9341 returns
`00 93 41`:

```cpp
tft.init();
uint8_t id2 = tft.readcommand8(0xD3, 2);
uint8_t id3 = tft.readcommand8(0xD3, 3);
Serial.printf("RDID4: %02X %02X\n", id2, id3);  // 93 41 -> ILI9341
```

I made a small probe firmware that reports the result on the board's RGB LED: green for
ILI9341, red for anything else. So I need no serial monitor to read it. Flash the probe first
on every new board. It takes two minutes.

The shop listing said ILI9341, by the way. The listing was right and the internet was wrong.

A related surprise: **the USB-C port on these boards has no CC resistors.** A USB-C to USB-C
cable delivers no power through it. Use a USB-A to USB-C cable, or the micro-USB port.

## Trap 2: opening the serial port resets the board

The CH340 board has the usual ESP32 auto-reset circuit. DTR and RTS drive the EN and GPIO0
pins, so the host can put the chip into its bootloader for flashing.

The side effect: **every time a program opens the port, the board can reset.** A feeder that
opens the port, writes a line and closes it again reboots the screen on every poll. A "quick
look at the boot log" can also leave the board in `waiting for download` until you replug it.

The fix is a design rule, not a flag: **one long-lived process opens each port once and holds
it.** In pyserial, set DTR and RTS low before opening:

```python
s = serial.Serial()
s.port = "/dev/cyd-a"
s.baudrate = 115200
s.timeout = 0       # reads never block
s.dtr = False       # DTR is the bootloader strap
s.rts = False
s.open()
```

One reset when the feeder starts is unavoidable. After that there are none. If you must
write from a shell, `stty -hupcl` stops the close from dropping DTR.

## Trap 3: the two screens swap places on reboot

Two identical CH340 adapters appear as `/dev/ttyUSB0` and `/dev/ttyUSB1`, in whatever order
the kernel finds them. The usual fix is a udev rule on the serial number. **CH340 chips
usually have no unique serial number**, so that fix does not work.

I saw the swap happen live. When I plugged in the second board, the first one moved from
`ttyUSB0` to `ttyUSB1` without a reboot.

Key the rule on the **physical USB socket** instead. Read its path:

```sh
udevadm info -q property /dev/ttyUSB0 | grep '^ID_PATH='
```

Then give each socket a stable name:

```
# /etc/udev/rules.d/99-rack-display.rules
SUBSYSTEM=="tty", ENV{ID_PATH}=="<path of the right socket>", SYMLINK+="cyd-a"
SUBSYSTEM=="tty", ENV{ID_PATH}=="<path of the left socket>",  SYMLINK+="cyd-b"
```

The name now follows the cable, not the boot order. The feeder opens `/dev/cyd-a` and
`/dev/cyd-b`, and each port gets one kind of line.

## Trap 4: the backlight ignores every write

I added night dimming, and the `bl` field arrived correctly. The panel stayed at full
brightness all night.

With `TFT_BL` defined, TFT_eSPI's `init()` calls `pinMode()` and `digitalWrite()` on the
backlight pin. That detaches the pin from the LEDC PWM channel. If you attach LEDC **before**
`tft.init()`, every later `ledcWrite()` does nothing, silently.

Attach it after:

```cpp
tft.init();
tft.setRotation(TFT_ROTATION);

// AFTER tft.init(): init() takes the pin back from LEDC.
ledcSetup(BL_LEDC_CH, 5000, 8);
ledcAttachPin(TFT_BL, BL_LEDC_CH);
```

The boot log is clean either way. The only symptom is a backlight that ignores you.

## Smaller lessons

- **LVGL fits without PSRAM.** The board has 520 KB of SRAM and no PSRAM, and a full 320x240
  framebuffer is 150 KB. LVGL renders into a buffer one tenth of the screen and flushes it in
  strips. Two screens use 640 KB of flash and 88 KB of RAM. A second screen cost only 26 KB of
  flash.
- **Do not use `lv_tft_espi_create()`.** It creates its own `TFT_eSPI` in portrait rotation
  and gives you no way to change the rotation or the inversion. Own the `TFT_eSPI` instance
  and write a ten-line flush callback.
- **A rotating screen needs a fixed status strip.** The boards rotate between two screens
  every 12 seconds. A carousel always shows the wrong thing when you look, so a thin strip at
  the top never rotates. It answers "is anything wrong?" at a glance. A critical alarm pins
  the screen that owns the problem.
- **Render the screens on the laptop.** All screen code is plain C with no Arduino headers.
  A small CMake target compiles the same screen code against the same LVGL version and
  writes one frame to an image file, with no board and no window. I check a layout change
  before I flash anything.
- **Pin the ESP32 platform.** An unpinned `platform = espressif32` resolved to Arduino core
  3.x, and TFT_eSPI 2.5.43 then failed on `HSPI_HOST`, which ESP-IDF 5 renamed. I pinned
  `espressif32@6.12.0`.

## Was it worth it?

The boards cost €12.50 each. Most of the build time went into the four traps above. Now the
screens just work.

If you build something like this, my one piece of advice is to put the data source outside
the thing that it watches.
