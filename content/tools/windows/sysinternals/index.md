---
title : "Sysinternals"
# pre : ' '
description : "The Sysinternals web site was created in 1996 by Mark Russinovich to host his advanced system utilities and technical information. Whether you're an IT Pro or a developer, you'll find Sysinternals utilities to help you manage, troubleshoot and diagnose your Windows systems and applications."
date : 2021-04-29T14:44:13+02:00
# hidden : true
# draft : true
weight : 310
# tags : ['']
---

---

The Sysinternals web site was created in 1996 by Mark Russinovich to host his advanced system utilities and technical information. Whether you're an IT Pro or a developer, you'll find Sysinternals utilities to help you manage, troubleshoot and diagnose your Windows systems and applications

The tools are not hosted on this site, because their [licence](https://learn.microsoft.com/en-us/sysinternals/license-terms) does not allow publishing them for others to copy. Get them from Microsoft instead.

## Download

| Source | Use it for |
| --- | --- |
| [live.sysinternals.com](https://live.sysinternals.com/) | Single tools, always the latest version. The ARM64 builds are in the [ARM64 folder](https://live.sysinternals.com/ARM64/). |
| [Sysinternals Suite](https://download.sysinternals.com/files/SysinternalsSuite.zip) | All tools in one zip. Take it with you when the target network has no internet access. |
| [Sysinternals Suite for ARM64](https://download.sysinternals.com/files/SysinternalsSuite-ARM64.zip) | All ARM64 tools in one zip. |
| [Sysinternals Suite for Nano Server](https://download.sysinternals.com/files/SysinternalsSuite-Nano.zip) | The tools that run on Nano Server. |
| [Windows Store](ms-windows-store://pdp/?productid=9P7KNL5RWT25) | Installing directly on a Windows machine, with updates. |

## Common tools

| Tool | 32-bit | 64-bit | ARM64 |
| --- | --- | --- | --- |
| AccessChk - show effective permissions | [accesschk.exe](https://live.sysinternals.com/accesschk.exe) | [accesschk64.exe](https://live.sysinternals.com/accesschk64.exe) | [accesschk64a.exe](https://live.sysinternals.com/ARM64/accesschk64a.exe) |
| AD Explorer - browse and snapshot Active Directory | [ADExplorer.exe](https://live.sysinternals.com/ADExplorer.exe) | [ADExplorer64.exe](https://live.sysinternals.com/ADExplorer64.exe) | [ADExplorer64a.exe](https://live.sysinternals.com/ARM64/ADExplorer64a.exe) |
| Autoruns - programs that start automatically | [Autoruns.exe](https://live.sysinternals.com/Autoruns.exe) | [Autoruns64.exe](https://live.sysinternals.com/Autoruns64.exe) | [Autoruns64a.exe](https://live.sysinternals.com/ARM64/Autoruns64a.exe) |
| Handle - open handles per process | [handle.exe](https://live.sysinternals.com/handle.exe) | [handle64.exe](https://live.sysinternals.com/handle64.exe) | [handle64a.exe](https://live.sysinternals.com/ARM64/handle64a.exe) |
| LogonSessions - active logon sessions | [logonsessions.exe](https://live.sysinternals.com/logonsessions.exe) | [logonsessions64.exe](https://live.sysinternals.com/logonsessions64.exe) | [logonsessions64a.exe](https://live.sysinternals.com/ARM64/logonsessions64a.exe) |
| ProcDump - dump process memory | [procdump.exe](https://live.sysinternals.com/procdump.exe) | [procdump64.exe](https://live.sysinternals.com/procdump64.exe) | [procdump64a.exe](https://live.sysinternals.com/ARM64/procdump64a.exe) |
| Process Explorer - inspect running processes | [procexp.exe](https://live.sysinternals.com/procexp.exe) | [procexp64.exe](https://live.sysinternals.com/procexp64.exe) | [procexp64a.exe](https://live.sysinternals.com/ARM64/procexp64a.exe) |
| Process Monitor - trace file, registry and process activity | [Procmon.exe](https://live.sysinternals.com/Procmon.exe) | [Procmon64.exe](https://live.sysinternals.com/Procmon64.exe) | [Procmon64a.exe](https://live.sysinternals.com/ARM64/Procmon64a.exe) |
| PsExec - run commands on a remote system | [PsExec.exe](https://live.sysinternals.com/PsExec.exe) | [PsExec64.exe](https://live.sysinternals.com/PsExec64.exe) | [PsExec64a.exe](https://live.sysinternals.com/ARM64/PsExec64a.exe) |
| PsLoggedOn - who is logged on | [PsLoggedon.exe](https://live.sysinternals.com/PsLoggedon.exe) | [PsLoggedon64.exe](https://live.sysinternals.com/PsLoggedon64.exe) | - |
| Sigcheck - file versions and signatures | [sigcheck.exe](https://live.sysinternals.com/sigcheck.exe) | [sigcheck64.exe](https://live.sysinternals.com/sigcheck64.exe) | [sigcheck64a.exe](https://live.sysinternals.com/ARM64/sigcheck64a.exe) |
| Strings - find text in binary files | [strings.exe](https://live.sysinternals.com/strings.exe) | [strings64.exe](https://live.sysinternals.com/strings64.exe) | [strings64a.exe](https://live.sysinternals.com/ARM64/strings64a.exe) |
| Sysmon - log system activity to the event log | [Sysmon.exe](https://live.sysinternals.com/Sysmon.exe) | [Sysmon64.exe](https://live.sysinternals.com/Sysmon64.exe) | [Sysmon64a.exe](https://live.sysinternals.com/ARM64/Sysmon64a.exe) |
| TCPView - show open connections | [tcpview.exe](https://live.sysinternals.com/tcpview.exe) | [tcpview64.exe](https://live.sysinternals.com/tcpview64.exe) | [tcpview64a.exe](https://live.sysinternals.com/ARM64/tcpview64a.exe) |

Run a tool without saving it first, on a machine with internet access and the WebClient service. This example opens a SYSTEM shell and needs an elevated prompt:

```plain
\\live.sysinternals.com\tools\PsExec64.exe -accepteula -s -i cmd.exe
```

## URL List

- [Learn.microsoft.com - Sysinternals](https://learn.microsoft.com/en-us/sysinternals/)
- [Learn.microsoft.com - Sysinternals Licensing FAQ](https://learn.microsoft.com/en-us/sysinternals/license-faq)
