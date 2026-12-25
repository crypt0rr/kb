---
title : "nm connection editor"
# pre : '<i class="fas fa-code"></i> '
description : "Allows users to view and edit network connection settings. For example create Wi-Fi hotspot."
date : 2020-12-07T12:10:33+01:00
# hidden : true
# draft : true
weight : 670
# tags : ['']
---

---

Allows users to view and edit network connection settings.

## Usage

```plain
nm-connection-editor [OPTION…]
```

## Flags

```plain
Allows users to view and edit network connection settings

Help Options:
  -h, --help                    Show help options

Application Options:
  -t, --type=802-3-ethernet     Type of connection to show or create
  -c, --create                  Create a new connection
  -s, --show                    Show a given connection type page
  -e, --edit=UUID               Edit an existing connection with a given UUID
  -i, --import                  Import a VPN connection from given file

```

## Examples

![Network Connections window listing saved Ethernet and Wi-Fi connections with the time each was last used](images/example.png)

## URL List

- [Manpages.ubuntu.com](https://manpages.ubuntu.com/manpages/noble/man1/nm-connection-editor.1.html)
