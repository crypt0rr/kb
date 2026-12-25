---
title : "Popsicle"
# pre : ' '
description : "Popsicle is a Linux utility for flashing multiple USB devices in parallel, written in Rust."
date : 2021-07-09T13:36:45+02:00
# hidden : true
# draft : true
weight : 1340
# tags : ['']
---

---

Is a Linux utility for flashing multiple USB devices in parallel, written in Rust.

Popsicle can be used both CLI and/or GTK.

## Installation

A makefile is included for simply building and installing all required files into the system. You may either build both the CLI and GTK workspace, just the CLI workspace, or just the GTK workspace.

```plain
git clone https://github.com/pop-os/popsicle.git
```

- `make cli && sudo make install-cli` will build and install just the CLI workspace
- `make gtk && sudo make install-gtk` will build and install just the GTK workspace
- `make && sudo make install` will build and install both the CLI and GTK workspaces

## Usage

```plain
popsicle [FLAGS] <IMAGE> [DISKS]...
```

## Flags

```plain
popsicle_cli 1.3.0
USB Flasher

FLAGS:
    -a, --all        Flash all detected USB drives
    -c, --check      Check if written image matches source image
    -h, --help       Prints help information
    -u, --unmount    Unmount mounted devices
    -V, --version    Prints version information
    -y, --yes        Continue without confirmation

ARGS:
    <IMAGE>       Input image file
    <DISKS>...    Output disk devices
```

## Examples

![Popsicle step to choose an ISO or IMG file, with an optional field to check its hash](images/screenshot-01.png)
![Popsicle step to select drives, with two drives ticked and a warning that all data will be erased](images/screenshot-02.png)
![Popsicle flashing two drives at the same time, with a progress bar and write speed for each](images/screenshot-03.png)
![Popsicle near the end of flashing, with one drive complete and the other almost done](images/screenshot-04.png)
![Popsicle message that flashing is completed and two devices were flashed successfully](images/screenshot-05.png)

Also supports active device monitoring when a drive is getting plugged-in or unplugged.

![Animation of the Popsicle drive list that updates itself when USB drives are plugged in or removed](images/device-monitoring.gif)

## URL List

- [Github.com - Popsicle](https://github.com/pop-os/popsicle)
