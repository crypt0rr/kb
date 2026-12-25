---
title : "Gifski"
# pre : ' '
description : "Convert videos to high-quality GIFs."
date : 2022-01-14T10:49:49+01:00
# hidden : true
# draft : true
weight : 180
# tags : ['']
---

---

It converts videos to animated GIFs that use thousands of colors per frame. This is made possible by some fancy features for efficient cross-frame palettes and temporal dithering.

## Features

- Video trimming
- Precise control of dimensions
- Control over GIF looping and bouncing (yo-yo) playback
- Adjust the speed
- Copy, share, or drag the GIF
- Share extension
- System service
  - Gifski includes a system service that lets you quickly convert a video to GIF from the “Services” menu in any app that provides a compatible video file.
- Optionally produce smaller lower quality GIFs
- Generate up to 50 FPS GIFs (for showing off design work on Dribbble)

### To convert, either

- Drag and drop your HEIC images onto the window or the Dock icon.
- Click the “Open” button in the window (macOS 10.15 and later) or in the “File” menu and then choose your HEIC images.
- Right-click your HEIC images in Finder and select this app in the “Open With” menu.

Gifski supports all the video formats that macOS supports (.mp4 or .mov with H264, HEVC, ProRes, etc). The QuickTime Animation format is not supported. Use ProRes 4444 XQ instead. It's more efficient, more widely supported, and like QuickTime Animation, it also supports alpha channel.

## Installation

Download app from [Apple AppStore](https://apps.apple.com/us/app/gifski/id1351639930?l=en&mt=12)

## Examples

![MP4 file being dragged onto the Gifski window, which says Drop a Video](images/example1.jpeg)
![Gifski editor with a video preview, a trim bar and settings for dimensions, frame rate and quality](images/example2.webp)
![Gifski conversion at 52 percent, with a progress circle and the remaining time](images/example3.jpeg)
![Finished GIF in Gifski with its file size and buttons to copy, share or save it](images/example4.jpeg)

{{%resources title="Test file" fa_icon_class="far fa-file-video" pattern=".*(mp4)"/%}}

## URL List

- [Sindresorhus.com - Gifski](https://sindresorhus.com/gifski)
- [Github.com - Gifski](https://github.com/sindresorhus/Gifski)
- [Apps.apple.com - Gifski](https://apps.apple.com/us/app/gifski/id1351639930?l=en&mt=12)
