import assert from "node:assert/strict";
import test from "node:test";
import { extractCommands } from "../static/js/kb-commands.js";

// Blocks from content/ (the page is named above each one), some with the rest of
// the output left out. content/ has no transcript with a here-document or with a
// command on several lines, so those tests use made-up blocks.

function block(...lines) {
  return `${lines.join("\n")}\n`;
}

test("copies the commands of a transcript without prompts and output", () => {
  // tools/techniques/kerberoasting: the hash in the output starts with "$" too.
  assert.equal(
    extractCommands(
      block(
        "$ GetUserSPNs.py -target-domain offsec.nl -request -outputfile out.log -dc-ip 10.10.10.10 offsec.nl/normal-user",
        "Impacket v0.9.22.dev1+20200611.111621.760cb1ea - Copyright 2020 SecureAuth Corporation",
        "",
        "Password:",
        "",
        "$ cat out.log",
        "$krb5tgs$23$*[REDACTED]"
      )
    ),
    "GetUserSPNs.py -target-domain offsec.nl -request -outputfile out.log -dc-ip 10.10.10.10 offsec.nl/normal-user\ncat out.log"
  );
  // commands/unix/awk
  assert.equal(
    extractCommands(
      block(
        "$ cat testfile.txt",
        "This is a test file.",
        "",
        "$ cat testfile.txt | awk '{print $1,$NF}'",
        "This file."
      )
    ),
    "cat testfile.txt\ncat testfile.txt | awk '{print $1,$NF}'"
  );
  // commands/unix/faketime: two prompts in a row.
  assert.equal(
    extractCommands(
      block("$ faketime -f +4h date", "Fri 28 Jan 2022 03:19:20 PM EST", "", "$ faketime -f -4h bash", "$ date")
    ),
    "faketime -f +4h date\nfaketime -f -4h bash\ndate"
  );
  // commands/unix/tr: "> " in the output is not a prompt.
  assert.equal(extractCommands(block("$ diff file1 file2", "369a370", "> c", "698d698", "< r")), "diff file1 file2");
});

test("does not take a PowerShell variable for a prompt", () => {
  // commands/windows/azure-ad
  assert.equal(
    extractCommands(block("$AzureAdCred = Get-Credential", "Connect-AzureAD -Credential $AzureAdCred")),
    null
  );
  // commands/windows/powershell
  assert.equal(extractCommands(block("$env:logonserver")), null);
});

test("does not take a comment for a root prompt", () => {
  // tools/m365/aadinternals
  assert.equal(extractCommands(block("# Install the module", "Install-Module AADInternals")), null);
  // tools/framework/adguard-home-sync
  assert.equal(
    extractCommands(
      block('# cron expression to run in daemon mode. (default; "" = runs only once)', 'cron: "0 */2 * * *"')
    ),
    null
  );
  // stuff/cheatsheets/tld-list
  assert.equal(
    extractCommands(block("# Version 2025010200, Last Updated Thu Jan  2 07:07:01 2025 UTC", "AAA", "AARP")),
    null
  );
  assert.equal(extractCommands(block("# nmap -sV also shows versions", "nmap -sV 10.10.10.10")), null);
  assert.equal(extractCommands(block("# add -Verbose for details", "Get-ADUser -Filter *")), null);
  assert.equal(extractCommands(block("# add -v for details", "$ nmap 10.10.10.10")), null);
  assert.equal(extractCommands(block("# add -v for details", "Verbose output is long.", "# the rest")), null);
});

test("leaves out a root command that could be a comment", () => {
  // tools/framework/searchsploit
  assert.equal(
    extractCommands(block("# searchsploit sweetrice", "-".repeat(100), " Exploit Title")),
    null
  );
  assert.equal(extractCommands(block("# id", "uid=0(root)")), null);
});

test("copies the command of a clear root transcript", () => {
  // tools/other/smbget
  assert.equal(
    extractCommands(
      block(
        "# smbget -R smb://10.10.196.36/anonymous",
        "Password for [root] connecting to //anonymous/10.10.196.36: ",
        "Using workgroup WORKGROUP, user root"
      )
    ),
    "smbget -R smb://10.10.196.36/anonymous"
  );
  // tools/other/geekbench
  assert.equal(
    extractCommands(block("# ./geekbench6", "Geekbench 6.5.0 : https://www.geekbench.com/")),
    "./geekbench6"
  );
});

test("finds nothing in a block without a prompt", () => {
  // tools/osint/securitytrails
  assert.equal(
    extractCommands(
      block(
        "curl --request GET \\",
        "  --url 'https://api.securitytrails.com/v1/domain/<DOMAIN-HERE>/subdomains?children_only=false' \\",
        "  --header 'APIKEY: <KEY-HERE>' \\",
        "  --header 'Accept: application/json'"
      )
    ),
    null
  );
  assert.equal(extractCommands(""), null);
});

test("keeps the lines that a backslash continues", () => {
  assert.equal(
    extractCommands(block("$ curl --request GET \\", "  --url https://offsec.nl/", "<html>", "$ echo a\\\\", "a\\")),
    "curl --request GET \\\n  --url https://offsec.nl/\necho a\\\\"
  );
  // A quote may go on after the backslash.
  assert.equal(
    extractCommands(block("$ curl -d '{\\", "}' https://offsec.nl/", "<html>")),
    "curl -d '{\\\n}' https://offsec.nl/"
  );
  // A ">" here is a prompt or a redirect, so the command is not clear.
  assert.equal(extractCommands(block("$ curl \\", "> https://offsec.nl/")), null);
  // The rest of the command is missing.
  assert.equal(extractCommands("$ curl \\"), null);
});

test("leaves a command that goes on without a backslash to the button that copies everything", () => {
  for (const lines of [
    ["$ python3 -c '", "import os", "print(os.getuid())", "'", "0"],
    ['$ echo "one', 'two"', "one", "two"],
    ["$ for i in 1 2; do", ">   echo $i", "> done", "1", "2"],
    ["$ if true; then", "echo yes", "fi", "yes"],
    ["$ cat hosts |", "sort", "10.10.10.10"],
    ["$ cd /tmp &&", "ls", "hosts"],
    ["$ scan() {", 'nmap "$1"', "}"]
  ]) {
    assert.equal(extractCommands(block(...lines)), null, lines[0]);
  }
  // These are complete.
  for (const command of [
    "for i in 1 2; do echo $i; done",
    "secretsdump.py offsec.nl/john-adm@10.10.10.10 -just-dc-user john.do",
    `awk '{print "|"}' hosts`,
    "echo it\\'s",
    'echo "it\'s \\"here\\""'
  ]) {
    assert.equal(extractCommands(block(`$ ${command}`, "output")), command);
  }
});

test("leaves a here-document to the button that copies everything", () => {
  assert.equal(extractCommands(block("$ cat <<EOF > hosts", "10.10.10.10", "EOF")), null);
  assert.equal(extractCommands(block("$ cat << 'EOF'", "10.10.10.10", "EOF")), null);
  // A here-string is one line.
  assert.equal(extractCommands(block("$ base64 -d <<< b2Zmc2Vj", "offsec")), "base64 -d <<< b2Zmc2Vj");
});
