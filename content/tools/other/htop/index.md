---
title : "htop"
# pre : ' '
description : "Interactive process viewer."
date : 2020-03-11T14:33:01+01:00
# hidden : true
# draft : true
weight : 840
# tags : [""]
---

---

Interactive process viewer.

## Installation

```plain
sudo apt install htop
```

## Usage

```plain
htop
```

## Flags

```plain
htop 2.2.0 - (C) 2004-2019 Hisham Muhammad
Released under the GNU GPL.

-C --no-color               Use a monochrome color scheme
-d --delay=DELAY            Set the delay between updates, in tenths of seconds
-h --help                   Print this help screen
-s --sort-key=COLUMN        Sort by COLUMN (try --sort-key=help for a list)
-t --tree                   Show the tree view by default
-u --user=USERNAME          Show only processes of a given user
-p --pid=PID,[,PID,PID...]  Show only the given PIDs
-v --version                Print version info

Long options may be passed with a single dash.

Press F1 inside htop for online help.
See 'man htop' for more information.
```

## Examples

![htop with CPU and memory meters at the top and a tree view of the running processes below](images/example.png)

## URL List

- [GitHub.com - htop](https://github.com/hishamhm/htop)
