---
title : "crt.sh"
# pre : ' '
description : "Certificate Search."
date : 2020-07-06T15:34:48+02:00
# hidden : true
# draft : true
weight : 80
tags : ['OSINT', 'DNS', 'Certificates']
---

---

Certificate search.

[crt.sh](https://crt.sh)

## API

Replace `offsec.nl` with the target domain.

```plain
$ curl -s https://crt.sh/\?q\=offsec.nl\&output\=json | jq -r '.[].name_value' | sed 's/\*\.//g' | sort -u
cyberchef.offsec.nl
dork.offsec.nl
dorks.offsec.nl
googledorks.offsec.nl
kb.offsec.nl
lock.offsec.nl
mha.offsec.nl
msportals.offsec.nl
offsec.nl
pw.offsec.nl
saf.offsec.nl
temp.offsec.nl
temp2.offsec.nl
test.offsec.nl
```

## Examples

![crt.sh advanced search form with search types, options to exclude expired certificates and linting options](images/example1.png)
![crt.sh search results for a domain, listing certificates with dates, matching identities and issuer](images/example2.webp)
![crt.sh detail page of one certificate with transparency log entries, revocation status, issuer and subject](images/example3.webp)

## URL List

- [Github.com - crtsh](https://github.com/crtsh)
- [Sectigo.com](https://sectigo.com/)
